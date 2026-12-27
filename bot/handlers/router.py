"""Central Update Router & Security Middleware Pipeline (Rate-Limit, Ban, Maintenance, Force-Join, Inline)."""

from __future__ import annotations

import random
from typing import Any

from bot.database import Database
from bot.handlers.admin_handlers import AdminHandlers
from bot.handlers.reseller_handlers import ResellerHandlers
from bot.handlers.user_handlers import UserHandlers
from bot.keyboards import force_join_kb
from bot.states import StateStore
from bot.telegram_api import TelegramBotClient, glassy_btn, inline_kb
from bot.utils.jalali import format_toman
from bot.utils.security import SlidingRateLimiter


class BotRouter:
    def __init__(
        self,
        *,
        db: Database,
        states: StateStore,
        user_handlers: UserHandlers,
        reseller_handlers: ResellerHandlers,
        admin_handlers: AdminHandlers,
        owner_id: int,
    ) -> None:
        self.db = db
        self.states = states
        self.user_handlers = user_handlers
        self.reseller_handlers = reseller_handlers
        self.admin_handlers = admin_handlers
        self.owner_id = owner_id
        self.rate_limiter = SlidingRateLimiter(max_events=22, window_seconds=10.0, cooldown_seconds=12.0)

    async def dispatch(self, bot: TelegramBotClient, update: dict[str, Any]) -> None:
        # 1) Inline Query Support (Share Referral Banner / Quick Plan Search)
        if "inline_query" in update:
            await self._handle_inline_query(bot, update["inline_query"])
            return

        # Extract actor & chat
        if "callback_query" in update:
            cb = update["callback_query"]
            from_u = cb.get("from") or {}
            msg = cb.get("message") or {}
            chat = msg.get("chat") or {}
            if chat.get("type") not in ("private", None):
                return
            await self._process_interaction(
                bot=bot,
                from_u=from_u,
                chat_id=int(chat.get("id") or from_u.get("id")),
                is_callback=True,
                cb=cb,
                message=None,
            )
            return

        if "message" in update:
            msg = update["message"]
            chat = msg.get("chat") or {}
            if chat.get("type") != "private":
                return
            from_u = msg.get("from") or {}
            await self._process_interaction(
                bot=bot,
                from_u=from_u,
                chat_id=int(chat["id"]),
                is_callback=False,
                cb=None,
                message=msg,
            )

    async def _process_interaction(
        self,
        *,
        bot: TelegramBotClient,
        from_u: dict[str, Any],
        chat_id: int,
        is_callback: bool,
        cb: dict[str, Any] | None,
        message: dict[str, Any] | None,
    ) -> None:
        uid = int(from_u.get("id") or 0)
        if uid <= 0:
            return

        is_priv_admin = (bot.bot_id == 0) and (await self.admin_handlers.check_permission(uid))

        # Anti-flood rate limit (bypass for owner/admins)
        if not is_priv_admin:
            allowed, retry_s = self.rate_limiter.check(uid)
            if not allowed:
                if is_callback and cb:
                    await bot.answer_callback(cb["id"], f"⏳ لطفاً {retry_s} ثانیه صبر کنید.", show_alert=True)
                return

        # Parse /start deep-link payload (ref_12345 or camp_xyz)
        referred_by = 0
        campaign_tag = ""
        text = ((message or {}).get("text") or "").strip()
        if text.startswith("/start "):
            arg = text.split(maxsplit=1)[1].strip()
            if arg.startswith("ref_") and arg[4:].isdigit():
                referred_by = int(arg[4:])
            elif arg.startswith("camp_"):
                campaign_tag = arg[5:][:30]

        full_name = f"{from_u.get('first_name', '')} {from_u.get('last_name', '')}".strip()
        user_row, is_new = await self.db.upsert_user(
            user_id=uid,
            username=str(from_u.get("username") or ""),
            full_name=full_name,
            bot_id=bot.bot_id,
            referred_by=referred_by,
            campaign_tag=campaign_tag,
        )

        # Referral Signup Bonus on First Join
        if is_new and referred_by > 0 and referred_by != uid and await self.db.get_bool_setting("referral_enabled", True):
            signup_rw = await self.db.get_int_setting("referral_signup_reward", 2000)
            if signup_rw > 0:
                await self.db.adjust_wallet(
                    user_id=referred_by,
                    amount=signup_rw,
                    tx_type="referral_signup",
                    description=f"هدیه دعوت کاربر جدید ({uid})",
                    bot_id=bot.bot_id,
                )
                await self.db.execute(
                    "UPDATE users SET referral_earnings = referral_earnings + ? WHERE bot_id = ? AND user_id = ?",
                    (signup_rw, bot.bot_id, referred_by),
                )
                await bot.send_message(
                    referred_by,
                    f"🎉 یک کاربر جدید با لینک دعوت شما عضو شد و <b>{format_toman(signup_rw)}</b> به کیف پول شما اضافه گردید!",
                )

        # Ban Check
        if int(user_row.get("is_banned") or 0) and uid != self.owner_id:
            reason = user_row.get("ban_reason") or "نقض قوانین"
            if is_callback and cb:
                await bot.answer_callback(cb["id"], f"🚫 حساب شما مسدود است: {reason}", show_alert=True)
            else:
                await bot.send_message(chat_id, f"🚫 <b>دسترسی حساب شما مسدود شده است.</b>\n📝 علت: {reason}")
            return

        # Maintenance Mode Check
        if not is_priv_admin and await self.db.get_bool_setting("maintenance_mode", False):
            m_txt = "🛠 <b>ربات هم‌اکنون در حال بروزرسانی و ارتقاء فنی است.</b>\nلطفاً دقایقی دیگر مجدداً مراجعه فرمایید."
            if is_callback and cb:
                await bot.answer_callback(cb["id"], "🛠 ربات در حال بروزرسانی فنی است.", show_alert=True)
            else:
                await bot.send_message(chat_id, m_txt)
            return

        # Optional Captcha Gate for Unverified Users
        if (
            not is_priv_admin
            and await self.db.get_bool_setting("captcha_enabled", False)
            and not int(user_row.get("captcha_verified") or 0)
        ):
            if is_callback and cb and str(cb.get("data", "")).startswith("captcha:"):
                ans = str(cb["data"]).split(":")[1]
                st = self.states.get(bot.bot_id, uid)
                if st and st.name == "captcha_wait" and str(st.data.get("ans")) == ans:
                    await self.db.execute("UPDATE users SET captcha_verified = 1 WHERE bot_id = ? AND user_id = ?", (bot.bot_id, uid))
                    self.states.clear(bot.bot_id, uid)
                    await bot.answer_callback(cb["id"], "✅ هویت شما تأیید شد!")
                    await self.user_handlers.show_home(bot, chat_id, uid, (cb.get("message") or {}).get("message_id"))
                else:
                    await bot.answer_callback(cb["id"], "❌ گزینه اشتباه است! دوباره دقت کنید.", show_alert=True)
                return
            a, b = random.randint(2, 9), random.randint(2, 9)
            correct = a + b
            opts = list({correct, correct + 1, max(1, correct - 2), correct + 3})
            random.shuffle(opts)
            self.states.set(bot.bot_id, uid, "captcha_wait", {"ans": correct})
            row = [glassy_btn(str(o), f"captcha:{o}", style="primary") for o in opts]
            await bot.send_message(
                chat_id,
                f"🛡 <b>تأیید امنیتی ضدربات:</b>\nحاصل عبارت <b>{a} + {b}</b> کدام است؟",
                reply_markup=inline_kb([row]),
            )
            return

        # Multi-Channel Force-Join Check
        if not is_priv_admin:
            missing = await self._get_missing_force_channels(bot, uid)
            if missing:
                if is_callback and cb:
                    if cb.get("data") == "check_join":
                        await bot.answer_callback(cb["id"], "⚠️ هنوز در تمام کانال‌ها عضو نشده‌اید!", show_alert=True)
                    else:
                        await bot.answer_callback(cb["id"], "📢 ابتدا در کانال‌های زیر عضو شوید.", show_alert=True)
                        await bot.send_message(
                            chat_id,
                            "📢 <b>جهت استفاده از خدمات ربات، لطفاً ابتدا در کانال‌های زیر عضو شوید:</b>",
                            reply_markup=force_join_kb(missing),
                        )
                else:
                    await bot.send_message(
                        chat_id,
                        "📢 <b>جهت استفاده از خدمات ربات، لطفاً ابتدا در کانال‌های زیر عضو شوید:</b>",
                        reply_markup=force_join_kb(missing),
                    )
                return
            if is_callback and cb and cb.get("data") == "check_join":
                await bot.answer_callback(cb["id"], "✅ عضویت شما تأیید شد! خوش آمدید.")
                await self.user_handlers.show_home(bot, chat_id, uid, (cb.get("message") or {}).get("message_id"))
                return

        # ── Route Callback Queries ──
        if is_callback and cb:
            cb_id = str(cb["id"])
            data = str(cb.get("data") or "")
            msg_id = int((cb.get("message") or {}).get("message_id") or 0)

            if data in ("noop", "copied_fallback"):
                await bot.answer_callback(cb_id)
                return

            if await self.admin_handlers.handle_callback(bot, cb_id, chat_id, msg_id, user_row, data):
                return
            if await self.reseller_handlers.handle_callback(bot, cb_id, chat_id, msg_id, user_row, data):
                return
            if await self.user_handlers.handle_callback(bot, cb_id, chat_id, msg_id, user_row, data):
                return
            await bot.answer_callback(cb_id)
            return

        # ── Route Commands & Text/Media Messages ──
        if message:
            if text.startswith("/start"):
                await self.user_handlers.show_home(bot, chat_id, uid)
                return
            if text == "/admin" and bot.bot_id == 0:
                await self.admin_handlers.show_admin_home(bot, chat_id, uid)
                return
            if text == "/panel" and bot.bot_id > 0:
                await self.reseller_handlers.handle_callback(bot, "", chat_id, 0, user_row, "rpanel:home")
                return
            if text == "/services":
                await self.user_handlers.handle_callback(bot, "", chat_id, 0, user_row, "my:services")
                return
            if text == "/wallet":
                await self.user_handlers.handle_callback(bot, "", chat_id, 0, user_row, "wallet:menu")
                return
            if text == "/reseller" and bot.bot_id == 0:
                await self.reseller_handlers.handle_callback(bot, "", chat_id, 0, user_row, "reseller:hub")
                return
            if text == "/support":
                await self.user_handlers.handle_callback(bot, "", chat_id, 0, user_row, "ticket:menu")
                return

            # Active FSM State Handlers (Admin -> Reseller -> User)
            if await self.admin_handlers.handle_state_message(bot, chat_id, user_row, message):
                return
            if await self.reseller_handlers.handle_state_message(bot, chat_id, user_row, message):
                return
            if await self.user_handlers.handle_state_message(bot, chat_id, user_row, message):
                return

            # Fallback: show main menu cleanly
            await self.user_handlers.show_home(bot, chat_id, uid)

    async def _get_missing_force_channels(self, bot: TelegramBotClient, user_id: int) -> list[dict[str, Any]]:
        channels = await self.db.fetchall(
            "SELECT * FROM force_channels WHERE bot_id = ? AND is_active = 1",
            (bot.bot_id,),
        )
        missing = []
        for ch in channels:
            joined = await bot.check_chat_member(ch["chat_id"], user_id)
            if not joined:
                missing.append(ch)
        return missing

    async def _handle_inline_query(self, bot: TelegramBotClient, iq: dict[str, Any]) -> None:
        qid = iq["id"]
        from_id = int((iq.get("from") or {}).get("id") or 0)
        brand = await self.db.get_setting("brand_name", "فروشگاه اختصاصی VPN", bot_id=bot.bot_id)
        ref_url = f"https://t.me/{bot.username}?start=ref_{from_id}"
        results = [
            {
                "type": "article",
                "id": f"share_ref_{from_id}",
                "title": f"🚀 دعوت دوستان به {brand}",
                "description": "ارسال کارت دعوت اختصاصی با دکمه شیشه‌ای عضویت سریع",
                "input_message_content": {
                    "message_text": (
                        f"🚀 <b>{brand}</b>\n\n"
                        "✨ خرید آنی اشتراک پرسرعت VPN با آی‌پی ثابت، تحویل خودکار و پشتیبانی ۲۴ ساعته!\n"
                        "🎁 با کلیک روی دکمه زیر عضو شوید:"
                    ),
                    "parse_mode": "HTML",
                },
                "reply_markup": inline_kb([[glassy_btn("🚀 ورود به ربات و دریافت سرویس", url=ref_url, style="success")]]),
            }
        ]
        await bot.call("answerInlineQuery", {"inline_query_id": qid, "results": results, "cache_time": 10})
