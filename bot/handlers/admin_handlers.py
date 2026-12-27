"""Owner & Sub-Admin Full Control Center: 4-Panel Manager, Category/Product/Plan Builder, Receipts & System."""

from __future__ import annotations

import csv
import io
import os
import platform
import time
from datetime import datetime
from pathlib import Path
from typing import Any

from bot import ROOT_DIR, __version__
from bot.database import Database
from bot.handlers.user_handlers import UserHandlers
from bot.keyboards import (
    admin_receipt_review_kb,
    button_style_picker_kb,
    cancel_kb,
    owner_admin_home_kb,
    panel_type_picker_kb,
)
from bot.panels.manager import PANEL_TYPE_LABELS, PanelManager, build_panel_driver
from bot.services.catalog import CatalogService
from bot.services.extras import ExtrasService
from bot.services.orders import OrderService
from bot.services.payments import PaymentService
from bot.services.reseller import ResellerService
from bot.states import StateStore
from bot.telegram_api import MultiBotOrchestrator, TelegramBotClient, glassy_btn, inline_kb
from bot.utils.jalali import IRAN_TZ, format_jalali, format_toman, to_english_digits
from bot.utils.security import generate_service_username


FEATURE_SWITCHES: list[tuple[str, str]] = [
    ("sales_enabled", "🛒 فروش اشتراک‌ها"),
    ("card_to_card_enabled", "💳 درگاه کارت به کارت"),
    ("trial_enabled", "🎁 اکانت تست رایگان"),
    ("reseller_enabled", "🤖 ساخت ربات نمایندگی"),
    ("custom_plan_enabled", "⚡ پلن دلخواه‌ساز"),
    ("wheel_enabled", "🎡 گردونه شانس روزانه"),
    ("daily_bonus_enabled", "📅 پاداش حضور روزانه"),
    ("referral_enabled", "👥 سیستم زیرمجموعه‌گیری"),
    ("wallet_transfer_enabled", "💸 انتقال موجودی کاربران"),
    ("service_refund_enabled", "♻️ لغو سرویس و عودت وجه"),
    ("service_location_change_enabled", "🌍 تغییر لوکیشن توسط کاربر"),
    ("service_transfer_enabled", "📤 انتقال مالکیت سرویس"),
    ("phone_verify_required", "📱 اجبار تأیید شماره موبایل"),
    ("iran_phone_only", "🇮🇷 فقط شماره‌های ایران (+98)"),
    ("terms_required", "📜 تایید قوانین پیش از خرید"),
    ("randomize_payment_amount", "🎲 رندوم‌سازی ارقام آخر فیش"),
    ("maintenance_mode", "🛠 حالت تعمیر و نگهداری ربات"),
]


