"""Reseller Bot Creation (350,000 Toman) & Child Reseller Bot Admin Panel Handlers."""

from __future__ import annotations

import time
from typing import Any

from bot.database import Database
from bot.handlers.user_handlers import UserHandlers
from bot.keyboards import (
    admin_receipt_review_kb,
    cancel_kb,
    checkout_kb,
    child_reseller_admin_kb,
    reseller_hub_kb,
)
from bot.services.extras import ExtrasService
from bot.services.payments import PaymentService
from bot.services.reseller import ResellerService
from bot.states import StateStore
from bot.telegram_api import MultiBotOrchestrator, TelegramBotClient, glassy_btn, inline_kb
from bot.utils.jalali import format_jalali, format_toman, to_english_digits
from bot.utils.security import mask_secret


class ResellerHandlers:
    def __init__(
        self,
        *,
        db: Database,
        states: StateStore,
        payments: PaymentService,
        resellers: ResellerService,
        extras: ExtrasService,
        user_handlers: UserHandlers,
        orchestrator: MultiBotOrchestrator,
    ) -> None:
        self.db = db
        self.states = states
        self.payments = payments
        self.resellers = resellers
        self.extras = extras
        self.user_handlers = user_handlers
        self.orchestrator = orchestrator

    async def handle_callback(
        self,
        bot: TelegramBotClient,
        cb_id: str,
        chat_id: int,
        msg_id: int,
        user: dict[str, Any],
        data: str,
    ) -> bool:
        uid = int(user["user_id"])

        # ══════════════════════════════════════════════════════════════════
        # 1) MOTHER BOT: Reseller Hub & 350,000 Toman Reseller Bot Builder
        # ══════════════════════════════════════════════════════════════════
        if data == "reseller:hub" and bot.bot_id == 0:
            if not await self.db.get_bool_setting("reseller_enabled", True):
                await bot.answer_callback(cb_id, "بخش ساخت ربات نمایندگی موقتاً غیرفعال است.", show_alert=True)
                return True
            fee = await self.resellers.get_creation_fee()
            disc = await self.resellers.compute_reseller_discount_percent(uid)
            my_bots = await self.resellers.list_user_reseller_bots(uid)
            fresh_u = await self.db.fetchone("SELECT wallet_balance FROM users WHERE bot_id = 0 AND user_id = ?", (uid,))
            bal = int((fresh_u or user).get("wallet_balance") or 0)

            txt = (
                f"🤖 <b>سامانه ساخت ربات نمایندگی اختصاصی VPN</b>\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"✨ بدون نیاز به سرور، هاست، دامنه یا دانش فنی، ربات فروش VPN اختصاصی خودتان را در ۳۰ ثانیه راه‌اندازی کنید!\n\n"
                f"✅ <b>امکانات ربات نمایندگی شما:</b>\n"
                f"• اتصال مستقیم و خودکار به تمام سرورهای پرسرعت ما\n"
                f"• ثبت شماره کارت بانکی شخصی خودتان و تایید مستقیم فیش مشتریان\n"
                f"• تعیین درصد سود دلخواه روی تمام پلن‌ها\n"
                f"• برندینگ اختصاصی (نام فروشگاه، متن استارت، پشتیبانی، جوین اجباری)\n"
                f"• ساخت کد تخفیف و ارسال پیام همگانی به مشتریان خودتان\n\n"
                f"💎 <b>تخفیف همکاری فعلی شما روی پلن‌ها:</b> <b>{disc}%</b>\n"
                f"💰 <b>موجودی کیف پول همکاری شما:</b> <b>{format_toman(bal)}</b>\n"
                f"🏷 <b>هزینه ساخت و فعال‌سازی ربات نمایندگی:</b> <b>{format_toman(fee)}</b>"
            )
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, txt, reply_markup=reseller_hub_kb(my_bots, fee))
            return True

        if data == "reseller:create" and bot.bot_id == 0:
            # Check if user already has an unredeemed paid reseller invoice
            paid_unclaimed = await self.db.fetchone(
                """SELECT * FROM invoices
                   WHERE bot_id = 0 AND user_id = ? AND order_type = 'create_reseller_bot' AND status = 'approved'
                   AND NOT EXISTS (SELECT 1 FROM audit_logs WHERE action = 'reseller_claimed_' || invoices.id)
                   LIMIT 1""",
                (uid,),
            )
            if paid_unclaimed:
                self.states.set(0, uid, "reseller_enter_bot_token", {"paid_invoice_id": int(paid_unclaimed["id"])})
                await bot.answer_callback(cb_id)
                await bot.edit_or_send(
                    chat_id,
                    msg_id,
                    "✅ شما یک حواله پرداخت‌شده ساخت ربات نمایندگی دارید!\n\n"
                    "🤖 لطفاً <b>توکن ربات تلگرام</b> خود را از @BotFather کپی کرده و همین‌جا ارسال نمایید:",
                    reply_markup=cancel_kb("reseller:hub"),
                )
                return True

            fee = await self.resellers.get_creation_fee()
            fresh_u = await self.db.fetchone("SELECT wallet_balance FROM users WHERE bot_id = 0 AND user_id = ?", (uid,))
            w_bal = int((fresh_u or user).get("wallet_balance") or 0)
            card_ok, _ = await self.payments.is_card_gateway_open()

            inv = await self.payments.create_invoice(
                user_id=uid,
                order_type="create_reseller_bot",
                base_amount=fee,
                payable_amount=fee,
                bot_id=0,
            )
            txt = (
                f"🤖 <b>پیش‌فاکتور ساخت ربات نمایندگی اختصاصی</b>\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"🔢 شماره فاکتور: <code>{inv['invoice_code']}</code>\n"
                f"📦 سرویس: <b>راه‌اندازی و میزبانی ربات نمایندگی اختصاصی</b>\n"
                f"💵 هزینه فعال‌سازی: <b>{format_toman(int(inv['payable_amount']))}</b>\n"
                f"💰 موجودی کیف پول شما: {format_toman(w_bal)}\n\n"
                f"👇 پس از پرداخت، توکن @BotFather از شما دریافت شده و ربات شما بلافاصله روشن می‌شود:"
            )
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                txt,
                reply_markup=checkout_kb(int(inv["id"]), int(inv["payable_amount"]), w_bal, card_ok, has_coupon=False),
            )
            return True

        if data.startswith("reseller:manage:") and bot.bot_id == 0:
            rb_id = int(data.split(":")[2])
            rb = await self.db.fetchone("SELECT * FROM reseller_bots WHERE id = ? AND owner_user_id = ?", (rb_id, uid))
            if not rb:
                await bot.answer_callback(cb_id, "ربات نمایندگی یافت نشد.", show_alert=True)
                return True
            st_lbl = "🟢 فعال و در حال اجرا" if rb["status"] == "active" else f"🔴 {rb['status']}"
            toggle_lbl = "⏸ توقف موقت ربات" if rb["status"] == "active" else "▶️ روشن کردن مجدد ربات"
            kb = inline_kb(
                [
                    [glassy_btn(f"🔗 ورود به ربات @{rb['bot_username']}", url=f"https://t.me/{rb['bot_username']}", style="success")],
                    [
                        glassy_btn(toggle_lbl, f"reseller:toggle:{rb_id}", style="primary"),
                        glassy_btn("🔑 تغییر توکن ربات", f"reseller:chtoken:{rb_id}"),
                    ],
                    [glassy_btn("🔙 بازگشت به بخش نمایندگی", "reseller:hub", style="danger")],
                ]
            )
            txt = (
                f"🤖 <b>مدیریت ربات نمایندگی @{rb['bot_username']}</b>\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"📡 وضعیت: <b>{st_lbl}</b>\n"
                f"🏷 نام برند: {rb['brand_name']}\n"
                f"🔑 توکن: <code>{mask_secret(rb['bot_token'])}</code>\n"
                f"💎 تخفیف همکاری: <b>{rb['discount_percent']}%</b>\n"
                f"📈 درصد سود فروش شما: <b>{rb['markup_percent']}%</b>\n"
                f"🛒 تعداد فروش کل: <b>{rb['total_sales_count']} سفارش</b>\n"
                f"💵 گردش مالی: <b>{format_toman(int(rb['total_revenue']))}</b>\n"
                f"💰 سود خالص شما: <b>{format_toman(int(rb['total_profit']))}</b>\n"
                f"📅 انقضا: {format_jalali(rb['expires_at'])}"
            )
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, txt, reply_markup=kb)
            return True

        if data.startswith("reseller:toggle:") and bot.bot_id == 0:
            rb_id = int(data.split(":")[2])
            rb = await self.db.fetchone("SELECT * FROM reseller_bots WHERE id = ? AND owner_user_id = ?", (rb_id, uid))
            if not rb:
                return True
            if rb["status"] == "active":
                await self.db.execute("UPDATE reseller_bots SET status = 'suspended' WHERE id = ?", (rb_id,))
                await self.orchestrator.stop_bot(rb_id)
                await bot.answer_callback(cb_id, "⏸ ربات نمایندگی موقتاً متوقف شد.")
            else:
                await self.db.execute("UPDATE reseller_bots SET status = 'active' WHERE id = ?", (rb_id,))
                await self.orchestrator.start_bot(rb_id, rb["bot_token"], is_mother=False)
                await bot.answer_callback(cb_id, "▶️ ربات نمایندگی روشن شد!")
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, f"reseller:manage:{rb_id}")

        if data.startswith("reseller:chtoken:") and bot.bot_id == 0:
            rb_id = int(data.split(":")[2])
            self.states.set(0, uid, "reseller_replace_token", {"rbot_id": rb_id})
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "🔑 توکن جدید @BotFather را برای جایگزینی ارسال کنید (مشتریان و سرویس‌های قبلی حفظ می‌شوند):",
                reply_markup=cancel_kb(f"reseller:manage:{rb_id}"),
            )
            return True

        # ══════════════════════════════════════════════════════════════════
        # 2) CHILD RESELLER BOT: In-Bot Reseller Owner Admin Panel (rpanel:* / rpay:*)
        # ══════════════════════════════════════════════════════════════════
        if data.startswith(("rpanel:", "rpay:")) and bot.bot_id > 0:
            rbot = await self.resellers.get_reseller_by_bot_id(bot.bot_id)
            if not rbot or int(rbot["owner_user_id"]) != uid:
                await bot.answer_callback(cb_id, "⛔ شما مالک این ربات نمایندگی نیستید.", show_alert=True)
                return True

            if data == "rpanel:home":
                await bot.answer_callback(cb_id)
                mother_u = await self.db.fetchone(
                    "SELECT wallet_balance FROM users WHERE bot_id = 0 AND user_id = ?",
                    (uid,),
                )
                w_bal = int((mother_u or {}).get("wallet_balance") or 0)
                users_cnt = await self.db.fetchone("SELECT COUNT(*) AS c FROM users WHERE bot_id = ?", (bot.bot_id,))
                txt = (
                    f"👑 <b>پنل مدیریت ربات نمایندگی @{rbot['bot_username']}</b>\n"
                    f"━━━━━━━━━━━━━━━━━━\n"
                    f"👥 کاربران عضو ربات شما: <b>{(users_cnt or {}).get('c', 0)} نفر</b>\n"
                    f"💰 موجودی کیف پول همکاری در ربات مادر: <b>{format_toman(w_bal)}</b>\n"
                    f"💎 تخفیف همکاری شما: <b>{rbot['discount_percent']}%</b>\n"
                    f"📈 درصد سود شما روی پلن‌ها: <b>{rbot['markup_percent']}%</b>\n"
                    f"🛒 کل فروش: <b>{rbot['total_sales_count']} سرویس</b> | سود: <b>{format_toman(int(rbot['total_profit']))}</b>"
                )
                await bot.edit_or_send(chat_id, msg_id, txt, reply_markup=child_reseller_admin_kb(rbot))
                return True

            if data == "rpanel:stats":
                svcs = await self.db.fetchone("SELECT COUNT(*) AS c FROM services WHERE bot_id = ? AND status = 'active'", (bot.bot_id,))
                pend = await self.db.fetchone("SELECT COUNT(*) AS c FROM invoices WHERE bot_id = ? AND status = 'pending_review'", (bot.bot_id,))
                await bot.answer_callback(cb_id)
                await bot.edit_or_send(
                    chat_id,
                    msg_id,
                    f"📊 <b>گزارش عملکرد ربات @{rbot['bot_username']}</b>\n"
                    f"• سرویس‌های فعال: <b>{(svcs or {}).get('c', 0)}</b>\n"
                    f"• رسیدهای منتظر تایید شما: <b>{(pend or {}).get('c', 0)}</b>\n"
                    f"• کل فروش ریالی: <b>{format_toman(int(rbot['total_revenue']))}</b>\n"
                    f"• کل سود خالص شما: <b>{format_toman(int(rbot['total_profit']))}</b>",
                    reply_markup=cancel_kb("rpanel:home"),
                )
                return True

            if data == "rpanel:toggle_mode":
                new_m = "mother_card" if rbot["billing_mode"] == "own_card" else "own_card"
                await self.db.execute("UPDATE reseller_bots SET billing_mode = ? WHERE id = ?", (new_m, bot.bot_id))
                await bot.answer_callback(cb_id, "مدل تسویه مالی تغییر یافت ✅")
                return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "rpanel:home")

            if data == "rpanel:markup":
                self.states.set(bot.bot_id, uid, "rpanel_set_markup")
                await bot.answer_callback(cb_id)
                await bot.edit_or_send(
                    chat_id,
                    msg_id,
                    "📈 درصد سود دلخواه خود را روی قیمت همکاری وارد کنید (عددی بین 0 تا 300، مثلاً <code>30</code>):",
                    reply_markup=cancel_kb("rpanel:home"),
                )
                return True

            if data == "rpanel:cards":
                cards = await self.db.fetchall("SELECT * FROM bank_cards WHERE bot_id = ?", (bot.bot_id,))
                rows = [[glassy_btn("➕ افزودن شماره کارت جدید", "rpanel:card_add", style="success")]]
                for c in cards:
                    rows.append([glassy_btn(f"🗑 حذف {c['card_number']} ({c['holder_name']})", f"rpanel:card_del:{c['id']}", style="danger")])
                rows.append([glassy_btn("🔙 بازگشت", "rpanel:home", style="primary")])
                await bot.answer_callback(cb_id)
                await bot.edit_or_send(
                    chat_id,
                    msg_id,
                    f"💳 <b>شماره کارت‌های ربات نمایندگی شما ({len(cards)} کارت)</b>\n"
                    "در حالت «کارت شخصی نماینده»، مشتریان مستقیم به کارت شما واریز می‌کنند.",
                    reply_markup=inline_kb(rows),
                )
                return True

            if data == "rpanel:card_add":
                self.states.set(bot.bot_id, uid, "rpanel_add_card")
                await bot.answer_callback(cb_id)
                await bot.edit_or_send(
                    chat_id,
                    msg_id,
                    "💳 اطلاعات کارت بانکی خود را در ۳ خط ارسال کنید:\n"
                    "خط ۱: شماره کارت ۱۶ رقمی\nخط ۲: نام صاحب کارت\nخط ۳: نام بانک\n\n"
                    "مثال:\n<code>6037997123456789\nعلی رضایی\nبانک ملی</code>",
                    reply_markup=cancel_kb("rpanel:cards"),
                )
                return True

            if data.startswith("rpanel:card_del:"):
                cid = int(data.split(":")[2])
                await self.db.execute("DELETE FROM bank_cards WHERE id = ? AND bot_id = ?", (cid, bot.bot_id))
                await bot.answer_callback(cb_id, "کارت حذف شد.")
                return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "rpanel:cards")

            if data == "rpanel:receipts":
                pend = await self.db.fetchall(
                    "SELECT * FROM invoices WHERE bot_id = ? AND status = 'pending_review' ORDER BY id ASC LIMIT 5",
                    (bot.bot_id,),
                )
                await bot.answer_callback(cb_id)
                if not pend:
                    await bot.edit_or_send(chat_id, msg_id, "✅ هیچ فیش منتظر تأییدی وجود ندارد.", reply_markup=cancel_kb("rpanel:home"))
                    return True
                for inv in pend:
                    kb = admin_receipt_review_kb(int(inv["id"]), int(inv["user_id"]), is_reseller_review=True)
                    await bot.send_message(
                        chat_id,
                        f"🧾 فاکتور <code>{inv['invoice_code']}</code> | کاربر <code>{inv['user_id']}</code> | مبلغ: <b>{format_toman(int(inv['payable_amount']))}</b>",
                        reply_markup=kb,
                    )
                return True

            if data.startswith("rpay:approve:"):
                inv_id = int(data.split(":")[2])
                inv = await self.db.fetchone("SELECT * FROM invoices WHERE id = ? AND bot_id = ?", (inv_id, bot.bot_id))
                if not inv or inv["status"] == "approved":
                    await bot.answer_callback(cb_id, "این فاکتور قبلاً پردازش شده است.", show_alert=True)
                    return True
                ok_w, err_w = await self.user_handlers._settle_reseller_wholesale(bot.bot_id, inv)
                if not ok_w:
                    await bot.answer_callback(cb_id, err_w, show_alert=True)
                    return True
                ok, msg_a, app_inv = await self.payments.approve_invoice_atomic(inv_id, reviewer_id=uid)
                if not ok or not app_inv:
                    await bot.answer_callback(cb_id, msg_a, show_alert=True)
                    return True
                await bot.answer_callback(cb_id, "✅ فیش تأیید شد! سرویس برای مشتری ارسال گردید.")
                await self.user_handlers.complete_approved_invoice_delivery(bot, app_inv)
                await bot.send_message(chat_id, f"✅ فاکتور <code>{app_inv['invoice_code']}</code> تأیید و سرویس به کاربر تحویل داده شد.")
                return True

            if data.startswith("rpay:edit:"):
                inv_id = int(data.split(":")[2])
                self.states.set(bot.bot_id, uid, "rpay_edit_amount", {"invoice_id": inv_id})
                await bot.answer_callback(cb_id)
                await bot.send_message(chat_id, "✏️ مبلغ صحیح واریزشده به تومان را وارد کنید:", reply_markup=cancel_kb("rpanel:home"))
                return True

            if data.startswith("rpay:reject:"):
                inv_id = int(data.split(":")[2])
                ok, rej_inv, _ = await self.payments.reject_invoice(inv_id, reviewer_id=uid, reason="توسط مدیریت نمایندگی رد شد")
                await bot.answer_callback(cb_id, "❌ رسید رد شد.")
                if ok and rej_inv:
                    await bot.send_message(int(rej_inv["user_id"]), f"❌ رسید فاکتور <code>{rej_inv['invoice_code']}</code> تأیید نشد.")
                return True

            if data == "rpanel:branding":
                self.states.set(bot.bot_id, uid, "rpanel_set_brand")
                await bot.answer_callback(cb_id)
                await bot.edit_or_send(
                    chat_id,
                    msg_id,
                    "✏️ در خط اول <b>نام برند فروشگاه</b> و از خط دوم به بعد <b>متن خوش‌آمدگویی (/start)</b> را بفرستید:",
                    reply_markup=cancel_kb("rpanel:home"),
                )
                return True

            if data == "rpanel:support":
                self.states.set(bot.bot_id, uid, "rpanel_set_support")
                await bot.answer_callback(cb_id)
                await bot.edit_or_send(
                    chat_id,
                    msg_id,
                    "🎧 یوزرنیم تلگرام پشتیبانی ربات خود را وارد کنید (مثلاً <code>@my_support</code>):",
                    reply_markup=cancel_kb("rpanel:home"),
                )
                return True

            if data == "rpanel:forcejoin":
                self.states.set(bot.bot_id, uid, "rpanel_set_forcejoin")
                await bot.answer_callback(cb_id)
                await bot.edit_or_send(
                    chat_id,
                    msg_id,
                    "📢 یوزرنیم کانال عمومی جوین اجباری خود را بفرستید (مثلاً <code>@my_vpn_ch</code>) یا برای غیرفعال‌سازی عدد <code>0</code> بفرستید.\n"
                    "⚠️ ابتدا ربات خود را در کانال ادمین کنید!",
                    reply_markup=cancel_kb("rpanel:home"),
                )
                return True

            if data == "rpanel:coupons":
                self.states.set(bot.bot_id, uid, "rpanel_new_coupon")
                await bot.answer_callback(cb_id)
                await bot.edit_or_send(
                    chat_id,
                    msg_id,
                    "🎟 ساخت کد تخفیف برای مشتریان شما:\nفرمت ارسال: <code>CODE PERCENT MAX_USES</code>\nمثال: <code>OFF20 20 50</code>",
                    reply_markup=cancel_kb("rpanel:home"),
                )
                return True

            if data == "rpanel:broadcast":
                self.states.set(bot.bot_id, uid, "rpanel_broadcast_msg")
                await bot.answer_callback(cb_id)
                await bot.edit_or_send(
                    chat_id,
                    msg_id,
                    "📣 متن پیام همگانی که می‌خواهید برای تمام کاربران ربات خودتان ارسال شود را بفرستید:",
                    reply_markup=cancel_kb("rpanel:home"),
                )
                return True

            if data.startswith("rpanel:tkt_reply:"):
                tid = int(data.split(":")[2])
                self.states.set(bot.bot_id, uid, "rpanel_ticket_reply", {"ticket_id": tid})
                await bot.answer_callback(cb_id)
                await bot.send_message(chat_id, f"✍️ پاسخ خود را برای تیکت #{tid} بنویسید:", reply_markup=cancel_kb("rpanel:home"))
                return True

        return False

    async def handle_state_message(
        self,
        bot: TelegramBotClient,
        chat_id: int,
        user: dict[str, Any],
        message: dict[str, Any],
    ) -> bool:
        uid = int(user["user_id"])
        st = self.states.get(bot.bot_id, uid)
        if not st:
            return False

        raw_text = (message.get("text") or "").strip()
        text = to_english_digits(raw_text)

        # 1) Activate New Reseller Bot after 350,000 Toman Payment!
        if st.name == "reseller_enter_bot_token" and bot.bot_id == 0:
            paid_inv_id = int(st.data.get("paid_invoice_id") or 0)
            wait_msg = await bot.send_message(chat_id, "⏳ در حال بررسی توکن در سرورهای تلگرام و راه‌اندازی زنده ربات نمایندگی شما...")
            ok, msg, rbot = await self.resellers.register_and_launch_child_bot(owner_user_id=uid, raw_token=raw_text)
            if not ok:
                await bot.edit_or_send(chat_id, (wait_msg.get("result") or {}).get("message_id"), msg, reply_markup=cancel_kb("reseller:hub"))
                return True

            self.states.clear(0, uid)
            if paid_inv_id > 0:
                await self.db.log_audit(uid, f"reseller_claimed_{paid_inv_id}", f"bot_id={(rbot or {}).get('id')}")
            kb = inline_kb(
                [
                    [glassy_btn(f"🚀 ورود به ربات @{(rbot or {}).get('bot_username')}", url=f"https://t.me/{(rbot or {}).get('bot_username')}", style="success")],
                    [glassy_btn("🤖 بخش نمایندگی من", "reseller:hub", style="primary")],
                ]
            )
            await bot.edit_or_send(chat_id, (wait_msg.get("result") or {}).get("message_id"), msg, reply_markup=kb)
            await self.extras.send_report(
                bot,
                "topic_resellers_id",
                f"🤖 <b>ربات نمایندگی جدید ساخته شد!</b>\n👤 مالک: <code>{uid}</code>\n🔗 ربات: @{(rbot or {}).get('bot_username')}",
            )
            return True

        if st.name == "reseller_replace_token" and bot.bot_id == 0:
            rb_id = int(st.data["rbot_id"])
            probe = TelegramBotClient(token=raw_text.strip(), proxy=self.orchestrator.proxy)
            try:
                me = await probe.get_me()
            except Exception as exc:
                await probe.close()
                await bot.send_message(chat_id, f"❌ توکن نامعتبر است: {exc}")
                return True
            finally:
                await probe.close()

            await self.db.execute(
                "UPDATE reseller_bots SET bot_token = ?, bot_username = ?, bot_name = ? WHERE id = ? AND owner_user_id = ?",
                (raw_text.strip(), me.get("username", ""), me.get("first_name", ""), rb_id, uid),
            )
            await self.orchestrator.start_bot(rb_id, raw_text.strip(), is_mother=False)
            self.states.clear(0, uid)
            await bot.send_message(chat_id, f"✅ توکن با موفقیت به @{me.get('username')} تغییر یافت و ربات روشن شد!", reply_markup=cancel_kb("reseller:hub"))
            return True

        # 2) Child Reseller Bot Settings States
        if bot.bot_id > 0:
            if st.name == "rpanel_set_markup":
                if not text.isdigit() or not (0 <= int(text) <= 300):
                    await bot.send_message(chat_id, "⚠️ عددی بین 0 تا 300 وارد کنید:")
                    return True
                await self.db.execute("UPDATE reseller_bots SET markup_percent = ? WHERE id = ?", (int(text), bot.bot_id))
                self.states.clear(bot.bot_id, uid)
                await bot.send_message(chat_id, f"✅ درصد سود شما روی <b>{int(text)}%</b> تنظیم شد!", reply_markup=cancel_kb("rpanel:home"))
                return True

            if st.name == "rpanel_add_card":
                lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
                if len(lines) < 2:
                    await bot.send_message(chat_id, "⚠️ لطفاً حداقل شماره کارت (خط ۱) و نام صاحب حساب (خط ۲) را وارد کنید:")
                    return True
                cnum = lines[0].replace("-", "").replace(" ", "")
                holder = lines[1]
                bank = lines[2] if len(lines) >= 3 else "بانک"
                await self.db.execute(
                    "INSERT INTO bank_cards(bot_id, card_number, holder_name, bank_name, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)",
                    (bot.bot_id, cnum, holder, bank, int(time.time())),
                )
                self.states.clear(bot.bot_id, uid)
                await bot.send_message(chat_id, "✅ شماره کارت شما با موفقیت ثبت شد!", reply_markup=cancel_kb("rpanel:cards"))
                return True

            if st.name == "rpay_edit_amount":
                clean = text.replace(",", "")
                if not clean.isdigit():
                    await bot.send_message(chat_id, "⚠️ مبلغ عددی معتبر وارد کنید:")
                    return True
                inv_id = int(st.data["invoice_id"])
                inv = await self.db.fetchone("SELECT * FROM invoices WHERE id = ? AND bot_id = ?", (inv_id, bot.bot_id))
                self.states.clear(bot.bot_id, uid)
                if inv:
                    ok_w, err_w = await self.user_handlers._settle_reseller_wholesale(bot.bot_id, inv)
                    if not ok_w:
                        await bot.send_message(chat_id, err_w)
                        return True
                    ok, _, app_inv = await self.payments.approve_invoice_atomic(inv_id, reviewer_id=uid, override_amount=int(clean))
                    if ok and app_inv:
                        await self.user_handlers.complete_approved_invoice_delivery(bot, app_inv)
                        await bot.send_message(chat_id, "✅ مبلغ ویرایش و سرویس تحویل داده شد.")
                return True

            if st.name == "rpanel_set_brand":
                lines = raw_text.splitlines()
                bname = lines[0].strip()[:40]
                wtxt = "\n".join(lines[1:]).strip() if len(lines) > 1 else ""
                await self.db.execute(
                    "UPDATE reseller_bots SET brand_name = ?, welcome_text = ? WHERE id = ?",
                    (bname, wtxt, bot.bot_id),
                )
                self.states.clear(bot.bot_id, uid)
                await bot.send_message(chat_id, "✅ برندینگ ربات شما بروزرسانی شد!", reply_markup=cancel_kb("rpanel:home"))
                return True

            if st.name == "rpanel_set_support":
                await self.db.execute("UPDATE reseller_bots SET support_username = ? WHERE id = ?", (raw_text.strip(), bot.bot_id))
                self.states.clear(bot.bot_id, uid)
                await bot.send_message(chat_id, "✅ آیدی پشتیبانی ذخیره شد!", reply_markup=cancel_kb("rpanel:home"))
                return True

            if st.name == "rpanel_set_forcejoin":
                await self.db.execute("DELETE FROM force_channels WHERE bot_id = ?", (bot.bot_id,))
                if raw_text.strip() != "0":
                    ch = raw_text.strip()
                    if not ch.startswith("@"):
                        ch = "@" + ch
                    await self.db.execute(
                        "INSERT INTO force_channels(bot_id, chat_id, title, invite_link, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)",
                        (bot.bot_id, ch, f"کانال {ch}", f"https://t.me/{ch.lstrip('@')}", int(time.time())),
                    )
                self.states.clear(bot.bot_id, uid)
                await bot.send_message(chat_id, "✅ تنظیمات جوین اجباری ذخیره شد!", reply_markup=cancel_kb("rpanel:home"))
                return True

            if st.name == "rpanel_new_coupon":
                parts = text.split()
                if len(parts) < 2 or not parts[1].isdigit():
                    await bot.send_message(chat_id, "⚠️ فرمت صحیح: <code>OFF20 20 50</code>")
                    return True
                code = parts[0].upper()
                pct = min(90, max(1, int(parts[1])))
                m_uses = int(parts[2]) if len(parts) >= 3 and parts[2].isdigit() else 50
                await self.db.execute(
                    """INSERT OR REPLACE INTO coupons(bot_id, code, discount_type, discount_value, max_uses, per_user_limit, is_active, created_at)
                       VALUES (?, ?, 'percent', ?, ?, 1, 1, ?)""",
                    (bot.bot_id, code, pct, m_uses, int(time.time())),
                )
                self.states.clear(bot.bot_id, uid)
                await bot.send_message(chat_id, f"✅ کد تخفیف <code>{code}</code> ({pct}%) ساخته شد!", reply_markup=cancel_kb("rpanel:home"))
                return True

            if st.name == "rpanel_broadcast_msg":
                self.states.clear(bot.bot_id, uid)
                await bot.send_message(chat_id, "⏳ در حال ارسال پیام همگانی به مشتریان شما...")
                ok_c, fail_c = await self.extras.broadcast_message(bot, raw_text, target="all", bot_id=bot.bot_id)
                await bot.send_message(chat_id, f"✅ ارسال همگانی پایان یافت!\n🟢 موفق: {ok_c} | 🔴 ناموفق: {fail_c}", reply_markup=cancel_kb("rpanel:home"))
                return True

            if st.name == "rpanel_ticket_reply":
                tid = int(st.data["ticket_id"])
                tkt = await self.db.fetchone("SELECT * FROM tickets WHERE id = ? AND bot_id = ?", (tid, bot.bot_id))
                self.states.clear(bot.bot_id, uid)
                if tkt:
                    now = int(time.time())
                    await self.db.execute(
                        "INSERT INTO ticket_messages(ticket_id, sender_id, is_admin, message_text, created_at) VALUES (?, ?, 1, ?, ?)",
                        (tid, uid, raw_text, now),
                    )
                    await self.db.execute("UPDATE tickets SET status = 'answered', updated_at = ? WHERE id = ?", (now, tid))
                    await bot.send_message(int(tkt["user_id"]), f"👨‍💻 <b>پاسخ پشتیبانی به تیکت #{tid}:</b>\n\n{raw_text}")
                    await bot.send_message(chat_id, "✅ پاسخ برای مشتری ارسال شد.", reply_markup=cancel_kb("rpanel:home"))
                return True

        return False
