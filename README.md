# پورتال — پنل مدیریت وایرگارد (Portal)

<div dir="rtl">

**پورتال** یک پنل مدیریت کامل و **بدون واسطه** برای WireGuard است: خودِ `wg` و `wg-quick` را روی کرنل مدیریت می‌کند، کانفیگ می‌سازد، حجم و انقضا را کنترل می‌کند، لینک ساب، QR، API واقعی و نصب‌کنندهٔ تک‌دستوری دارد.

* هستهٔ پنل **بدون هیچ وابستگی npm** نوشته شده (Node.js ≥ 20) — نصب سریع، سبک و پایدار.
* رابط کاربری کامل **فارسی/انگلیسی**، راست‌به‌چپ، تم تیره/روشن، آیکون‌های PNG و فونت Vazirmatn (self-hosted).
* پنل روی **443/TLS** و وایرگارد روی **UDP 51820** (قابل تغییر + پورت‌های جهش) سرویس می‌دهد.
* دامنه پیش‌فرض: **app.zirra.ir** · نام پنل: **پورتال / Portal**.

</div>

---

## ⚡ نصب با یک دستور

```bash
curl -fsSL https://raw.githubusercontent.com/amirnamdar1389/app/main/install.sh | sudo bash -s -- --domain app.zirra.ir
```

یا از داخل مخزن:

```bash
sudo bash install.sh --domain app.zirra.ir
```

