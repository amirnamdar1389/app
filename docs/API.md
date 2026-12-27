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

## کدهای خطا

| کد | HTTP | معنی |
|---|---|---|
| `unauthorized` | 401 | کلید/نشست ندارد |
| `forbidden` | 403 | کلید read-only یا CSRF |
| `not_found` | 404 | منبع وجود ندارد |
| `in_use` | 409 | اینترفیس دارای کاربر است |
| `validation_error` | 422 | دادهٔ ورودی نامعتبر |
| `rate_limited` | 429 | تعداد درخواست زیاد |
| `internal_error` | 500 | خطای غیرمنتظره |

## OpenAPI

```
GET /api/openapi.json    # { "ok": true, "spec": { ... } }
GET /openapi.json        # سند خام
```

</div>
