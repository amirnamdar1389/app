"""Telegram Bot API 9.4 Colored Glassy Inline Keyboards for Storefront, Services, Reseller & Admin."""

from __future__ import annotations

from typing import Any

from bot.panels.manager import PANEL_TYPE_LABELS
from bot.telegram_api import contact_request_kb, glassy_btn, inline_kb, remove_reply_kb
from bot.utils.jalali import format_toman


def cancel_kb(back_cb: str = "home") -> dict[str, Any]:
    return inline_kb([[glassy_btn("❌ انصراف و بازگشت", back_cb, style="danger")]])


def main_menu_kb(
    *,
    is_owner_or_admin: bool = False,
    is_mother_bot: bool = True,
    is_reseller_owner: bool = False,
    reseller_fee: int = 350_000,
    trial_enabled: bool = True,
    reseller_enabled: bool = True,
    wheel_enabled: bool = True,
    custom_plan_enabled: bool = True,
    banner_title: str = "",
    banner_url: str = "",
) -> dict[str, Any]:
    rows: list[list[dict[str, Any]]] = []

    if banner_title and banner_url:
        rows.append([glassy_btn(f"🔥 {banner_title}", url=banner_url, style="primary")])

    # Main primary CTA
    rows.append([glassy_btn("🛒 خرید اشتراک پرسرعت VPN", "shop:cats", style="primary")])

    row2 = [glassy_btn("📦 سرویس‌های من", "my:services", style="success")]
    if trial_enabled:
        row2.append(glassy_btn("🎁 اکانت تست رایگان", "shop:trial", style="success"))
    rows.append(row2)

    if custom_plan_enabled:
        rows.append(
            [
                glassy_btn("⚡ پلن دلخواه‌ساز", "shop:custom", style="primary"),
                glassy_btn("🔍 استعلام وضعیت سرویس", "tools:lookup"),
            ]
        )
    else:
        rows.append([glassy_btn("🔍 استعلام وضعیت سرویس", "tools:lookup")])

    rows.append(
        [
            glassy_btn("💳 کیف پول و شارژ", "wallet:menu", style="primary"),
            glassy_btn("👤 حساب کاربری من", "user:profile"),
        ]
    )

    if is_mother_bot and reseller_enabled:
        rows.append(
            [
                glassy_btn(
                    f"🤖 ساخت ربات نمایندگی ({format_toman(reseller_fee)})",
                    "reseller:hub",
                    style="success",
                )
            ]
        )

    loyalty_row = [glassy_btn("👥 زیرمجموعه‌گیری و درآمد", "loyalty:ref")]
    if wheel_enabled:
        loyalty_row.append(glassy_btn("🎡 گردونه شانس و هدیه", "loyalty:hub", style="success"))
    rows.append(loyalty_row)

    rows.append(
        [
            glassy_btn("📚 آموزش اتصال و برنامه‌ها", "help:tutorials"),
            glassy_btn("🎧 پشتیبانی و تیکت", "ticket:menu"),
        ]
    )
    rows.append(
        [
            glassy_btn("❓ سوالات متداول", "help:faq"),
            glassy_btn("📡 وضعیت سرورها", "tools:server_status"),
        ]
    )

    if not is_mother_bot and is_reseller_owner:
        rows.append([glassy_btn("👑 پنل مدیریت ربات نمایندگی من", "rpanel:home", style="primary")])

    if is_mother_bot and is_owner_or_admin:
        rows.append([glassy_btn("👑 ورود به پنل مدیریت کل (Admin)", "adm:home", style="danger")])

    return inline_kb(rows)


def force_join_kb(channels: list[dict[str, Any]]) -> dict[str, Any]:
    rows: list[list[dict[str, Any]]] = []
    for ch in channels:
        rows.append([glassy_btn(f"📢 عضویت در {ch['title']}", url=ch["invite_link"], style="primary")])
    rows.append([glassy_btn("✅ عضو شدم | بررسی عضویت", "check_join", style="success")])
    return inline_kb(rows)


def categories_kb(categories: list[dict[str, Any]]) -> dict[str, Any]:
    rows: list[list[dict[str, Any]]] = []
    for cat in categories:
        emoji = cat.get("emoji") or "🌐"
        vip = " 💎" if int(cat.get("vip_only") or 0) else ""
        style = cat.get("button_style") or "primary"
        rows.append([glassy_btn(f"{emoji} {cat['title']}{vip}", f"shop:cat:{cat['id']}", style=style)])
    rows.append([glassy_btn("🏠 بازگشت به منوی اصلی", "home", style="danger")])
    return inline_kb(rows)