نصب‌کننده به‌صورت خودکار: WireGuard و ابزارهای لازم را نصب می‌کند، Node.js ≥ 20 را تضمین می‌کند،
دایرکتوری‌ها و کاربر سرویس را می‌سازد، کد را در `/opt/portal` مستقر می‌کند، **sysctl** و
**ip_forward** را تنظیم می‌کند، پورت‌های فایروال را باز می‌کند، **گواهی TLS** (Let's Encrypt یا self-signed)
می‌سازد، سرویس **systemd** را فعال می‌کند و در پایان آدرس پنل را چاپ می‌کند.

| گزینه | توضیح |
|---|---|
| `--domain <host>` | دامنهٔ پنل (پیش‌فرض `app.zirra.ir`) |
| `--email <mail>` | ایمیل برای دریافت گواهی Let's Encrypt |
| `--port <n>` | پورت پنل (پیش‌فرض `443`) |
| `--wg-port <n>` | پورت UDP وایرگارد (پیش‌فرض `51820`) |
| `--ref <git-ref>` | نصب نسخه/تگ مشخص |
| `--no-tls` | اجرا روی HTTP (توصیه نمی‌شود) |
| `--dry-run` | نمایش برنامهٔ نصب بدون تغییر در سیستم |
| `--yes` | نصب غیرتعاملی |

> **اولین ورود:** پنل فقط **یک‌بار** ویزارد مالک را نشان می‌دهد (نام، ایمیل، رمز، دامنه، پورت وایرگارد، شبکه، DNS).

---

## 🔄 آپدیت با یک دستور

```bash
sudo portal update            # آپدیت به آخرین نسخه (با پشتیبان‌گیری و rollback خودکار)
sudo portal update --check    # فقط بررسی نسخهٔ جدید
sudo portal update
```

اگر `portal update` خطای «no installation found» داد یا نصب از پوشهٔ غیرمعمول اجرا می‌شود، از
اسکریپت تعمیر مستقل استفاده کنید (محل نصب را خودش پیدا می‌کند):

```bash
curl -fsSL https://raw.githubusercontent.com/amirnamdar1389/app/main/scripts/upgrade.sh \
  | sudo bash -s
```

بدون `--ref` آخرین نسخهٔ منتشرشده نصب می‌شود. اگر محل نصب را اشتباه تشخیص داد،
`--prefix /path/to/portal` را اضافه کنید؛ برای دیدن برنامه بدون تغییر چیزی `--dry-run`.

آپدیت **git-versioned** است: ابتدا از کد فعلی نسخهٔ پشتیبان می‌گیرد، سپس تگ جدید را checkout می‌کند،
داده‌ها را migrate می‌کند، سرویس را ری‌استارت می‌کند و اگر health-check شکست بخورد **به‌صورت خودکار
به نسخهٔ قبلی برمی‌گردد**.

---

## 🆕 نسخهٔ ۴.۰ — فروش، wg-easy، گواهی واقعی، توکن تخصصی

### بخش تازهٔ پنل: «فروش و زیرساخت» (`#/sales`)
هشت تب: نمای کلی، سفارش‌ها، پلن‌ها، مشتریان، فروش‌بات، گواهی SSL، بک‌اند سرورها، توکن‌ها.

### سرورها با بک‌اند wg-easy
هر سرور می‌تواند محلی (`local`) یا ریموت (`wgeasy`) باشد. در تب «بک‌اند سرورها»
آدرس نمونهٔ wg-easy و **API Token** (یا رمز ادمین) را بدهید؛ اتصال قبل از ذخیره
تست می‌شود و از آن به بعد ساخت/حذف/فعال‌سازی کلاینت‌ها و کانفیگ‌ها از همان نمونه
انجام می‌شود. کلاینت‌های قبلی wg-easy با یک دکمه ایمپورت می‌شوند و مصرف/handshake
هر ۳۰ ثانیه همگام می‌شود.

```bash
# یک سرور ریموت اضافه کنید
curl -s -X POST https://app.zirra.ir/api/servers -H "authorization: Bearer pt_..." \
  -H 'content-type: application/json' -d '{
    "name":"Remote-EU","backend":"wgeasy","iface":"wg-remote","listenPort":51821,
    "wgeasy":{"url":"https://wg.example.com","token":"<API Token>","insecure":true}
  }'
```

### گواهی SSL برای `app.zirra.ir` — بدون پروکسی Cloudflare
گواهی همیشه برای **دامنهٔ پنل** صادر می‌شود، نه یک «دامنهٔ ssl» جدا. دو روش واقعی:

| روش | نیازمندی |
|---|---|
| HTTP-01 (پیش‌فرض) | پورت ۸۰ باز، رکورد A مستقیم روی IP سرور (ابر نارنجی Cloudflare خاموش) |
| DNS-01 | رشته‌های DNS API (مثلاً Cloudflare) در یک فایل اعتبارنامه |

پورت ۴۴۳ برای صدور لازم نیست؛ TLS پنل می‌تواند روی **همان شمارهٔ پورت WireGuard** (TCP)
سرو شود. اگر certbot نصب نباشد یا حالت شبیه‌سازی فعال باشد، یک گواهی self-signed
واقعی ساخته می‌شود تا پنل بدون TLS نماند. پیش‌بررسی، دلیل هر خطا را فارسی می‌گوید:

```bash
sudo portal cert preflight      # چه چیزی مانع صدور است؟
sudo portal cert issue          # صدور برای app.zirra.ir
sudo portal cert renew          # تمدید
sudo portal cert status
```

### توکن‌های تخصصی و اختصاصی
هر سرویس می‌تواند توکن خودش را داشته باشد: `servers:*`، `peers:*`، `sales:*`،
`certbot:*`، `metrics:read`، `backup:write`، `sub:read` یا `*`. توکن هش می‌شود،
فقط یک‌بار نمایش داده می‌شود، قابل چرخش/ابطال است و می‌تواند به یک سرور محدود شود.
کلیدهای قدیمی v3 بدون تغییر کار می‌کنند.

### فروش‌بات تلگرام با کارت‌به‌کارت — ۱۰۰ قابلیت
پلن، سفارش، رسید، تأیید ادمین، تحویل خودکار `.conf` + QR + لینک ساب، کد تخفیف،
سرویس آزمایشی، پیام همگانی و **پنل مدیریت داخل خود ربات**. راهنمای کامل:
[`docs/SALES-BOT.md`](docs/SALES-BOT.md).

---

## 🧰 پیش‌نیازها

| مورد | حداقل | توضیح |
|---|---|---|
| سیستم‌عامل | Debian 12 / Ubuntu 22.04 / Rocky 9 / Alma 9 (یا Arch) | نصب‌کننده از `apt/dnf/pacman/zypper/apk` پشتیبانی می‌کند |
| معماری | x86_64 یا arm64 | سایر معماری‌ها تست نشده‌اند |
| Node.js | **۲۰ یا بالاتر** | نصب‌کننده خودش نصب می‌کند (NodeSource یا tarball رسمی) |
| WireGuard | `wireguard-tools` + ماژول کرنل | در صورت نبود ماژول، حالت userspace قابل استفاده است |
| منابع | ۵۱۲MB RAM · ۱ هسته · ۵GB دیسک | برای چند صد کاربر کافی است |
| دسترسی | **root** | برای مدیریت `wg`، پورت 443 و sysctl |
| شبکه | پورت `443/tcp` و `51820/udp` باز | در فایروال سرور و Security Group ابری |

لیست کامل و راهنمای دستی: [`docs/INSTALL.md`](docs/INSTALL.md)

---

## ✨ امکانات (۲۲۸ قابلیت اختصاصی — ۴۰ پایه + ۳۰ نسخهٔ ۱.۵ + ۵۸ نسخهٔ ۳.۷.۱ + ۱۰۰ فروش‌بات نسخهٔ ۴.۰)

فهرست کامل با توضیح فنی هر مورد: [`docs/FEATURES.md`](docs/FEATURES.md)

### 🛒 تازه در نسخهٔ ۴.۰ (فروش‌بات ۱۰۰ قابلیت + wg-easy + گواهی + توکن تخصصی)
- بخش تازهٔ «فروش و زیرساخت» با ۸ تب، بک‌اند wg-easy، صدور گواهی برای `app.zirra.ir`
  با HTTP-01/DNS-01 و بدون پروکسی، توکن‌های محدود به هر سرویس، و فروش‌بات کارت‌به‌کارت
  با تأیید رسید و پنل مدیریت درون ربات. جزئیات: `CHANGELOG.md` و `docs/SALES-BOT.md`.

### 🚀 تازه در نسخهٔ ۳.۷.۱ (۵۸ قابلیت)
صفحهٔ **بینش** با ۶ تب · تلمتری زندهٔ پروسه و حلقهٔ رویداد · دفتر درخواست‌ها و خطاها با stack ·
گزارش درخواست‌های کند · ۱۱ متریک تازهٔ Prometheus · **بررسی سلامت ۱۳گانه** و **تعمیر خودکار** ·
بکاپ فوری/فهرست/دانلود/بازگردانی با بکاپ ایمنی خودکار · **کیت بازیابی فاجعه (ZIP)** ·
پرمصرف‌ترین کاربران (۱ ساعت تا ۳۰ روز) · **گزارش درآمد و فیلدهای مالی هر کاربر** ·
پیش‌بینی اتمام حجم · خلاصهٔ روزانه · اجرای دستی کنترل حجم · **قالب‌های کاربر** ·
**رزرو IP** · برچسب‌گذاری گروهی · **ایمپورت `wg0.conf`** · سیاست رمز عبور · دفتر قفل پایدار ورود ·
قفل بی‌کاری جلسه · پروکسی مورد اعتماد (IP واقعی) · هدرهای CSP/HSTS · الزام ۲FA ·
**کانال‌های اعلان وب‌هوک/تلگرام/دیسکورد/اسلک با تست و امضای HMAC** · جست‌وجوی سراسری ·
نماهای ذخیره‌شده · چیدمان داشبورد · نمایش تغییرات نسخه‌ها · فیلتر و پاک‌سازی گزارش‌ها ·
و **رفع قطعی باگ «دکمهٔ بعدی» و بازگشت ویزارد بعد از آپدیت**.

### ⚡ تازه در نسخهٔ ۱.۵ (۳۰ قابلیت)
خروجی/ورود گروهی CSV · کپی و انتقال کاربر بین اینترفیس‌ها · تاریخچهٔ ۱۰ نسخهٔ کانفیگ ·
لینک موقت یک‌بارمصرف `/l/<token>` · صفحهٔ سلف‌سرویس `/me/<token>` · متریک Prometheus `/metrics` ·
health عمیق · خروجی CSV لاگ عملیات · چرخش کلید API · کدهای بازیابی 2FA · برچسب دستگاه در نشست‌ها ·
IP allowlist پنل · حالت و پنجرهٔ تعمیرات · پشتیبان رمزنگاری‌شده AES-256-GCM · موتور هشدار (حجم/دیسک/قطعی) ·
پنل هشدارها · صف تلاش مجدد وبهوک · پریست DNS سفارشی · سقف حجم روزانه · توقف موقت زمان‌دار ·
صفر شدن ماهانهٔ حجم · پیش‌نمایش diff و اعمال خشک کانفیگ · برگهٔ چاپی QR · تخمین اتمام حجم ·
کانال و بررسی خودکار آپدیت · **پالت فرمان `Ctrl+K`** — و رفع کامل باگ «دکمهٔ بعدی» ویزارد نصب.

<div dir="rtl">

1. نصب تک‌دستوری و آپدیت تک‌دستوری با rollback
2. مدیریت مستقیم `wg`/`wg-quick` بدون واسطه (بدون سرویس واسط)
3. پنل روی 443 با TLS خودکار (Let's Encrypt + self-signed)
4. چند اینترفیس هم‌زمان (wg0, wg1, …) با شبکه و پورت مستقل
5. پورت جهش (Port Hopping) با ریدایرکت UDP
6. حجم مصرفی (Quota) با تعلیق خودکار
7. تاریخ انقضا با تعلیق خودکار و تمدید یک‌کلیکی
8. لینک اشتراک اختصاصی `/sub/<token>` با فرمت‌های text/base64/json/zip/qr
9. تولید QR به‌صورت PNG و SVG (سرور، بدون وابستگی)
10. دانلود `.conf` و خروجی ZIP گروهی
11. DNS آماده: Cloudflare، Google، Samsung، Amazon، Quad9، AdGuard، OpenDNS + سفارشی
12. تخصیص خودکار IPv4/IPv6 دوپشته
13. PSK (کلید پیش‌اشتراک) برای هر کاربر
14. AllowedIPs آماده (Full / IPv4 / Split / Domestic)
15. MTU و PersistentKeepalive مستقل برای هر کاربر
16. تگ، یادداشت، جستجو، فیلتر و مرتب‌سازی کاربران
17. عملیات گروهی (فعال/غیرفعال/تمدید/صفر کردن حجم/حذف/چرخش کلید)
18. چرخش کلید (Rotate) و بازتولید لینک اشتراک
19. آمار زنده: ترافیک، آخرین Handshake، وضعیت آنلاین، Endpoint
20. نمودار ترافیک (SVG داخلی، بدون CDN) و دونات مصرف
21. داشبورد سلامت هاست: CPU، RAM، دیسک، Load، Uptime
22. API نسخهٔ ۱ با کلیدهای API و سطح دسترسی read/write
23. مستندات OpenAPI 3.0 در `/api/openapi.json`
24. وبهوک عمومی + ربات تلگرام برای رویدادها (حجم/انقضا/تعلیق)
25. گزارش عملیات مدیر (Audit) و رویدادهای سیستم
26. مدیریت نشست‌ها و ابطال از راه دور
27. ورود دو مرحله‌ای TOTP (Google Authenticator) با QR
28. رمزنگاری scrypt، کوکی امضاشده HMAC، محافظت CSRF، محدودیت نرخ و قفل ورود
29. پشتیبان‌گیری خودکار + پشتیبان دستی + بازگردانی از فایل
30. عیب‌یابی داخلی (`portal doctor` و صفحهٔ سیستم)
31. لاگ چرخشی و مشاهدهٔ لاگ از پنل
32. تم تیره/روشن + دوزبانه (فارسی/انگلیسی) + PWA (manifest و آیکون PNG)
33. حالت شبیه‌سازی برای دمو/توسعه بدون نصب WireGuard
34. حذف کامل با `portal uninstall --purge`
35. برندینگ اختصاصی (نام و شعار پنل) و مسیر دلخواه برای لینک اشتراک
36. مدیریت فایروال و sysctl از نصب‌کننده (BBR, fq, UDP buffers)
37. سرویس systemd با restart خودکار و محدودیت‌های امن
38. CLI کامل (`portal status|doctor|logs|backup|passwd|peers|update`)
39. تست خودکار: ۱۸ تست واحد + ۱۷ تست API + تست سراسری UI با jsdom
40. طراحی RTL حرفه‌ای، فونت Vazirmatn، آیکون‌های PNG، بدون خطای فرانت/بک

</div>

---

## 🔌 پورت‌ها و DNS

| کاربرد | پورت | پروتکل |
|---|---|---|
| پنل مدیریت | `443` | TCP/TLS |
| WireGuard (پیش‌فرض) | `51820` | UDP |
| پورت‌های جهش (اختیاری) | `51821-51823` | UDP → 51820 |

| Preset | سرورها |
|---|---|
| Cloudflare | `1.1.1.1`, `1.0.0.1`, `2606:4700:4700::1111`, `2606:4700:4700::1001` |
| Google | `8.8.8.8`, `8.8.4.4`, `2001:4860:4860::8888`, `2001:4860:4860::8844` |
| Samsung (KR/KT) | `168.126.63.1`, `168.126.63.2` |
| Amazon (Route 53) | `205.251.192.53`, `205.251.194.53`, `2620:119:35::53`, `2620:119:53::53` |
| Quad9 | `9.9.9.9`, `149.112.112.112` |
| AdGuard | `94.140.14.14`, `94.140.15.15` |
| OpenDNS | `208.67.222.222`, `208.67.220.220` |
| Custom | هر مقداری که خودتان تعیین کنید |

> این DNS‌ها در بخش «تنظیمات → وایرگارد» قابل تغییر و در کانفیگ هر کاربر قابل انتخاب است.

---

## 🔗 لینک اشتراک

هر کاربر یک توکن اختصاصی دارد:

```
https://app.zirra.ir/sub/<token>              # کانفیگ خام (text/plain)
https://app.zirra.ir/sub/<token>?format=base64
https://app.zirra.ir/sub/<token>?format=json
https://app.zirra.ir/sub/<token>?format=zip   # conf + QR + README
https://app.zirra.ir/sub/<token>?format=qr    # تصویر PNG
```

هدرهای `profile-title` و `subscription-userinfo` (`upload/download/total/expire`) ست می‌شوند تا
کلاینت‌ها حجم و انقضا را نمایش دهند. اگر کاربر معلق/منقضی باشد، پاسخ `403` با توضیح فارسی است.

---

## 🤖 API

```bash
# ساخت کلید در پنل: صفحهٔ API → کلید جدید (read یا read+write)
curl -H "X-API-Key: pk_xxx" https://app.zirra.ir/api/v1/peers
curl -X POST -H "X-API-Key: pk_xxx" -H "content-type: application/json" \
     -d '{"name":"Ali-iPhone","quota":"30GB","days":30,"dnsPreset":"cloudflare"}' \
     https://app.zirra.ir/api/v1/peers
curl -H "Authorization: Bearer pk_xxx" https://app.zirra.ir/api/v1/stats
```

مستندات کامل: [`docs/API.md`](docs/API.md) · OpenAPI: `/api/openapi.json`

---

## 🖥️ CLI

```bash
portal status          # وضعیت سرویس، پنل، کاربران
portal doctor          # عیب‌یابی کامل (wg، sysctl، گواهی، سرویس، دیسک…)
portal logs 200 -f     # لاگ زنده
portal peers           # جدول کاربران با حجم و انقضا
portal tls crt.pem key.pem   # نصب گواهی (مثلاً Cloudflare Origin) + ری‌استارت
portal backup          # پشتیبان JSON در /var/backups/portal
portal passwd          # تغییر رمز مالک
portal update --check  # بررسی آپدیت
portal uninstall --purge
```

---

## 🗂 ساختار پروژه

```
install.sh              نصب‌کنندهٔ تک‌دستوری (bootstrap)
server.js               نقطهٔ ورود پنل (HTTP/HTTPS + مسیریابی)
lib/                    هستهٔ بدون وابستگی
  paths.js  store.js  util.js  http.js
  api-core.js  api-admin.js  sub.js  openapi.js
  wg.js  wgconf.js  wgcrypto.js  peers.js  scheduler.js
  auth.js  totp.js  notify.js  doctor.js  updater.js
  qr.js  png.js  zip.js  metrics.js
web/                    رابط کاربری (SPA بدون build)
  index.html  assets/css  assets/js  assets/img (PNG)  assets/fonts
vendor/qrcode.js        تولید QR (MIT، vendored)
bin/portal.js           CLI
scripts/                install.sh · update.sh · uninstall.sh · lib/common.sh
tests/                  unit · api · ui (jsdom)
docs/                   FEATURES · INSTALL · API
```

مسیرهای زمان اجرا:

| مسیر | محتوا |
|---|---|
| `/opt/portal` | کد پنل (git checkout → آپدیت‌پذیر) |
| `/var/lib/portal` | دیتابیس `portal.json`، پشتیبان‌ها |
| `/etc/portal` | `config.json`، `install.json`، `tls/` |
| `/var/log/portal` | `portal.log` |
| `/etc/wireguard` | `wg0.conf` و … (مدیریت‌شده توسط پنل) |

---

## 🔐 امنیت

* رمز مالک با **scrypt** (N=16384) ذخیره می‌شود؛ رمز خام هیچ‌جا نوشته نمی‌شود.
* نشست‌ها کوکی **HttpOnly + SameSite=Lax + Secure** با امضای **HMAC-SHA256** هستند و در سرور قابل ابطال‌اند.
* تغییر وضعیت از مبدأ دیگر مسدود است (CSRF)، ورود ناموفق قفل می‌شود و API محدودیت نرخ دارد.
* ورود دو مرحله‌ای TOTP استاندارد (RFC 6238).
* فایل‌های کانفیگ وایرگارد با مود `0600` نوشته می‌شوند و کلید خصوصی سرور هرگز از API خارج نمی‌شود.
* سرویس با `UMask=0077` و restart خودکار اجرا می‌شود.

> برای محیط تولید، گواهی معتبر (Let's Encrypt) و باز کردن فقط پورت‌های لازم را فراموش نکنید.

---

## 🧪 تست

```bash
node --test tests/unit.test.js tests/api.test.js    # ۴۱ تست
npm install --no-save jsdom
node --test tests/ui.test.js                        # ۲ سناریوی سراسری UI (ویزارد + ورود + همهٔ صفحات)
```

تست UI پنل واقعی را بالا می‌آورد، در jsdom لاگین می‌کند و همهٔ صفحات را می‌پیماید؛ هر خطای کنسول،
کلید ترجمهٔ گم‌شده یا مقدار `undefined` تست را شکست می‌دهد.

---

## 🩺 عیب‌یابی سریع

| نشانه | راه‌حل |
|---|---|
| دکمهٔ «بعدی» در ویزارد نصب کار نمی‌کرد | در ۳.۷.۱ رفع شد (اعتبارسنجی درون‌صفحه‌ای + دارایی‌های نسخه‌دار). بعد از آپدیت `Ctrl+Shift+R` بزنید |
| بعد از آپدیت دوباره ویزارد نصب آمد | یعنی سرویس به دایرکتوری دادهٔ دیگری نگاه می‌کند؛ `portal doctor` بخش `state` و `install.json` را ببینید، سپس از صفحهٔ بینش → بکاپ، آخرین بکاپ را بازگردانید |
| آپدیت خطای «nothing that looks like a Portal install was found» داد | عمدی است (جلوگیری از نصب دوباره)؛ با `--prefix /path/to/portal` مسیر واقعی را بدهید |
| `portal update` → «no installation found» | `sudo bash scripts/upgrade.sh` (محل نصب را خودکار پیدا می‌کند؛ در صورت نیاز `--prefix`) |
| `curl: (22) ... 404` هنگام نصب | فایل نصب روی شاخهٔ دیگری است؛ `PORTAL_BRANCH=<branch>` را تنظیم کنید یا شاخه را به `main` مرج کنید |
| پنل باز نمی‌شود | `portal status` و `portal logs 100` |
| هشدار گواهی مرورگر | گواهی self-signed است؛ `--email` بدهید و دوباره نصب کنید |
| کاربر وصل نمی‌شود | `portal doctor` · پورت UDP در فایروال/کلاد باز باشد · `sysctl net.ipv4.ip_forward` |
| وصل می‌شود ولی هیچ سایتی باز نمی‌شود (پروکسی کلادفلر) | رکورد **Endpoint** باید DNS-only باشد؛ در «تنظیمات → وایرگارد → هاست Endpoint» یک نام بدون پروکسی یا IP سرور بگذارید |
| سرعت پایین | MTU را روی 1380/1280 آزمایش کنید · `bbr` فعال باشد |
| «حالت شبیه‌سازی» | `wg` روی هاست نصب نیست؛ `apt install wireguard-tools` |

---

## 📄 مجوز

MIT — فایل [`LICENSE`](LICENSE). فونت Vazirmatn با مجوز OFL و کتابخانهٔ QR با مجوز MIT همراه پروژه هستند.

---

# Portal — English summary

**Portal** is a self-hosted WireGuard control plane with a beautiful bilingual (fa/en) RTL interface.

```bash
curl -fsSL https://raw.githubusercontent.com/amirnamdar1389/app/main/install.sh | sudo bash -s -- --domain app.zirra.ir
sudo portal update
```

* Zero npm runtime dependencies, Node.js ≥ 20, drives `wg`/`wg-quick` directly.
* Panel on **443/TLS**, WireGuard on **UDP 51820** (+ hopping ports), DNS presets for Cloudflare, Google, Samsung and Amazon.
* Per-peer quota + expiry enforcement, subscription links `/sub/<token>`, PNG/SVG QR codes, `.conf`/ZIP export.
* REST API v1 with scoped keys and an OpenAPI document.
* First-run owner wizard (asked once), TOTP 2FA, audit log, sessions, backups, `portal doctor`, automatic rollback on updates.
* 40 built-in features — see [`docs/FEATURES.md`](docs/FEATURES.md), install guide in [`docs/INSTALL.md`](docs/INSTALL.md).
