# Portal API v1

<div dir="rtl">

همهٔ پاسخ‌ها JSON هستند و شکل زیر را دارند:

```json
{ "ok": true, "peers": [ ... ] }
{ "ok": false, "error": { "code": "not_found", "message": "peer not found" } }
```

## احراز هویت

سه راه:

| روش | هدر | کاربرد |
|---|---|---|
| کلید API | `X-API-Key: pk_...` | اسکریپت/اتوماسیون |
| Bearer | `Authorization: Bearer pk_...` | همان، سازگار با ابزارها |
| کوکی نشست | `portal_sid` | خود پنل (مرورگر) |

کلیدها در پنل → **API → کلید جدید** ساخته می‌شوند و دو سطح دارند:

* `read` → فقط `GET`
* `write` → `GET/POST/PATCH/DELETE`

کلید فقط یک‌بار نمایش داده می‌شود (هش SHA-256 ذخیره می‌شود) و می‌تواند تاریخ انقضا داشته باشد.

```bash
curl -H "X-API-Key: pk_xxx" https://app.zirra.ir/api/v1/peers
```

## اندپوینت‌ها

| متد | مسیر | توضیح |
|---|---|---|
| GET | `/api/v1/health` | پروب سلامت (بدون کلید) |
| GET | `/api/v1/peers` | لیست کاربران |
| POST | `/api/v1/peers` | ساخت کاربر |
| GET | `/api/v1/peers/{id}` | جزئیات + کانفیگ + لینک ساب |
| PATCH | `/api/v1/peers/{id}` | ویرایش |
| DELETE | `/api/v1/peers/{id}` | حذف |
| POST | `/api/v1/peers/{id}/enable` | فعال‌سازی |
| POST | `/api/v1/peers/{id}/disable` | غیرفعال‌سازی |
| POST | `/api/v1/peers/{id}/rotate` | چرخش کلید + PSK |
| POST | `/api/v1/peers/{id}/renew` | تمدید (`days`, `quota`, `reset`) |
| POST | `/api/v1/peers/{id}/reset-traffic` | صفر کردن مصرف |
| GET | `/api/v1/peers/{id}/config` | فایل `.conf` (text/plain) |
| GET | `/api/v1/peers/{id}/qr.png` | QR (PNG) |
| GET | `/api/v1/servers` | اینترفیس‌ها + وضعیت |
| GET | `/api/v1/stats` | داشبورد (ترافیک، متریک هاست) |
| GET | `/api/v1/subscriptions` | همهٔ لینک‌های اشتراک |
| GET | `/api/v1/audit` | گزارش عملیات |

### پارامترهای لیست کاربران
`q` (جستجو)، `status` = `active|online|suspended|disabled|expiring`، `tag`،
`sort` = `newest|oldest|name|usage|handshake`، `serverId`.

### ساخت کاربر

```bash
curl -X POST https://app.zirra.ir/api/v1/peers \
  -H "X-API-Key: pk_xxx" -H "content-type: application/json" \
  -d '{
        "name": "Ali-iPhone",
        "email": "ali@example.com",
        "quota": "30GB",
        "days": 30,
        "dnsPreset": "cloudflare",
        "allowedIps": "0.0.0.0/0, ::/0",
        "tags": ["family"],
        "notes": "iPhone 15"
      }'
```

پاسخ:

```json
{
  "ok": true,
  "peer": { "id": "peer_...", "name": "Ali-iPhone", "ip": "10.66.66.2", "quotaBytes": 32212254720, "expiresAt": 1800956635, "subToken": "..." },
  "config": "# Portal · Ali-iPhone\n[Interface]\n...",
  "subscriptionUrl": "https://app.zirra.ir/sub/OelO33E5..."
}
```

| فیلد | نوع | توضیح |
|---|---|---|
| `name` | string | **الزامی** |
| `email` | string | اختیاری |
| `quota` | string/number | `"30GB"`، `"500MB"`، `0` = نامحدود |
| `days` | number | مدت اعتبار؛ خالی/۰ = بدون انقضا |
| `dnsPreset` | string | `cloudflare|google|samsung|amazon|quad9|adguard|opendns|custom` |
| `allowedIps` | string | پیش‌فرض `0.0.0.0/0, ::/0` |
| `mtu`, `keepalive` | number | اختیاری |
| `ip` | string | آدرس دستی (اختیاری) |
| `tags` | string[] | برچسب‌ها |
| `serverId` | string | اینترفیس مقصد (پیش‌فرض: اولین اینترفیس) |

### نمونه‌های بیشتر

```bash
# تمدید ۳۰ روزه + صفر کردن حجم
curl -X POST -H "X-API-Key: pk_xxx" -H "content-type: application/json" \
  -d '{"days":30,"reset":true}' https://app.zirra.ir/api/v1/peers/peer_123/renew

# گرفتن کانفیگ
curl -H "X-API-Key: pk_xxx" https://app.zirra.ir/api/v1/peers/peer_123/config -o ali.conf

# QR
curl -H "X-API-Key: pk_xxx" "https://app.zirra.ir/api/v1/peers/peer_123/qr.png?scale=10" -o ali.png

# آمار
curl -H "X-API-Key: pk_xxx" https://app.zirra.ir/api/v1/stats | jq '.counts'
```