def products_kb(products: list[dict[str, Any]], cat_id: int) -> dict[str, Any]:
    rows: list[list[dict[str, Any]]] = []
    for prod in products:
        on_hold_tag = " ⏱" if int(prod.get("on_hold") or 0) else ""
        rows.append(
            [glassy_btn(f"🖥 {prod['name']}{on_hold_tag}", f"shop:prod:{prod['id']}", style="primary")]
        )
    rows.append(
        [
            glassy_btn("🔙 بازگشت به دسته‌بندی‌ها", "shop:cats"),
            glassy_btn("🏠 منوی اصلی", "home", style="danger"),
        ]
    )
    return inline_kb(rows)


def plans_kb(plans: list[dict[str, Any]], cat_id: int, price_resolver: dict[int, int]) -> dict[str, Any]:
    rows: list[list[dict[str, Any]]] = []
    for p in plans:
        pid = int(p["id"])
        price = price_resolver.get(pid, int(p["price_toman"]))
        gb = "نامحدود" if float(p["traffic_gb"]) <= 0 else f"{p['traffic_gb']:g}GB"
        days = "نامحدود" if int(p["duration_days"]) <= 0 else f"{p['duration_days']} روز"
        badge = f"{p['badge']} " if p.get("badge") else ""
        style = p.get("button_style") or "success"
        label = f"{badge}{p['name']} | {gb} • {days} | {format_toman(price)}"
        rows.append([glassy_btn(label, f"shop:plan:{pid}", style=style)])

    rows.append(
        [
            glassy_btn("🔙 بازگشت به محصولات", f"shop:cat:{cat_id}"),
            glassy_btn("🏠 منوی اصلی", "home", style="danger"),
        ]
    )
    return inline_kb(rows)


def checkout_kb(
    invoice_id: int,
    payable: int,
    wallet_balance: int,
    card_enabled: bool = True,
    has_coupon: bool = False,
) -> dict[str, Any]:
    rows: list[list[dict[str, Any]]] = []
    if payable == 0:
        rows.append([glassy_btn("🎁 فعال‌سازی رایگان سرویس", f"pay:free:{invoice_id}", style="success")])
    else:
        if wallet_balance >= payable:
            rows.append(
                [glassy_btn(f"⚡ پرداخت آنی از کیف پول ({format_toman(payable)})", f"pay:wallet:{invoice_id}", style="success")]
            )
        elif wallet_balance > 0 and card_enabled:
            diff = payable - wallet_balance
            rows.append(
                [glassy_btn(f"💳 کسر کیف پول + کارت‌به‌کارت ({format_toman(diff)})", f"pay:hybrid:{invoice_id}", style="primary")]
            )
        if card_enabled:
            rows.append(
                [glassy_btn("💳 پرداخت کارت به کارت (تأیید دستی)", f"pay:card:{invoice_id}", style="primary")]
            )

    if not has_coupon and payable > 0:
        rows.append([glassy_btn("🎟 ثبت کد تخفیف", f"pay:coupon:{invoice_id}")])

    rows.append([glassy_btn("❌ لغو سفارش", f"pay:cancel:{invoice_id}", style="danger")])
    return inline_kb(rows)


def card_payment_instruction_kb(invoice_id: int, card_number: str, amount: int) -> dict[str, Any]:
    clean_card = card_number.replace("-", "").replace(" ", "")
    return inline_kb(
        [
            [
                glassy_btn("📋 کپی شماره کارت", copy_text=clean_card, style="primary"),
                glassy_btn("📋 کپی مبلغ دقیق", copy_text=str(amount), style="primary"),
            ],
            [glassy_btn("📤 ارسال تصویر فیش / کد پیگیری", f"pay:send_receipt:{invoice_id}", style="success")],
            [glassy_btn("❌ انصراف از پرداخت", f"pay:cancel:{invoice_id}", style="danger")],
        ]
    )


def admin_receipt_review_kb(invoice_id: int, user_id: int, is_reseller_review: bool = False) -> dict[str, Any]:
    prefix = "rpay" if is_reseller_review else "apay"
    rows = [
        [glassy_btn("✅ تأیید فیش و تحویل آنی", f"{prefix}:approve:{invoice_id}", style="success")],
        [
            glassy_btn("✏️ ویرایش مبلغ و تأیید", f"{prefix}:edit:{invoice_id}", style="primary"),
            glassy_btn("❌ رد رسید با دلیل", f"{prefix}:reject:{invoice_id}", style="danger"),
        ],
    ]
    if not is_reseller_review:
        rows.append([glassy_btn("🚫 رد و مسدودسازی کاربر متقلب", f"apay:ban:{invoice_id}:{user_id}", style="danger")])
    return inline_kb(rows)


