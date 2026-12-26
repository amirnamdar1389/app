<div align="center">
  <img src="frontend/public/icons/zirra-logo.svg" width="96" height="96" alt="Zirra Chat Logo" />
  <h1>زیرا چت — Zirra Chat</h1>
  <p><strong>پیام‌رسان مدرن وب و موبایل با الهام از تجربه نسل جدید پیام‌رسان‌ها، برندینگ اختصاصی، معماری چندپروتکلی و آماده استقرار پشت Cloudflare SSL</strong></p>
</div>

---

## نصب تک‌دستور روی سرور (Ubuntu / Debian)

```bash
curl -fsSL https://raw.githubusercontent.com/amirnamdar1389/app/arena/84d05888-app/install.sh -o install.sh && sudo bash install.sh
```

نصب‌کننده به صورت تعاملی از شما می‌پرسد:
1. دامنه اصلی (پیش‌فرض: `zirra.ir`)
2. **شماره موبایل مدیر اصلی** (`ADMIN_PHONE` — با ورود به همین شماره دسترسی کامل به پنل مدیریت کل فعال می‌شود)
3. کلید API و Template ID سرویس **sms.ir** (اختیاری؛ قابل ویرایش از پنل مدیریت)

## آپدیت تک‌دستور

```bash
cd /opt/zirra-chat && sudo bash update.sh
```

یا اجرای مستقیم:

```bash
curl -fsSL https://raw.githubusercontent.com/amirnamdar1389/app/arena/84d05888-app/update.sh -o /opt/zirra-chat/update.sh && sudo bash /opt/zirra-chat/update.sh
```

---

## معماری فنی (Multi-Stack)
| لایه | تکنولوژی |
|---|---|
| **فرانت‌اند** | Next.js 15 (App Router, TypeScript, Tailwind CSS v4, Vazirmatn) |
| **بک‌اند اصلی و Bot API** | Python 3.11 + FastAPI + SQLAlchemy 2 |
| **گیت‌وی بلادرنگ** | Node.js 22 + Express + WebSocket (`ZirraRTC-Edge-v1`) |
| **دیتابیس** | PostgreSQL 16 در تولید (با پشتیبانی SQLite WAL برای پیش‌نمایش محلی) |
| **پروکسی معکوس و SSL** | Nginx + Cloudflare SSL (Full/Strict) بدون پورت باز روی اپلیکیشن‌ها |

## پروتکل‌های ارتباطی
- `ZirraREST v1` (`/api/v1`)
- `ZirraWS v1` (`/ws/v1` — Full-Duplex WebSocket)
- `ZirraSSE v1` (`/api/v1/events/stream` — تحویل مقاوم پشت پروکسی و کلودفلر)
- `ZirraRTC v1` (سیگنالینگ WebRTC برای تماس صوتی، تصویری و گروهی)
- `ZirraBot API v1` (`/bot<token>/<method>` — سازگار با ربات‌ساز + امضای HMAC-SHA256)
- `ZirraShield v1` (پاکت رمزنگاری AES + HMAC برای چت‌های محرمانه و کلیدهای حساس)

## آیکون‌های اختصاصی (SVG / PNG / WebP)
تمام آیکون‌های برند اختصاصی **زیرا چت** در مسیر `frontend/public/icons/` در سه فرمت **SVG**، **PNG** و **WebP** قرار دارند و هیچ آیکون یا لوگوی متعلق به تلگرام استفاده نشده است.

## مستندات ربات‌ساز (Bot API)
پس از راه‌اندازی، مسیر `/bots/docs` شامل مستندات کامل و تستر زنده متدهای `getMe`، `sendMessage`، `sendPoll`، `getUpdates`، `setWebhook`، `setMyCommands` و `getChat` است.

## پنل مدیریت کل
با ورود به شماره موبایلی که هنگام نصب (`ADMIN_PHONE`) وارد کرده‌اید، مسیر `/admin` و میانبر مدیریت فعال می‌شود:
- داشبورد آمار لحظه‌ای و وضعیت پروتکل‌ها
- مدیریت کاربران (تیک تایید رسمی، مسدود/رفع مسدود، نقش‌ها)
- مدیریت گروه‌ها، کانال‌ها و ربات‌ها
- صف بررسی گزارش‌ها
- سیستم تبلیغات اسپانسری (ایجاد، فعال/خاموش، آمار نمایش و کلیک)
- تنظیمات پویا `sms.ir` (ذخیره رمزنگاری‌شده کلید)
- کنترل **253 قابلیت** تخصصی در ۱۰ دسته
- ارسال اعلان همگانی و لاگ‌های امنیتی