class AdminHandlers:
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
        user_handlers: UserHandlers,
        orchestrator: MultiBotOrchestrator,
        owner_id: int,
    ) -> None:
        self.db = db
        self.states = states
        self.panel_mgr = panel_mgr
        self.catalog = catalog
        self.payments = payments
        self.orders = orders
        self.resellers = resellers
        self.extras = extras
        self.user_handlers = user_handlers
        self.orchestrator = orchestrator
        self.owner_id = owner_id
        self._boot_ts = int(time.time())

    async def check_permission(self, user_id: int, perm: str = "") -> bool:
        if user_id == self.owner_id:
            return True
        adm = await self.db.fetchone("SELECT * FROM admins WHERE user_id = ?", (user_id,))
        if not adm:
            return False
        if not perm:
            return True
        return bool(int(adm.get(perm) or 0))

    async def show_admin_home(self, bot: TelegramBotClient, chat_id: int, user_id: int, msg_id: int | None = None) -> None:
        if not await self.check_permission(user_id):
            await bot.send_message(chat_id, "⛔ شما دسترسی مدیریت به این بخش را ندارید.")
            return
        self.states.clear(0, user_id)
        pend_r = await self.db.fetchone("SELECT COUNT(*) AS c FROM invoices WHERE bot_id = 0 AND status = 'pending_review'")
        open_t = await self.db.fetchone("SELECT COUNT(*) AS c FROM tickets WHERE bot_id = 0 AND status = 'open'")
        txt = (
            f"👑 <b>پنل مدیریت جامع ربات فروش VPN (نسخه {__version__})</b>\n"
            f"━━━━━━━━━━━━━━━━━━\n"
            f"🏛 پنل‌های پشتیبانی‌شده: <b>پاسارگاد | 3X-UI | علیرضا | میرزا</b>\n"
            f"🧾 فیش‌های منتظر بررسی: <b>{(pend_r or {}).get('c', 0)}</b>\n"
            f"🎫 تیکت‌های باز پشتیبانی: <b>{(open_t or {}).get('c', 0)}</b>\n\n"
            f"👇 بخش موردنظر خود را از دکمه‌های شیشه‌ای زیر انتخاب کنید:"
        )
        kb = owner_admin_home_kb(
            pending_receipts=int((pend_r or {}).get("c", 0)),
            open_tickets=int((open_t or {}).get("c", 0)),
        )
        await bot.edit_or_send(chat_id, msg_id, txt, reply_markup=kb)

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
        if bot.bot_id != 0:
            return False
        if not data.startswith(("adm:", "apay:")):
            return False
        if not await self.check_permission(uid):
            await bot.answer_callback(cb_id, "⛔ عدم دسترسی ادمین!", show_alert=True)
            return True

        if data == "adm:home":
            await bot.answer_callback(cb_id)
            await self.show_admin_home(bot, chat_id, uid, msg_id)
            return True

        # ── 1) Live Stats & Jalali Financial Report + CSV Export ──
        if data == "adm:stats":
            today_0 = int(datetime.now(tz=IRAN_TZ).replace(hour=0, minute=0, second=0, microsecond=0).timestamp())
            month_0 = today_0 - 30 * 86400
            u_all = (await self.db.fetchone("SELECT COUNT(*) AS c FROM users WHERE bot_id = 0") or {}).get("c", 0)
            u_today = (await self.db.fetchone("SELECT COUNT(*) AS c FROM users WHERE bot_id = 0 AND created_at >= ?", (today_0,)) or {}).get("c", 0)
            s_act = (await self.db.fetchone("SELECT COUNT(*) AS c FROM services WHERE status = 'active'") or {}).get("c", 0)
            rb_act = (await self.db.fetchone("SELECT COUNT(*) AS c FROM reseller_bots WHERE status = 'active'") or {}).get("c", 0)
            rev_all = (await self.db.fetchone("SELECT COALESCE(SUM(payable_amount), 0) AS s FROM invoices WHERE status = 'approved'") or {}).get("s", 0)
            rev_today = (await self.db.fetchone("SELECT COALESCE(SUM(payable_amount), 0) AS s FROM invoices WHERE status = 'approved' AND reviewed_at >= ?", (today_0,)) or {}).get("s", 0)
            rev_month = (await self.db.fetchone("SELECT COALESCE(SUM(payable_amount), 0) AS s FROM invoices WHERE status = 'approved' AND reviewed_at >= ?", (month_0,)) or {}).get("s", 0)

            txt = (
                f"📊 <b>داشبورد آمار زنده و گزارش مالی (شمسی)</b>\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"👥 کل کاربران ربات مادر: <b>{u_all:,} نفر</b> (امروز: +{u_today})\n"
                f"📦 سرویس‌های فعال کل: <b>{s_act:,} سرویس</b>\n"
                f"🤖 ربات‌های نمایندگی فعال: <b>{rb_act} ربات</b>\n\n"
                f"💰 <b>فروش امروز:</b> <b>{format_toman(int(rev_today))}</b>\n"
                f"📅 <b>فروش ۳۰ روز اخیر:</b> <b>{format_toman(int(rev_month))}</b>\n"
                f"🏦 <b>کل فروش تاریخ ربات:</b> <b>{format_toman(int(rev_all))}</b>\n"
                f"🕒 تاریخ گزارش: {format_jalali(time.time())}"
            )
            kb = inline_kb(
                [
                    [glassy_btn("📥 دریافت فایل اکسل/CSV تراکنش‌ها", "adm:export_csv", style="success")],
                    [glassy_btn("🔙 بازگشت به پنل مدیریت", "adm:home", style="primary")],
                ]
            )
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, txt, reply_markup=kb)
            return True

        if data == "adm:export_csv":
            invs = await self.db.fetchall("SELECT * FROM invoices ORDER BY id DESC LIMIT 2000")
            buf = io.StringIO()
            writer = csv.writer(buf)
            writer.writerow(["id", "invoice_code", "bot_id", "user_id", "order_type", "payable_amount", "status", "jalali_date"])
            for i in invs:
                writer.writerow([i["id"], i["invoice_code"], i["bot_id"], i["user_id"], i["order_type"], i["payable_amount"], i["status"], format_jalali(i["created_at"])])
            await bot.answer_callback(cb_id, "📥 در حال ارسال فایل CSV...")
            await bot.send_document_bytes(
                chat_id,
                buf.getvalue().encode("utf-8-sig"),
                filename="financial_report.csv",
                caption="📊 فایل گزارش حسابداری فاکتورها و تراکنش‌ها",
            )
            return True

        # ── 2) 4-Panel Management (Pasargad, 3X-UI, Alireza, Mirza) ──
        if data == "adm:panels":
            if not await self.check_permission(uid, "can_panels"):
                await bot.answer_callback(cb_id, "⛔ عدم دسترسی به پنل‌ها", show_alert=True)
                return True
            panels = await self.panel_mgr.list_panels(active_only=False)
            rows = [[glassy_btn("➕ افزودن پنل جدید (پاسارگاد / 3X-UI / علیرضا / میرزا)", "adm:panel_pick", style="success")]]
            for p in panels:
                st = "🟢" if int(p["is_active"]) else "🔴"
                hl = "⚡" if int(p["last_health_ok"]) else "⚠️"
                rows.append(
                    [glassy_btn(f"{st}{hl} {p['name']} [{p['panel_type'].upper()}]", f"adm:panel_view:{p['id']}", style="primary")]
                )
            rows.append([glassy_btn("🔙 بازگشت به مدیریت", "adm:home", style="danger")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"🖥 <b>مدیریت پنل‌های سرور VPN ({len(panels)} پنل ثبت‌شده)</b>\n"
                "پشتیبانی همزمان با توزیع بار و Failover خودکار از:\n"
                "• پنل پاسارگاد (PasarGuard)\n• پنل سنایی (3X-UI v2/v3)\n• پنل علیرضا (Alireza X-UI)\n• پنل میرزا (Mirza Panel)",
                reply_markup=inline_kb(rows),
            )
            return True

        if data == "adm:panel_pick":
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "🖥 <b>انتخاب نوع پنل برای اتصال</b>\nکدام‌یک از ۴ پنل زیر را می‌خواهید به ربات متصل کنید؟",
                reply_markup=panel_type_picker_kb(),
            )
            return True

        if data.startswith("adm:panel_add:"):
            ptype = data.split(":")[2]
            self.states.set(0, uid, "adm_panel_name", {"panel_type": ptype})
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"➕ <b>افزودن {PANEL_TYPE_LABELS.get(ptype, ptype)}</b>\n\n"
                "۱️⃣ یک نام نمایشی برای این سرور وارد کنید (مثلاً: <code>آلمان VIP 1</code>):",
                reply_markup=cancel_kb("adm:panels"),
            )
            return True

        if data.startswith("adm:panel_view:"):
            pid = int(data.split(":")[2])
            p = await self.panel_mgr.get_panel(pid)
            if not p:
                await bot.answer_callback(cb_id, "پنل یافت نشد.", show_alert=True)
                return True
            act_lbl = "🔴 غیرفعال کردن فروش" if int(p["is_active"]) else "🟢 فعال کردن فروش"
            kb = inline_kb(
                [
                    [
                        glassy_btn("🔌 تست اتصال و پینگ زنده", f"adm:panel_test:{pid}", style="success"),
                        glassy_btn("📋 لیست اینباند / گروه‌ها", f"adm:panel_inbounds:{pid}", style="primary"),
                    ],
                    [
                        glassy_btn("🟢 کاربران آنلاین لحظه‌ای", f"adm:panel_onlines:{pid}"),
                        glassy_btn(act_lbl, f"adm:panel_toggle:{pid}", style="primary"),
                    ],
                    [
                        glassy_btn("🔢 تنظیم سقف ظرفیت", f"adm:panel_cap:{pid}"),
                        glassy_btn("🗑 حذف کامل پنل", f"adm:panel_del:{pid}", style="danger"),
                    ],
                    [glassy_btn("🔙 بازگشت به لیست پنل‌ها", "adm:panels")],
                ]
            )
            txt = (
                f"🖥 <b>مشخصات پنل: {p['name']}</b>\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"🔹 نوع پنل: <b>{PANEL_TYPE_LABELS.get(p['panel_type'], p['panel_type'])}</b>\n"
                f"🌐 آدرس پنل: <code>{p['url']}</code>\n"
                f"🔗 آدرس ساب: <code>{p['sub_url'] or 'خودکار'}</code>\n"
                f"🆔 اینباند/گروه پیش‌فرض: <code>{p['default_inbound_id']}</code>\n"
                f"📦 سرویس‌های فعال: <b>{p['active_configs']}</b> از <b>{'نامحدود' if int(p['max_configs']) == 0 else p['max_configs']}</b>\n"
                f"⚡ آخرین پینگ: <b>{p['last_ping_ms']} ms</b>"
            )
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, txt, reply_markup=kb)
            return True

        if data.startswith("adm:panel_test:"):
            pid = int(data.split(":")[2])
            await bot.answer_callback(cb_id, "🔌 در حال تست اتصال به پنل...")
            h = await self.panel_mgr.check_panel_health(pid)
            status_alert = f"{h.message}\nپینگ: {h.ping_ms}ms | کاربران آنلاین: {h.online_count}" if h.ok else h.message
            await bot.send_message(chat_id, status_alert)
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, f"adm:panel_view:{pid}")

        if data.startswith("adm:panel_inbounds:"):
            pid = int(data.split(":")[2])
            p = await self.panel_mgr.get_panel(pid)
            if p:
                drv = build_panel_driver(p)
                items = await drv.list_inbounds_or_groups()
                await bot.answer_callback(cb_id)
                if not items:
                    await bot.send_message(chat_id, "⚠️ لیستی دریافت نشد یا پنل نیازی به Inbound مجزا ندارد.")
                else:
                    lines = [f"📋 <b>لیست اینباندها / گروه‌های پنل {p['name']}:</b>\n"]
                    for it in items[:30]:
                        lines.append(f"• ID: <code>{it['id']}</code> — {it['name']}")
                    await bot.send_message(chat_id, "\n".join(lines))
            return True

        if data.startswith("adm:panel_onlines:"):
            pid = int(data.split(":")[2])
            p = await self.panel_mgr.get_panel(pid)
            if p:
                drv = build_panel_driver(p)
                onlines = await drv.get_online_users()
                await bot.answer_callback(cb_id)
                await bot.send_message(
                    chat_id,
                    f"🟢 <b>کاربران آنلاین در {p['name']} ({len(onlines)} نفر):</b>\n"
                    + (", ".join(f"<code>{x}</code>" for x in onlines[:40]) if onlines else "بدون کاربر آنلاین یا عدم پشتیبانی API"),
                )
            return True

        if data.startswith("adm:panel_toggle:"):
            pid = int(data.split(":")[2])
            p = await self.panel_mgr.get_panel(pid)
            if p:
                nv = 0 if int(p["is_active"]) else 1
                await self.db.execute("UPDATE panels SET is_active = ? WHERE id = ?", (nv, pid))
                await bot.answer_callback(cb_id, "وضعیت پنل تغییر کرد ✅")
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, f"adm:panel_view:{pid}")

        if data.startswith("adm:panel_cap:"):
            pid = int(data.split(":")[2])
            self.states.set(0, uid, "adm_panel_set_cap", {"panel_id": pid})
            await bot.answer_callback(cb_id)
            await bot.send_message(chat_id, "🔢 حداکثر ظرفیت سرویس فعال این پنل را وارد کنید (<code>0</code> = نامحدود):", reply_markup=cancel_kb(f"adm:panel_view:{pid}"))
            return True

        if data.startswith("adm:panel_del:"):
            pid = int(data.split(":")[2])
            await self.db.execute("DELETE FROM panels WHERE id = ?", (pid,))
            await bot.answer_callback(cb_id, "🗑 پنل حذف شد.")
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "adm:panels")

        # ── 3) Category Management (ساخت دسته‌بندی) ──
        if data == "adm:cats":
            cats = await self.catalog.list_categories(active_only=False, include_vip=True)
            rows = [[glassy_btn("➕ ساخت دسته‌بندی جدید", "adm:cat_new", style="success")]]
            for c in cats:
                ic = "🟢" if int(c["is_active"]) else "🔴"
                vip = "💎" if int(c["vip_only"]) else ""
                rows.append(
                    [
                        glassy_btn(f"{ic} {c['emoji']} {c['title']} {vip}", f"adm:cat_toggle:{c['id']}", style=c["button_style"] or "primary"),
                        glassy_btn("🗑", f"adm:cat_del:{c['id']}", style="danger"),
                    ]
                )
            rows.append([glassy_btn("🔙 بازگشت به مدیریت", "adm:home", style="primary")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"🗂 <b>مدیریت دسته‌بندی‌های فروشگاه ({len(cats)} دسته)</b>\n"
                "روی نام دسته کلیک کنید تا فعال/غیرفعال شود، یا دسته جدید بسازید:",
                reply_markup=inline_kb(rows),
            )
            return True

        if data == "adm:cat_new":
            self.states.set(0, uid, "adm_cat_title")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "🗂 <b>ساخت دسته‌بندی جدید</b>\n۱️⃣ عنوان دسته‌بندی را وارد کنید (مثلاً: <code>سرورهای آلمان VIP</code>):",
                reply_markup=cancel_kb("adm:cats"),
            )
            return True

        if data.startswith("adm:cat_style:"):
            style = data.split(":")[2]
            st = self.states.get(0, uid)
            if st and st.name == "adm_cat_pick_style":
                await self.catalog.create_category(
                    title=st.data["title"],
                    emoji=st.data.get("emoji", "🌐"),
                    description=st.data.get("desc", ""),
                    button_style=style,
                )
                self.states.clear(0, uid)
                await bot.answer_callback(cb_id, "✅ دسته‌بندی جدید ساخته شد!")
                return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "adm:cats")

        if data.startswith("adm:cat_toggle:"):
            cid = int(data.split(":")[2])
            c = await self.catalog.get_category(cid)
            if c:
                await self.db.execute("UPDATE categories SET is_active = ? WHERE id = ?", (0 if int(c["is_active"]) else 1, cid))
            await bot.answer_callback(cb_id, "وضعیت دسته‌بندی تغییر کرد.")
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "adm:cats")

        if data.startswith("adm:cat_del:"):
            cid = int(data.split(":")[2])
            await self.db.execute("DELETE FROM categories WHERE id = ?", (cid,))
            await bot.answer_callback(cb_id, "🗑 دسته‌بندی حذف شد.")
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "adm:cats")

        # ── 4) Product Management (ساخت محصول) ──
        if data == "adm:prods":
            prods = await self.catalog.list_products(active_only=False)
            rows = [[glassy_btn("➕ ساخت محصول جدید", "adm:prod_new", style="success")]]
            for p in prods:
                ic = "🟢" if int(p["is_active"]) else "🔴"
                rows.append(
                    [
                        glassy_btn(f"{ic} {p['name']} (Inbound:{p['inbound_id']})", f"adm:prod_toggle:{p['id']}", style="primary"),
                        glassy_btn("🗑", f"adm:prod_del:{p['id']}", style="danger"),
                    ]
                )
            rows.append([glassy_btn("🔙 بازگشت به مدیریت", "adm:home", style="primary")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"📦 <b>مدیریت محصولات ({len(prods)} محصول)</b>\nهر محصول یک دسته‌بندی را به یکی از پنل‌های متصل (پاسارگاد / 3X-UI / علیرضا / میرزا) پیوند می‌دهد:",
                reply_markup=inline_kb(rows),
            )
            return True

        if data == "adm:prod_new":
            cats = await self.catalog.list_categories(active_only=False)
            panels = await self.panel_mgr.list_panels(active_only=False)
            if not cats:
                await bot.answer_callback(cb_id, "⚠️ ابتدا حداقل یک دسته‌بندی بسازید!", show_alert=True)
                return True
            if not panels:
                await bot.answer_callback(cb_id, "⚠️ ابتدا حداقل یک پنل VPN اضافه کنید!", show_alert=True)
                return True
            rows = [[glassy_btn(f"{c['emoji']} {c['title']}", f"adm:prod_cat:{c['id']}", style="primary")] for c in cats]
            rows.append([glassy_btn("🔙 انصراف", "adm:prods", style="danger")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "📦 <b>ساخت محصول — گام ۱:</b> دسته‌بندی مادر را انتخاب کنید:", reply_markup=inline_kb(rows))
            return True

        if data.startswith("adm:prod_cat:"):
            cat_id = int(data.split(":")[2])
            panels = await self.panel_mgr.list_panels(active_only=False)
            rows = [
                [glassy_btn(f"🖥 {p['name']} ({p['panel_type']})", f"adm:prod_panel:{cat_id}:{p['id']}", style="success")]
                for p in panels
            ]
            rows.append([glassy_btn("⚖️ توزیع بار خودکار بین همه پنل‌ها", f"adm:prod_panel:{cat_id}:0", style="primary")])
            rows.append([glassy_btn("🔙 انصراف", "adm:prods", style="danger")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "📦 <b>ساخت محصول — گام ۲:</b> پنل متصل به این محصول را انتخاب کنید:", reply_markup=inline_kb(rows))
            return True

        if data.startswith("adm:prod_panel:"):
            _, _, cat_s, pan_s = data.split(":")
            self.states.set(0, uid, "adm_prod_details", {"category_id": int(cat_s), "panel_id": int(pan_s)})
            hint = ""
            if int(pan_s) > 0:
                p = await self.panel_mgr.get_panel(int(pan_s))
                if p:
                    try:
                        items = await build_panel_driver(p).list_inbounds_or_groups()
                        if items:
                            hint = "\n\n📋 اینباند/گروه‌های موجود در پنل:\n" + "\n".join(
                                f"• <code>{i['id']}</code>: {i['name']}" for i in items[:10]
                            )
                    except Exception:
                        pass
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"📦 <b>ساخت محصول — گام ۳ (نهایی):</b>\n"
                f"مشخصات محصول را در ۴ خط ارسال کنید:\n"
                f"خط ۱: نام محصول (مثلاً <code>سرور آلمان پرسرعت</code>)\n"
                f"خط ۲: شناسه Inbound یا Group (مثلاً <code>1</code>)\n"
                f"خط ۳: محدودیت آی‌پی همزمان (مثلاً <code>2</code>)\n"
                f"خط ۴: حالت On-Hold (<code>0</code> عادی یا <code>1</code> شروع از اولین اتصال){hint}",
                reply_markup=cancel_kb("adm:prods"),
            )
            return True

        if data.startswith("adm:prod_toggle:"):
            pid = int(data.split(":")[2])
            pr = await self.catalog.get_product(pid)
            if pr:
                await self.db.execute("UPDATE products SET is_active = ? WHERE id = ?", (0 if int(pr["is_active"]) else 1, pid))
            await bot.answer_callback(cb_id, "وضعیت محصول تغییر یافت.")
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "adm:prods")

        if data.startswith("adm:prod_del:"):
            pid = int(data.split(":")[2])
            await self.db.execute("DELETE FROM products WHERE id = ?", (pid,))
            await bot.answer_callback(cb_id, "🗑 محصول حذف شد.")
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "adm:prods")

        # ── 5) Plan Management (ساخت پلن) ──
        if data == "adm:plans":
            plans = await self.db.fetchall("SELECT * FROM plans ORDER BY id DESC LIMIT 30")
            rows = [
                [
                    glassy_btn("➕ ساخت پلن جدید", "adm:plan_new", style="success"),
                    glassy_btn("📊 تغییر درصدی همه قیمت‌ها", "adm:plan_bulk", style="primary"),
                ]
            ]
            for p in plans:
                ic = "🟢" if int(p["is_active"]) else "🔴"
                gb = "♾️" if float(p["traffic_gb"]) <= 0 else f"{p['traffic_gb']:g}G"
                rows.append(
                    [
                        glassy_btn(f"{ic} {p['name']} ({gb}/{p['duration_days']}d) {int(p['price_toman']):,}", f"adm:plan_toggle:{p['id']}", style=p["button_style"] or "primary"),
                        glassy_btn("📋 کپی", f"adm:plan_clone:{p['id']}"),
                        glassy_btn("🗑", f"adm:plan_del:{p['id']}", style="danger"),
                    ]
                )
            rows.append([glassy_btn("🔙 بازگشت به مدیریت", "adm:home", style="primary")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"💎 <b>مدیریت پلن‌ها و تعرفه‌ها ({len(plans)} پلن)</b>\n"
                "می‌توانید پلن بسازید، با ۱ کلیک کپی بگیرید یا قیمت کل پلن‌ها را درصدی تغییر دهید:",
                reply_markup=inline_kb(rows),
            )
            return True

        if data == "adm:plan_new":
            prods = await self.catalog.list_products(active_only=False)
            if not prods:
                await bot.answer_callback(cb_id, "⚠️ ابتدا حداقل یک محصول بسازید!", show_alert=True)
                return True
            rows = [[glassy_btn(f"🖥 {pr['name']}", f"adm:plan_prod:{pr['id']}", style="primary")] for pr in prods]
            rows.append([glassy_btn("🔙 انصراف", "adm:plans", style="danger")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "💎 <b>ساخت پلن — گام ۱:</b> این پلن مربوط به کدام محصول است؟", reply_markup=inline_kb(rows))
            return True

        if data.startswith("adm:plan_prod:"):
            prod_id = int(data.split(":")[2])
            self.states.set(0, uid, "adm_plan_details", {"product_id": prod_id})
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "💎 <b>ساخت پلن — گام ۲:</b>\n"
                "مشخصات پلن را در ۵ خط ارسال کنید:\n"
                "خط ۱: نام پلن (مثلاً <code>یک‌ماهه ۵۰ گیگ ویژه</code>)\n"
                "خط ۲: حجم به گیگابایت (<code>0</code> = نامحدود)\n"
                "خط ۳: مدت به روز (<code>0</code> = نامحدود)\n"
                "خط ۴: قیمت فروش به تومان (مثلاً <code>145000</code>)\n"
                "خط ۵: قیمت ویژه نماینده به تومان (<code>0</code> = اعمال خودکار تخفیف درصدی نماینده)\n\n"
                "نمونه آماده کپی:\n<code>یک‌ماهه ۵۰ گیگ\n50\n30\n145000\n0</code>",
                reply_markup=cancel_kb("adm:plans"),
            )
            return True

        if data.startswith("adm:plan_style:"):
            style = data.split(":")[2]
            st = self.states.get(0, uid)
            if st and st.name == "adm_plan_pick_style":
                d = st.data
                await self.catalog.create_plan(
                    product_id=int(d["product_id"]),
                    name=d["name"],
                    traffic_gb=float(d["gb"]),
                    duration_days=int(d["days"]),
                    price_toman=int(d["price"]),
                    reseller_price_toman=int(d["rprice"]),
                    button_style=style,
                )
                self.states.clear(0, uid)
                await bot.answer_callback(cb_id, "✅ پلن جدید با دکمه شیشه‌ای رنگی ساخته شد!")
                return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "adm:plans")

        if data.startswith("adm:plan_clone:"):
            pid = int(data.split(":")[2])
            await self.catalog.clone_plan(pid)
            await bot.answer_callback(cb_id, "📋 کپی از پلن ساخته شد!")
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "adm:plans")

        if data.startswith("adm:plan_toggle:"):
            pid = int(data.split(":")[2])
            p = await self.catalog.get_plan(pid)
            if p:
                await self.db.execute("UPDATE plans SET is_active = ? WHERE id = ?", (0 if int(p["is_active"]) else 1, pid))
            await bot.answer_callback(cb_id, "وضعیت پلن تغییر یافت.")
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "adm:plans")

        if data.startswith("adm:plan_del:"):
            pid = int(data.split(":")[2])
            await self.db.execute("DELETE FROM plans WHERE id = ?", (pid,))
            await bot.answer_callback(cb_id, "🗑 پلن حذف شد.")
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "adm:plans")

        if data == "adm:plan_bulk":
            self.states.set(0, uid, "adm_plan_bulk_pct")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "📊 درصد تغییر قیمت تمام پلن‌ها را وارد کنید (مثلاً <code>15</code> برای ۱۵٪ افزایش یا <code>-10</code> برای ۱۰٪ کاهش):",
                reply_markup=cancel_kb("adm:plans"),
            )
            return True

        # ── 6) Bank Cards & Manual Receipt Approval Queue (کارت به کارت تأیید دستی) ──
        if data == "adm:cards":
            cards = await self.db.fetchall("SELECT * FROM bank_cards WHERE bot_id = 0 ORDER BY id ASC")
            rows = [[glassy_btn("➕ افزودن شماره کارت جدید", "adm:card_new", style="success")]]
            for c in cards:
                ic = "🟢" if int(c["is_active"]) else "🔴"
                rows.append(
                    [
                        glassy_btn(f"{ic} {c['card_number']} ({c['holder_name']})", f"adm:card_toggle:{c['id']}", style="primary"),
                        glassy_btn("🗑", f"adm:card_del:{c['id']}", style="danger"),
                    ]
                )
            rows.append([glassy_btn("🔙 بازگشت به مدیریت", "adm:home", style="primary")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"💳 <b>مدیریت کارت‌های بانکی درگاه کارت به کارت ({len(cards)} کارت)</b>\n"
                "در صورت ثبت چند کارت، ربات به صورت چرخشی و بر اساس سقف روزانه بین آن‌ها توزیع انجام می‌دهد:",
                reply_markup=inline_kb(rows),
            )
            return True

        if data == "adm:card_new":
            self.states.set(0, uid, "adm_add_card")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "💳 مشخصات کارت بانکی را در ۴ خط ارسال کنید:\n"
                "خط ۱: شماره کارت ۱۶ رقمی\n"
                "خط ۲: نام و نام خانوادگی صاحب کارت\n"
                "خط ۳: نام بانک\n"
                "خط ۴: سقف واریز روزانه به تومان (<code>0</code> = نامحدود)\n\n"
                "نمونه:\n<code>6037997100001111\nامیر نامدار\nبانک ملی\n50000000</code>",
                reply_markup=cancel_kb("adm:cards"),
            )
            return True

        if data.startswith("adm:card_toggle:"):
            cid = int(data.split(":")[2])
            c = await self.db.fetchone("SELECT * FROM bank_cards WHERE id = ?", (cid,))
            if c:
                await self.db.execute("UPDATE bank_cards SET is_active = ? WHERE id = ?", (0 if int(c["is_active"]) else 1, cid))
            await bot.answer_callback(cb_id)
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "adm:cards")

        if data.startswith("adm:card_del:"):
            cid = int(data.split(":")[2])
            await self.db.execute("DELETE FROM bank_cards WHERE id = ? AND bot_id = 0", (cid,))
            await bot.answer_callback(cb_id, "🗑 کارت حذف شد.")
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "adm:cards")

        if data == "adm:receipts":
            pend = await self.db.fetchall("SELECT * FROM invoices WHERE status = 'pending_review' ORDER BY id ASC LIMIT 8")
            await bot.answer_callback(cb_id)
            if not pend:
                await bot.edit_or_send(chat_id, msg_id, "✅ هیچ فیش منتظر بررسی در صف وجود ندارد!", reply_markup=cancel_kb("adm:home"))
                return True
            for inv in pend:
                dup = "🚨 [رسید تکراری مشکوک] " if int(inv["is_duplicate_hash"]) else ""
                kb = admin_receipt_review_kb(int(inv["id"]), int(inv["user_id"]))
                cap = (
                    f"{dup}🧾 فاکتور <code>{inv['invoice_code']}</code>\n"
                    f"👤 کاربر: <code>{inv['user_id']}</code> | سفارش: <b>{inv['order_type']}</b>\n"
                    f"💵 مبلغ: <b>{format_toman(int(inv['payable_amount']))}</b>"
                )
                if inv.get("receipt_file_id") and int(inv["bot_id"]) == 0:
                    await bot.send_photo_id(chat_id, inv["receipt_file_id"], caption=cap, reply_markup=kb)
                else:
                    await bot.send_message(chat_id, cap, reply_markup=kb)
            return True

        if data.startswith("apay:"):
            parts = data.split(":")
            act = parts[1]
            inv_id = int(parts[2])
            inv = await self.db.fetchone("SELECT * FROM invoices WHERE id = ?", (inv_id,))
            if not inv:
                await bot.answer_callback(cb_id, "فاکتور یافت نشد.", show_alert=True)
                return True

            target_bot = self.orchestrator.bots.get(int(inv["bot_id"])) or bot

            if act == "approve":
                if int(inv["bot_id"]) > 0:
                    await self.user_handlers._settle_reseller_wholesale(int(inv["bot_id"]), inv)
                ok, msg_a, app_inv = await self.payments.approve_invoice_atomic(inv_id, reviewer_id=uid)
                if not ok or not app_inv:
                    await bot.answer_callback(cb_id, msg_a, show_alert=True)
                    return True
                await bot.answer_callback(cb_id, "✅ فیش تأیید و سفارش به‌صورت خودکار تحویل داده شد!")
                await self.user_handlers.complete_approved_invoice_delivery(target_bot, app_inv)
                await bot.send_message(chat_id, f"✅ فاکتور <code>{app_inv['invoice_code']}</code> توسط شما تأیید و برای کاربر ارسال شد.")
                return True

            if act == "edit":
                self.states.set(0, uid, "adm_edit_receipt_amt", {"invoice_id": inv_id})
                await bot.answer_callback(cb_id)
                await bot.send_message(chat_id, f"✏️ مبلغ واقعی واریزشده برای فاکتور <code>{inv['invoice_code']}</code> را به تومان بفرستید:", reply_markup=cancel_kb("adm:home"))
                return True

            if act == "reject":
                self.states.set(0, uid, "adm_reject_receipt_reason", {"invoice_id": inv_id})
                await bot.answer_callback(cb_id)
                await bot.send_message(chat_id, f"❌ علت رد فاکتور <code>{inv['invoice_code']}</code> را بنویسید (برای کاربر ارسال می‌شود):", reply_markup=cancel_kb("adm:home"))
                return True

            if act == "ban":
                ban_uid = int(parts[3])
                await self.payments.reject_invoice(inv_id, reviewer_id=uid, reason="ارسال رسید جعلی و مسدودیت حساب")
                await self.db.execute("UPDATE users SET is_banned = 1, ban_reason = 'رسید جعلی' WHERE user_id = ?", (ban_uid,))
                await bot.answer_callback(cb_id, "🚫 رسید رد شد و کاربر متقلب مسدود گردید!", show_alert=True)
                await target_bot.send_message(ban_uid, "🚫 حساب کاربری شما به دلیل ارسال رسید نامعتبر مسدود گردید.")
                return True

        # ── 7) Reseller Bots Management (مدیریت ربات‌های نمایندگی - پیش‌فرض ۳۵۰ هزار تومان) ──
        if data == "adm:resellers":
            fee = await self.resellers.get_creation_fee()
            def_disc = await self.db.get_int_setting("reseller_default_discount_percent", 20)
            rbots = await self.resellers.list_all_reseller_bots()
            rows = [
                [
                    glassy_btn(f"💰 تغییر هزینه ساخت ({fee:,} ت)", "adm:reseller_fee", style="success"),
                    glassy_btn(f"📉 تخفیف پایه ({def_disc}%)", "adm:reseller_disc", style="primary"),
                ]
            ]
            for rb in rbots[:20]:
                ic = "🟢" if rb["status"] == "active" else "🔴"
                rows.append(
                    [
                        glassy_btn(f"{ic} @{rb['bot_username']} (مالک:{rb['owner_user_id']})", f"adm:rbot_toggle:{rb['id']}", style="primary"),
                    ]
                )
            rows.append([glassy_btn("🔙 بازگشت به مدیریت", "adm:home", style="danger")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"🤖 <b>مدیریت ربات‌های نمایندگی ({len(rbots)} ربات)</b>\n"
                f"🏷 هزینه فعلی ساخت ربات نمایندگی: <b>{format_toman(fee)}</b>\n"
                f"💎 تخفیف پایه همکاری نمایندگان: <b>{def_disc}%</b>",
                reply_markup=inline_kb(rows),
            )
            return True

        if data == "adm:reseller_fee":
            self.states.set(0, uid, "adm_set_setting", {"key": "reseller_bot_fee", "back": "adm:resellers"})
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "💰 مبلغ جدید ساخت ربات نمایندگی را به تومان وارد کنید (مثلاً <code>350000</code>):", reply_markup=cancel_kb("adm:resellers"))
            return True

        if data == "adm:reseller_disc":
            self.states.set(0, uid, "adm_set_setting", {"key": "reseller_default_discount_percent", "back": "adm:resellers"})
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "📉 درصد تخفیف پایه همکاری نمایندگان روی پلن‌ها را وارد کنید (مثلاً <code>20</code>):", reply_markup=cancel_kb("adm:resellers"))
            return True

        if data.startswith("adm:rbot_toggle:"):
            rb_id = int(data.split(":")[2])
            rb = await self.db.fetchone("SELECT * FROM reseller_bots WHERE id = ?", (rb_id,))
            if rb:
                if rb["status"] == "active":
                    await self.db.execute("UPDATE reseller_bots SET status = 'suspended' WHERE id = ?", (rb_id,))
                    await self.orchestrator.stop_bot(rb_id)
                    await bot.answer_callback(cb_id, "⏸ ربات نماینده متوقف شد.")
                else:
                    await self.db.execute("UPDATE reseller_bots SET status = 'active' WHERE id = ?", (rb_id,))
                    await self.orchestrator.start_bot(rb_id, rb["bot_token"], is_mother=False)
                    await bot.answer_callback(cb_id, "▶️ ربات نماینده روشن شد!")
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "adm:resellers")

        # ── 8) Users, Custom Service & Bulk Gifts ──
        if data == "adm:users":
            kb = inline_kb(
                [
                    [glassy_btn("🔍 جستجوی کاربر / سرویس / فاکتور", "adm:user_search", style="primary")],
                    [
                        glassy_btn("➕ شارژ / کسر کیف پول کاربر", "adm:user_wallet", style="success"),
                        glassy_btn("🚫 مسدود / رفع مسدودیت کاربر", "adm:user_ban", style="danger"),
                    ],
                    [
                        glassy_btn("⚡ ساخت سرویس دستی رایگان", "adm:make_custom_svc", style="primary"),
                        glassy_btn("🎁 هدیه همگانی (روز/حجم/موجودی)", "adm:bulk_gift", style="success"),
                    ],
                    [glassy_btn("🔙 بازگشت به مدیریت", "adm:home")],
                ]
            )
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "👥 <b>مدیریت کاربران، سرویس‌ها و هدایای همگانی</b>", reply_markup=kb)
            return True

        if data == "adm:user_search":
            self.states.set(0, uid, "adm_omni_search")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "🔍 آیدی عددی، یوزرنیم تلگرام، نام کاربری کانفیگ یا کد فاکتور را ارسال کنید:", reply_markup=cancel_kb("adm:users"))
            return True

        if data == "adm:user_wallet":
            self.states.set(0, uid, "adm_wallet_adjust")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "💰 آیدی عددی کاربر و مبلغ (مثبت برای افزایش، منفی برای کسر) را در یک خط بفرستید:\nمثال: <code>123456789 200000</code>",
                reply_markup=cancel_kb("adm:users"),
            )
            return True

        if data == "adm:user_ban":
            self.states.set(0, uid, "adm_toggle_ban_uid")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "🚫 آیدی عددی کاربر را جهت مسدودسازی یا رفع مسدودیت ارسال کنید:", reply_markup=cancel_kb("adm:users"))
            return True

        if data == "adm:make_custom_svc":
            panels = await self.panel_mgr.list_panels(active_only=True)
            if not panels:
                await bot.answer_callback(cb_id, "ابتدا یک پنل فعال ثبت کنید!", show_alert=True)
                return True
            rows = [[glassy_btn(f"🖥 {p['name']}", f"adm:custom_svc_p:{p['id']}", style="primary")] for p in panels]
            rows.append([glassy_btn("🔙 بازگشت", "adm:users", style="danger")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "⚡ ساخت سرویس دستی ادمین — سرور را انتخاب کنید:", reply_markup=inline_kb(rows))
            return True

        if data.startswith("adm:custom_svc_p:"):
            pid = int(data.split(":")[2])
            self.states.set(0, uid, "adm_create_manual_svc", {"panel_id": pid})
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "⚡ فرمت ارسال: <code>USER_ID GB DAYS</code>\nمثال (تحویل ۵۰ گیگ ۳۰ روزه به کاربر): <code>123456789 50 30</code>",
                reply_markup=cancel_kb("adm:users"),
            )
            return True

        if data == "adm:bulk_gift":
            self.states.set(0, uid, "adm_bulk_wallet_gift")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "🎁 مبلغ هدیه همگانی که می‌خواهید به کیف پول تمام کاربران فعال ربات اضافه شود را به تومان بفرستید (مثلاً <code>10000</code>):",
                reply_markup=cancel_kb("adm:users"),
            )
            return True

        # ── 9) Marketing (Coupons, Gift Cards, Flash Sale, USD Rate, Cashback) ──
        if data == "adm:marketing":
            usd = await self.db.get_int_setting("usd_rate", 85_000)
            flash = await self.db.get_int_setting("flash_sale_percent", 0)
            cb_p = await self.db.get_int_setting("cashback_percent", 2)
            kb = inline_kb(
                [
                    [
                        glassy_btn("🎟 ساخت کد تخفیف جدید", "adm:new_coupon", style="success"),
                        glassy_btn("🎁 ساخت کارت هدیه", "adm:new_gift", style="success"),
                    ],
                    [
                        glassy_btn(f"🔥 جشنواره فروش ویژه ({flash}%)", "adm:set_flash", style="primary"),
                        glassy_btn(f"💵 نرخ دلار ({usd:,} ت)", "adm:set_usd", style="primary"),
                    ],
                    [glassy_btn(f"💸 درصد کش‌بک خرید ({cb_p}%)", "adm:set_cashback")],
                    [glassy_btn("🔙 بازگشت به مدیریت", "adm:home", style="danger")],
                ]
            )
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "🎟 <b>ابزارهای بازاریابی، تخفیف و وفاداری مشتریان</b>", reply_markup=kb)
            return True

        if data == "adm:new_coupon":
            self.states.set(0, uid, "adm_create_coupon")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "🎟 ساخت کد تخفیف:\nفرمت ارسال: <code>CODE TYPE(percent/fixed) VALUE MAX_USES</code>\n"
                "مثال ۲۰ درصد: <code>NOROOZ percent 20 100</code>\n"
                "مثال ۳۰ هزار تومان ثابت: <code>VIP30 fixed 30000 50</code>",
                reply_markup=cancel_kb("adm:marketing"),
            )
            return True

        if data == "adm:new_gift":
            self.states.set(0, uid, "adm_create_gift")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "🎁 مبلغ کارت هدیه و تعداد کدها را بفرستید (مثال ۵ کارت ۱۰۰ هزار تومانی: <code>100000 5</code>):", reply_markup=cancel_kb("adm:marketing"))
            return True

        if data == "adm:set_flash":
            self.states.set(0, uid, "adm_set_setting", {"key": "flash_sale_percent", "back": "adm:marketing"})
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "🔥 درصد تخفیف جشنواره همگانی را وارد کنید (<code>0</code> برای غیرفعال شدن):", reply_markup=cancel_kb("adm:marketing"))
            return True

        if data == "adm:set_usd":
            self.states.set(0, uid, "adm_set_setting", {"key": "usd_rate", "back": "adm:marketing"})
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "💵 نرخ روز دلار به تومان را وارد کنید:", reply_markup=cancel_kb("adm:marketing"))
            return True

        if data == "adm:set_cashback":
            self.states.set(0, uid, "adm_set_setting", {"key": "cashback_percent", "back": "adm:marketing"})
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "💸 درصد کش‌بک خودکار پس از هر خرید را وارد کنید:", reply_markup=cancel_kb("adm:marketing"))
            return True

        # ── 10) Support Tickets, Targeted Broadcast, Force-Join, Switches, Texts, Admins & Backup ──
        if data == "adm:tickets":
            tkts = await self.db.fetchall("SELECT * FROM tickets WHERE bot_id = 0 AND status = 'open' ORDER BY id ASC LIMIT 10")
            rows = [
                [glassy_btn(f"🎫 #{t['id']} [{t['department']}] کاربر {t['user_id']}", f"adm:tkt_reply:{t['id']}", style="primary")]
                for t in tkts
            ]
            rows.append([glassy_btn("🔙 بازگشت به مدیریت", "adm:home", style="danger")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"🎧 <b>تیکت‌های باز پشتیبانی ({len(tkts)} تیکت)</b>",
                reply_markup=inline_kb(rows),
            )
            return True

        if data.startswith("adm:tkt_reply:"):
            tid = int(data.split(":")[2])
            msgs = await self.db.fetchall("SELECT * FROM ticket_messages WHERE ticket_id = ? ORDER BY id DESC LIMIT 5", (tid,))
            hist = "\n".join(f"• {m['message_text']}" for m in reversed(msgs))
            self.states.set(0, uid, "adm_reply_ticket", {"ticket_id": tid})
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                f"🎫 <b>پاسخ به تیکت #{tid}</b>\nپیام‌های اخیر:\n{hist}\n\n✍️ پاسخ خود را بنویسید:",
                reply_markup=cancel_kb("adm:tickets"),
            )
            return True

        if data == "adm:broadcast":
            kb = inline_kb(
                [
                    [glassy_btn("📣 ارسال به همه کاربران", "adm:bc:all", style="primary")],
                    [
                        glassy_btn("🛒 فقط خریداران", "adm:bc:buyers", style="success"),
                        glassy_btn("🆕 کاربران بدون خرید", "adm:bc:non_buyers"),
                    ],
                    [glassy_btn("🤖 فقط مالکان ربات نمایندگی", "adm:bc:resellers", style="primary")],
                    [glassy_btn("🔙 بازگشت", "adm:home", style="danger")],
                ]
            )
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "📣 <b>ارسال پیام همگانی هوشمند و هدفمند</b>\nجامعه هدف پیام را انتخاب کنید:", reply_markup=kb)
            return True

        if data.startswith("adm:bc:"):
            target = data.split(":")[2]
            self.states.set(0, uid, "adm_broadcast_send", {"target": target})
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, f"📣 متن پیام همگانی (با فرمت HTML مجاز) را برای گروه <b>{target}</b> ارسال کنید:", reply_markup=cancel_kb("adm:broadcast"))
            return True

        if data == "adm:channels":
            chs = await self.db.fetchall("SELECT * FROM force_channels WHERE bot_id = 0")
            rows = [[glassy_btn("➕ افزودن کانال جوین اجباری", "adm:ch_add", style="success")]]
            for c in chs:
                rows.append([glassy_btn(f"🗑 حذف {c['title']} ({c['chat_id']})", f"adm:ch_del:{c['id']}", style="danger")])
            rows.append([glassy_btn("🔙 بازگشت", "adm:home", style="primary")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, f"📢 <b>مدیریت کانال‌های جوین اجباری ({len(chs)} کانال)</b>", reply_markup=inline_kb(rows))
            return True

        if data == "adm:ch_add":
            self.states.set(0, uid, "adm_add_channel")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "📢 اطلاعات کانال را در ۳ خط بفرستید (ابتدا ربات را در کانال ادمین کنید):\n"
                "خط ۱: آیدی کانال (مثلاً <code>@mychannel</code> یا <code>-100123456789</code>)\n"
                "خط ۲: عنوان دکمه (مثلاً <code>کانال اطلاع‌رسانی</code>)\n"
                "خط ۳: لینک عضویت (مثلاً <code>https://t.me/mychannel</code>)",
                reply_markup=cancel_kb("adm:channels"),
            )
            return True

        if data.startswith("adm:ch_del:"):
            cid = int(data.split(":")[2])
            await self.db.execute("DELETE FROM force_channels WHERE id = ? AND bot_id = 0", (cid,))
            await bot.answer_callback(cb_id, "حذف شد.")
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "adm:channels")

        if data == "adm:switches":
            rows = []
            for key, label in FEATURE_SWITCHES:
                on = await self.db.get_bool_setting(key, False)
                ic = "🟢 روشن" if on else "🔴 خاموش"
                st_c = "success" if on else "danger"
                rows.append([glassy_btn(f"{label}: {ic}", f"adm:sw_toggle:{key}", style=st_c)])
            rows.append([glassy_btn("🔙 بازگشت به مدیریت", "adm:home", style="primary")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "🎛 <b>کلیدهای روشن/خاموش آنی امکانات ربات</b>\nروی هر قابلیت کلیک کنید تا تغییر وضعیت دهد:", reply_markup=inline_kb(rows))
            return True

        if data.startswith("adm:sw_toggle:"):
            key = data.split(":")[2]
            cur = await self.db.get_bool_setting(key, False)
            await self.db.set_setting(key, "0" if cur else "1", bot_id=0)
            await bot.answer_callback(cb_id, "تغییر اعمال شد ✅")
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "adm:switches")

        if data == "adm:content":
            kb = inline_kb(
                [
                    [
                        glassy_btn("🏷 نام برند فروشگاه", "adm:txt:brand_name", style="primary"),
                        glassy_btn("👋 متن خوش‌آمدگویی (/start)", "adm:txt:welcome_text", style="primary"),
                    ],
                    [
                        glassy_btn("📜 متن قوانین خرید", "adm:txt:rules_text"),
                        glassy_btn("🎧 آیدی پشتیبانی (@)", "adm:txt:support_username"),
                    ],
                    [
                        glassy_btn("💳 راهنمای کارت‌به‌کارت", "adm:txt:card_receipt_help"),
                        glassy_btn("📢 چت‌آیدی گروه گزارش", "adm:txt:report_chat_id"),
                    ],
                    [glassy_btn("➕ افزودن سوال به FAQ", "adm:faq_add", style="success")],
                    [glassy_btn("🔙 بازگشت به مدیریت", "adm:home", style="danger")],
                ]
            )
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "✏️ <b>شخصی‌سازی متون، پشتیبانی، گزارش و سوالات متداول</b>", reply_markup=kb)
            return True

        if data.startswith("adm:txt:"):
            key = data.split(":")[2]
            cur_v = await self.db.get_setting(key, "")
            self.states.set(0, uid, "adm_set_setting_raw", {"key": key, "back": "adm:content"})
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, f"✏️ مقدار فعلی:\n<code>{cur_v}</code>\n\nمقدار جدید را ارسال کنید:", reply_markup=cancel_kb("adm:content"))
            return True

        if data == "adm:faq_add":
            self.states.set(0, uid, "adm_add_faq")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "❓ در خط اول <b>سوال</b> و در خطوط بعدی <b>پاسخ</b> را ارسال کنید:", reply_markup=cancel_kb("adm:content"))
            return True

        if data == "adm:admins":
            if uid != self.owner_id:
                await bot.answer_callback(cb_id, "فقط مالک اصلی به مدیریت ادمین‌ها دسترسی دارد.", show_alert=True)
                return True
            adms = await self.db.fetchall("SELECT * FROM admins")
            rows = [[glassy_btn("➕ افزودن ادمین کمکی جدید", "adm:admin_add", style="success")]]
            for a in adms:
                rows.append([glassy_btn(f"🗑 حذف ادمین {a['user_id']} ({a['title']})", f"adm:admin_del:{a['user_id']}", style="danger")])
            rows.append([glassy_btn("🔙 بازگشت", "adm:home", style="primary")])
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, f"👮 <b>مدیریت ادمین‌های ربات ({len(adms)} ادمین)</b>", reply_markup=inline_kb(rows))
            return True

        if data == "adm:admin_add" and uid == self.owner_id:
            self.states.set(0, uid, "adm_add_subadmin")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "👮 آیدی عددی ادمین جدید و لقب او را بفرستید (مثال: <code>987654321 ادمین مالی</code>):", reply_markup=cancel_kb("adm:admins"))
            return True

        if data.startswith("adm:admin_del:") and uid == self.owner_id:
            aid = int(data.split(":")[2])
            await self.db.execute("DELETE FROM admins WHERE user_id = ?", (aid,))
            await bot.answer_callback(cb_id, "ادمین حذف شد.")
            return await self.handle_callback(bot, cb_id, chat_id, msg_id, user, "adm:admins")

        if data == "adm:system":
            uptime_h = max(0, int(time.time()) - self._boot_ts) // 3600
            uptime_m = (max(0, int(time.time()) - self._boot_ts) % 3600) // 60
            db_kb = round(self.db.db_path.stat().st_size / 1024, 1) if self.db.db_path.exists() else 0
            kb = inline_kb(
                [
                    [
                        glassy_btn("💾 دریافت آنی فایل بکاپ دیتابیس", "adm:backup_now", style="success"),
                        glassy_btn("♻️ بازیابی دیتابیس (Restore)", "adm:restore_db", style="primary"),
                    ],
                    [glassy_btn("🔄 راهنمای دستور آپدیت سرور", "adm:update_help", style="primary")],
                    [glassy_btn("🔙 بازگشت به مدیریت", "adm:home", style="danger")],
                ]
            )
            txt = (
                f"💾 <b>وضعیت سیستم، بکاپ و بروزرسانی</b>\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"🤖 نسخه ربات: <b>v{__version__}</b>\n"
                f"🐍 نسخه پایتون: <code>{platform.python_version()}</code>\n"
                f"⏱ آپتایم ربات: <b>{uptime_h} ساعت و {uptime_m} دقیقه</b>\n"
                f"🗄 حجم دیتابیس: <b>{db_kb} KB</b>\n"
                f"🤖 تعداد بات‌های فعال همزمان: <b>{len(self.orchestrator.bots)}</b>"
            )
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, txt, reply_markup=kb)
            return True

        if data == "adm:backup_now":
            await bot.answer_callback(cb_id, "💾 در حال تهیه نسخه پشتیبان...")
            bkp: Path = await self.db.create_backup_file(ROOT_DIR / "backups")
            await bot.send_document_bytes(
                chat_id,
                bkp.read_bytes(),
                filename=bkp.name,
                caption=f"✅ بکاپ کامل دیتابیس آماده شد!\n📅 تاریخ: {format_jalali(time.time())}",
            )
            return True

        if data == "adm:restore_db" and uid == self.owner_id:
            self.states.set(0, uid, "adm_await_restore_file")
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(chat_id, msg_id, "♻️ فایل بکاپ <code>.db</code> را همین‌جا ارسال نمایید تا دیتابیس بازیابی شود:", reply_markup=cancel_kb("adm:system"))
            return True

        if data == "adm:update_help":
            await bot.answer_callback(cb_id)
            await bot.edit_or_send(
                chat_id,
                msg_id,
                "🚀 <b>راهنمای ارتقاء و آپدیت تک‌دستوری روی سرور:</b>\n\n"
                "هر زمان آپدیت جدیدی به مخزن گیت‌هاب اضافه شد، کافیست در ترمینال سرور دستور زیر را وارد کنید:\n\n"
                "<code>vpnbot update</code>\n\n"
                "✅ این دستور به‌صورت خودکار از دیتابیس شما بکاپ گرفته، آخرین کد را از گیت‌هاب دریافت کرده، مهاجرت دیتابیس را انجام داده و ربات را بدون از دست رفتن اطلاعات ری‌استارت می‌کند!",
                reply_markup=cancel_kb("adm:system"),
            )
            return True

        return False

    # ── Admin Multi-Step Wizard Message Handler ──
    async def handle_state_message(
        self,
        bot: TelegramBotClient,
        chat_id: int,
        user: dict[str, Any],
        message: dict[str, Any],
    ) -> bool:
        uid = int(user["user_id"])
        if bot.bot_id != 0 or not await self.check_permission(uid):
            return False
        st = self.states.get(0, uid)
        if not st or not st.name.startswith("adm_"):
            return False

        raw_text = (message.get("text") or "").strip()
        text = to_english_digits(raw_text)

        # ── Panel Creation Wizard (Pasargad / 3X-UI / Alireza / Mirza) ──
        if st.name == "adm_panel_name":
            self.states.set(0, uid, "adm_panel_url", {**st.data, "name": raw_text[:40]})
            ptype = st.data["panel_type"]
            ex = {
                "pasargad": "https://panel.domain.com:8000",
                "3xui": "https://panel.domain.com:2053/mypath",
                "alireza": "http://1.2.3.4:54321",
                "mirza": "https://bot.domain.com/api/service.php",
            }.get(ptype, "https://panel.domain.com")
            await bot.send_message(
                chat_id,
                f"۲️⃣ <b>آدرس کامل پنل (URL)</b> را بدون اسلش انتهایی ارسال کنید:\nمثال: <code>{ex}</code>",
                reply_markup=cancel_kb("adm:panels"),
            )
            return True

        if st.name == "adm_panel_url":
            url = raw_text.strip().rstrip("/")
            ptype = st.data["panel_type"]
            self.states.set(0, uid, "adm_panel_auth", {**st.data, "url": url})
            if ptype == "mirza":
                prompt = "۳️⃣ <b>توکن API پنل میرزا</b> را ارسال کنید:"
            elif ptype == "3xui":
                prompt = (
                    "۳️⃣ اطلاعات احراز هویت پنل <b>3X-UI</b> را ارسال کنید:\n"
                    "• اگر از نسخه ۳ با توکن استفاده می‌کنید فقط <b>API Token</b> را بفرستید.\n"
                    "• یا نام کاربری و رمز عبور را با دو نقطه بفرستید: <code>admin:password</code>"
                )
            elif ptype == "pasargad":
                prompt = (
                    "۳️⃣ اطلاعات احراز هویت پنل <b>پاسارگاد</b> را ارسال کنید:\n"
                    "• نام کاربری و رمز عبور ادمین با دو نقطه: <code>admin:password</code>\n"
                    "• یا مستقیماً <b>API Key / Bearer Token</b> را ارسال کنید:"
                )
            else:
                prompt = "۳️⃣ نام کاربری و رمز عبور پنل <b>علیرضا</b> را با دو نقطه بفرستید:\nمثال: <code>admin:password</code>"
            await bot.send_message(chat_id, prompt, reply_markup=cancel_kb("adm:panels"))
            return True

        if st.name == "adm_panel_auth":
            auth = raw_text.strip()
            uname, pwd, tok = "", "", ""
            if ":" in auth and len(auth.split(":", 1)[0]) < 32 and " " not in auth:
                uname, pwd = auth.split(":", 1)
            else:
                tok = auth
            self.states.set(
                0,
                uid,
                "adm_panel_sub_and_ib",
                {**st.data, "username": uname.strip(), "password": pwd.strip(), "api_token": tok.strip()},
            )
            await bot.send_message(
                chat_id,
                "۴️⃣ <b>گام آخر:</b> در خط اول <b>شناسه Inbound / Group پیش‌فرض</b> (مثلاً <code>1</code>) "
                "و در خط دوم (اختیاری) <b>آدرس پایه لینک ساب</b> (مثلاً <code>https://sub.domain.com/sub</code> یا <code>0</code> برای پیش‌فرض) را ارسال کنید:\n\n"
                "مثال ساده:\n<code>1\n0</code>",
                reply_markup=cancel_kb("adm:panels"),
            )
            return True

        if st.name == "adm_panel_sub_and_ib":
            lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
            def_ib = lines[0] if lines else "1"
            sub_u = lines[1].rstrip("/") if len(lines) >= 2 and lines[1] != "0" else ""
            d = st.data
            self.states.clear(0, uid)

            pid = await self.db.execute(
                """INSERT INTO panels(
                       name, panel_type, url, sub_url, username, password, api_token,
                       default_inbound_id, is_active, created_at
                   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)""",
                (
                    d["name"],
                    d["panel_type"],
                    d["url"],
                    sub_u,
                    d["username"],
                    d["password"],
                    d["api_token"],
                    def_ib,
                    int(time.time()),
                ),
            )
            wait = await bot.send_message(chat_id, "🔌 پنل ثبت شد! در حال تست زنده اتصال به سرور...")
            health = await self.panel_mgr.check_panel_health(pid)
            res_txt = (
                f"✅ <b>پنل «{d['name']}» با موفقیت ثبت شد!</b>\n\n"
                f"📡 نتیجه تست زنده: {health.message}\n"
                + (f"⚡ پینگ سرور: <b>{health.ping_ms} ms</b>" if health.ok else "⚠️ می‌توانید مشخصات پنل را بررسی یا مجدداً تست کنید.")
            )
            await bot.edit_or_send(
                chat_id,
                (wait.get("result") or {}).get("message_id"),
                res_txt,
                reply_markup=inline_kb([[glassy_btn("🖥 مشاهده پنل", f"adm:panel_view:{pid}", style="primary")]]),
            )
            return True

        if st.name == "adm_panel_set_cap":
            if text.isdigit():
                pid = int(st.data["panel_id"])
                await self.db.execute("UPDATE panels SET max_configs = ? WHERE id = ?", (int(text), pid))
                self.states.clear(0, uid)
                await bot.send_message(chat_id, "✅ سقف ظرفیت پنل ذخیره شد.", reply_markup=cancel_kb(f"adm:panel_view:{pid}"))
            return True

        # ── Category Creation Wizard ──
        if st.name == "adm_cat_title":
            self.states.set(0, uid, "adm_cat_emoji_desc", {"title": raw_text[:50]})
            await bot.send_message(
                chat_id,
                "۲️⃣ در خط اول <b>ایموجی دسته</b> (مثلاً <code>🇩🇪</code>) و در خط دوم (اختیاری) <b>توضیح کوتاه</b> را بفرستید:",
                reply_markup=cancel_kb("adm:cats"),
            )
            return True

        if st.name == "adm_cat_emoji_desc":
            lines = raw_text.splitlines()
            emoji = lines[0].strip()[:8] if lines else "🌐"
            desc = "\n".join(lines[1:]).strip() if len(lines) > 1 else ""
            self.states.set(0, uid, "adm_cat_pick_style", {**st.data, "emoji": emoji, "desc": desc})
            await bot.send_message(
                chat_id,
                "۳️⃣ <b>رنگ دکمه شیشه‌ای</b> این دسته‌بندی را از آخرین مستندات تلگرام انتخاب کنید:",
                reply_markup=button_style_picker_kb("adm:cat_style"),
            )
            return True

        # ── Product Creation Wizard ──
        if st.name == "adm_prod_details":
            lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
            if len(lines) < 2:
                await bot.send_message(chat_id, "⚠️ حداقل نام محصول (خط ۱) و شناسه اینباند (خط ۲) الزامی است:")
                return True
            raw_lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
            name = raw_lines[0][:60]
            ib_id = lines[1]
            ip_lim = int(lines[2]) if len(lines) >= 3 and lines[2].isdigit() else 2
            on_h = 1 if (len(lines) >= 4 and lines[3] == "1") else 0
            await self.catalog.create_product(
                category_id=int(st.data["category_id"]),
                panel_id=int(st.data["panel_id"]),
                name=name,
                inbound_id=ib_id,
                ip_limit=ip_lim,
                on_hold=on_h,
            )
            self.states.clear(0, uid)
            await bot.send_message(
                chat_id,
                f"✅ محصول <b>{name}</b> با موفقیت ساخته شد! اکنون می‌توانید برای آن پلن تعریف کنید.",
                reply_markup=inline_kb(
                    [
                        [glassy_btn("💎 ساخت پلن برای این محصول", "adm:plan_new", style="success")],
                        [glassy_btn("📦 لیست محصولات", "adm:prods", style="primary")],
                    ]
                ),
            )
            return True

        # ── Plan Creation Wizard ──
        if st.name == "adm_plan_details":
            lines = [ln.strip().replace(",", "") for ln in text.splitlines() if ln.strip()]
            raw_lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
            if len(lines) < 4:
                await bot.send_message(chat_id, "⚠️ لطفاً حداقل ۴ خط (نام، حجم، روز، قیمت) را ارسال کنید:")
                return True
            try:
                gb = float(lines[1])
                days = int(lines[2])
                price = int(lines[3])
                rprice = int(lines[4]) if len(lines) >= 5 else 0
            except ValueError:
                await bot.send_message(chat_id, "⚠️ مقادیر حجم، روز و قیمت باید عدد باشند.")
                return True

            self.states.set(
                0,
                uid,
                "adm_plan_pick_style",
                {
                    "product_id": st.data["product_id"],
                    "name": raw_lines[0][:60],
                    "gb": gb,
                    "days": days,
                    "price": price,
                    "rprice": rprice,
                },
            )
            await bot.send_message(
                chat_id,
                "🎨 <b>رنگ دکمه شیشه‌ای</b> این پلن را در فروشگاه انتخاب نمایید:",
                reply_markup=button_style_picker_kb("adm:plan_style"),
            )
            return True

        if st.name == "adm_plan_bulk_pct":
            try:
                pct = float(text)
            except ValueError:
                await bot.send_message(chat_id, "⚠️ عدد معتبر وارد کنید (مثلاً 10 یا -15):")
                return True
            cnt = await self.catalog.bulk_adjust_prices(pct)
            self.states.clear(0, uid)
            await bot.send_message(chat_id, f"✅ قیمت <b>{cnt} پلن</b> به میزان <b>{pct:g}%</b> بروزرسانی شد!", reply_markup=cancel_kb("adm:plans"))
            return True

        # ── Add Bank Card & Receipt Edit/Reject ──
        if st.name == "adm_add_card":
            lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
            raw_lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
            if len(lines) < 2:
                await bot.send_message(chat_id, "⚠️ حداقل شماره کارت و نام صاحب حساب را در ۲ خط بفرستید:")
                return True
            cnum = lines[0].replace("-", "").replace(" ", "")
            holder = raw_lines[1]
            bank = raw_lines[2] if len(raw_lines) >= 3 else "بانک"
            dlim = int(lines[3].replace(",", "")) if len(lines) >= 4 and lines[3].replace(",", "").isdigit() else 0
            await self.db.execute(
                "INSERT INTO bank_cards(bot_id, card_number, holder_name, bank_name, daily_limit, is_active, created_at) VALUES (0, ?, ?, ?, ?, 1, ?)",
                (cnum, holder, bank, dlim, int(time.time())),
            )
            self.states.clear(0, uid)
            await bot.send_message(chat_id, "✅ کارت بانکی با موفقیت به درگاه کارت‌به‌کارت اضافه شد!", reply_markup=cancel_kb("adm:cards"))
            return True

        if st.name == "adm_edit_receipt_amt":
            clean = text.replace(",", "")
            if not clean.isdigit():
                await bot.send_message(chat_id, "⚠️ عدد معتبر وارد کنید:")
                return True
            inv_id = int(st.data["invoice_id"])
            self.states.clear(0, uid)
            ok, msg_a, app_inv = await self.payments.approve_invoice_atomic(inv_id, reviewer_id=uid, override_amount=int(clean))
            if ok and app_inv:
                tbot = self.orchestrator.bots.get(int(app_inv["bot_id"])) or bot
                await self.user_handlers.complete_approved_invoice_delivery(tbot, app_inv)
                await bot.send_message(chat_id, f"✅ مبلغ فاکتور به {int(clean):,} تومان اصلاح و سفارش تحویل داده شد!")
            else:
                await bot.send_message(chat_id, msg_a)
            return True

        if st.name == "adm_reject_receipt_reason":
            inv_id = int(st.data["invoice_id"])
            self.states.clear(0, uid)
            ok, rej_inv, banned = await self.payments.reject_invoice(inv_id, reviewer_id=uid, reason=raw_text)
            if ok and rej_inv:
                tbot = self.orchestrator.bots.get(int(rej_inv["bot_id"])) or bot
                await tbot.send_message(
                    int(rej_inv["user_id"]),
                    f"❌ رسید پرداخت فاکتور <code>{rej_inv['invoice_code']}</code> تأیید نشد.\n📝 علت: <b>{raw_text}</b>",
                )
                await bot.send_message(
                    chat_id,
                    f"✅ رسید رد شد و به کاربر اطلاع داده شد." + ("\n🚫 (کاربر به دلیل ۳ رسید خطا خودکار مسدود شد)" if banned else ""),
                )
            return True

        # ── Generic Settings, Users, Coupons, Tickets, Broadcast, Restore ──
        if st.name in ("adm_set_setting", "adm_set_setting_raw"):
            key = st.data["key"]
            back = st.data.get("back", "adm:home")
            val = text.replace(",", "").strip() if st.name == "adm_set_setting" else raw_text
            await self.db.set_setting(key, val, bot_id=0)
            self.states.clear(0, uid)
            await bot.send_message(chat_id, f"✅ تنظیمات <code>{key}</code> با موفقیت ذخیره شد!", reply_markup=cancel_kb(back))
            return True

        if st.name == "adm_omni_search":
            self.states.clear(0, uid)
            q = text.strip()
            u = await self.db.fetchone(
                "SELECT * FROM users WHERE CAST(user_id AS TEXT) = ? OR LOWER(username) = LOWER(?) LIMIT 1",
                (q, q.lstrip("@")),
            )
            svc = await self.db.fetchone("SELECT * FROM services WHERE client_username = ? LIMIT 1", (q,))
            inv = await self.db.fetchone("SELECT * FROM invoices WHERE UPPER(invoice_code) = UPPER(?) LIMIT 1", (q,))
            out = ["🔍 <b>نتیجه جستجو:</b>\n"]
            if u:
                out.append(
                    f"👤 کاربر: <code>{u['user_id']}</code> (@{u['username']})\n"
                    f"💰 موجودی: {format_toman(int(u['wallet_balance']))} | خرید کل: {format_toman(int(u['total_spent']))}\n"
                    f"🚫 وضعیت مسدودی: {'بله' if int(u['is_banned']) else 'خیر'}"
                )
            if svc:
                out.append(f"📦 سرویس: <code>{svc['client_username']}</code> | مالک: <code>{svc['user_id']}</code> | وضعیت: {svc['status']}")
            if inv:
                out.append(f"🧾 فاکتور: <code>{inv['invoice_code']}</code> | کاربر: <code>{inv['user_id']}</code> | مبلغ: {format_toman(int(inv['payable_amount']))} | {inv['status']}")
            if len(out) == 1:
                out.append("❌ موردی یافت نشد.")
            await bot.send_message(chat_id, "\n\n".join(out), reply_markup=cancel_kb("adm:users"))
            return True

        if st.name == "adm_wallet_adjust":
            parts = text.replace(",", "").split()
            if len(parts) < 2 or not parts[0].isdigit():
                await bot.send_message(chat_id, "⚠️ فرمت صحیح: <code>123456789 150000</code> یا <code>123456789 -50000</code>")
                return True
            t_uid = int(parts[0])
            amt = int(parts[1])
            _, new_b = await self.db.adjust_wallet(
                user_id=t_uid,
                amount=amt,
                tx_type="admin_adjust",
                description="تعدیل موجودی توسط مدیریت",
                bot_id=0,
                allow_negative=True,
            )
            self.states.clear(0, uid)
            await bot.send_message(chat_id, f"✅ موجودی کاربر <code>{t_uid}</code> بروزرسانی شد! موجودی جدید: <b>{format_toman(new_b)}</b>", reply_markup=cancel_kb("adm:users"))
            await bot.send_message(t_uid, f"🔔 موجودی کیف پول شما توسط مدیریت تغییر یافت.\n💰 موجودی فعلی: <b>{format_toman(new_b)}</b>")
            return True

        if st.name == "adm_toggle_ban_uid":
            if not text.isdigit():
                await bot.send_message(chat_id, "⚠️ آیدی عددی معتبر بفرستید:")
                return True
            t_uid = int(text)
            u = await self.db.fetchone("SELECT is_banned FROM users WHERE bot_id = 0 AND user_id = ?", (t_uid,))
            nv = 0 if (u and int(u["is_banned"])) else 1
            await self.db.execute("UPDATE users SET is_banned = ? WHERE user_id = ?", (nv, t_uid))
            self.states.clear(0, uid)
            await bot.send_message(chat_id, f"✅ کاربر <code>{t_uid}</code> {'مسدود شد 🚫' if nv else 'رفع مسدودیت شد 🟢'}!", reply_markup=cancel_kb("adm:users"))
            return True

        if st.name == "adm_create_manual_svc":
            parts = text.split()
            if len(parts) < 3 or not parts[0].isdigit():
                await bot.send_message(chat_id, "⚠️ فرمت صحیح: <code>USER_ID GB DAYS</code>")
                return True
            t_uid, gb, days = int(parts[0]), float(parts[1]), int(parts[2])
            pid = int(st.data["panel_id"])
            uname = generate_service_username(prefix="vip", user_id=t_uid)
            res, chosen = await self.panel_mgr.provision_with_failover(pid, 0, uname, gb, days, note=f"admin_gift:{uid}")
            self.states.clear(0, uid)
            if not res.success or not chosen:
                await bot.send_message(chat_id, f"❌ خطا در ساخت سرویس روی پنل: {res.error}", reply_markup=cancel_kb("adm:users"))
                return True
            now = int(time.time())
            import json as _json
            sid = await self.db.execute(
                """INSERT INTO services(
                       bot_id, user_id, panel_id, client_username, client_uuid, sub_id, inbound_id,
                       alias_name, traffic_gb, duration_days, expire_ts, subscription_url, configs_json, status, created_at, updated_at
                   ) VALUES (0, ?, ?, ?, ?, ?, ?, 'سرویس اختصاصی مدیریت', ?, ?, ?, ?, ?, 'active', ?, ?)""",
                (t_uid, int(chosen["id"]), res.username, res.client_uuid, res.sub_id, str(chosen["default_inbound_id"]), gb, days, res.expire_ts, res.subscription_url, _json.dumps(res.configs), now, now),
            )
            svc = await self.db.fetchone("SELECT * FROM services WHERE id = ?", (sid,))
            card = self.orders.format_service_card(svc or {}, chosen["name"], header="🎁 <b>سرویس اختصاصی ساخته شد</b>")
            await bot.send_message(chat_id, card, reply_markup=cancel_kb("adm:users"))
            await bot.send_message(t_uid, card)
            return True

        if st.name == "adm_bulk_wallet_gift":
            clean = text.replace(",", "")
            if not clean.isdigit() or int(clean) <= 0:
                await bot.send_message(chat_id, "⚠️ مبلغ عددی مثبت وارد کنید:")
                return True
            amt = int(clean)
            users = await self.db.fetchall("SELECT user_id FROM users WHERE bot_id = 0 AND is_banned = 0")
            for u_row in users:
                await self.db.adjust_wallet(int(u_row["user_id"]), amt, "bulk_gift", "هدیه همگانی مدیریت", bot_id=0)
            self.states.clear(0, uid)
            await bot.send_message(chat_id, f"🎁 مبلغ <b>{amt:,} تومان</b> به کیف پول <b>{len(users)} کاربر</b> اضافه شد!", reply_markup=cancel_kb("adm:users"))
            return True

        if st.name == "adm_create_coupon":
            parts = text.split()
            if len(parts) < 3:
                await bot.send_message(chat_id, "⚠️ فرمت صحیح: <code>CODE percent 20 100</code>")
                return True
            code = parts[0].upper()
            dtype = "fixed" if parts[1].lower() == "fixed" else "percent"
            val = int(parts[2])
            m_u = int(parts[3]) if len(parts) >= 4 and parts[3].isdigit() else 100
            await self.db.execute(
                """INSERT OR REPLACE INTO coupons(bot_id, code, discount_type, discount_value, max_uses, per_user_limit, is_active, created_at)
                   VALUES (0, ?, ?, ?, ?, 1, 1, ?)""",
                (code, dtype, val, m_u, int(time.time())),
            )
            self.states.clear(0, uid)
            await bot.send_message(chat_id, f"✅ کد تخفیف <code>{code}</code> ثبت شد!", reply_markup=cancel_kb("adm:marketing"))
            return True

        if st.name == "adm_create_gift":
            parts = text.replace(",", "").split()
            if not parts or not parts[0].isdigit():
                await bot.send_message(chat_id, "⚠️ مثال: <code>100000 5</code>")
                return True
            amt = int(parts[0])
            cnt = min(50, int(parts[1])) if len(parts) >= 2 and parts[1].isdigit() else 1
            codes = [await self.extras.create_gift_card(amt, creator_id=uid) for _ in range(cnt)]
            self.states.clear(0, uid)
            await bot.send_message(
                chat_id,
                f"🎁 <b>{cnt} کارت هدیه {amt:,} تومانی ساخته شد:</b>\n\n" + "\n".join(f"<code>{c}</code>" for c in codes),
                reply_markup=cancel_kb("adm:marketing"),
            )
            return True

        if st.name == "adm_reply_ticket":
            tid = int(st.data["ticket_id"])
            tkt = await self.db.fetchone("SELECT * FROM tickets WHERE id = ?", (tid,))
            self.states.clear(0, uid)
            if tkt:
                now = int(time.time())
                await self.db.execute(
                    "INSERT INTO ticket_messages(ticket_id, sender_id, is_admin, message_text, created_at) VALUES (?, ?, 1, ?, ?)",
                    (tid, uid, raw_text, now),
                )
                await self.db.execute("UPDATE tickets SET status = 'answered', updated_at = ? WHERE id = ?", (now, tid))
                await bot.send_message(int(tkt["user_id"]), f"👨‍💻 <b>پاسخ پشتیبانی به تیکت #{tid}:</b>\n\n{raw_text}")
                await bot.send_message(chat_id, "✅ پاسخ برای کاربر ارسال شد.", reply_markup=cancel_kb("adm:tickets"))
            return True

        if st.name == "adm_broadcast_send":
            target = st.data["target"]
            self.states.clear(0, uid)
            await bot.send_message(chat_id, "⏳ در حال ارسال پیام همگانی...")
            ok_c, fail_c = await self.extras.broadcast_message(bot, raw_text, target=target, bot_id=0)
            await bot.send_message(chat_id, f"✅ ارسال همگانی پایان یافت!\n🟢 موفق: {ok_c} | 🔴 ناموفق: {fail_c}", reply_markup=cancel_kb("adm:home"))
            return True

        if st.name == "adm_add_channel":
            lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
            if len(lines) < 3:
                await bot.send_message(chat_id, "⚠️ لطفاً هر ۳ خط (آیدی، عنوان، لینک) را ارسال کنید:")
                return True
            await self.db.execute(
                "INSERT INTO force_channels(bot_id, chat_id, title, invite_link, is_active, created_at) VALUES (0, ?, ?, ?, 1, ?)",
                (lines[0], lines[1], lines[2], int(time.time())),
            )
            self.states.clear(0, uid)
            await bot.send_message(chat_id, "✅ کانال جوین اجباری ثبت شد!", reply_markup=cancel_kb("adm:channels"))
            return True

        if st.name == "adm_add_faq":
            lines = raw_text.splitlines()
            if len(lines) < 2:
                await bot.send_message(chat_id, "⚠️ سوال در خط اول و جواب در خط دوم باشد:")
                return True
            await self.db.execute("INSERT INTO faqs(question, answer, is_active) VALUES (?, ?, 1)", (lines[0], "\n".join(lines[1:])))
            self.states.clear(0, uid)
            await bot.send_message(chat_id, "✅ به بخش سوالات متداول اضافه شد!", reply_markup=cancel_kb("adm:content"))
            return True

        if st.name == "adm_add_subadmin" and uid == self.owner_id:
            parts = text.split(maxsplit=1)
            if not parts or not parts[0].isdigit():
                await bot.send_message(chat_id, "⚠️ ابتدا آیدی عددی را وارد کنید:")
                return True
            aid = int(parts[0])
            title = raw_text.split(maxsplit=1)[1] if len(raw_text.split(maxsplit=1)) > 1 else "ادمین"
            await self.db.execute(
                """INSERT OR REPLACE INTO admins(
                       user_id, role, title, can_panels, can_catalog, can_payments, can_users, can_tickets, can_broadcast, can_resellers, can_settings, created_at
                   ) VALUES (?, 'admin', ?, 1, 1, 1, 1, 1, 1, 1, 1, ?)""",
                (aid, title, int(time.time())),
            )
            self.states.clear(0, uid)
            await bot.send_message(chat_id, f"✅ کاربر <code>{aid}</code> به عنوان ادمین اضافه شد!", reply_markup=cancel_kb("adm:admins"))
            return True

        if st.name == "adm_await_restore_file" and uid == self.owner_id:
            doc = message.get("document")
            if not doc:
                await bot.send_message(chat_id, "⚠️ لطفاً فایل دیتابیس <code>.db</code> را به صورت فایل ارسال کنید:")
                return True
            raw = await bot.download_file_bytes(doc["file_id"])
            if not raw:
                await bot.send_message(chat_id, "❌ خطا در دانلود فایل از تلگرام.")
                return True
            tmp_path = ROOT_DIR / "backups" / "uploaded_restore.db"
            tmp_path.parent.mkdir(parents=True, exist_ok=True)
            tmp_path.write_bytes(raw)
            try:
                await self.db.restore_from_file(tmp_path)
            except Exception as exc:
                await bot.send_message(chat_id, f"❌ فایل نامعتبر است: {exc}")
                return True
            self.states.clear(0, uid)
            await bot.send_message(chat_id, "✅ دیتابیس با موفقیت بازیابی و جایگزین شد!", reply_markup=cancel_kb("adm:system"))
            return True

        return False
