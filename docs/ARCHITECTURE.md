# معماری ZIRAHAME

## تصمیم فنی مهم (شفافیت)

سند MASTER اجرای **Laravel + PHP + PostgreSQL + Redis + Reverb** را خواسته بود. در محیط ساخت این پروژه PHP و Composer و دسترسی Packagist وجود نداشت، بنابراین انتخاب شد که V1.0 با **Node.js 22 ماژولار** ساخته شود تا محصول واقعاً اجرا، تست و تحویل شود (نه کد نمایشی). لایه‌بندی دقیقاً معادل Laravel نگه داشته شده است:

| Laravel (هدف نهایی) | پیاده‌سازی فعلی |
|---|---|
| Controllers | `backend/src/app.js` (روت‌های REST ماژولار) |
| Services / Policies | `backend/src/core.js` (احراز، OTP، مجوز عضویت، سریال‌سازی) |
| Eloquent Models | `backend/src/db.js` (اسکیما + توابع کوئری) |
| Events / Broadcasting | `backend/src/realtime.js` + WebSocket در `backend/src/server.js` |
| Notifications / Jobs | صف درون‌پردازه‌ای `notify()` + وب‌هوک ربات با retry در لاگ |
| Config / Settings | جدول `settings` رمزنگاری‌شده (AES-256-GCM) + پنل مدیریت |
| Feature Flags | `backend/src/features.js` + جدول `feature_flags` |

### مسیر مهاجرت به Laravel/PostgreSQL/Redis (V2+)

1. اسکیمای SQLite فعلی (`db.js`) عمداً با کلیدهای خارجی و ایندکس‌های استاندارد طراحی شده؛ مهاجرت به PostgreSQL با dump/restore و جایگزینی لایه `db.js` با یک Repository انجام می‌شود — API و فرانت بدون تغییر می‌مانند.
2. `realtime.js` یک اینترفیس ساده (`sendToUser(s)`) دارد؛ در مقیاس چندپروسیسه با Redis Pub/Sub جایگزین می‌شود (در حال حاضر تک‌پروسسیه کافی است).
3. برای تماس گروهی واقعی در مقیاس، SFU (مثل mediasoup/LiveKit) پشت همان سیگنالینگ قرار می‌گیرد؛ سیگنالینگ و تاریخچه تماس آماده است.

## ماژول‌های Backend

- `src/server.js` — HTTP + WebSocket (`/api/ws`)، سرو فایل‌های بیلد فرانت، relay رویدادهای تماس و تایپ.
- `src/app.js` — همه روت‌های REST: installer, auth, users, chats, messages, files/cloud, stories, calls, bots, ai, market/payments, social, org, search, admin.
- `src/core.js` — میدل‌ور احراز (JWT HS256 + نشست دیتابیسی)، OTP با محدودیت نرخ، TOTP، رمزنگاری تنظیمات، سریال‌سازی پیام/چت، اعلان و تحویل لحظه‌ای.
- `src/sms.js` — اینترفیس ارائه‌دهنده پیامک (SMS.ir واقعی + Console توسعه).
- `src/features.js` — Feature Registry (منبع حقیقت قابلیت‌ها).

## فرانت‌اند

React 19 + TypeScript + Vite + Tailwind CSS 4، فونت Vazirmatn، RTL کامل، تم تیره/روشن، PWA با Service Worker. در production بیلد استاتیک توسط همان سرور Node سرو می‌شود (یک کانتینر)؛ در توسعه Vite پروکسی `/api` و `/api/ws` را به بک‌اند وصل می‌کند.

## دیتابیس (V1)

SQLite با WAL — برای یک VPS و شروع محصول کاملاً عملیاتی است و بکاپ آن یک فایل است. همه جداول در `db.js` تعریف و مهاجرت آن‌ها idempotent است (اجرای مکرر روی دیتابیس موجود امن است و داده کاربر هرگز با آپدیت کد پاک نمی‌شود؛ آپلودها در `UPLOAD_DIR` جدا از کد نگه داری می‌شوند).
