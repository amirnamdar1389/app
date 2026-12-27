"""Extras & Marketing Service: Spin-the-Wheel, Daily Check-in, Gift Cards, Loyalty Points, Tickets & Reporter."""

from __future__ import annotations

import asyncio
import random
import time
from typing import Any

from bot.database import Database
from bot.telegram_api import TelegramBotClient
from bot.utils.security import generate_gift_code


class ExtrasService:
    def __init__(self, db: Database) -> None:
        self.db = db

    # ── Daily Check-in Streak Bonus ──
    async def claim_daily_bonus(self, user_id: int, bot_id: int = 0) -> tuple[bool, str]:
        if not await self.db.get_bool_setting("daily_bonus_enabled", True, bot_id=bot_id):
            return False, "پاداش حضور روزانه غیرفعال است."
        u = await self.db.fetchone("SELECT * FROM users WHERE bot_id = ? AND user_id = ?", (bot_id, user_id))
        if not u:
            return False, "کاربر یافت نشد."

        now = int(time.time())
        last_ts = int(u.get("last_checkin_ts") or 0)
        elapsed = now - last_ts
        if elapsed < 86_400:
            rem_h = (86_400 - elapsed) // 3600
            rem_m = ((86_400 - elapsed) % 3600) // 60
            return False, f"⏳ شما امروز پاداش خود را دریافت کرده‌اید! زمان باقی‌مانده تا پاداش بعدی: {rem_h} ساعت و {rem_m} دقیقه."

        streak = (int(u.get("daily_streak") or 0) + 1) if elapsed < 172_800 else 1
        if streak > 7:
            streak = 1
        base = await self.db.get_int_setting("daily_bonus_base", 1000)
        reward = base * streak

        await self.db.execute(
            "UPDATE users SET daily_streak = ?, last_checkin_ts = ? WHERE bot_id = ? AND user_id = ?",
            (streak, now, bot_id, user_id),
        )
        _, new_bal = await self.db.adjust_wallet(
            user_id=user_id,
            amount=reward,
            tx_type="daily_bonus",
            description=f"پاداش حضور روزانه (روز {streak} متوالی)",
            bot_id=bot_id,
        )
        return (
            True,
            f"🎁 تبریک! پاداش حضور روز <b>{streak}</b> متوالی شما به مبلغ <b>{reward:,} تومان</b> به کیف پول اضافه شد!\n"
            f"💰 موجودی فعلی: <b>{new_bal:,} تومان</b>",
        )

    # ── Spin the Wheel (چرخ گردونه شانس روزانه) ──
    async def spin_wheel(self, user_id: int, bot_id: int = 0) -> tuple[bool, str]:
        if not await self.db.get_bool_setting("wheel_enabled", True, bot_id=bot_id):
            return False, "گردونه شانس در حال حاضر غیرفعال است."
        u = await self.db.fetchone("SELECT * FROM users WHERE bot_id = ? AND user_id = ?", (bot_id, user_id))
        if not u:
            return False, "کاربر یافت نشد."

        now = int(time.time())
        last_w = int(u.get("last_wheel_ts") or 0)
        if (now - last_w) < 86_400:
            rem_h = (86_400 - (now - last_w)) // 3600
            return False, f"🎡 هر ۲۴ ساعت یک‌بار می‌توانید گردونه را بچرخانید! ({rem_h} ساعت باقی‌مانده)"

        await self.db.execute(
            "UPDATE users SET last_wheel_ts = ? WHERE bot_id = ? AND user_id = ?",
            (now, bot_id, user_id),
        )

        prizes = [
            ("wallet", 5000, 10, "🎉 برنده ۵,۰۰۰ تومان شارژ کیف پول شدید!"),
            ("wallet", 2000, 25, "🎁 برنده ۲,۰۰۰ تومان شارژ کیف پول شدید!"),
            ("wallet", 1000, 30, "✨ برنده ۱,۰۰۰ تومان شارژ کیف پول شدید!"),
            ("coupon", 15, 20, "🎟 برنده کد تخفیف ۱۵٪ اختصاصی شدید!"),
            ("empty", 0, 15, "😅 این بار پوچ درآمد! فردا دوباره شانس خود را امتحان کنید."),
        ]
        population = [p for p in prizes]
        weights = [p[2] for p in prizes]
        ptype, val, _, label = random.choices(population, weights=weights, k=1)[0]

        if ptype == "wallet":
            _, bal = await self.db.adjust_wallet(
                user_id=user_id,
                amount=val,
                tx_type="wheel_prize",
                description="جایزه چرخ گردونه شانس",
                bot_id=bot_id,
            )
            return True, f"🎡 {label}\n💰 موجودی جدید کیف پول: <b>{bal:,} تومان</b>"

        if ptype == "coupon":
            code = generate_gift_code("LUCKY")
            await self.db.execute(
                """INSERT INTO coupons(bot_id, code, discount_type, discount_value, max_uses, per_user_limit, expires_at, is_active, created_at)
                   VALUES (?, ?, 'percent', ?, 1, 1, ?, 1, ?)""",
                (bot_id, code, val, now + 7 * 86400, now),
            )
            return True, f"🎡 {label}\n🔑 کد تخفیف شما: <code>{code}</code> (اعتبار ۷ روز)"

        return True, f"🎡 {label}"

    # ── Gift Cards (کارت هدیه) ──
    async def create_gift_card(self, amount: int, creator_id: int = 0) -> str:
        code = generate_gift_code("GIFT")
        await self.db.execute(
            "INSERT INTO gift_cards(code, amount, created_by, is_active, created_at) VALUES (?, ?, ?, 1, ?)",
            (code, int(amount), creator_id, int(time.time())),
        )
        return code

    async def redeem_gift_card(self, user_id: int, raw_code: str, bot_id: int = 0) -> tuple[bool, str]:
        code = raw_code.strip().upper()
        gc = await self.db.fetchone("SELECT * FROM gift_cards WHERE UPPER(code) = ?", (code,))
        if not gc or not int(gc["is_active"]) or int(gc["redeemed_by"]) != 0:
            return False, "❌ کد کارت هدیه نامعتبر است یا قبلاً استفاده شده است."

        amt = int(gc["amount"])
        await self.db.execute(
            "UPDATE gift_cards SET redeemed_by = ?, redeemed_at = ?, is_active = 0 WHERE id = ?",
            (user_id, int(time.time()), int(gc["id"])),
        )
        _, new_bal = await self.db.adjust_wallet(
            user_id=user_id,
            amount=amt,
            tx_type="gift_card",
            description=f"مصرف کارت هدیه {code}",
            reference_id=code,
            bot_id=bot_id,
        )
        return True, f"🎉 کارت هدیه <b>{amt:,} تومانی</b> با موفقیت فعال شد!\n💰 موجودی جدید: <b>{new_bal:,} تومان</b>"

    # ── Convert Loyalty Points to Wallet ──
    async def convert_loyalty_points(self, user_id: int, bot_id: int = 0) -> tuple[bool, str]:
        u = await self.db.fetchone("SELECT loyalty_points FROM users WHERE bot_id = ? AND user_id = ?", (bot_id, user_id))
        pts = int((u or {}).get("loyalty_points") or 0)
        if pts < 5:
            return False, f"حداقل ۵ امتیاز برای تبدیل به موجودی کیف پول نیاز است. (امتیاز فعلی شما: {pts})"
        pt_val = await self.db.get_int_setting("loyalty_point_value_toman", 200)
        toman = pts * pt_val
        await self.db.execute("UPDATE users SET loyalty_points = 0 WHERE bot_id = ? AND user_id = ?", (bot_id, user_id))
        _, bal = await self.db.adjust_wallet(
            user_id=user_id,
            amount=toman,
            tx_type="loyalty_convert",
            description=f"تبدیل {pts} امتیاز وفاداری",
            bot_id=bot_id,
        )
        return True, f"💎 تعداد <b>{pts} امتیاز</b> شما به مبلغ <b>{toman:,} تومان</b> تبدیل شد!\n💰 موجودی جدید: <b>{bal:,} تومان</b>"

    # ── Topic-Aware Report Channel Sender ──
    async def send_report(self, mother_bot: TelegramBotClient, topic_key: str, text: str) -> None:
        report_chat = (await self.db.get_setting("report_chat_id", "")).strip()
        if not report_chat:
            return
        thread_id = await self.db.get_int_setting(topic_key, 0)
        await mother_bot.send_message(
            chat_id=report_chat,
            text=text,
            message_thread_id=thread_id if thread_id > 0 else None,
        )

    # ── Rate-Safe Targeted Broadcast ──
    async def broadcast_message(
        self,
        bot: TelegramBotClient,
        text: str,
        target: str = "all",
        bot_id: int = 0,
    ) -> tuple[int, int]:
        if target == "buyers":
            rows = await self.db.fetchall("SELECT user_id FROM users WHERE bot_id = ? AND total_spent > 0 AND is_banned = 0", (bot_id,))
        elif target == "non_buyers":
            rows = await self.db.fetchall("SELECT user_id FROM users WHERE bot_id = ? AND total_spent = 0 AND is_banned = 0", (bot_id,))
        elif target == "resellers":
            rows = await self.db.fetchall("SELECT DISTINCT owner_user_id AS user_id FROM reseller_bots WHERE status = 'active'")
        else:
            rows = await self.db.fetchall("SELECT user_id FROM users WHERE bot_id = ? AND is_banned = 0", (bot_id,))

        ok_cnt = 0
        fail_cnt = 0
        for r in rows:
            res = await bot.send_message(chat_id=int(r["user_id"]), text=text)
            if res.get("ok"):
                ok_cnt += 1
            else:
                fail_cnt += 1
            await asyncio.sleep(0.05)  # 20 msgs/sec safe rate
        return ok_cnt, fail_cnt
