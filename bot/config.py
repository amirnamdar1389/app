"""Configuration loader and default settings registry."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

from bot import ROOT_DIR, __version__

load_dotenv(ROOT_DIR / ".env", override=True)


@dataclass
class AppConfig:
    bot_token: str
    owner_id: int
    db_path: Path
    log_level: str = "INFO"
    telegram_proxy: str = ""
    default_reseller_bot_fee: int = 350_000
    version: str = __version__

    @classmethod
    def from_env(cls) -> "AppConfig":
        token = os.getenv("BOT_TOKEN", "").strip()
        owner_raw = os.getenv("OWNER_ID", "0").strip()
        try:
            owner_id = int(owner_raw)
        except ValueError:
            owner_id = 0
        db_rel = os.getenv("DB_PATH", "data/bot.db").strip()
        db_path = Path(db_rel) if Path(db_rel).is_absolute() else (ROOT_DIR / db_rel)
        db_path.parent.mkdir(parents=True, exist_ok=True)
        (ROOT_DIR / "logs").mkdir(parents=True, exist_ok=True)
        (ROOT_DIR / "backups").mkdir(parents=True, exist_ok=True)

        try:
            reseller_fee = int(os.getenv("DEFAULT_RESELLER_BOT_FEE", "350000").strip())
        except ValueError:
            reseller_fee = 350_000

        return cls(
            bot_token=token,
            owner_id=owner_id,
            db_path=db_path,
            log_level=os.getenv("LOG_LEVEL", "INFO").strip().upper(),
            telegram_proxy=os.getenv("TELEGRAM_PROXY", "").strip(),
            default_reseller_bot_fee=reseller_fee,
            version=__version__,
        )


DEFAULT_SETTINGS: dict[str, Any] = {
    # برند و متون اصلی (قابل تغییر از پنل مدیریت)
    "brand_name": "فروشگاه اختصاصی VPN",
    "welcome_text": (
        "✨ به <b>{brand}</b> خوش آمدید!\n\n"
        "🚀 ارائه پرسرعت‌ترین سرویس‌های اختصاصی با آی‌پی ثابت و تحویل آنی\n"
        "💎 پشتیبانی ۲۴ ساعته | تضمین کیفیت و پایداری\n\n"
        "👇 جهت شروع از دکمه‌های شیشه‌ای رنگی زیر استفاده کنید:"
    ),
    "rules_text": (
        "📜 <b>قوانین و مقررات استفاده از سرویس‌ها:</b>\n"
        "۱. هرگونه استفاده غیرمجاز، تورنت، اسپم و حملات شبکه‌ای ممنوع است.\n"
        "۲. حجم و زمان سرویس از لحظه خرید (یا اولین اتصال در سرویس‌های On-Hold) محاسبه می‌شود.\n"
        "۳. لطفاً سقف کاربر همزمان درج‌شده روی هر پلن را رعایت فرمایید."
    ),
    "support_text": (
        "🎧 <b>مرکز پشتیبانی ۲۴ ساعته</b>\n\n"
        "شما می‌توانید از طریق سیستم تیکتینگ هوشمند ربات پیام، تصویر یا فایل خود را برای کارشناسان ارسال کنید."
    ),
    "support_username": "",
    "card_receipt_help": (
        "💳 لطفاً دقیقاً مبلغ نمایش‌داده‌شده را به شماره کارت زیر واریز کرده و سپس "
        "<b>تصویر فیش واریزی</b> (یا متن رسید بانکی) را همین‌جا ارسال نمایید:"
    ),
    "delivery_footer": "✅ از خرید شما سپاسگزاریم! در صورت نیاز به راهنمایی به بخش آموزش اتصال مراجعه کنید.",
    "announcement_banner": "",
    "announcement_url": "",

    # کلیدهای روشن/خاموش امکانات (Feature Flags)
    "maintenance_mode": "0",
    "sales_enabled": "1",
    "card_to_card_enabled": "1",
    "card_work_hours": "",  # مثال: 08:00-24:00 (خالی = ۲۴ ساعته)
    "randomize_payment_amount": "0",  # افزودن ۱ تا ۴۹۹ تومان تصادفی برای تشخیص فیش
    "deposit_bonus_percent": "0",  # درصد هدیه شارژ کیف پول بالای حد نصاب
    "deposit_bonus_min": "500000",
    "trial_enabled": "1",
    "trial_gb": "1",
    "trial_days": "1",
    "trial_panel_id": "0",  # 0 = اولین پنل فعال
    "trial_daily_cap": "100",
    "phone_verify_required": "0",
    "iran_phone_only": "1",
    "captcha_enabled": "0",
    "terms_required": "0",
    "custom_plan_enabled": "1",
    "custom_price_per_gb": "2500",
    "custom_price_per_day": "1000",
    "usd_rate": "85000",
    "cashback_percent": "2",
    "first_order_discount_percent": "0",
    "wallet_transfer_enabled": "1",
    "wallet_transfer_fee_percent": "0",
    "wallet_transfer_min": "10000",
    "service_refund_enabled": "1",
    "service_location_change_enabled": "1",
    "service_transfer_enabled": "1",
    "service_revoke_limit": "5",
    "auto_cleanup_expired_days": "0",  # 0 = غیرفعال

    # نمایندگی و ساخت ربات نماینده (پیش‌فرض ۳۵۰,۰۰۰ تومان طبق درخواست)
    "reseller_enabled": "1",
    "reseller_bot_fee": "350000",
    "reseller_default_discount_percent": "20",
    "reseller_subscription_days": "0",  # 0 = دائمی، یا مثلاً 30 روزه
    "reseller_min_wallet_alert": "50000",
    "reseller_tier_silver_min": "2000000",
    "reseller_tier_silver_discount": "25",
    "reseller_tier_gold_min": "5000000",
    "reseller_tier_gold_discount": "30",
    "reseller_tier_diamond_min": "15000000",
    "reseller_tier_diamond_discount": "35",

    # بازاریابی، زیرمجموعه‌گیری، چرخ گردونه و پاداش روزانه
    "referral_enabled": "1",
    "referral_signup_reward": "2000",
    "referral_purchase_percent": "10",
    "daily_bonus_enabled": "1",
    "daily_bonus_base": "1000",
    "wheel_enabled": "1",
    "gift_card_enabled": "1",
    "flash_sale_percent": "0",
    "flash_sale_title": "جشنواره فروش ویژه",
    "loyalty_points_per_10k": "1",
    "loyalty_point_value_toman": "200",

    # سطوح وفاداری مشتریان عادی (تخفیف خودکار)
    "vip_silver_min_spent": "500000",
    "vip_silver_discount": "3",
    "vip_gold_min_spent": "1500000",
    "vip_gold_discount": "6",
    "vip_diamond_min_spent": "4000000",
    "vip_diamond_discount": "10",

    # گزارش‌دهی کانال/سوپرگروه و بکاپ خودکار
    "report_chat_id": "",
    "topic_orders_id": "0",
    "topic_payments_id": "0",
    "topic_trials_id": "0",
    "topic_tickets_id": "0",
    "topic_errors_id": "0",
    "topic_resellers_id": "0",
    "auto_backup_hours": "12",
    "max_pending_receipts_per_user": "3",
    "invoice_expire_minutes": "60",
}