## لینک اشتراک (بدون کلید)

```
GET /sub/<token>                     کانفیگ خام
GET /sub/<token>?format=base64       base64
GET /sub/<token>?format=json         متادیتا + کانفیگ
GET /sub/<token>?format=zip          zip (conf + qr.png + README)
GET /sub/<token>?format=qr           PNG
GET /sub/<token>?format=conf         دانلود با Content-Disposition
```

هدرها:

```
profile-title: base64:UG9ydGFsIMK3IEFsaS1pUGhvbmU=
subscription-userinfo: upload=0; download=1352594; total=32212254720; expire=1800956635
profile-update-interval: 24
```

اگر کاربر معلق/منقضی/غیرفعال باشد `403` با متن توضیحی برمی‌گردد.

## وبهوک

در تنظیمات → اعلان‌ها آدرس Webhook را بدهید. بدنهٔ ارسالی:

```json
{
  "source": "portal",
  "event": "quotaExceeded",
  "ts": 1798364650,
  "text": "📊 Quota exceeded: Ali-iPhone used 30.1 GiB of 30 GiB",
  "data": { "name": "Ali-iPhone", "used": "30.1 GiB", "quota": "30 GiB" }
}
```

رویدادها: `peerCreated`, `peerDisabled`, `quotaExceeded`, `expiringSoon`, `expired`, `serverDown`,
`updateAvailable`.

## اندپوینت‌های نسخهٔ ۳.۷.۱

### پایش
```
GET    /api/system/runtime            # حافظه، lag، load، دیسک، شمارندهٔ درخواست
GET    /api/system/requests?limit=100
GET    /api/system/slow?window=3600
GET    /api/system/errors
POST   /api/system/errors/clear
GET    /metrics                        # +11 متریک جدید (process/business)
```

### خودترمیمی و بکاپ
```
GET    /api/system/selfcheck[?download=1]
POST   /api/system/repair
GET    /api/backups
POST   /api/backups                   # { "note": "before upgrade" }
GET    /api/backups/:name             # دانلود JSON
DELETE /api/backups/:name
POST   /api/backups/restore           # { "name": "...", "confirm": "RESTORE" }
GET    /api/export/dr-kit             # ZIP: state + peer configs + README
POST   /api/system/sweep              # اجرای فوری کنترل حجم/انقضا
```

### گزارش‌ها
```
GET    /api/reports/overview
GET    /api/reports/top?window=1h|24h|7d|30d
GET    /api/reports/revenue
GET    /api/reports/expiring?days=7
GET    /api/reports/digest
GET    /api/peers/:id/forecast
PATCH  /api/peers/:id/billing         # { price, currency, cycle, paidUntil }
```

### کاربران
```
GET|POST        /api/templates
PATCH|DELETE    /api/templates/:id
POST            /api/peers/from-template   # { templateId, name, email }
GET|POST        /api/reservations
DELETE          /api/reservations/:id
POST            /api/peers/bulk-tag        # { ids, addTags, removeTags }
POST            /api/import/wgconf         # { text, serverId? }
```

### امنیت و اعلان
```
GET|PATCH /api/security/policy
GET       /api/security/locks
POST      /api/security/locks/clear        # {} یا { kind, value }
POST      /api/audit/purge                 # { keep: 200 }
GET|POST  /api/notify/channels
PATCH|DELETE /api/notify/channels/:id
POST      /api/notify/channels/:id/test
GET       /api/audit?action=&actor=&from=&to=
```

### UX
```
GET    /api/search?q=text
GET|POST /api/views
DELETE /api/views/:id
GET|PATCH /api/me/layout
GET    /api/changelog
```

همهٔ این مسیرها با پیشوند `/api/v1/...` هم در دسترس‌اند
(`/api/v1/insights`, `/api/v1/selfcheck`, `/api/v1/backups`, `/api/v1/templates`, `/api/v1/security`).

## اندپوینت‌های نسخهٔ ۴.۰

### توکن‌های تخصصی
`GET /api/tokens` · `POST /api/tokens` · `POST /api/tokens/:id/rotate` · `DELETE /api/tokens/:id`

```json
{ "name": "billing", "scopes": ["sales:read", "sales:write"], "expiresInDays": 90 }
```

دسترسی‌ها: `servers:read|write`, `peers:read|write`, `sales:read|write`, `certbot:read|write`,
`metrics:read`, `backup:write`, `sub:read`, `*`. توکن فقط یک‌بار در پاسخ `POST` برمی‌گردد
و به‌صورت هش ذخیره می‌شود. توکن محدود به یک سرور: `{"serverId":"srv_..."}`.
خطای دسترسی: `403 scope_denied`.