def service_detail_kb(
    svc: dict[str, Any],
    allow_renew: bool = True,
    allow_extra_gb: bool = True,
    allow_loc: bool = True,
    allow_refund: bool = True,
    allow_transfer: bool = True,
) -> dict[str, Any]:
    sid = int(svc["id"])
    rows: list[list[dict[str, Any]]] = []

    if svc.get("subscription_url"):
        rows.append([glassy_btn("📋 کپی لینک سابسکریپشن (اشتراک)", copy_text=svc["subscription_url"], style="primary")])

    rows.append(
        [
            glassy_btn("🔳 دریافت QR Code", f"svc:qr:{sid}", style="primary"),
            glassy_btn("🔗 نمایش تک‌کانفیگ‌ها", f"svc:links:{sid}", style="primary"),
        ]
    )
    rows.append([glassy_btn("🔄 بروزرسانی مصرف زنده از پنل", f"svc:sync:{sid}", style="success")])

    act_row: list[dict[str, Any]] = []
    if allow_renew and not int(svc.get("is_trial") or 0):
        act_row.append(glassy_btn("♻️ تمدید سرویس", f"svc:renew:{sid}", style="success"))
    if allow_extra_gb and not int(svc.get("is_trial") or 0):
        act_row.append(glassy_btn("➕ خرید حجم اضافه", f"svc:extragb:{sid}", style="success"))
    if act_row:
        rows.append(act_row)

    if not int(svc.get("is_trial") or 0):
        rows.append(
            [
                glassy_btn("⏳ خرید روز اضافه", f"svc:extraday:{sid}"),
                glassy_btn("🔐 تغییر لینک (Revoke)", f"svc:revoke:{sid}"),
            ]
        )

    adv_row: list[dict[str, Any]] = [
        glassy_btn("🧹 رفع قفل IP", f"svc:clearip:{sid}"),
        glassy_btn("🏷 تغییر نام سرویس", f"svc:alias:{sid}"),
    ]
    rows.append(adv_row)

    auto_lbl = "🟢 تمدید خودکار: روشن" if int(svc.get("auto_renew") or 0) else "⚪ تمدید خودکار: خاموش"
    loc_row: list[dict[str, Any]] = [glassy_btn(auto_lbl, f"svc:autorenew:{sid}")]
    if allow_loc and not int(svc.get("is_trial") or 0):
        loc_row.append(glassy_btn("🌍 تغییر لوکیشن", f"svc:changeloc:{sid}", style="primary"))
    rows.append(loc_row)

    bottom_ops: list[dict[str, Any]] = []
    if allow_transfer and not int(svc.get("is_trial") or 0):
        bottom_ops.append(glassy_btn("📤 انتقال به دیگری", f"svc:transfer:{sid}"))
    if allow_refund and not int(svc.get("is_trial") or 0):
        bottom_ops.append(glassy_btn("💸 لغو و عودت وجه", f"svc:refund:{sid}", style="danger"))
    if bottom_ops:
        rows.append(bottom_ops)

    rows.append([glassy_btn("🔙 بازگشت به سرویس‌های من", "my:services", style="danger")])
    return inline_kb(rows)


def reseller_hub_kb(my_bots: list[dict[str, Any]], fee: int) -> dict[str, Any]:
    rows: list[list[dict[str, Any]]] = [
        [glassy_btn(f"🚀 ساخت ربات نمایندگی جدید ({format_toman(fee)})", "reseller:create", style="success")]
    ]
    for b in my_bots:
        st_icon = "🟢" if b["status"] == "active" else "🔴"
        rows.append(
            [glassy_btn(f"{st_icon} مدیریت @{b['bot_username'] or b['bot_name']}", f"reseller:manage:{b['id']}", style="primary")]
        )
    rows.append([glassy_btn("💳 شارژ کیف پول همکاری من", "wallet:topup", style="primary")])
    rows.append([glassy_btn("🏠 بازگشت به منوی اصلی", "home", style="danger")])
    return inline_kb(rows)


