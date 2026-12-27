#!/usr/bin/env python3
"""Main Entry Point for MegaVPN Multi-Panel Telegram Sales & Reseller Bot."""

from __future__ import annotations

import asyncio
import logging
from logging.handlers import RotatingFileHandler
import signal
import sys

from bot import ROOT_DIR, __version__
from bot.config import AppConfig
from bot.database import Database
from bot.handlers.admin_handlers import AdminHandlers
from bot.handlers.reseller_handlers import ResellerHandlers
from bot.handlers.router import BotRouter
from bot.handlers.user_handlers import UserHandlers
from bot.panels.manager import PanelManager
from bot.services.catalog import CatalogService
from bot.services.extras import ExtrasService
from bot.services.notifications import BackgroundScheduler
from bot.services.orders import OrderService
from bot.services.payments import PaymentService
from bot.services.reseller import ResellerService
from bot.states import StateStore
from bot.telegram_api import MultiBotOrchestrator, glassy_btn, inline_kb


def setup_logging(level_name: str = "INFO") -> None:
    log_dir = ROOT_DIR / "logs"
    log_dir.mkdir(parents=True, exist_ok=True)
    level = getattr(logging, level_name.upper(), logging.INFO)

    fmt = logging.Formatter("%(asctime)s | %(levelname)-7s | %(name)s | %(message)s")
    file_handler = RotatingFileHandler(
        log_dir / "vpnbot.log",
        maxBytes=5 * 1024 * 1024,
        backupCount=3,
        encoding="utf-8",
    )
    file_handler.setFormatter(fmt)
    stream_handler = logging.StreamHandler(sys.stdout)
    stream_handler.setFormatter(fmt)

    root = logging.getLogger()
    root.setLevel(level)
    root.handlers.clear()
    root.addHandler(file_handler)
    root.addHandler(stream_handler)
    logging.getLogger("httpx").setLevel(logging.WARNING)


async def run_app() -> None:
    cfg = AppConfig.from_env()
    setup_logging(cfg.log_level)
    logger = logging.getLogger("vpnbot.main")

    if not cfg.bot_token or ":" not in cfg.bot_token:
        logger.error("BOT_TOKEN در فایل .env تنظیم نشده یا نامعتبر است!")
        sys.exit(1)
    if cfg.owner_id <= 0:
        logger.error("OWNER_ID (آیدی عددی مالک) در فایل .env تنظیم نشده است!")
        sys.exit(1)

    db = Database(cfg.db_path)
    await db.connect()

    # Sync default reseller fee if first run
    if cfg.default_reseller_bot_fee > 0:
        cur_fee = await db.fetchone("SELECT value FROM settings WHERE bot_id = 0 AND key = 'reseller_bot_fee'")
        if not cur_fee:
            await db.set_setting("reseller_bot_fee", str(cfg.default_reseller_bot_fee), bot_id=0)

    states = StateStore()
    panel_mgr = PanelManager(db)
    catalog_svc = CatalogService(db)
    payment_svc = PaymentService(db)
    order_svc = OrderService(db, panel_mgr)
    extras_svc = ExtrasService(db)

    router_holder: dict[str, BotRouter] = {}

    async def _dispatch_bridge(bot, upd):
        if "router" in router_holder:
            await router_holder["router"].dispatch(bot, upd)

    orchestrator = MultiBotOrchestrator(handler=_dispatch_bridge, proxy=cfg.telegram_proxy)
    reseller_svc = ResellerService(db, orchestrator=orchestrator)

    user_h = UserHandlers(
        db=db,
        states=states,
        panel_mgr=panel_mgr,
        catalog=catalog_svc,
        payments=payment_svc,
        orders=order_svc,
        resellers=reseller_svc,
        extras=extras_svc,
        owner_id=cfg.owner_id,
        orchestrator_bots=orchestrator.bots,
    )
    reseller_h = ResellerHandlers(
        db=db,
        states=states,
        payments=payment_svc,
        resellers=reseller_svc,
        extras=extras_svc,
        user_handlers=user_h,
        orchestrator=orchestrator,
    )
    admin_h = AdminHandlers(
        db=db,
        states=states,
        panel_mgr=panel_mgr,
        catalog=catalog_svc,
        payments=payment_svc,
        orders=order_svc,
        resellers=reseller_svc,
        extras=extras_svc,
        user_handlers=user_h,
        orchestrator=orchestrator,
        owner_id=cfg.owner_id,
    )
    router_holder["router"] = BotRouter(
        db=db,
        states=states,
        user_handlers=user_h,
        reseller_handlers=reseller_h,
        admin_handlers=admin_h,
        owner_id=cfg.owner_id,
    )

    # Start Mother Bot + All Active Reseller Child Bots
    mother_bot = await orchestrator.start_bot(bot_id=0, token=cfg.bot_token, is_mother=True)
    child_count = await reseller_svc.start_all_active_child_bots()
    logger.info(
        "MegaVPN Bot v%s is LIVE! Mother=@%s | Active Reseller Bots=%d | Owner=%d",
        __version__,
        mother_bot.username,
        child_count,
        cfg.owner_id,
    )

    # Send boot confirmation to Owner
    try:
        await mother_bot.send_message(
            cfg.owner_id,
            f"✅ <b>ربات فروش VPN شما (نسخه v{__version__}) با موفقیت روی سرور آنلاین شد!</b>\n"
            f"━━━━━━━━━━━━━━━━━━\n"
            f"🤖 یوزرنیم ربات: @{mother_bot.username}\n"
            f"👑 مالک اصلی: <code>{cfg.owner_id}</code>\n"
            f"🤖 ربات‌های نمایندگی فعال: <b>{child_count}</b>\n\n"
            f"👇 جهت افزودن پنل‌ها (پاسارگاد، 3X-UI، علیرضا، میرزا)، دسته‌بندی، محصول، پلن و شماره کارت وارد پنل مدیریت شوید:",
            reply_markup=inline_kb(
                [
                    [glassy_btn("👑 ورود به پنل مدیریت کل", "adm:home", style="primary")],
                    [glassy_btn("🏠 منوی اصلی فروشگاه", "home", style="success")],
                ]
            ),
        )
    except Exception:
        pass

    scheduler = BackgroundScheduler(
        db=db,
        orchestrator=orchestrator,
        panel_mgr=panel_mgr,
        order_svc=order_svc,
        catalog_svc=catalog_svc,
        owner_id=cfg.owner_id,
    )
    scheduler.start()

    stop_event = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop_event.set)
        except NotImplementedError:
            pass

    await stop_event.wait()
    logger.info("Shutting down MegaVPN Bot gracefully...")
    await scheduler.stop()
    await orchestrator.stop_all()
    await db.close()


if __name__ == "__main__":
    try:
        asyncio.run(run_app())
    except KeyboardInterrupt:
        pass
