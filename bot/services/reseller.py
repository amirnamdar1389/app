"""Reseller Bot Builder Service - 350,000 Toman Activation, Token Verification & Multi-Bot Spawning."""

from __future__ import annotations

import time
from typing import Any

from bot.database import Database
from bot.telegram_api import MultiBotOrchestrator, TelegramBotClient


class ResellerService:
    """Manages Child Reseller Bots (default creation cost: 350,000 Toman)."""

    def __init__(self, db: Database, orchestrator: MultiBotOrchestrator | None = None) -> None:
        self.db = db
        self.orchestrator = orchestrator

    async def get_creation_fee(self) -> int:
        return await self.db.get_int_setting("reseller_bot_fee", 350_000, bot_id=0)

    async def get_reseller_by_bot_id(self, bot_id: int) -> dict[str, Any] | None:
        if bot_id <= 0:
            return None
        return await self.db.fetchone("SELECT * FROM reseller_bots WHERE id = ?", (bot_id,))

    async def list_user_reseller_bots(self, owner_user_id: int) -> list[dict[str, Any]]:
        return await self.db.fetchall(
            "SELECT * FROM reseller_bots WHERE owner_user_id = ? ORDER BY id DESC",
            (owner_user_id,),
        )

    async def list_all_reseller_bots(self) -> list[dict[str, Any]]:
        return await self.db.fetchall("SELECT * FROM reseller_bots ORDER BY id DESC")

    async def compute_reseller_discount_percent(self, owner_user_id: int) -> int:
        """Tiered reseller discount based on total deposited/spent in Mother Bot."""
        u = await self.db.fetchone("SELECT total_deposited, total_spent FROM users WHERE bot_id = 0 AND user_id = ?", (owner_user_id,))
        volume = max(int((u or {}).get("total_deposited") or 0), int((u or {}).get("total_spent") or 0))

        diamond_min = await self.db.get_int_setting("reseller_tier_diamond_min", 15_000_000)
        gold_min = await self.db.get_int_setting("reseller_tier_gold_min", 5_000_000)
        silver_min = await self.db.get_int_setting("reseller_tier_silver_min", 2_000_000)

        if volume >= diamond_min:
            return await self.db.get_int_setting("reseller_tier_diamond_discount", 35)
        if volume >= gold_min:
            return await self.db.get_int_setting("reseller_tier_gold_discount", 30)
        if volume >= silver_min:
            return await self.db.get_int_setting("reseller_tier_silver_discount", 25)
        return await self.db.get_int_setting("reseller_default_discount_percent", 20)

    async def register_and_launch_child_bot(
        self,
        owner_user_id: int,
        raw_token: str,
        brand_name: str = "",
    ) -> tuple[bool, str, dict[str, Any] | None]:
        """Validate BotFather token via Telegram API getMe, persist to DB, and launch live polling immediately."""
        token = raw_token.strip()
        if ":" not in token or len(token) < 30:
            return False, "❌ فرمت توکن ارسالی معتبر نیست. توکن باید از @BotFather دریافت شده باشد.", None

        dup = await self.db.fetchone("SELECT id FROM reseller_bots WHERE bot_token = ?", (token,))
        if dup:
            return False, "⚠️ این توکن قبلاً در سیستم ثبت شده است.", None

        # Validate token against Telegram getMe
        proxy = self.orchestrator.proxy if self.orchestrator else ""
        probe = TelegramBotClient(token=token, proxy=proxy)
        try:
            me = await probe.get_me()
        except Exception as exc:
            await probe.close()
            return False, f"❌ توکن توسط تلگرام تأیید نشد: {exc}", None
        finally:
            await probe.close()

        bot_username = str(me.get("username") or "")
        bot_first_name = str(me.get("first_name") or "ربات فروش VPN")
        disc_pct = await self.compute_reseller_discount_percent(owner_user_id)
        sub_days = await self.db.get_int_setting("reseller_subscription_days", 0)
        now = int(time.time())
        expires_at = (now + sub_days * 86400) if sub_days > 0 else 0

        rbot_id = await self.db.execute(
            """INSERT INTO reseller_bots(
                   owner_user_id, bot_token, bot_username, bot_name, brand_name,
                   billing_mode, markup_percent, discount_percent, status, expires_at, created_at
               ) VALUES (?, ?, ?, ?, ?, 'own_card', 25, ?, 'active', ?, ?)""",
            (
                owner_user_id,
                token,
                bot_username,
                bot_first_name,
                brand_name.strip() or f"فروشگاه {bot_first_name}",
                disc_pct,
                expires_at,
                now,
            ),
        )

        # Launch live polling task without restarting server!
        if self.orchestrator:
            try:
                await self.orchestrator.start_bot(bot_id=rbot_id, token=token, is_mother=False)
            except Exception as exc:
                return False, f"ربات ثبت شد اما خطایی در استارت اولیه رخ داد: {exc}", None

        rbot = await self.db.fetchone("SELECT * FROM reseller_bots WHERE id = ?", (rbot_id,))
        msg = (
            f"🎉 <b>تبریک! ربات نمایندگی اختصاصی شما با موفقیت ساخته و روشن شد!</b>\n"
            f"━━━━━━━━━━━━━━━━━━\n"
            f"🤖 یوزرنیم ربات: @{bot_username}\n"
            f"🏷 نام برند: <b>{(rbot or {}).get('brand_name')}</b>\n"
            f"💎 تخفیف همکاری شما روی پلن‌ها: <b>{disc_pct}%</b>\n"
            f"📈 درصد سود پیش‌فرض شما: <b>25%</b> (قابل تغییر)\n\n"
            f"👑 همین حالا وارد ربات @{bot_username} شوید، دستور <code>/start</code> را بزنید و از دکمه "
            f"<b>«👑 پنل مدیریت ربات نمایندگی من»</b> شماره کارت، نام برند و درصد سود خود را تنظیم کنید!"
        )
        return True, msg, rbot

    async def start_all_active_child_bots(self) -> int:
        if not self.orchestrator:
            return 0
        now = int(time.time())
        rows = await self.db.fetchall("SELECT * FROM reseller_bots WHERE status = 'active'")
        started = 0
        for r in rows:
            if int(r.get("expires_at") or 0) > 0 and int(r["expires_at"]) < now:
                await self.db.execute("UPDATE reseller_bots SET status = 'expired' WHERE id = ?", (int(r["id"]),))
                continue
            try:
                await self.orchestrator.start_bot(bot_id=int(r["id"]), token=r["bot_token"], is_mother=False)
                started += 1
            except Exception:
                pass
        return started