### فروش
| متد | مسیر | توضیح |
|---|---|---|
| GET | `/api/sales/overview` | تنظیمات، آمار، پلن‌ها، سفارش‌ها، مشتریان |
| GET/POST | `/api/sales/plans` | فهرست و ساخت پلن (`name`, `days`, `quota`, `price`) |
| PATCH/DELETE | `/api/sales/plans/:id` | ویرایش/حذف پلن |
| GET/POST | `/api/sales/orders` | فهرست (با `?status=pending`) و ساخت سفارش |
| POST | `/api/sales/orders/:id/approve` | تأیید + ساخت سرویس + تحویل کانفیگ |
| POST | `/api/sales/orders/:id/reject` | رد با `{"reason":"..."}` |
| GET | `/api/sales/customers` | مشتریان |
| POST | `/api/sales/customers/:id/block` | بلاک/آنبلاک |
| GET/POST | `/api/sales/coupons` | کد تخفیف |
| PATCH | `/api/sales/settings` | توکن ربات، کارت، ادمین‌ها، آزمایشی |
| POST | `/api/sales/bot/test` | تست توکن ربات |
| POST | `/api/sales/bot/webhook` | ثبت وبهوک روی آدرس عمومی پنل |
| POST | `/tg/<secret>` | وبهوک تلگرام (عمومی) |

### بک‌اند wg-easy
| متد | مسیر | توضیح |
|---|---|---|
| POST | `/api/servers/test-wgeasy` | تست اتصال (`url`, `token`/`password`, `insecure`) |
| POST | `/api/servers` | با `backend:"wgeasy"`؛ اتصال قبل از ذخیره بررسی می‌شود |
| PATCH | `/api/servers/:id` | چرخش توکن/رمز wg-easy |
| POST | `/api/servers/:id/wgeasy/import` | ایمپورت کلاینت‌های موجود (idempotent) |

اگر نمونهٔ wg-easy در دسترس نباشد: `422 wgeasy_unreachable`؛ اگر عملیات کلاینت شکست
بخورد: `502 wgeasy_failed` و رکورد پنل رول‌بک می‌شود.

### گواهی SSL
`GET /api/certbot` · `GET /api/certbot/preflight?domain=app.zirra.ir` ·
`POST /api/certbot/issue` · `POST /api/certbot/renew` · `PATCH /api/certbot` ·
`GET /api/certbot/schedule`

```json
{ "domain": "app.zirra.ir", "email": "admin@zirra.ir", "method": "http",
  "dnsProvider": "cloudflare", "credentialsFile": "/etc/letsencrypt/cloudflare.ini",
  "webroot": "/var/www/html", "staging": false, "port": 0 }
```

`method` یکی از `http` (HTTP-01 روی پورت ۸۰)، `dns` (DNS-01) یا `selfsigned`.
`port: 0` یعنی TLS هم‌شمارهٔ پورت WireGuard. پاسخ پیش‌بررسی شامل `checks[]` و
`warnings[]` فارسی است؛ خطای صدور با کد `certbot_failed` یا `preflight_failed` و
پیام قابل‌اجرا برمی‌گردد.

### آینهٔ نسخه‌دار
`GET /api/v4/status` → نسخه، سرورها و بک‌اند، آمار فروش، دامنهٔ گواهی و تعداد توکن فعال.

## کدهای خطا

| کد | HTTP | معنی |
|---|---|---|
| `unauthorized` | 401 | کلید/نشست ندارد |
| `forbidden` | 403 | کلید read-only یا CSRF |
| `not_found` | 404 | منبع وجود ندارد |
| `in_use` | 409 | اینترفیس دارای کاربر است |
| `validation_error` | 422 | دادهٔ ورودی نامعتبر |
| `weak_password` | 422 | رمز با سیاست امنیتی نمی‌خواند |
| `confirm_required` | 428 | بازگردانی بکاپ نیاز به `confirm` صریح دارد |
| `locked` | 423 | آدرس/حساب موقتاً قفل شده است |
| `scope_denied` | 403 | توکن تخصصی این دسترسی را ندارد |
| `wgeasy_unreachable` | 422/502 | نمونهٔ wg-easy در دسترس نیست |
| `wgeasy_failed` | 502 | عملیات روی wg-easy شکست خورد (رول‌بک شد) |
| `invalid_bot_token` | 422 | توکن BotFather پذیرفته نشد |
| `preflight_failed` | 502 | پیش‌بررسی مانع صدور گواهی را پیدا کرد |
| `certbot_failed` | 502 | certbot نتوانست گواهی صادر کند (پیام فارسی) |
| `no_public_url` | 409 | آدرس عمومی پنل برای وبهوک تنظیم نشده است |
| `rate_limited` | 429 | تعداد درخواست زیاد |
| `internal_error` | 500 | خطای غیرمنتظره |

## OpenAPI

```
GET /api/openapi.json    # { "ok": true, "spec": { ... } }
GET /openapi.json        # سند خام
```

</div>
