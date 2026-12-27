"""Background Cron Scheduler: Expiry/Traffic Alerts, Auto-Renew, Panel Health, Invoice Expiry & Auto-Backup."""

from __future__ import annotations

import asyncio
import logging
import time
from pathlib import Path
from typing import Any

from bot import ROOT_DIR
from bot.database import Database
from bot.panels.manager import PanelManager, build_panel_driver
from bot.services.catalog import CatalogService
from bot.services.orders import OrderService
from bot.telegram_api import MultiBotOrchestrator, glassy_btn, inline_kb

logger = logging.getLogger("vpnbot.cron")


class BackgroundScheduler:
    """Runs non-blocking periodic maintenance tasks in the background."""

    def __init__(
        self,
        db: Database,
        orchestrator: MultiBotOrchestrator,
        panel_mgr: PanelManager,
        order_svc: OrderService,
        catalog_svc: CatalogService,
        owner_id: int,
    ) -> None:
        self.db = db
        self.orchestrator = orchestrator
        self.panel_mgr = panel_mgr
        self.order_svc = order_svc
        self.catalog_svc = catalog_svc
        self.owner_id = owner_id
        self._task: asyncio.Task[None] | None = None
        self._running = True
        self._last_backup_ts: int = int(time.time())
        self._last_health_ts: int = 0

    def start(self) -> None:
        self._task = asyncio.create_task(self._loop(), name="background_scheduler")

    async def stop(self) -> None:
        self._running = False
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass

    async def _loop(self) -> None:
        await asyncio.sleep(15)
        while self._running:
            try:
                await self._expire_stale_invoices()
                await self._check_services_alerts_and_autorenew()
                now = int(time.time())
                if (now - self._last_health_ts) >= 600:
                    self._last_health_ts = now
                    await self._monitor_panels_health()

                backup_hours = await self.db.get_int_setting("auto_backup_hours", 12)
                if backup_hours > 0 and (now - self._last_backup_ts) >= backup_hours * 3600:
                    self._last_backup_ts = now
                    await self._send_auto_backup()
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.warning("Background scheduler tick error: %s", exc)
            await asyncio.sleep(180)

    async def _expire_stale_invoices(self) -> None:
        now = int(time.time())
        await self.db.execute(
            "UPDATE invoices SET status = 'expired' WHERE status = 'pending_payment' AND expires_at > 0 AND expires_at < ?",
            (now,),
        )

    async def _check_services_alerts_and_autorenew(self) -> None:
        services = await self.db.fetchall("SELECT * FROM services WHERE status = 'active' LIMIT 200")
        now = int(time.time())

        for s in services:
            sid = int(s["id"])
            bot_id = int(s["bot_id"])
            uid = int(s["user_id"])
            bot = self.orchestrator.bots.get(bot_id) or self.orchestrator.bots.get(0)
            if not bot:
                continue

            u = await self.db.fetchone("SELECT notify_enabled, wallet_balance FROM users WHERE bot_id = ? AND user_id = ?", (bot_id, uid))
            notify_ok = bool(int((u or {}).get("notify_enabled", 1)))

            exp_ts = int(s.get("expire_ts") or 0)
            rem_sec = (exp_ts - now) if exp_ts > 0 else 999_999_999

            # Auto-Renew from Wallet if < 12h left and auto_renew=1
            if exp_ts > 0 and 0 < rem_sec <= 43_200 and int(s.get("auto_renew") or 0) == 1 and int(s.get("plan_id") or 0) > 0:
                plan = await self.catalog_svc.get_plan(int(s["plan_id"]))
                if plan:
                    price = int(plan["price_toman"])
                    debited, _ = await self.db.adjust_wallet(
                        user_id=uid,
                        amount=-price,
                        tx_type="auto_renew",
                        description=f"تمدید خودکار سرویس {s['client_username']}",
                        reference_id=str(sid),
                        bot_id=bot_id,
                    )
                    if debited:
                        panel_row = await self.panel_mgr.get_panel(int(s["panel_id"]))
                        if panel_row:
                            drv = build_panel_driver(panel_row)
                            ok, _ = await drv.extend_user(
                                username=s["client_username"],
                                add_gb=float(plan["traffic_gb"]),
                                add_days=int(plan["duration_days"]),
                                inbound_id=str(s["inbound_id"]),
                                client_uuid=str(s["client_uuid"]),
                            )
                            if ok:
                                new_exp = max(now, exp_ts) + int(plan["duration_days"]) * 86400
                                new_gb = float(s["traffic_gb"]) + float(plan["traffic_gb"])
                                await self.db.execute(
                                    "UPDATE services SET expire_ts = ?, traffic_gb = ?, warned_3d = 0, warned_1d = 0 WHERE id = ?",
                                    (new_exp, new_gb, sid),
                                )
                                await bot.send_message(
                                    uid,
                                    f"♻️ سرویس <code>{s['client_username']}</code> به‌صورت خودکار از کیف پول شما تمدید شد!",
                                )
                                continue

            # Expiry Warnings (3 days & 24h)
            if exp_ts > 0 and notify_ok:
                kb = inline_kb([[glassy_btn("♻️ تمدید سریع سرویس", f"svc:renew:{sid}", style="success")]])
                if 0 < rem_sec <= 86_400 and not int(s["warned_1d"]):
                    await self.db.execute("UPDATE services SET warned_1d = 1 WHERE id = ?", (sid,))
                    await bot.send_message(
                        uid,
                        f"⚠️ <b>هشدار انقضای سرویس!</b>\nکمتر از ۲۴ ساعت تا پایان اعتبار سرویس <code>{s['client_username']}</code> باقی مانده است.",
                        reply_markup=kb,
                    )
                elif 86_400 < rem_sec <= 3 * 86_400 and not int(s["warned_3d"]):
                    await self.db.execute("UPDATE services SET warned_3d = 1 WHERE id = ?", (sid,))
                    await bot.send_message(
                        uid,
                        f"🔔 یادآوری: کمتر از ۳ روز تا انقضای سرویس <code>{s['client_username']}</code> باقی مانده است.",
                        reply_markup=kb,
                    )
                elif rem_sec <= 0:
                    await self.db.execute("UPDATE services SET status = 'expired' WHERE id = ?", (sid,))

            # Traffic Usage Warnings (80% & 95%)
            total_b = float(s.get("traffic_gb") or 0) * (1024 ** 3)
            used_b = float(s.get("used_bytes") or 0)
            if total_b > 0 and notify_ok:
                ratio = used_b / total_b
                kb_gb = inline_kb([[glassy_btn("➕ خرید حجم اضافه", f"svc:extragb:{sid}", style="primary")]])
                if ratio >= 0.95 and not int(s["warned_95"]):
                    await self.db.execute("UPDATE services SET warned_95 = 1 WHERE id = ?", (sid,))
                    await bot.send_message(
                        uid,
                        f"🚨 بیش از <b>۹۵٪ حجم</b> سرویس <code>{s['client_username']}</code> مصرف شده است!",
                        reply_markup=kb_gb,
                    )
                elif 0.80 <= ratio < 0.95 and not int(s["warned_80"]):
                    await self.db.execute("UPDATE services SET warned_80 = 1 WHERE id = ?", (sid,))
                    await bot.send_message(
                        uid,
                        f"⚠️ بیش از <b>۸۰٪ حجم</b> سرویس <code>{s['client_username']}</code> مصرف شده است.",
                        reply_markup=kb_gb,
                    )

    async def _monitor_panels_health(self) -> None:
        panels = await self.panel_mgr.list_panels(active_only=True)
        mother_bot = self.orchestrator.bots.get(0)
        for p in panels:
            prev_ok = bool(int(p.get("last_health_ok", 1)))
            health = await self.panel_mgr.check_panel_health(int(p["id"]))
            if prev_ok and not health.ok and mother_bot and self.owner_id > 0:
                await mother_bot.send_message(
                    self.owner_id,
                    f"🚨 <b>هشدار قطعی پنل!</b>\n"
                    f"پنل <b>{p['name']}</b> ({p['panel_type']}) در بررسی سلامت پاسخ نداد:\n"
                    f"<code>{health.message}</code>",
                )

    async def _send_auto_backup(self) -> None:
        mother_bot = self.orchestrator.bots.get(0)
        if not mother_bot or self.owner_id <= 0:
            return
        bkp_path: Path = await self.db.create_backup_file(ROOT_DIR / "backups")
        await mother_bot.send_document_bytes(
            chat_id=self.owner_id,
            file_bytes=bkp_path.read_bytes(),
            filename=bkp_path.name,
            caption=f"💾 <b>بکاپ خودکار دیتابیس ربات</b>\n📁 فایل: <code>{bkp_path.name}</code>",
        )