def child_reseller_admin_kb(rbot: dict[str, Any]) -> dict[str, Any]:
    mode_lbl = "💳 کارت شخصی نماینده" if rbot["billing_mode"] == "own_card" else "🏦 درگاه ربات مادر (پورسانتی)"
    return inline_kb(
        [
            [
                glassy_btn("📊 آمار فروش و سود من", "rpanel:stats", style="primary"),
                glassy_btn(f"⚙️ مدل فروش: {mode_lbl}", "rpanel:toggle_mode", style="primary"),
            ],
            [
                glassy_btn(f"📈 درصد سود من ({rbot['markup_percent']}%)", "rpanel:markup", style="success"),
                glassy_btn("💳 مدیریت شماره کارت من", "rpanel:cards", style="success"),
            ],
            [
                glassy_btn("🧾 رسیدهای منتظر تأیید", "rpanel:receipts", style="primary"),
                glassy_btn("🎟 کدهای تخفیف ربات من", "rpanel:coupons"),
            ],
            [
                glassy_btn("✏️ نام برند و متن استارت", "rpanel:branding"),
                glassy_btn("🎧 آیدی پشتیبانی من", "rpanel:support"),
            ],
            [
                glassy_btn("📢 کانال جوین اجباری", "rpanel:forcejoin"),
                glassy_btn("📣 ارسال پیام همگانی", "rpanel:broadcast", style="primary"),
            ],
            [glassy_btn("🏠 بازگشت به منوی فروشگاه", "home", style="danger")],
        ]
    )


def owner_admin_home_kb(pending_receipts: int = 0, open_tickets: int = 0) -> dict[str, Any]:
    rec_badge = f" ({pending_receipts})" if pending_receipts > 0 else ""
    tkt_badge = f" ({open_tickets})" if open_tickets > 0 else ""
    return inline_kb(
        [
            [glassy_btn("📊 داشبورد آمار زنده و گزارش مالی", "adm:stats", style="primary")],
            [
                glassy_btn("🖥 مدیریت پنل‌های VPN (۴ پنل)", "adm:panels", style="primary"),
                glassy_btn(f"🧾 فیش‌های منتظر{rec_badge}", "adm:receipts", style="success"),
            ],
            [
                glassy_btn("🗂 مدیریت دسته‌بندی‌ها", "adm:cats", style="primary"),
                glassy_btn("📦 مدیریت محصولات", "adm:prods", style="primary"),
            ],
            [
                glassy_btn("💎 مدیریت پلن‌ها و قیمت‌ها", "adm:plans", style="success"),
                glassy_btn("💳 مدیریت کارت‌های بانکی", "adm:cards", style="success"),
            ],
            [
                glassy_btn("🤖 مدیریت ربات‌های نمایندگی", "adm:resellers", style="primary"),
                glassy_btn("👥 مدیریت کاربران و سرویس‌ها", "adm:users", style="primary"),
            ],
            [
                glassy_btn("🎟 کد تخفیف و کارت هدیه", "adm:marketing"),
                glassy_btn(f"🎧 تیکت‌های پشتیبانی{tkt_badge}", "adm:tickets"),
            ],
            [
                glassy_btn("📣 پیام همگانی هوشمند", "adm:broadcast"),
                glassy_btn("📢 کانال‌های جوین اجباری", "adm:channels"),
            ],
            [
                glassy_btn("🎛 کلید روشن/خاموش ۲۰۰ امکانات", "adm:switches", style="primary"),
                glassy_btn("✏️ ویرایش متون، آموزش و FAQ", "adm:content"),
            ],
            [
                glassy_btn("👮 مدیریت ادمین‌ها و دسترسی", "adm:admins"),
                glassy_btn("💾 بکاپ، ریستور و ابزار اضطراری", "adm:system", style="success"),
            ],
            [glassy_btn("🏠 خروج به منوی کاربری", "home", style="danger")],
        ]
    )


def panel_type_picker_kb() -> dict[str, Any]:
    rows = [
        [glassy_btn(PANEL_TYPE_LABELS["pasargad"], "adm:panel_add:pasargad", style="primary")],
        [glassy_btn(PANEL_TYPE_LABELS["3xui"], "adm:panel_add:3xui", style="success")],
        [glassy_btn(PANEL_TYPE_LABELS["alireza"], "adm:panel_add:alireza", style="primary")],
        [glassy_btn(PANEL_TYPE_LABELS["mirza"], "adm:panel_add:mirza", style="success")],
        [glassy_btn("🔙 بازگشت به لیست پنل‌ها", "adm:panels", style="danger")],
    ]
    return inline_kb(rows)


def button_style_picker_kb(prefix_cb: str) -> dict[str, Any]:
    return inline_kb(
        [
            [glassy_btn("🔵 دکمه شیشه‌ای آبی (Primary)", f"{prefix_cb}:primary", style="primary")],
            [glassy_btn("🟢 دکمه شیشه‌ای سبز (Success)", f"{prefix_cb}:success", style="success")],
            [glassy_btn("🔴 دکمه شیشه‌ای قرمز (Danger)", f"{prefix_cb}:danger", style="danger")],
            [glassy_btn("⚪ دکمه شیشه‌ای شفاف (Default)", f"{prefix_cb}:default")],
        ]
    )
