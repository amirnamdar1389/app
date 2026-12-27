<div align="center">
  <img src="frontend/public/icons/zirra-logo.svg" width="96" height="96" alt="Zirra Chat Logo" />
  <h1>زیرا چت — Zirra Chat v3</h1>
  <p><strong>پیام‌رسان مدرن ۵ زبانه با طراحی مینیمال سفید و مشکی، امنیت چندلایه، اتصال استاندارد sms.ir API v1 و معماری چندپروتکلی</strong></p>
</div>

---

## نصب تک‌دستور روی سرور

```bash
curl -fsSL https://raw.githubusercontent.com/amirnamdar1389/app/arena/84d05888-app/install.sh -o install.sh && sudo bash install.sh
```

## آپدیت تک‌دستور

```bash
cd /opt/zirra-chat && sudo bash update.sh
```

---

## ویژگی‌های نسخه ۳
- **طراحی ورود مدرن تلگرامی (سفید خالص / مشکی مطلق AMOLED)** با ورودی کد تایید ۵ خانه‌ای هوشمند، جایگذاری خودکار (Auto-Paste)، تب QR Code و تغییر تم لحظه‌ای
- **پشتیبانی قوی ۵ زبانه**: فارسی (`fa` RTL)، انگلیسی (`en` LTR)، عربی (`ar` RTL)، ترکی (`tr` LTR) و روسی (`ru` LTR)
- **اتصال کامل به آخرین مستندات `sms.ir` RESTful API v1**:
  - `POST https://api.sms.ir/v1/send/verify` با هدر `X-API-KEY` و اعتبارسنجی پیش‌ازارسال (حداکثر ۲۵ کاراکتر پارامتر)
  - `GET https://api.sms.ir/v1/credit` (استعلام اعتبار)
  - `GET https://api.sms.ir/v1/line` (فهرست خطوط فعال)
  - `GET https://api.sms.ir/v1/send/{messageId}` (گزارش تحویل)
  - نگاشت ۲۲ کد وضعیت رسمی بدون افشای کلید API
- **امنیت سطح بالا**: Anti-Enumeration، زنجیره هش SHA-256 روی لاگ امنیتی، بررسی هدر باینری فایل‌های آپلودی (Magic-Bytes)، حذف کاراکترهای Bidi مخرب، هدرهای `CSP`/`COOP`/`HSTS`، قفل ۴ رقمی داخلی، تایید دومرحله‌ای (2FA) و مدیریت نشست‌ها
- **۳۵۳ قابلیت تخصصی**: پیام‌های محوشونده (۱ ساعت / ۲۴ ساعت / ۷ روز)، پیام زمان‌بندی‌شده، جستجوی سراسری (`Ctrl+K`)، پوشه‌های دلخواه، فرمت‌بندی ایمن (`**bold**`, `_italic_`, `` `code` ``, `||spoiler||`)، فوروارد هوشمند، ذخیره ابری، استیکر، ویس با موج صوتی و سرعت `1x/1.5x/2x`، نظرسنجی زنده، استوری، تماس صوتی/تصویری WebRTC و ربات‌ساز با Bot API و مستندات تعاملی
