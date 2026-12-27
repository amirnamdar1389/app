"""Customer-Facing Storefront, Service Management, Wallet, Loyalty, Support & Lookup Handlers."""

from __future__ import annotations

import json
import time
from typing import Any

from bot.database import Database
from bot.keyboards import (
    admin_receipt_review_kb,
    cancel_kb,
    card_payment_instruction_kb,
    categories_kb,
    checkout_kb,
    contact_request_kb,
    main_menu_kb,
    plans_kb,
    products_kb,
    remove_reply_kb,
    service_detail_kb,
)
from bot.panels.manager import PANEL_TYPE_LABELS, PanelManager, build_panel_driver
from bot.services.catalog import CatalogService
from bot.services.extras import ExtrasService
from bot.services.orders import OrderService
from bot.services.payments import PaymentService
from bot.services.reseller import ResellerService
from bot.states import StateStore
from bot.telegram_api import TelegramBotClient, glassy_btn, inline_kb
from bot.utils.jalali import format_bytes, format_jalali, format_remaining_days, format_toman, to_english_digits
from bot.utils.qr import generate_qr_png
from bot.utils.security import sha256_bytes, sha256_text


class UserHandlers:
    def __init__(
        self,
        *,
        db: Database,
        states: StateStore,
        panel_mgr: PanelManager,
        catalog: CatalogService,
        payments: PaymentService,
        orders: OrderService,
        resellers: ResellerService,
        extras: ExtrasService,
        owner_id: int,
        orchestrator_bots: dict[int, TelegramBotClient],
    ) -> None:
        self.db = db
        self.states = states
        self.panel_mgr = panel_mgr
        self.catalog = catalog
        self.payments = payments
        self.orders = orders
        self.resellers = resellers
        self.extras = extras
        self.owner_id = owner_id
        self.bots = orchestrator_bots

    async def is_admin(self, user_id: int) -> bool:
        if user_id == self.owner_id:
            return True
        row = await self.db.fetchone("SELECT user_id FROM admins WHERE user_id = ?", (user_id,))
        return row is not None

    async def show_home(
        self,
        bot: TelegramBotClient,
        chat_id: int,
        user_id: int,
        message_id: int | None = None,
    ) -> None:
        self.states.clear(bot.bot_id, user_id)
        is_mother = bot.bot_id == 0
        rbot = await self.resellers.get_reseller_by_bot_id(bot.bot_id) if not is_mother else None

        brand = (
            (rbot["brand_name"] if rbot and rbot.get("brand_name") else None)
            or await self.db.get_setting("brand_name", "فروشگاه اختصاصی VPN", bot_id=bot.bot_id)
        )
        welcome_tpl = (
            (rbot["welcome_text"] if rbot and rbot.get("welcome_text") else None)
            or await self.db.get_setting("welcome_text", "", bot_id=bot.bot_id)
        )
        text = welcome_tpl.replace("{brand}", brand)

        flash_pct = await self.db.get_int_setting("flash_sale_percent", 0)
        if is_mother and flash_pct > 0:
            ftitle = await self.db.get_setting("flash_sale_title", "فروش ویژه")
            text += f"\n\n🔥 <b>{ftitle}: {flash_pct}% تخفیف خودکار روی تمام پلن‌ها فعال است!</b>"

        kb = main_menu_kb(
            is_owner_or_admin=(await self.is_admin(user_id)) if is_mother else False,
            is_mother_bot=is_mother,
            is_reseller_owner=(rbot is not None and int(rbot["owner_user_id"]) == user_id),
            reseller_fee=await self.resellers.get_creation_fee(),
            trial_enabled=await self.db.get_bool_setting("trial_enabled", True),
            reseller_enabled=await self.db.get_bool_setting("reseller_enabled", True),
            wheel_enabled=await self.db.get_bool_setting("wheel_enabled", True),
            custom_plan_enabled=await self.db.get_bool_setting("custom_plan_enabled", True),
            banner_title=await self.db.get_setting("announcement_banner", "") if is_mother else "",
            banner_url=await self.db.get_setting("announcement_url", "") if is_mother else "",
        )
        await bot.edit_or_send(chat_id, message_id, text, reply_markup=kb)

    # ── Callback Router for User Actions ──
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

        if data == "home":
            await bot.answer_callback(cb_id)
            await self.show_home(bot, chat_id, uid, msg_id)
            return True

        # ── Storefront: Categories -> Products -> Plans ──
        if data == "shop:cats":
            if not await self.db.get_bool_setting("sales_enabled", True):
                await bot.answer_callback(cb_id, "⚠️ بخش فروش موقتاً در حال بروزرسانی است.", show_alert=True)
                return True
            if await self.db.get_bool_setting("phone_verify_required", False) and not user.get("phone"):
                await bot.answer_callback(cb_id)
                self.states.set(bot.bot_id, uid, "await_phone_contact")
                await bot.send_message(
                    chat_id,
                    "📱 <b>احراز هویت شماره موبایل</b>\nلطفاً جهت خرید، با دکمه زیر شماره تماس تلگرام خود را تأیید نمایید:",
                    reply_markup=contact_request_kb(),
                )
                return True
            if await self.db.get_bool_setting("terms_required", False) and not int(user.get("terms_accepted") or 0):
                rules = await self.db.get_setting("rules_text", "")
                kb = inline_kb(
                    [
                        [glassy_btn("✅ قوانین را مطالعه کردم و می‌پذیرم", "shop:accept_terms", style="success")],
                        [glassy_btn("🔙 بازگشت", "home", style="danger")],
                    ]
                )
                await bot.answer_callback(cb_id)
                await bot.edit_or_send(chat_id, msg_id, rules, reply_markup=kb)
                return True

            is_vip = user.get("vip_tier") in ("gold", "diamond")
            cats = await self.catalog.list_categories(active_only=True, include_vip=is_vip)
            await bot.answer_callback(cb_id)
            if not cats:
                await bot.edit_or_send(
                    chat_id,
                    msg_id,
                    "🗂 هنوز هیچ دسته‌بندی فعالی در فروشگاه ثبت نشده است.",
                    reply_markup=cancel_kb("home"),
                )
                return True
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "🛒 <b>انتخاب دسته‌بندی سرویس</b>\nلطفاً دسته‌بندی موردنظر خود را از منوی شیشه‌ای زیر انتخاب کنید:",
                reply_markup=categories_kb(cats),
            )
            return True

        if data == "shop:accept_terms":
            await self.db.execute("UPDATE users SET terms_accepted = 1 WHERE bot_id = ? AND user_id = ?", (bot.bot_id, uid))
            user["terms_accepted"] = 1
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "shop:cats")

        if data.startswith("shop:cat:"):
            cat_id = int(data.split(":")[2])
            cat = await self.catalog.get_category(cat_id)
            prods = await self.catalog.list_products(category_id=cat_id, active_only=True)
            await bot.answer_callback(cb_id)
            if not prods:
                await bot.edit_or_send(
                    chat_id,
                    msg_id,
                    "📦 در این دسته‌بندی هنوز محصولی ثبت نشده است.",
                    reply_markup=inline_kb([[glassy_btn("🔙 بازگشت", "shop:cats", style="primary")]]),
                )
                return True
            desc = f"\n📝 {cat['description']}\n" if cat and cat.get("description") else "\n"
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"🗂 <b>{(cat or {}).get('title', 'محصولات')}</b>{desc}\n👇 سرور / محصول موردنظر خود را انتخاب کنید:",
                reply_markup=products_kb(prods, cat_id),
            )
            return True

        if data.startswith("shop:prod:"):
            prod_id = int(data.split(":")[2])
            prod = await self.catalog.get_product(prod_id)
            if not prod:
                await bot.answer_callback(cb_id, "محصول یافت نشد.", show_alert=True)
                return True
            plans = await self.catalog.list_plans(product_id=prod_id, active_only=True)
            rbot = await self.resellers.get_reseller_by_bot_id(bot.bot_id) if bot.bot_id > 0 else None
            prices: dict[int, int] = {}
            for p in plans:
                _, final_p, _ = await self.catalog.compute_user_price(p, user, bot_id=bot.bot_id, reseller_row=rbot)
                prices[int(p["id"])] = final_p
            await bot.answer_callback(cb_id)
            if not plans:
                await bot.edit_or_send(
                    chat_id,
                    msg_id,
                    "💎 برای این محصول هنوز پلن فعالی تعریف نشده است.",
                    reply_markup=inline_kb([[glassy_btn("🔙 بازگشت", f"shop:cat:{prod['category_id']}", style="primary")]]),
                )
                return True
            desc = f"\n{prod['description']}\n" if prod.get("description") else ""
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"🖥 <b>محصول: {prod['name']}</b>{desc}\n"
                f"🔐 پروتکل: <code>{prod['protocol'].upper()}</code> | 👥 کاربر همزمان: <b>{prod['ip_limit']}</b>\n\n"
                f"👇 پلن و تعرفه موردنظر خود را انتخاب کنید:",
                reply_markup=plans_kb(plans, int(prod["category_id"]), prices),
            )
            return True

        if data.startswith("shop:plan:"):
            plan_id = int(data.split(":")[2])
            plan = await self.catalog.get_plan(plan_id)
            if not plan or not int(plan["is_active"]):
                await bot.answer_callback(cb_id, "این پلن در دسترس نیست.", show_alert=True)
                return True
            prod = await self.catalog.get_product(int(plan["product_id"]))
            if not prod:
                await bot.answer_callback(cb_id, "محصول مرتبط یافت نشد.", show_alert=True)
                return True

            # Per-user purchase cap check
            if int(plan["per_user_limit"] or 0) > 0:
                cnt = await self.db.fetchone(
                    "SELECT COUNT(*) AS c FROM services WHERE user_id = ? AND plan_id = ?",
                    (uid, plan_id),
                )
                if int((cnt or {}).get("c", 0)) >= int(plan["per_user_limit"]):
                    await bot.answer_callback(cb_id, "⚠️ شما به سقف مجاز خرید این پلن رسیده‌اید.", show_alert=True)
                    return True

            rbot = await self.resellers.get_reseller_by_bot_id(bot.bot_id) if bot.bot_id > 0 else None
            orig_p, final_p, disc_notes = await self.catalog.compute_user_price(
                plan, user, bot_id=bot.bot_id, reseller_row=rbot
            )
            inv = await self.payments.create_invoice(
                user_id=uid,
                order_type="buy_plan",
                base_amount=orig_p,
                payable_amount=final_p,
                bot_id=bot.bot_id,
                plan_id=plan_id,
                product_id=int(prod["id"]),
                discount_amount=max(0, orig_p - final_p),
            )
            await bot.answer_callback(cb_id)
            await self._render_invoice_checkout(bot, chat_id, msg_id, user, inv, prod["name"], plan["name"], disc_notes)
            return True

        # ── Custom Plan Builder (پلن دلخواه‌ساز) ──
        if data == "shop:custom":
            prods = await self.catalog.list_products(active_only=True)
            if not prods:
                await bot.answer_callback(cb_id, "ابتدا باید حداقل یک محصول توسط مدیریت تعریف شود.", show_alert=True)
                return True
            await bot.answer_callback(cb_id)
            rows = [[glassy_btn(f"🖥 {p['name']}", f"shop:custom_prod:{p['id']}", style="primary")] for p in prods[:15]]
            rows.append([glassy_btn("🔙 بازگشت", "home", style="danger")])
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "⚡ <b>ساخت پلن دلخواه (انتخاب حجم و زمان سفارشی)</b>\nابتدا سرور موردنظر خود را انتخاب کنید:",
                reply_markup=inline_kb(rows),
            )
            return True

        if data.startswith("shop:custom_prod:"):
            prod_id = int(data.split(":")[2])
            self.states.set(bot.bot_id, uid, "custom_plan_gb", {"product_id": prod_id})
            gb_p = await self.db.get_int_setting("custom_price_per_gb", 2500)
            day_p = await self.db.get_int_setting("custom_price_per_day", 1000)
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"⚡ <b>پلن دلخواه‌ساز</b>\n"
                f"💰 تعرفه هر گیگابایت: <b>{format_toman(gb_p)}</b> | هر روز: <b>{format_toman(day_p)}</b>\n\n"
                f"📊 لطفاً مقدار حجم دلخواه خود را به <b>گیگابایت</b> (مثلاً <code>50</code>) ارسال کنید:",
                reply_markup=cancel_kb("home"),
            )
            return True

        # ── Free Trial Account ──
        if data == "shop:trial":
            if await self.db.get_bool_setting("phone_verify_required", False) and not user.get("phone"):
                await bot.answer_callback(cb_id)
                self.states.set(bot.bot_id, uid, "await_phone_contact")
                await bot.send_message(
                    chat_id,
                    "📱 برای دریافت اکانت تست رایگان، ابتدا شماره موبایل خود را با دکمه زیر تأیید کنید:",
                    reply_markup=contact_request_kb(),
                )
                return True
            await bot.answer_callback(cb_id, "⏳ در حال ساخت اکانت تست رایگان...")
            ok, msg, svc = await self.orders.create_trial_service(uid, bot_id=bot.bot_id)
            if not ok:
                await bot.edit_or_send(chat_id, msg_id, msg, reply_markup=cancel_kb("home"))
                return True
            kb = service_detail_kb(svc or {}, allow_renew=False, allow_extra_gb=False, allow_loc=False, allow_refund=False, allow_transfer=False)
            await bot.edit_or_send(chat_id, msg_id, msg, reply_markup=kb)
            mother = self.bots.get(0)
            if mother:
                await self.extras.send_report(
                    mother,
                    "topic_trials_id",
                    f"🎁 <b>دریافت تست رایگان</b>\n👤 کاربر: <code>{uid}</code>\n🔑 سرویس: <code>{(svc or {}).get('client_username')}</code>",
                )
            return True

        # ── Invoice Checkout Actions (Wallet, Hybrid, Card-to-Card, Coupon, Cancel) ──
        if data.startswith("pay:"):
            parts = data.split(":")
            action = parts[1]
            inv_id = int(parts[2])
            inv = await self.db.fetchone("SELECT * FROM invoices WHERE id = ? AND user_id = ?", (inv_id, uid))
            if not inv:
                await bot.answer_callback(cb_id, "فاکتور یافت نشد.", show_alert=True)
                return True

            if action == "cancel":
                if inv["status"] == "pending_payment":
                    await self.db.execute("UPDATE invoices SET status = 'expired' WHERE id = ?", (inv_id,))
                self.states.clear(bot.bot_id, uid)
                await bot.answer_callback(cb_id, "سفارش لغو شد.")
                await self.show_home(bot, chat_id, uid, msg_id)
                return True

            if inv["status"] != "pending_payment":
                await bot.answer_callback(cb_id, "این فاکتور قبلاً پردازش یا منقضی شده است.", show_alert=True)
                return True

            if action == "coupon":
                self.states.set(bot.bot_id, uid, "enter_coupon_code", {"invoice_id": inv_id, "msg_id": msg_id})
                await bot.answer_callback(cb_id)
                await bot.edit_or_send(
                    chat_id,
                    msg_id,
                    f"🎟 لطفاً <b>کد تخفیف</b> خود را برای فاکتور <code>{inv['invoice_code']}</code> ارسال نمایید:",
                    reply_markup=cancel_kb("home"),
                )
                return True

            if action in ("wallet", "free"):
                payable = int(inv["payable_amount"])
                # If bought on a Reseller Child Bot with own_card/mother_card, check reseller settlement
                if bot.bot_id > 0:
                    ok_r, err_r = await self._settle_reseller_wholesale(bot.bot_id, inv)
                    if not ok_r:
                        await bot.answer_callback(cb_id, err_r, show_alert=True)
                        return True

                if payable > 0:
                    debited, _ = await self.db.adjust_wallet(
                        user_id=uid,
                        amount=-payable,
                        tx_type="purchase",
                        description=f"پرداخت فاکتور {inv['invoice_code']}",
                        reference_id=inv["invoice_code"],
                        bot_id=bot.bot_id,
                    )
                    if not debited:
                        await bot.answer_callback(cb_id, "موجودی کیف پول شما کافی نیست.", show_alert=True)
                        return True

                ok_app, msg_app, app_inv = await self.payments.approve_invoice_atomic(inv_id, reviewer_id=uid)
                if not ok_app or not app_inv:
                    await bot.answer_callback(cb_id, msg_app, show_alert=True)
                    return True

                await bot.answer_callback(cb_id, "⏳ در حال ساخت و تحویل سرویس...")
                await self._complete_approved_invoice_delivery(bot, app_inv, chat_id=chat_id, msg_id=msg_id)
                return True

            if action in ("card", "hybrid"):
                open_ok, open_err = await self.payments.is_card_gateway_open()
                if not open_ok:
                    await bot.answer_callback(cb_id, open_err, show_alert=True)
                    return True

                rbot = await self.resellers.get_reseller_by_bot_id(bot.bot_id) if bot.bot_id > 0 else None
                card_bot_id = bot.bot_id if (rbot and rbot["billing_mode"] == "own_card") else 0

                wallet_reserve = 0
                card_amount = int(inv["payable_amount"])
                if action == "hybrid":
                    fresh_u = await self.db.fetchone("SELECT wallet_balance FROM users WHERE bot_id = ? AND user_id = ?", (bot.bot_id, uid))
                    w_bal = int((fresh_u or {}).get("wallet_balance") or 0)
                    if 0 < w_bal < card_amount:
                        wallet_reserve = w_bal
                        card_amount = card_amount - w_bal

                card = await self.payments.select_bank_card(card_amount, bot_id=card_bot_id)
                if not card and card_bot_id != 0:
                    card = await self.payments.select_bank_card(card_amount, bot_id=0)
                    card_bot_id = 0
                if not card:
                    await bot.answer_callback(
                        cb_id,
                        "⚠️ هنوز شماره کارتی توسط مدیریت در سیستم ثبت نشده است.",
                        show_alert=True,
                    )
                    return True

                self.states.set(
                    bot.bot_id,
                    uid,
                    "await_card_receipt",
                    {
                        "invoice_id": inv_id,
                        "card_id": int(card["id"]),
                        "card_bot_id": card_bot_id,
                        "wallet_reserve": wallet_reserve,
                        "card_amount": card_amount,
                    },
                )
                help_txt = await self.db.get_setting("card_receipt_help", "", bot_id=bot.bot_id)
                formatted_card = " - ".join([card["card_number"][i : i + 4] for i in range(0, len(card["card_number"]), 4)])
                txt = (
                    f"💳 <b>پرداخت کارت به کارت | فاکتور <code>{inv['invoice_code']}</code></b>\n"
                    f"━━━━━━━━━━━━━━━━━━\n"
                    f"{help_txt}\n\n"
                    f"🏦 <b>نام بانک:</b> {card['bank_name']}\n"
                    f"💳 <b>شماره کارت:</b> <code>{card['card_number']}</code>\n"
                    f"🔢 <b>نمای خوانا:</b> <code>{formatted_card}</code>\n"
                    f"👤 <b>به نام:</b> <b>{card['holder_name']}</b>\n"
                    + (f"💰 <b>کسر از کیف پول:</b> {format_toman(wallet_reserve)}\n" if wallet_reserve > 0 else "")
                    + f"💵 <b>مبلغ دقیق قابل واریز:</b> <b>{format_toman(card_amount)}</b>\n\n"
                    f"📸 <b>هم‌اکنون عکس رسید واریزی یا متن فیش خود را در همین چت ارسال کنید:</b>"
                )
                await bot.answer_callback(cb_id)
                await bot.edit_or_send(
                    chat_id,
                    msg_id,
                    txt,
                    reply_markup=card_payment_instruction_kb(inv_id, card["card_number"], card_amount),
                )
                return True

            if action == "send_receipt":
                await bot.answer_callback(cb_id, "📸 لطفاً عکس رسید یا متن فیش واریزی خود را همین الان ارسال کنید.", show_alert=True)
                return True

        # ── My Services Management ──
        if data == "my:services":
            svcs = await self.db.fetchall(
                "SELECT * FROM services WHERE bot_id = ? AND user_id = ? ORDER BY id DESC LIMIT 25",
                (bot.bot_id, uid),
            )
            await bot.answer_callback(cb_id)
            if not svcs:
                await bot.edit_or_send(
                    chat_id,
                    msg_id,
                    "📦 شما هنوز هیچ سرویس فعالی ندارید.\nاز بخش «🛒 خرید اشتراک» اولین سرویس خود را تهیه نمایید!",
                    reply_markup=inline_kb(
                        [
                            [glassy_btn("🛒 خرید اشتراک VPN", "shop:cats", style="primary")],
                            [glassy_btn("🏠 منوی اصلی", "home", style="danger")],
                        ]
                    ),
                )
                return True

            rows = []
            for s in svcs:
                icon = "🟢" if s["status"] == "active" else "🔴"
                st_color = "success" if s["status"] == "active" else "danger"
                title = s.get("alias_name") or s["client_username"]
                rows.append([glassy_btn(f"{icon} {title} ({s['client_username']})", f"svc:view:{s['id']}", style=st_color)])
            rows.append([glassy_btn("🏠 بازگشت به منوی اصلی", "home", style="primary")])
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"📦 <b>لیست سرویس‌های شما ({len(svcs)} سرویس)</b>\nبرای مشاهده جزئیات، لینک اشتراک، QR Code و تمدید روی سرویس کلیک کنید:",
                reply_markup=inline_kb(rows),
            )
            return True

        if data.startswith("svc:"):
            return await self._handle_service_callback(bot, cb_id, chat_id, msg_id, user, data)

        # ── Wallet & Gift Cards ──
        if data.startswith("wallet:"):
            return await self._handle_wallet_callback(bot, cb_id, chat_id, msg_id, user, data)

        # ── User Profile, Loyalty, Spin Wheel, Referral, Tutorials, FAQ, Tickets, Tools ──
        if data.startswith(("user:", "loyalty:", "help:", "ticket:", "tools:")):
            return await self._handle_misc_callback(bot, cb_id, chat_id, msg_id, user, data)

        return False

    # ── Detailed Service Actions ──
    async def _handle_service_callback(
        self,
        bot: TelegramBotClient,
        cb_id: str,
        chat_id: int,
        msg_id: int,
        user: dict[str, Any],
        data: str,
    ) -> bool:
        uid = int(user["user_id"])
        parts = data.split(":")
        act = parts[1]
        sid = int(parts[2])

        svc = await self.db.fetchone("SELECT * FROM services WHERE id = ? AND user_id = ?", (sid, uid))
        if not svc:
            await bot.answer_callback(cb_id, "سرویس یافت نشد.", show_alert=True)
            return True

        if act in ("view", "sync"):
            if act == "sync":
                await bot.answer_callback(cb_id, "🔄 در حال استعلام زنده از پنل...")
                svc = await self.orders.sync_service_stats(sid) or svc
            else:
                await bot.answer_callback(cb_id)
            panel = await self.panel_mgr.get_panel(int(svc["panel_id"]))
            prod = await self.catalog.get_product(int(svc["product_id"])) if int(svc["product_id"]) > 0 else None
            txt = self.orders.format_service_card(svc, (panel or {}).get("name", ""))
            kb = service_detail_kb(
                svc,
                allow_renew=bool(int((prod or {}).get("allow_renew", 1))),
                allow_extra_gb=bool(int((prod or {}).get("allow_extra_gb", 1))),
                allow_loc=await self.db.get_bool_setting("service_location_change_enabled", True),
                allow_refund=await self.db.get_bool_setting("service_refund_enabled", True),
                allow_transfer=await self.db.get_bool_setting("service_transfer_enabled", True),
            )
            await bot.edit_or_send(chat_id, msg_id, txt, reply_markup=kb)
            return True

        if act == "qr":
            target_link = svc.get("subscription_url") or ""
            if not target_link:
                cfgs = json.loads(svc.get("configs_json") or "[]")
                target_link = cfgs[0] if cfgs else ""
            if not target_link:
                await bot.answer_callback(cb_id, "لینکی برای تولید QR Code ثبت نشده است.", show_alert=True)
                return True
            await bot.answer_callback(cb_id, "🔳 در حال تولید تصویر QR Code...")
            png = generate_qr_png(target_link, brand=svc["client_username"])
            await bot.send_photo_bytes(
                chat_id,
                png,
                caption=f"🔳 <b>QR Code سرویس <code>{svc['client_username']}</code></b>\n<code>{target_link}</code>",
            )
            return True

        if act == "links":
            cfgs = json.loads(svc.get("configs_json") or "[]")
            await bot.answer_callback(cb_id)
            if not cfgs and not svc.get("subscription_url"):
                await bot.send_message(chat_id, "⚠️ هنوز کانفیگ مستقیمی برای این سرویس ثبت نشده است.")
                return True
            lines = [f"🔗 <b>لیست لینک‌های اتصال سرویس <code>{svc['client_username']}</code>:</b>\n"]
            if svc.get("subscription_url"):
                lines.append(f"🌐 <b>لینک هوشمند سابسکریپشن:</b>\n<code>{svc['subscription_url']}</code>\n")
            for idx, c in enumerate(cfgs[:8], 1):
                lines.append(f"🔹 <b>کانفیگ {idx}:</b>\n<code>{c}</code>\n")
            await bot.send_message(chat_id, "\n".join(lines))
            return True

        if act == "renew":
            plan_id = int(svc.get("plan_id") or 0)
            plan = await self.catalog.get_plan(plan_id) if plan_id > 0 else None
            if not plan:
                # Let user pick any plan from the product
                plans = await self.catalog.list_plans(product_id=int(svc["product_id"]) or None, active_only=True)
                if not plans:
                    await bot.answer_callback(cb_id, "پلن فعالی برای تمدید یافت نشد.", show_alert=True)
                    return True
                plan = plans[0]
            rbot = await self.resellers.get_reseller_by_bot_id(bot.bot_id) if bot.bot_id > 0 else None
            orig_p, final_p, notes = await self.catalog.compute_user_price(plan, user, bot_id=bot.bot_id, reseller_row=rbot)
            inv = await self.payments.create_invoice(
                user_id=uid,
                order_type="renew_service",
                base_amount=orig_p,
                payable_amount=final_p,
                bot_id=bot.bot_id,
                plan_id=int(plan["id"]),
                product_id=int(svc["product_id"]),
                service_id=sid,
                discount_amount=max(0, orig_p - final_p),
                meta={"add_gb": float(plan["traffic_gb"]), "add_days": int(plan["duration_days"])},
            )
            await bot.answer_callback(cb_id)
            await self._render_invoice_checkout(
                bot, chat_id, msg_id, user, inv, f"تمدید {svc['client_username']}", plan["name"], notes
            )
            return True

        if act == "extragb":
            self.states.set(bot.bot_id, uid, "svc_buy_extragb", {"service_id": sid})
            gb_p = await self.db.get_int_setting("custom_price_per_gb", 2500)
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"➕ <b>خرید حجم اضافه برای <code>{svc['client_username']}</code></b>\n"
                f"💰 قیمت هر گیگابایت: <b>{format_toman(gb_p)}</b>\n\n"
                f"📊 چند گیگابایت حجم اضافه نیاز دارید؟ (عدد بفرستید، مثلاً <code>20</code>):",
                reply_markup=cancel_kb(f"svc:view:{sid}"),
            )
            return True

        if act == "extraday":
            self.states.set(bot.bot_id, uid, "svc_buy_extraday", {"service_id": sid})
            day_p = await self.db.get_int_setting("custom_price_per_day", 1000)
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"⏳ <b>خرید زمان اضافه برای <code>{svc['client_username']}</code></b>\n"
                f"💰 قیمت هر روز: <b>{format_toman(day_p)}</b>\n\n"
                f"📅 چند روز به اعتبار سرویس اضافه شود؟ (مثلاً <code>15</code>):",
                reply_markup=cancel_kb(f"svc:view:{sid}"),
            )
            return True

        if act == "revoke":
            await bot.answer_callback(cb_id, "🔐 در حال تغییر لینک سرویس روی پنل...")
            ok, msg = await self.orders.revoke_service_link(sid, uid)
            await bot.send_message(chat_id, msg)
            return await self._handle_service_callback(bot, cb_id, chat_id, msg_id, user, f"svc:view:{sid}")

        if act == "clearip":
            panel_row = await self.panel_mgr.get_panel(int(svc["panel_id"]))
            if panel_row:
                drv = build_panel_driver(panel_row)
                await drv.clear_ips(svc["client_username"])
            await bot.answer_callback(cb_id, "✅ لیست آی‌پی‌های قفل‌شده سرویس پاکسازی شد!", show_alert=True)
            return True

        if act == "alias":
            self.states.set(bot.bot_id, uid, "svc_set_alias", {"service_id": sid})
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"🏷 نام دلخواه جدید را برای سرویس <code>{svc['client_username']}</code> ارسال کنید (مثلاً: گوشی آیفون):",
                reply_markup=cancel_kb(f"svc:view:{sid}"),
            )
            return True

        if act == "autorenew":
            new_val = 0 if int(svc.get("auto_renew") or 0) else 1
            await self.db.execute("UPDATE services SET auto_renew = ? WHERE id = ?", (new_val, sid))
            await bot.answer_callback(
                cb_id,
                "🟢 تمدید خودکار از کیف پول فعال شد." if new_val else "⚪ تمدید خودکار غیرفعال شد.",
            )
            return await self._handle_service_callback(bot, cb_id, chat_id, msg_id, user, f"svc:view:{sid}")

        if act == "changeloc":
            panels = await self.panel_mgr.list_panels(active_only=True)
            others = [p for p in panels if int(p["id"]) != int(svc["panel_id"])]
            if not others:
                await bot.answer_callback(cb_id, "سرور دیگری برای جابه‌جایی فعال نیست.", show_alert=True)
                return True
            rows = [
                [glassy_btn(f"🌍 انتقال به {p['name']}", f"svc:doloc:{sid}:{p['id']}", style="primary")]
                for p in others
            ]
            rows.append([glassy_btn("🔙 انصراف", f"svc:view:{sid}", style="danger")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "🌍 <b>تغییر سرور / لوکیشن سرویس</b>\nسرور مقصد را انتخاب کنید تا حجم و زمان باقی‌مانده شما منتقل شود:",
                reply_markup=inline_kb(rows),
            )
            return True

        if act == "doloc":
            target_pid = int(parts[3])
            await bot.answer_callback(cb_id, "⏳ در حال انتقال سرویس به سرور جدید...")
            ok, msg = await self.orders.migrate_service_location(sid, uid, target_pid)
            await bot.send_message(chat_id, msg)
            return await self._handle_service_callback(bot, cb_id, chat_id, msg_id, user, f"svc:view:{sid}")

        if act == "transfer":
            self.states.set(bot.bot_id, uid, "svc_transfer_uid", {"service_id": sid})
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"📤 <b>انتقال مالکیت سرویس <code>{svc['client_username']}</code></b>\n"
                "آیدی عددی تلگرام کاربر مقصد را ارسال کنید:",
                reply_markup=cancel_kb(f"svc:view:{sid}"),
            )
            return True

        if act == "refund":
            kb = inline_kb(
                [
                    [glassy_btn("✅ بله، سرویس حذف و وجه به کیف پول برگردد", f"svc:dorefund:{sid}", style="danger")],
                    [glassy_btn("🔙 انصراف", f"svc:view:{sid}", style="primary")],
                ]
            )
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"⚠️ <b>آیا از لغو سرویس <code>{svc['client_username']}</code> مطمئن هستید؟</b>\n"
                "سرویس از پنل حذف شده و معادل حجم/زمان باقی‌مانده (با کسر ۱۰٪ کارمزد لغو) به کیف پول شما واریز می‌گردد.",
                reply_markup=kb,
            )
            return True

        if act == "dorefund":
            await bot.answer_callback(cb_id, "⏳ در حال لغو سرویس و محاسبه عودت وجه...")
            ok, msg = await self.orders.refund_service(sid, uid)
            await bot.edit_or_send(chat_id, msg_id, msg, reply_markup=cancel_kb("my:services"))
            return True

        return True

    # ── Wallet & Gift Card Callbacks ──
    async def _handle_wallet_callback(
        self,
        bot: TelegramBotClient,
        cb_id: str,
        chat_id: int,
        msg_id: int,
        user: dict[str, Any],
        data: str,
    ) -> bool:
        uid = int(user["user_id"])
        fresh_u = await self.db.fetchone("SELECT * FROM users WHERE bot_id = ? AND user_id = ?", (bot.bot_id, uid)) or user
        bal = int(fresh_u.get("wallet_balance") or 0)

        if data == "wallet:menu":
            await bot.answer_callback(cb_id)
            kb = inline_kb(
                [
                    [glassy_btn("➕ افزایش موجودی (کارت به کارت)", "wallet:topup", style="success")],
                    [
                        glassy_btn("🎁 ثبت کارت هدیه", "wallet:redeem_gift", style="primary"),
                        glassy_btn("🎀 ساخت کارت هدیه", "wallet:make_gift", style="primary"),
                    ],
                    [
                        glassy_btn("💸 انتقال موجودی به دوست", "wallet:transfer"),
                        glassy_btn("📜 گردش حساب من", "wallet:history"),
                    ],
                    [glassy_btn("🏠 بازگشت به منوی اصلی", "home", style="danger")],
                ]
            )
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"💳 <b>کیف پول اختصاصی شما</b>\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"💰 <b>موجودی فعلی:</b> <b>{format_toman(bal)}</b>\n"
                f"📈 <b>مجموع کل شارژها:</b> {format_toman(int(fresh_u.get('total_deposited') or 0))}\n"
                f"🛒 <b>مجموع خریدها:</b> {format_toman(int(fresh_u.get('total_spent') or 0))}\n\n"
                f"👇 یکی از عملیات زیر را انتخاب نمایید:",
                reply_markup=kb,
            )
            return True

        if data == "wallet:topup":
            presets = [50_000, 100_000, 200_000, 350_000, 500_000, 1_000_000]
            rows = []
            for i in range(0, len(presets), 2):
                rows.append(
                    [
                        glassy_btn(f"💵 {presets[i]:,} تومان", f"wallet:topup_amt:{presets[i]}", style="primary"),
                        glassy_btn(f"💵 {presets[i + 1]:,} تومان", f"wallet:topup_amt:{presets[i + 1]}", style="primary"),
                    ]
                )
            rows.append([glassy_btn("✍️ وارد کردن مبلغ دلخواه", "wallet:topup_custom", style="success")])
            rows.append([glassy_btn("🔙 بازگشت", "wallet:menu", style="danger")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "💳 <b>افزایش موجودی کیف پول</b>\nمبلغ موردنظر برای شارژ را انتخاب کنید یا مبلغ دلخواه وارد نمایید:",
                reply_markup=inline_kb(rows),
            )
            return True

        if data.startswith("wallet:topup_amt:"):
            amt = int(data.split(":")[2])
            inv = await self.payments.create_invoice(
                user_id=uid,
                order_type="wallet_topup",
                base_amount=amt,
                payable_amount=amt,
                bot_id=bot.bot_id,
            )
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, fresh_u, f"pay:card:{inv['id']}")

        if data == "wallet:topup_custom":
            self.states.set(bot.bot_id, uid, "wallet_custom_amount")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "✍️ مبلغ موردنظر برای شارژ کیف پول را به <b>تومان</b> ارسال کنید (حداقل ۱۰,۰۰۰ تومان):",
                reply_markup=cancel_kb("wallet:menu"),
            )
            return True

        if data == "wallet:redeem_gift":
            self.states.set(bot.bot_id, uid, "redeem_gift_code")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "🎁 کد کارت هدیه (مثلاً <code>GIFT-XXXX-XXXX</code>) را ارسال نمایید:",
                reply_markup=cancel_kb("wallet:menu"),
            )
            return True

        if data == "wallet:make_gift":
            self.states.set(bot.bot_id, uid, "make_gift_from_wallet")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"🎀 <b>ساخت کارت هدیه از موجودی کیف پول</b>\nموجودی شما: <b>{format_toman(bal)}</b>\n"
                "مبلغ کارت هدیه را به تومان وارد کنید:",
                reply_markup=cancel_kb("wallet:menu"),
            )
            return True

        if data == "wallet:transfer":
            if not await self.db.get_bool_setting("wallet_transfer_enabled", True):
                await bot.answer_callback(cb_id, "انتقال موجودی غیرفعال است.", show_alert=True)
                return True
            self.states.set(bot.bot_id, uid, "wallet_transfer_step1")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "💸 <b>انتقال موجودی به کاربر دیگر</b>\nآیدی عددی تلگرام گیرنده را وارد کنید:",
                reply_markup=cancel_kb("wallet:menu"),
            )
            return True

        if data == "wallet:history":
            txs = await self.db.fetchall(
                "SELECT * FROM wallet_transactions WHERE bot_id = ? AND user_id = ? ORDER BY id DESC LIMIT 12",
                (bot.bot_id, uid),
            )
            await bot.answer_callback(cb_id)
            if not txs:
                txt = "📜 هنوز تراکنشی در کیف پول شما ثبت نشده است."
            else:
                lines = ["📜 <b>۱۲ گردش آخر کیف پول شما:</b>\n"]
                for t in txs:
                    sign = "🟢 +" if int(t["amount"]) >= 0 else "🔴 "
                    lines.append(
                        f"{sign}{int(t['amount']):,} تومان | {t['description']} ({format_jalali(t['created_at'], with_time=False)})"
                    )
                txt = "\n".join(lines)
            await bot.edit_or_send(chat_id, msg_id, txt, reply_markup=cancel_kb("wallet:menu"))
            return True

        return True

    # ── Profile, Loyalty, Referral, Tutorials, FAQ, Tickets & Lookup ──
    async def _handle_misc_callback(
        self,
        bot: TelegramBotClient,
        cb_id: str,
        chat_id: int,
        msg_id: int,
        user: dict[str, Any],
        data: str,
    ) -> bool:
        uid = int(user["user_id"])
        u = await self.db.fetchone("SELECT * FROM users WHERE bot_id = ? AND user_id = ?", (bot.bot_id, uid)) or user

        if data == "user:profile":
            svc_cnt = await self.db.fetchone(
                "SELECT COUNT(*) AS c FROM services WHERE bot_id = ? AND user_id = ?",
                (bot.bot_id, uid),
            )
            noti_lbl = "🔔 هشدار انقضا: روشن" if int(u.get("notify_enabled", 1)) else "🔕 هشدار انقضا: خاموش"
            kb = inline_kb(
                [
                    [
                        glassy_btn("💎 تبدیل امتیاز به شارژ", "user:convert_pts", style="success"),
                        glassy_btn(noti_lbl, "user:toggle_notify", style="primary"),
                    ],
                    [
                        glassy_btn("🧾 فاکتورهای من", "user:invoices"),
                        glassy_btn("📱 ثبت/تایید شماره موبایل", "user:verify_phone"),
                    ],
                    [glassy_btn("🏠 بازگشت به منوی اصلی", "home", style="danger")],
                ]
            )
            txt = (
                f"👤 <b>پروفایل کاربری شما</b>\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"🆔 <b>آیدی عددی:</b> <code>{uid}</code>\n"
                f"👤 <b>نام:</b> {u.get('full_name') or '—'}\n"
                f"📱 <b>شماره تماس:</b> <code>{u.get('phone') or 'ثبت نشده'}</code>\n"
                f"🏆 <b>سطح وفاداری:</b> <b>{str(u.get('vip_tier', 'bronze')).upper()}</b>\n"
                f"⭐ <b>امتیاز وفاداری:</b> <b>{u.get('loyalty_points', 0)} امتیاز</b>\n"
                f"💰 <b>موجودی کیف پول:</b> <b>{format_toman(int(u.get('wallet_balance') or 0))}</b>\n"
                f"📦 <b>تعداد کل سرویس‌ها:</b> {(svc_cnt or {}).get('c', 0)}\n"
                f"📅 <b>تاریخ عضویت:</b> {format_jalali(u.get('created_at'), with_time=False)}"
            )
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, txt, reply_markup=kb)
            return True

        if data == "user:convert_pts":
            ok, msg = await self.extras.convert_loyalty_points(uid, bot_id=bot.bot_id)
            await bot.answer_callback(cb_id, msg[:180], show_alert=True)
            return await self._handle_misc_callback(bot, cb_id, chat_id, msg_id, u, "user:profile")

        if data == "user:toggle_notify":
            nv = 0 if int(u.get("notify_enabled", 1)) else 1
            await self.db.execute("UPDATE users SET notify_enabled = ? WHERE bot_id = ? AND user_id = ?", (nv, bot.bot_id, uid))
            await bot.answer_callback(cb_id, "تنظیمات اطلاع‌رسانی ذخیره شد ✅")
            return await self._handle_misc_callback(bot, cb_id, chat_id, msg_id, u, "user:profile")

        if data == "user:verify_phone":
            self.states.set(bot.bot_id, uid, "await_phone_contact")
            await bot.answer_callback(cb_id)
            await bot.send_message(
                chat_id,
                "📱 لطفاً روی دکمه زیر بزنید تا شماره تلگرام شما ثبت شود:",
                reply_markup=contact_request_kb(),
            )
            return True

        if data == "user:invoices":
            invs = await self.db.fetchall(
                "SELECT * FROM invoices WHERE bot_id = ? AND user_id = ? ORDER BY id DESC LIMIT 10",
                (bot.bot_id, uid),
            )
            await bot.answer_callback(cb_id)
            if not invs:
                txt = "🧾 هنوز هیچ فاکتوری برای شما صادر نشده است."
            else:
                lines = ["🧾 <b>۱۰ فاکتور اخیر شما:</b>\n"]
                for i in invs:
                    lines.append(
                        f"• <code>{i['invoice_code']}</code> | {format_toman(int(i['payable_amount']))} | <b>{i['status']}</b>"
                    )
                txt = "\n".join(lines)
            await bot.edit_or_send(chat_id, msg_id, txt, reply_markup=cancel_kb("user:profile"))
            return True

        # ── Loyalty Hub (Wheel + Daily Check-in) ──
        if data == "loyalty:hub":
            kb = inline_kb(
                [
                    [glassy_btn("🎡 چرخاندن گردونه شانس روزانه!", "loyalty:spin", style="success")],
                    [glassy_btn("🎁 دریافت پاداش حضور روزانه", "loyalty:daily", style="primary")],
                    [glassy_btn("🏆 برترین دعوت‌کنندگان ماه", "loyalty:leaders")],
                    [glassy_btn("🏠 منوی اصلی", "home", style="danger")],
                ]
            )
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"🎡 <b>باشگاه مشتریان و جوایز روزانه</b>\n"
                f"🔥 رکورد حضور متوالی شما: <b>{u.get('daily_streak', 0)} روز</b>\n\n"
                f"هر روز می‌توانید گردونه شانس را بچرخانید و پاداش روزانه دریافت کنید!",
                reply_markup=kb,
            )
            return True

        if data == "loyalty:spin":
            ok, msg = await self.extras.spin_wheel(uid, bot_id=bot.bot_id)
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, msg, reply_markup=cancel_kb("loyalty:hub"))
            return True

        if data == "loyalty:daily":
            ok, msg = await self.extras.claim_daily_bonus(uid, bot_id=bot.bot_id)
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, msg, reply_markup=cancel_kb("loyalty:hub"))
            return True

        if data == "loyalty:leaders":
            top = await self.db.fetchall(
                """SELECT referred_by, COUNT(*) AS cnt
                   FROM users WHERE bot_id = ? AND referred_by > 0
                   GROUP BY referred_by ORDER BY cnt DESC LIMIT 10""",
                (bot.bot_id,),
            )
            lines = ["🏆 <b>۱۰ دعوت‌کننده برتر ربات:</b>\n"]
            if not top:
                lines.append("هنوز رقابتی ثبت نشده است! اولین نفر باشید 🚀")
            else:
                for idx, r in enumerate(top, 1):
                    lines.append(f"{idx}. کاربر <code>{r['referred_by']}</code> — <b>{r['cnt']} زیرمجموعه</b>")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "\n".join(lines), reply_markup=cancel_kb("loyalty:hub"))
            return True

        if data == "loyalty:ref":
            ref_cnt = await self.db.fetchone(
                "SELECT COUNT(*) AS c FROM users WHERE bot_id = ? AND referred_by = ?",
                (bot.bot_id, uid),
            )
            signup_rw = await self.db.get_int_setting("referral_signup_reward", 2000)
            comm_pct = await self.db.get_int_setting("referral_purchase_percent", 10)
            ref_link = f"https://t.me/{bot.username}?start=ref_{uid}"
            kb = inline_kb(
                [
                    [glassy_btn("📋 کپی لینک دعوت اختصاصی من", copy_text=ref_link, style="success")],
                    [glassy_btn("📤 اشتراک‌گذاری مستقیم با دوستان", switch_inline_query=f"ref_{uid}", style="primary")],
                    [glassy_btn("🏠 بازگشت به منوی اصلی", "home", style="danger")],
                ]
            )
            txt = (
                f"👥 <b>کسب درآمد مادام‌العمر از زیرمجموعه‌گیری</b>\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"🎁 هدیه عضویت هر دوست: <b>{format_toman(signup_rw)}</b>\n"
                f"💰 پورسانت مادام‌العمر از هر خرید زیرمجموعه: <b>{comm_pct}%</b>\n\n"
                f"👤 تعداد زیرمجموعه‌های شما: <b>{(ref_cnt or {}).get('c', 0)} نفر</b>\n"
                f"💵 کل درآمد کسب‌شده شما: <b>{format_toman(int(u.get('referral_earnings') or 0))}</b>\n\n"
                f"🔗 <b>لینک اختصاصی شما:</b>\n<code>{ref_link}</code>"
            )
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, txt, reply_markup=kb)
            return True

        # ── Tutorials & FAQ ──
        if data == "help:tutorials":
            tuts = await self.db.fetchall("SELECT * FROM tutorials WHERE is_active = 1 ORDER BY sort_order ASC, id ASC")
            rows = [[glassy_btn(t["title"], f"help:tut:{t['id']}", style="primary")] for t in tuts]
            rows.append([glassy_btn("🏠 منوی اصلی", "home", style="danger")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "📚 <b>مرکز آموزش اتصال و دانلود نرم‌افزارها</b>\nسیستم‌عامل دستگاه خود را انتخاب کنید:",
                reply_markup=inline_kb(rows),
            )
            return True

        if data.startswith("help:tut:"):
            tid = int(data.split(":")[2])
            t = await self.db.fetchone("SELECT * FROM tutorials WHERE id = ?", (tid,))
            if not t:
                await bot.answer_callback(cb_id)
                return True
            kb = inline_kb(
                [
                    [glassy_btn(f"📥 دانلود مستقیم {t['app_name']}", url=t["download_url"], style="success")],
                    [glassy_btn("🔙 بازگشت به لیست آموزش‌ها", "help:tutorials", style="primary")],
                ]
            )
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"<b>{t['title']}</b>\n━━━━━━━━━━━━━━━━━━\n{t['guide_text']}",
                reply_markup=kb,
            )
            return True

        if data == "help:faq":
            faqs = await self.db.fetchall("SELECT * FROM faqs WHERE is_active = 1 ORDER BY sort_order ASC, id ASC")
            lines = ["❓ <b>سوالات متداول کاربران</b>\n━━━━━━━━━━━━━━━━━━"]
            for f in faqs:
                lines.append(f"\n<b>{f['question']}</b>\n{f['answer']}")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "\n".join(lines), reply_markup=cancel_kb("home"))
            return True

        # ── Server Status & Live Service Lookup ──
        if data == "tools:server_status":
            panels = await self.panel_mgr.list_panels(active_only=True)
            lines = ["📡 <b>وضعیت لحظه‌ای سرورها و پنل‌ها:</b>\n━━━━━━━━━━━━━━━━━━"]
            if not panels:
                lines.append("در حال حاضر سروری ثبت نشده است.")
            else:
                for p in panels:
                    ok_ic = "🟢 آنلاین" if int(p.get("last_health_ok", 1)) else "🔴 اختلال موقت"
                    ping = f" ({p['last_ping_ms']}ms)" if int(p.get("last_ping_ms") or 0) > 0 else ""
                    lines.append(f"• <b>{p['name']}</b>: {ok_ic}{ping}")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "\n".join(lines), reply_markup=cancel_kb("home"))
            return True

        if data == "tools:lookup":
            self.states.set(bot.bot_id, uid, "service_lookup_query")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "🔍 <b>استعلام زنده وضعیت سرویس</b>\n"
                "نام کاربری کانفیگ (مثلاً <code>vpn_ab1234</code>) یا لینک سابسکریپشن خود را ارسال نمایید:",
                reply_markup=cancel_kb("home"),
            )
            return True

        # ── Support Tickets ──
        if data == "ticket:menu":
            rbot = await self.resellers.get_reseller_by_bot_id(bot.bot_id) if bot.bot_id > 0 else None
            sup_user = (
                (rbot.get("support_username") if rbot else "")
                or await self.db.get_setting("support_username", "", bot_id=bot.bot_id)
            ).lstrip("@")
            my_tkts = await self.db.fetchall(
                "SELECT * FROM tickets WHERE bot_id = ? AND user_id = ? ORDER BY id DESC LIMIT 6",
                (bot.bot_id, uid),
            )
            rows = [
                [
                    glassy_btn("🛠 تیکت فنی", "ticket:new:فنی", style="primary"),
                    glassy_btn("💳 تیکت مالی", "ticket:new:مالی", style="success"),
                ],
                [glassy_btn("🤝 تیکت نمایندگی و فروش", "ticket:new:نمایندگی", style="primary")],
            ]
            if sup_user:
                rows.append([glassy_btn(f"💬 ارتباط مستقیم با @{sup_user}", url=f"https://t.me/{sup_user}", style="success")])
            for t in my_tkts:
                ic = "🟢" if t["status"] == "answered" else ("🟡" if t["status"] == "open" else "⚫")
                rows.append([glassy_btn(f"{ic} #{t['id']} - {t['subject'][:24]}", f"ticket:view:{t['id']}")])
            rows.append([glassy_btn("🏠 بازگشت به منوی اصلی", "home", style="danger")])
            sup_txt = await self.db.get_setting("support_text", "")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, sup_txt, reply_markup=inline_kb(rows))
            return True

        if data.startswith("ticket:new:"):
            dept = data.split(":")[2]
            self.states.set(bot.bot_id, uid, "ticket_new_msg", {"dept": dept})
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"🎧 <b>ثبت تیکت در دپارتمان {dept}</b>\nلطفاً پیام، سوال یا تصویر مشکل خود را ارسال کنید:",
                reply_markup=cancel_kb("ticket:menu"),
            )
            return True

        if data.startswith("ticket:view:"):
            tid = int(data.split(":")[2])
            t = await self.db.fetchone("SELECT * FROM tickets WHERE id = ? AND user_id = ?", (tid, uid))
            if not t:
                await bot.answer_callback(cb_id, "تیکت یافت نشد.", show_alert=True)
                return True
            msgs = await self.db.fetchall("SELECT * FROM ticket_messages WHERE ticket_id = ? ORDER BY id ASC LIMIT 12", (tid,))
            lines = [f"🎫 <b>تیکت #{tid} ({t['department']}) | وضعیت: {t['status']}</b>\n━━━━━━━━━━━━━━━━━━"]
            for m in msgs:
                who = "👨‍💻 پشتیبانی" if int(m["is_admin"]) else "👤 شما"
                lines.append(f"<b>{who}:</b> {m['message_text']}")
            rows = []
            if t["status"] != "closed":
                rows.append([glassy_btn("✍️ ارسال پاسخ جدید", f"ticket:reply:{tid}", style="primary")])
                rows.append([glassy_btn("🔒 بستن تیکت", f"ticket:close:{tid}", style="danger")])
            rows.append([glassy_btn("🔙 بازگشت", "ticket:menu")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "\n\n".join(lines), reply_markup=inline_kb(rows))
            return True

        if data.startswith("ticket:reply:"):
            tid = int(data.split(":")[2])
            self.states.set(bot.bot_id, uid, "ticket_user_reply", {"ticket_id": tid})
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, f"✍️ پاسخ خود را برای تیکت #{tid} ارسال کنید:", reply_markup=cancel_kb("ticket:menu"))
            return True

        if data.startswith("ticket:close:"):
            tid = int(data.split(":")[2])
            await self.db.execute("UPDATE tickets SET status = 'closed', updated_at = ? WHERE id = ? AND user_id = ?", (int(time.time()), tid, uid))
            rate_row = [glassy_btn(f"{'⭐' * s}", f"ticket:rate:{tid}:{s}", style="success") for s in range(1, 6)]
            await bot.answer_callback(cb_id, "تیکت بسته شد.")
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "✅ تیکت بسته شد! چه امتیازی به کیفیت پاسخگویی پشتیبانی می‌دهید؟",
                reply_markup=inline_kb([rate_row, [glassy_btn("🏠 منوی اصلی", "home", style="primary")]]),
            )
            return True

        if data.startswith("ticket:rate:"):
            _, _, tid_s, stars_s = data.split(":")
            await self.db.execute("UPDATE tickets SET rating = ? WHERE id = ? AND user_id = ?", (int(stars_s), int(tid_s), uid))
            await bot.answer_callback(cb_id, "🙏 از ثبت امتیاز شما سپاسگزاریم!", show_alert=True)
            await self.show_home(bot, chat_id, uid, msg_id)
            return True

        return False

    # ── Message / State Input Handler for Users ──
    async def handle_state_message(
        self,
        bot: TelegramBotClient,
        chat_id: int,
        user: dict[str, Any],
        message: dict[str, Any],
    ) -> bool:
        uid = int(user["user_id"])
        st = self.states.get(bot.bot_id, uid)
        raw_text = (message.get("text") or message.get("caption") or "").strip()
        text = to_english_digits(raw_text)

        if raw_text == "🔙 انصراف و بازگشت":
            self.states.clear(bot.bot_id, uid)
            await bot.send_message(chat_id, "بازگشت به منوی اصلی 👇", reply_markup=remove_reply_kb())
            await self.show_home(bot, chat_id, uid)
            return True

        # Phone Contact Verification
        if "contact" in message:
            contact = message["contact"]
            if int(contact.get("user_id") or 0) != uid:
                await bot.send_message(chat_id, "❌ لطفاً فقط شماره متعلق به همین اکانت تلگرام را ارسال کنید.")
                return True
            phone = str(contact.get("phone_number") or "").lstrip("+")
            if await self.db.get_bool_setting("iran_phone_only", True) and not phone.startswith("98"):
                await bot.send_message(
                    chat_id,
                    "⛔ فقط شماره‌های موبایل ایران (+98) مجاز به استفاده هستند.",
                    reply_markup=remove_reply_kb(),
                )
                return True
            await self.db.execute("UPDATE users SET phone = ? WHERE bot_id = ? AND user_id = ?", (f"+{phone}", bot.bot_id, uid))
            self.states.clear(bot.bot_id, uid)
            await bot.send_message(chat_id, "✅ شماره موبایل شما با موفقیت تأیید شد!", reply_markup=remove_reply_kb())
            await self.show_home(bot, chat_id, uid)
            return True

        if not st:
            return False

        # 1) Card-to-Card Receipt Upload (Photo / Document / Text)
        if st.name == "await_card_receipt":
            inv_id = int(st.data["invoice_id"])
            card_id = int(st.data["card_id"])
            card_bot_id = int(st.data.get("card_bot_id", 0))
            wallet_reserve = int(st.data.get("wallet_reserve", 0))

            file_id = ""
            file_uid = ""
            r_hash = ""
            if message.get("photo"):
                best_photo = message["photo"][-1]
                file_id = best_photo["file_id"]
                file_uid = best_photo.get("file_unique_id", "")
                raw_bytes = await bot.download_file_bytes(file_id)
                if raw_bytes:
                    r_hash = sha256_bytes(raw_bytes)
            elif message.get("document"):
                doc = message["document"]
                file_id = doc["file_id"]
                file_uid = doc.get("file_unique_id", "")
                raw_bytes = await bot.download_file_bytes(file_id)
                if raw_bytes:
                    r_hash = sha256_bytes(raw_bytes)
            elif len(raw_text) >= 6:
                r_hash = sha256_text(raw_text)
            else:
                await bot.send_message(chat_id, "📸 لطفاً <b>تصویر واضح فیش واریزی</b> یا متن کامل رسید بانکی را ارسال کنید:")
                return True

            if wallet_reserve > 0:
                debited, _ = await self.db.adjust_wallet(
                    user_id=uid,
                    amount=-wallet_reserve,
                    tx_type="hybrid_reserve",
                    description=f"رزرو کیف پول برای پرداخت ترکیبی فاکتور #{inv_id}",
                    reference_id=str(inv_id),
                    bot_id=bot.bot_id,
                )
                if not debited:
                    wallet_reserve = 0

            ok, msg, updated_inv = await self.payments.submit_card_receipt(
                invoice_id=inv_id,
                user_id=uid,
                card_id=card_id,
                file_id=file_id,
                file_unique_id=file_uid,
                receipt_hash=r_hash,
                receipt_text=raw_text,
                wallet_reserved=wallet_reserve,
            )
            self.states.clear(bot.bot_id, uid)
            await bot.send_message(chat_id, msg, reply_markup=cancel_kb("home"))
            if ok and updated_inv:
                await self._notify_reviewers_of_receipt(bot, updated_inv, card_bot_id=card_bot_id)
            return True

        # 2) Enter Coupon Code
        if st.name == "enter_coupon_code":
            inv_id = int(st.data["invoice_id"])
            ok, msg, updated_inv = await self.payments.apply_coupon_to_invoice(inv_id, uid, text, bot_id=bot.bot_id)
            self.states.clear(bot.bot_id, uid)
            await bot.send_message(chat_id, msg)
            if updated_inv:
                prod = await self.catalog.get_product(int(updated_inv["product_id"])) if int(updated_inv["product_id"]) else None
                plan = await self.catalog.get_plan(int(updated_inv["plan_id"])) if int(updated_inv["plan_id"]) else None
                await self._render_invoice_checkout(
                    bot,
                    chat_id,
                    None,
                    user,
                    updated_inv,
                    (prod or {}).get("name", "سفارش"),
                    (plan or {}).get("name", updated_inv["order_type"]),
                    [],
                )
            return True

        # 3) Custom Plan Builder (GB -> Days)
        if st.name == "custom_plan_gb":
            if not text.isdigit() or not (1 <= int(text) <= 5000):
                await bot.send_message(chat_id, "⚠️ لطفاً یک عدد صحیح بین 1 تا 5000 گیگابایت ارسال کنید:")
                return True
            self.states.set(bot.bot_id, uid, "custom_plan_days", {"product_id": st.data["product_id"], "gb": int(text)})
            await bot.send_message(chat_id, "📅 حالا تعداد <b>روز اعتبار</b> دلخواه را وارد کنید (مثلاً <code>30</code>):")
            return True

        if st.name == "custom_plan_days":
            if not text.isdigit() or not (1 <= int(text) <= 365):
                await bot.send_message(chat_id, "⚠️ لطفاً یک عدد صحیح بین 1 تا 365 روز وارد کنید:")
                return True
            gb = int(st.data["gb"])
            days = int(text)
            prod_id = int(st.data["product_id"])
            gb_p = await self.db.get_int_setting("custom_price_per_gb", 2500)
            day_p = await self.db.get_int_setting("custom_price_per_day", 1000)
            total = gb * gb_p + days * day_p
            if bot.bot_id > 0:
                rbot = await self.resellers.get_reseller_by_bot_id(bot.bot_id)
                if rbot:
                    total = int(round(total * (100 + int(rbot["markup_percent"])) / 100.0))

            self.states.clear(bot.bot_id, uid)
            prod = await self.catalog.get_product(prod_id)
            inv = await self.payments.create_invoice(
                user_id=uid,
                order_type="custom_plan",
                base_amount=total,
                payable_amount=total,
                bot_id=bot.bot_id,
                product_id=prod_id,
                meta={"traffic_gb": gb, "duration_days": days},
            )
            await self._render_invoice_checkout(
                bot, chat_id, None, user, inv, (prod or {}).get("name", "سرور"), f"پلن سفارشی {gb}GB / {days} روز", []
            )
            return True

        # 4) Extra GB / Extra Days / Alias / Transfer
        if st.name == "svc_buy_extragb":
            if not text.isdigit() or not (1 <= int(text) <= 2000):
                await bot.send_message(chat_id, "⚠️ یک عدد معتبر بین 1 تا 2000 گیگابایت وارد کنید:")
                return True
            sid = int(st.data["service_id"])
            gb = int(text)
            price = gb * (await self.db.get_int_setting("custom_price_per_gb", 2500))
            self.states.clear(bot.bot_id, uid)
            inv = await self.payments.create_invoice(
                user_id=uid,
                order_type="extra_gb",
                base_amount=price,
                payable_amount=price,
                bot_id=bot.bot_id,
                service_id=sid,
                meta={"add_gb": gb},
            )
            await self._render_invoice_checkout(bot, chat_id, None, user, inv, "حجم اضافه", f"{gb} گیگابایت", [])
            return True

        if st.name == "svc_buy_extraday":
            if not text.isdigit() or not (1 <= int(text) <= 365):
                await bot.send_message(chat_id, "⚠️ یک عدد معتبر بین 1 تا 365 روز وارد کنید:")
                return True
            sid = int(st.data["service_id"])
            days = int(text)
            price = days * (await self.db.get_int_setting("custom_price_per_day", 1000))
            self.states.clear(bot.bot_id, uid)
            inv = await self.payments.create_invoice(
                user_id=uid,
                order_type="extra_days",
                base_amount=price,
                payable_amount=price,
                bot_id=bot.bot_id,
                service_id=sid,
                meta={"add_days": days},
            )
            await self._render_invoice_checkout(bot, chat_id, None, user, inv, "زمان اضافه", f"{days} روز", [])
            return True

        if st.name == "svc_set_alias":
            sid = int(st.data["service_id"])
            await self.db.execute(
                "UPDATE services SET alias_name = ? WHERE id = ? AND user_id = ?",
                (raw_text[:32], sid, uid),
            )
            self.states.clear(bot.bot_id, uid)
            await bot.send_message(chat_id, f"✅ نام سرویس به <b>{raw_text[:32]}</b> تغییر یافت!", reply_markup=cancel_kb(f"svc:view:{sid}"))
            return True

        if st.name == "svc_transfer_uid":
            if not text.isdigit():
                await bot.send_message(chat_id, "⚠️ لطفاً آیدی عددی معتبر وارد کنید:")
                return True
            target_uid = int(text)
            sid = int(st.data["service_id"])
            target_u = await self.db.fetchone("SELECT * FROM users WHERE bot_id = ? AND user_id = ?", (bot.bot_id, target_uid))
            if not target_u:
                await bot.send_message(chat_id, "❌ کاربر مقصد هنوز در ربات عضو نشده است. ابتدا باید ربات را /start کند.")
                return True
            await self.db.execute("UPDATE services SET user_id = ? WHERE id = ? AND user_id = ?", (target_uid, sid, uid))
            self.states.clear(bot.bot_id, uid)
            await bot.send_message(chat_id, f"✅ مالکیت سرویس با موفقیت به کاربر <code>{target_uid}</code> منتقل شد!")
            await bot.send_message(target_uid, f"🎁 یک سرویس VPN توسط کاربر <code>{uid}</code> به حساب شما منتقل شد! به «📦 سرویس‌های من» مراجعه کنید.")
            return True

        # 5) Wallet Top-up Custom / Gift Card / Wallet Transfer
        if st.name == "wallet_custom_amount":
            clean_num = text.replace(",", "")
            if not clean_num.isdigit() or int(clean_num) < 10_000:
                await bot.send_message(chat_id, "⚠️ حداقل مبلغ مجاز شارژ ۱۰,۰۰۰ تومان است. لطفاً عدد صحیح وارد کنید:")
                return True
            amt = int(clean_num)
            self.states.clear(bot.bot_id, uid)
            inv = await self.payments.create_invoice(
                user_id=uid,
                order_type="wallet_topup",
                base_amount=amt,
                payable_amount=amt,
                bot_id=bot.bot_id,
            )
            await self.handle_callback(bot, "", chat_id, 0, user, f"pay:card:{inv['id']}")
            return True

        if st.name == "redeem_gift_code":
            self.states.clear(bot.bot_id, uid)
            _, msg = await self.extras.redeem_gift_card(uid, text, bot_id=bot.bot_id)
            await bot.send_message(chat_id, msg, reply_markup=cancel_kb("wallet:menu"))
            return True

        if st.name == "make_gift_from_wallet":
            clean_num = text.replace(",", "")
            if not clean_num.isdigit() or int(clean_num) < 5_000:
                await bot.send_message(chat_id, "⚠️ حداقل مبلغ کارت هدیه ۵,۰۰۰ تومان است:")
                return True
            amt = int(clean_num)
            debited, _ = await self.db.adjust_wallet(
                user_id=uid,
                amount=-amt,
                tx_type="gift_create",
                description="ساخت کارت هدیه از کیف پول",
                bot_id=bot.bot_id,
            )
            self.states.clear(bot.bot_id, uid)
            if not debited:
                await bot.send_message(chat_id, "❌ موجودی کیف پول شما کافی نیست.", reply_markup=cancel_kb("wallet:menu"))
                return True
            code = await self.extras.create_gift_card(amt, creator_id=uid)
            await bot.send_message(
                chat_id,
                f"🎀 <b>کارت هدیه شما آماده شد!</b>\n💰 مبلغ: <b>{format_toman(amt)}</b>\n🔑 کد هدیه: <code>{code}</code>",
                reply_markup=inline_kb(
                    [
                        [glassy_btn("📋 کپی کد کارت هدیه", copy_text=code, style="success")],
                        [glassy_btn("🔙 بازگشت", "wallet:menu", style="primary")],
                    ]
                ),
            )
            return True

        if st.name == "wallet_transfer_step1":
            if not text.isdigit() or int(text) == uid:
                await bot.send_message(chat_id, "⚠️ آیدی عددی معتبر (غیر از خودتان) وارد کنید:")
                return True
            dest_id = int(text)
            dest = await self.db.fetchone("SELECT * FROM users WHERE bot_id = ? AND user_id = ?", (bot.bot_id, dest_id))
            if not dest:
                await bot.send_message(chat_id, "❌ کاربر گیرنده در ربات یافت نشد.")
                return True
            self.states.set(bot.bot_id, uid, "wallet_transfer_step2", {"dest_id": dest_id})
            await bot.send_message(chat_id, f"💵 مبلغ انتقالی به کاربر <code>{dest_id}</code> را به تومان وارد کنید:")
            return True

        if st.name == "wallet_transfer_step2":
            clean_num = text.replace(",", "")
            min_tr = await self.db.get_int_setting("wallet_transfer_min", 10_000)
            if not clean_num.isdigit() or int(clean_num) < min_tr:
                await bot.send_message(chat_id, f"⚠️ حداقل مبلغ انتقال {min_tr:,} تومان است:")
                return True
            amt = int(clean_num)
            dest_id = int(st.data["dest_id"])
            fee_pct = await self.db.get_int_setting("wallet_transfer_fee_percent", 0)
            fee = int(round(amt * fee_pct / 100.0))
            debited, _ = await self.db.adjust_wallet(
                user_id=uid,
                amount=-(amt + fee),
                tx_type="transfer_out",
                description=f"انتقال به {dest_id}",
                bot_id=bot.bot_id,
            )
            self.states.clear(bot.bot_id, uid)
            if not debited:
                await bot.send_message(chat_id, "❌ موجودی کیف پول کافی نیست.", reply_markup=cancel_kb("wallet:menu"))
                return True
            await self.db.adjust_wallet(
                user_id=dest_id,
                amount=amt,
                tx_type="transfer_in",
                description=f"دریافت از {uid}",
                bot_id=bot.bot_id,
            )
            await bot.send_message(chat_id, f"✅ مبلغ <b>{amt:,} تومان</b> با موفقیت به کاربر <code>{dest_id}</code> منتقل شد!", reply_markup=cancel_kb("wallet:menu"))
            await bot.send_message(dest_id, f"🎁 مبلغ <b>{amt:,} تومان</b> از طرف کاربر <code>{uid}</code> به کیف پول شما واریز شد!")
            return True

        # 6) Live Service Lookup
        if st.name == "service_lookup_query":
            self.states.clear(bot.bot_id, uid)
            q = raw_text.strip()
            uname = q.rstrip("/").split("/")[-1] if "http" in q else q
            svc = await self.db.fetchone(
                "SELECT * FROM services WHERE client_username = ? OR sub_id = ? LIMIT 1",
                (uname, uname),
            )
            if svc:
                synced = await self.orders.sync_service_stats(int(svc["id"])) or svc
                txt = self.orders.format_service_card(synced, header="🔍 <b>نتیجه استعلام زنده سرویس</b>")
                await bot.send_message(chat_id, txt, reply_markup=cancel_kb("home"))
                return True
            # Direct query across active panels if not in local DB
            for p in await self.panel_mgr.list_panels(active_only=True):
                drv = build_panel_driver(p)
                st_u = await drv.get_user(uname)
                if st_u.exists:
                    await bot.send_message(
                        chat_id,
                        f"🔍 <b>نتیجه استعلام از سرور {p['name']}:</b>\n"
                        f"👤 کاربر: <code>{st_u.username}</code>\n"
                        f"📉 مصرف: {format_bytes(st_u.used_bytes)} از {format_bytes(st_u.total_bytes)}\n"
                        f"⏳ اعتبار: {format_remaining_days(st_u.expire_ts)}",
                        reply_markup=cancel_kb("home"),
                    )
                    return True
            await bot.send_message(chat_id, "❌ سرویسی با این مشخصات یافت نشد.", reply_markup=cancel_kb("home"))
            return True

        # 7) Support Ticket Creation & Reply
        if st.name == "ticket_new_msg":
            dept = st.data["dept"]
            now = int(time.time())
            fid = message["photo"][-1]["file_id"] if message.get("photo") else ""
            tid = await self.db.execute(
                "INSERT INTO tickets(bot_id, user_id, department, subject, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'open', ?, ?)",
                (bot.bot_id, uid, dept, (raw_text or "تصویر پیوست")[:60], now, now),
            )
            await self.db.execute(
                "INSERT INTO ticket_messages(ticket_id, sender_id, is_admin, message_text, file_id, created_at) VALUES (?, ?, 0, ?, ?, ?)",
                (tid, uid, raw_text or "[پیوست تصویر]", fid, now),
            )
            self.states.clear(bot.bot_id, uid)
            await bot.send_message(chat_id, f"✅ تیکت شماره <code>#{tid}</code> ثبت شد! به‌محض پاسخ کارشناسان به شما اطلاع داده می‌شود.", reply_markup=cancel_kb("ticket:menu"))
            await self._notify_admins_of_ticket(bot, tid, uid, dept, raw_text)
            return True

        if st.name == "ticket_user_reply":
            tid = int(st.data["ticket_id"])
            now = int(time.time())
            await self.db.execute(
                "INSERT INTO ticket_messages(ticket_id, sender_id, is_admin, message_text, created_at) VALUES (?, ?, 0, ?, ?)",
                (tid, uid, raw_text or "[پیام]", now),
            )
            await self.db.execute("UPDATE tickets SET status = 'open', updated_at = ? WHERE id = ?", (now, tid))
            self.states.clear(bot.bot_id, uid)
            await bot.send_message(chat_id, f"✅ پاسخ شما روی تیکت <code>#{tid}</code> ثبت شد.", reply_markup=cancel_kb("ticket:menu"))
            await self._notify_admins_of_ticket(bot, tid, uid, "پاسخ کاربر", raw_text)
            return True

        return False

    # ── Helpers for Checkout, Receipt Routing & Delivery ──
    async def _render_invoice_checkout(
        self,
        bot: TelegramBotClient,
        chat_id: int,
        msg_id: int | None,
        user: dict[str, Any],
        inv: dict[str, Any],
        product_title: str,
        plan_title: str,
        disc_notes: list[str],
    ) -> None:
        fresh_u = await self.db.fetchone("SELECT wallet_balance FROM users WHERE bot_id = ? AND user_id = ?", (bot.bot_id, int(user["user_id"])))
        w_bal = int((fresh_u or user).get("wallet_balance") or 0)
        card_ok, _ = await self.payments.is_card_gateway_open()
        disc_block = ("\n" + "\n".join(disc_notes)) if disc_notes else ""
        coup_line = f"\n🎟 <b>کد تخفیف:</b> <code>{inv['coupon_code']}</code>" if inv.get("coupon_code") else ""

        txt = (
            f"🧾 <b>پیش‌فاکتور رسمی سفارش</b>\n"
            f"━━━━━━━━━━━━━━━━━━\n"
            f"🔢 <b>شماره فاکتور:</b> <code>{inv['invoice_code']}</code>\n"
            f"🖥 <b>محصول:</b> {product_title}\n"
            f"💎 <b>تعرفه:</b> {plan_title}\n"
            f"💵 <b>مبلغ پایه:</b> {format_toman(int(inv['base_amount']))}"
            + (f"\n🎁 <b>مجموع تخفیف:</b> {format_toman(int(inv['discount_amount']))}" if int(inv["discount_amount"]) > 0 else "")
            + coup_line
            + disc_block
            + f"\n\n💳 <b>مبلغ قابل پرداخت:</b> <b>{format_toman(int(inv['payable_amount']))}</b>\n"
            f"💰 <b>موجودی کیف پول شما:</b> {format_toman(w_bal)}\n\n"
            f"👇 روش پرداخت را انتخاب نمایید:"
        )
        kb = checkout_kb(
            invoice_id=int(inv["id"]),
            payable=int(inv["payable_amount"]),
            wallet_balance=w_bal,
            card_enabled=card_ok,
            has_coupon=bool(inv.get("coupon_code")),
        )
        await bot.edit_or_send(chat_id, msg_id, txt, reply_markup=kb)

    async def _settle_reseller_wholesale(self, bot_id: int, inv: dict[str, Any]) -> tuple[bool, str]:
        """When a customer buys on a Reseller Bot in `own_card` mode, deduct wholesale cost from Reseller's Mother wallet."""
        rbot = await self.resellers.get_reseller_by_bot_id(bot_id)
        if not rbot or inv["order_type"] == "wallet_topup":
            return True, ""
        plan = await self.catalog.get_plan(int(inv["plan_id"])) if int(inv["plan_id"]) > 0 else None
        wholesale = (
            await self.catalog.compute_wholesale_price(plan, rbot)
            if plan
            else int(round(int(inv["payable_amount"]) * (100 - int(rbot["discount_percent"])) / 100.0))
        )
        if rbot["billing_mode"] == "own_card" and wholesale > 0:
            ok, cur_bal = await self.db.adjust_wallet(
                user_id=int(rbot["owner_user_id"]),
                amount=-wholesale,
                tx_type="reseller_wholesale",
                description=f"کسر قیمت همکاری فروش فاکتور {inv['invoice_code']} در @{rbot['bot_username']}",
                reference_id=inv["invoice_code"],
                bot_id=0,
            )
            if not ok:
                mother = self.bots.get(0)
                if mother:
                    await mother.send_message(
                        int(rbot["owner_user_id"]),
                        f"⚠️ <b>موجودی کیف پول همکاری شما در ربات مادر کافی نیست!</b>\n"
                        f"یک مشتری در ربات @{rbot['bot_username']} قصد خرید داشت اما موجودی شما ({cur_bal:,} تومان) کمتر از قیمت همکاری ({wholesale:,} تومان) است.",
                    )
                return False, "ظرفیت اعتبار نماینده موقتاً تکمیل است. لطفاً به پشتیبانی اطلاع دهید."

        profit = max(0, int(inv["payable_amount"]) - wholesale)
        if rbot["billing_mode"] == "mother_card" and profit > 0:
            await self.db.adjust_wallet(
                user_id=int(rbot["owner_user_id"]),
                amount=profit,
                tx_type="reseller_commission",
                description=f"سود فروش فاکتور {inv['invoice_code']} در @{rbot['bot_username']}",
                reference_id=inv["invoice_code"],
                bot_id=0,
            )

        await self.db.execute(
            """UPDATE reseller_bots
               SET total_sales_count = total_sales_count + 1,
                   total_revenue = total_revenue + ?,
                   total_profit = total_profit + ?
               WHERE id = ?""",
            (int(inv["payable_amount"]), profit, bot_id),
        )
        return True, ""

    async def complete_approved_invoice_delivery(
        self,
        target_bot: TelegramBotClient,
        inv: dict[str, Any],
        chat_id: int | None = None,
        msg_id: int | None = None,
    ) -> tuple[bool, str]:
        return await self._complete_approved_invoice_delivery(target_bot, inv, chat_id=chat_id, msg_id=msg_id)

    async def _complete_approved_invoice_delivery(
        self,
        target_bot: TelegramBotClient,
        inv: dict[str, Any],
        chat_id: int | None = None,
        msg_id: int | None = None,
    ) -> tuple[bool, str]:
        uid = int(inv["user_id"])
        dest_chat = chat_id or uid
        ok, delivery_msg, payload = await self.orders.fulfill_approved_invoice(inv)

        if payload and payload.get("await_reseller_token"):
            self.states.set(0, uid, "reseller_enter_bot_token", {"paid_invoice_id": int(inv["id"])})
            await target_bot.edit_or_send(dest_chat, msg_id, delivery_msg, reply_markup=cancel_kb("home"))
            return True, delivery_msg

        if ok and isinstance(payload, dict) and payload.get("client_username"):
            kb = service_detail_kb(payload)
            await target_bot.edit_or_send(dest_chat, msg_id, delivery_msg, reply_markup=kb)
        else:
            await target_bot.edit_or_send(dest_chat, msg_id, delivery_msg, reply_markup=cancel_kb("home"))

        if ok and inv["order_type"] != "wallet_topup":
            rewards = await self.payments.process_rewards_after_purchase(
                user_id=uid,
                paid_amount=int(inv["payable_amount"]),
                invoice_code=inv["invoice_code"],
                bot_id=int(inv["bot_id"]),
            )
            for r_uid, r_msg in rewards:
                await target_bot.send_message(r_uid, r_msg)

            mother = self.bots.get(0)
            if mother:
                await self.extras.send_report(
                    mother,
                    "topic_orders_id",
                    f"🛒 <b>فروش موفق جدید</b>\n🔢 فاکتور: <code>{inv['invoice_code']}</code>\n"
                    f"👤 کاربر: <code>{uid}</code>\n💵 مبلغ: <b>{format_toman(int(inv['payable_amount']))}</b>",
                )
        return ok, delivery_msg

    async def _notify_reviewers_of_receipt(self, customer_bot: TelegramBotClient, inv: dict[str, Any], card_bot_id: int = 0) -> None:
        dup_warn = (
            "\n🚨 <b>هشدار امنیتی ضدتقلب: تصویر یا متن این رسید قبلاً در سیستم ثبت شده است! با دقت بررسی کنید!</b>\n"
            if int(inv.get("is_duplicate_hash") or 0)
            else ""
        )
        caption = (
            f"🧾 <b>رسید کارت به کارت جدید جهت بررسی</b>\n"
            f"━━━━━━━━━━━━━━━━━━{dup_warn}\n"
            f"🔢 فاکتور: <code>{inv['invoice_code']}</code>\n"
            f"👤 کاربر: <code>{inv['user_id']}</code>\n"
            f"📦 نوع سفارش: <b>{inv['order_type']}</b>\n"
            f"💵 مبلغ قابل واریز: <b>{format_toman(int(inv['payable_amount']))}</b>\n"
            + (f"📝 متن ارسالی: <code>{inv['receipt_text']}</code>" if inv.get("receipt_text") else "")
        )

        # Route to Reseller Owner if paid to Reseller's own card
        if card_bot_id > 0:
            rbot = await self.resellers.get_reseller_by_bot_id(card_bot_id)
            if rbot:
                kb = admin_receipt_review_kb(int(inv["id"]), int(inv["user_id"]), is_reseller_review=True)
                if inv.get("receipt_file_id"):
                    await customer_bot.send_photo_id(int(rbot["owner_user_id"]), inv["receipt_file_id"], caption=caption, reply_markup=kb)
                else:
                    await customer_bot.send_message(int(rbot["owner_user_id"]), caption, reply_markup=kb)
                return

        # Otherwise route to Mother Bot Owner & Payment Admins
        mother = self.bots.get(0) or customer_bot
        kb = admin_receipt_review_kb(int(inv["id"]), int(inv["user_id"]), is_reseller_review=False)
        reviewers = {self.owner_id}
        for a in await self.db.fetchall("SELECT user_id FROM admins WHERE can_payments = 1"):
            reviewers.add(int(a["user_id"]))

        for rev_id in reviewers:
            if rev_id <= 0:
                continue
            if inv.get("receipt_file_id") and mother.bot_id == customer_bot.bot_id:
                await mother.send_photo_id(rev_id, inv["receipt_file_id"], caption=caption, reply_markup=kb)
            else:
                await mother.send_message(rev_id, caption, reply_markup=kb)

        await self.extras.send_report(mother, "topic_payments_id", caption)

    async def _notify_admins_of_ticket(self, bot: TelegramBotClient, tid: int, uid: int, dept: str, preview: str) -> None:
        mother = self.bots.get(0) or bot
        if bot.bot_id > 0:
            rbot = await self.resellers.get_reseller_by_bot_id(bot.bot_id)
            if rbot:
                await bot.send_message(
                    int(rbot["owner_user_id"]),
                    f"🎫 <b>تیکت جدید #{tid} ({dept}) از کاربر <code>{uid}</code>:</b>\n{preview[:250]}",
                    reply_markup=inline_kb([[glassy_btn("✍️ پاسخ به تیکت", f"rpanel:tkt_reply:{tid}", style="primary")]]),
                )
                return
        if self.owner_id > 0:
            await mother.send_message(
                self.owner_id,
                f"🎫 <b>تیکت پشتیبانی #{tid} ({dept})</b>\n👤 کاربر: <code>{uid}</code>\n💬 متن: {preview[:250]}",
                reply_markup=inline_kb([[glassy_btn("✍️ پاسخ سریع به تیکت", f"adm:tkt_reply:{tid}", style="primary")]]),
            )
