# راهنمای نصب و بهره‌برداری — Portal

<div dir="rtl">

## گواهی SSL برای app.zirra.ir (بدون پروکسی Cloudflare)

نسخهٔ ۴.۰ گواهی را همیشه برای **دامنهٔ پنل** می‌گیرد (`app.zirra.ir`)، نه یک مقدار
جدا. اگر قبلاً ابر نارنجی Cloudflare روشن بوده، آن را روی **DNS only** بگذارید؛
HTTP-01 باید مستقیم به پورت ۸۰ همین سرور برسد.

```bash
sudo apt-get install -y certbot
sudo portal cert preflight         # رکورد A، پورت ۸۰، نصب certbot، تشخیص Cloudflare
sudo portal cert issue --email admin@zirra.ir
sudo systemctl restart portal-panel
```

اگر پورت ۸۰ را نمی‌توانید باز کنید، از DNS-01 استفاده کنید (نیازی به پروکسی نیست):

```bash
sudo apt-get install -y python3-certbot-dns-cloudflare
sudo install -m 600 /dev/null /etc/letsencrypt/cloudflare.ini
printf 'dns_cloudflare_api_token = %s\n' '<TOKEN>' | sudo tee /etc/letsencrypt/cloudflare.ini
sudo portal cert issue --method dns --domain app.zirra.ir --email admin@zirra.ir
```

تمدید خودکار روزانه:

```bash
echo '17 3 * * * certbot renew --quiet --deploy-hook "systemctl reload portal-panel"' | sudo tee /etc/cron.d/portal-cert
```

## اتصال یک سرور wg-easy

```bash
# 1) تست اتصال
curl -s -X POST https://app.zirra.ir/api/servers/test-wgeasy \
  -H "authorization: Bearer pt_..." -H 'content-type: application/json' \
  -d '{"wgeasy":{"url":"https://wg.example.com","token":"<API Token>","insecure":true}}'

# 2) افزودن سرور (اعتبارسنجی قبل از ذخیره انجام می‌شود)
curl -s -X POST https://app.zirra.ir/api/servers \
  -H "authorization: Bearer pt_..." -H 'content-type: application/json' \
  -d '{"name":"Remote-EU","backend":"wgeasy","iface":"wg-remote","listenPort":51821,
       "wgeasy":{"url":"https://wg.example.com","token":"<API Token>","insecure":true}}'

# 3) ایمپورت کلاینت‌های موجود
curl -s -X POST https://app.zirra.ir/api/servers/<id>/wgeasy/import \
  -H "authorization: Bearer pt_..."
```

## فروش‌بات

```bash
sudo portal bot token --token 123456:ABC-DEF...
sudo portal bot status
```
سپس در پنل: **فروش و زیرساخت → فروش‌بات** → شماره کارت و ادمین‌ها → «ثبت وبهوک».
راهنمای کامل: [`SALES-BOT.md`](SALES-BOT.md).

## ۱. پیش‌نیازها

### سرور
| مورد | حداقل | پیشنهادی |
|---|---|---|
| CPU | ۱ هسته | ۲ هسته |
| RAM | ۵۱۲ مگابایت | ۱ گیگابایت |
| دیسک | ۵ گیگابایت | ۲۰ گیگابایت |
| سیستم‌عامل | Debian 12، Ubuntu 22.04/24.04، Rocky/Alma 9، Arch | Ubuntu 24.04 |
| معماری | x86_64 / arm64 | x86_64 |
| دسترسی | root یا sudo | root |
| پورت باز | `443/tcp` و `51820/udp` | + `51821-51823/udp` برای جهش |

### نرم‌افزاری (نصب‌کننده خودش انجام می‌دهد)
* `wireguard` + `wireguard-tools` (اجباری برای تونل واقعی)
* `nodejs >= 20`
* `iptables` یا `nftables`
* `openssl`، `curl`، `git`، `iproute2`، `procps`، `rsync`، `tar`
* `certbot` (اختیاری، برای Let's Encrypt)

### پیش‌نیاز شبکه
1. یک رکورد **A** برای دامنه (مثلاً `app.zirra.ir`) به IP سرور.
2. باز کردن پورت‌ها در فایروال سرور **و** Security Group پنل ابری:
   * `443/tcp` (پنل)
   * `51820/udp` (وایرگارد) و در صورت استفاده `51821-51823/udp`
3. اگر پشت NAT هستید، پورت UDP را forward کنید.

> بدون رکورد A هم پنل کار می‌کند (self-signed)، اما کاربران باید به IP وصل شوند و در تنظیمات
> «هاست عمومی» را روی IP یا DDNS بگذارید.

---

## ۲. نصب

### روش الف (تک‌دستوری)
```bash
curl -fsSL https://raw.githubusercontent.com/amirnamdar1389/app/main/install.sh \
  | sudo bash -s -- --domain app.zirra.ir --email you@example.com
```

### روش ب (از مخزن)
```bash
git clone https://github.com/amirnamdar1389/app.git portal && cd portal
sudo bash install.sh --domain app.zirra.ir --email you@example.com
```

### ارتقای امن (بدون بازگشت ویزارد)
از نسخهٔ ۳.۷.۱ اسکریپت آپدیت **هرگز** خودش نصب کامل انجام نمی‌دهد: اگر نصبی پیدا نکند
با کد خطای ۲ متوقف می‌شود و مسیر را می‌پرسد. همچنین پس از آپدیت:
- بکاپ کد **و** `/etc/portal` گرفته می‌شود،
- `install.json` با دایرکتوری دادهٔ واقعی مقایسه می‌شود،
- مالک بودن دیتابیس و `setupRequired` از `/api/health` بررسی می‌شود.

`scripts/install.sh` هم اگر یک `portal.json` دارای مالک پیدا کند، همان دایرکتوری داده را
می‌پذیرد (وگرنه سرویس روی `/var/lib/portal` خالی بالا می‌آمد و ویزارد برمی‌گشت).

### تعمیر و آپدیت مستقل (بدون git)
```bash
curl -fsSL https://raw.githubusercontent.com/amirnamdar1389/app/main/scripts/upgrade.sh \
  | sudo bash -s
```

نسخهٔ هدف را می‌توان با `--ref vX.Y.Z` پین کرد؛ پیش‌فرض آخرین تگ منتشرشده است.
`scripts/upgrade.sh` مستقل است: محل نصب را از systemd/پروسهٔ در حال اجرا/مسیرهای متعارف پیدا می‌کند، پشتیبان می‌گیرد، فایل‌ها را جایگزین می‌کند،
`install.json` را به‌روز می‌کند، سرویس را ری‌استارت می‌کند و در صورت خرابی rollback می‌زند.
همچنین اگر هیچ نصبی پیدا نکند، خودش نصب‌کنندهٔ کامل را اجرا می‌کند.

### اگر دانلود با خطای 404 مواجه شد
فایل `install.sh` همیشه باید در شاخهٔ پیش‌فرض (`main`) باشد. اگر پروژه روی شاخهٔ دیگری است:

```bash
export PORTAL_BRANCH=arena/8dc8b905-app
curl -fsSL "https://raw.githubusercontent.com/amirnamdar1389/app/${PORTAL_BRANCH}/install.sh" \
  | sudo -E bash -s -- --domain app.zirra.ir
```

یا مستقیم از مخزن نصب کنید:

```bash
git clone -b <branch> https://github.com/amirnamdar1389/app.git portal
cd portal && sudo bash install.sh --domain app.zirra.ir
```

### روش ج (پیش‌نمایش بدون تغییر سیستم)
```bash
sudo bash scripts/install.sh --domain app.zirra.ir --dry-run
```

### گزینه‌ها
```
--domain <host>      دامنه پنل
--email <address>    ایمیل Let's Encrypt
--port <n>           پورت پنل (443)
--wg-port <n>        پورت UDP وایرگارد (51820)
--ref <git-ref>      نصب تگ/برنچ مشخص
--no-tls             HTTP بدون TLS
--yes / --force      غیرتعاملی
--dry-run            فقط نمایش
```

---

## ۳. اولین ورود (ویزارد مالک)

پنل را در مرورگر باز کنید: `https://app.zirra.ir`

* **مرحلهٔ ۱ — مالک:** نام، ایمیل، رمز عبور (حداقل ۸ کاراکتر) و دامنه.
* **مرحلهٔ ۲ — سرور وایرگارد:** نام سرور، نام اینترفیس (`wg0`)، پورت UDP (پیش‌فرض 51820)،
  شبکهٔ IPv4 (`10.66.66.0/24`)، شبکهٔ IPv6 (`fd42:42:42::/64`)، MTU (۱۴۲۰) و DNS پیش‌فرض.
* **مرحلهٔ ۳ — مرور:** تأیید و ساخت.

> این اطلاعات **فقط یک‌بار** پرسیده می‌شود. بعد از آن هر تغییری از «تنظیمات» انجام می‌شود.
> آدرس سرور به‌طور خودکار `10.66.66.1/24` (و `fd42:42:42::1/64`) تنظیم می‌شود و کانفیگ سرور
> در `/etc/wireguard/wg0.conf` نوشته و اینترفیس بالا آورده می‌شود.

---

## ۴. بعد از نصب: چک‌لیست

```bash
portal status                      # سرویس و سلامت
portal doctor                      # بررسی کامل
wg show                            # اینترفیس و peerها
systemctl status portal-panel      # سرویس پنل
sysctl net.ipv4.ip_forward         # باید 1 باشد
```

سپس در پنل: **کاربران → کاربر جدید** → دانلود `.conf` یا اسکن QR → وارد کردن در اپ WireGuard.

---

## ۵. آپدیت و بازگشت

```bash
portal update --check     # نسخه جدید هست؟
sudo portal update        # آپدیت + پشتیبان + health-check + rollback
sudo portal update --ref v1.4.0   # بازگشت به نسخه مشخص
```

---

## ۶. TLS

| سناریو | نتیجه |
|---|---|
| دامنه resolves می‌شود + `--email` | گواهی Let's Encrypt + hook تمدید خودکار |
| دامنه resolves نمی‌شود | گواهی self-signed (هشدار مرورگر) |
| گواهی دستی | فایل‌ها را در `/etc/portal/tls/portal.crt` و `portal.key` بگذارید و `portal restart` |

تمدید دستی:
```bash
certbot renew --deploy-hook /etc/letsencrypt/renewal-hooks/deploy/portal.sh
```

---

## ۷. تنظیمات مهم بعد از نصب

| مسیر | تنظیم |
|---|---|
| تنظیمات → عمومی | دامنه، هاست عمومی (Endpoint)، پورت پنل، زبان، تم، TLS |
| تنظیمات → وایرگارد | پورت پیش‌فرض، MTU، Keepalive، DNS پیش‌فرض، IPv6، AllowedIPs |
| تنظیمات → اشتراک | فعال بودن، مسیر (`sub`)، آدرس پایه |
| تنظیمات → اعلان‌ها | Webhook و Telegram + رویدادها |
| تنظیمات → امنیت | عمر نشست، سقف تلاش ناموفق، قفل، 2FA، تغییر رمز |
| سرورها | چند اینترفیس، پورت جهش، اعمال/ری‌استارت، کانفیگ سرور |

---

## ۷.۵ کلادفلر (پروکسی / ابر نارنجی) — مهم

کلادفلر فقط ترافیک **HTTP/HTTPS** را پروکسی می‌کند. این یعنی:

| رکورد | حالت لازم | دلیل |
|---|---|---|
| `app.zirra.ir` (پنل) | می‌تواند **Proxy (ابر نارنجی)** باشد | فقط TCP/443 است |
| `vpn.zirra.ir` (Endpoint وایرگارد) | باید **DNS only (ابر خاکستری)** باشد | WireGuard روی **UDP** است و کلادفلر UDP را پروکسی نمی‌کند |

> اگر نام Endpoint هم پروکسی شود، همهٔ کلاینت‌ها به IP کلادفلر وصل می‌شوند و **هیچ تونلی بالا نمی‌آید**.
> پنل این حالت را در صفحهٔ «سیستم → عیب‌یابی» با خطای
> «is a Cloudflare proxy — set a DNS-only endpoint host» نشان می‌دهد.

### ۱) تنظیم درست DNS

```text
A   app.zirra.ir   203.0.113.10   Proxy ON    ← پنل
A   vpn.zirra.ir   203.0.113.10   Proxy OFF   ← وایرگارد (DNS only)
```

سپس در پنل → **تنظیمات → وایرگارد → هاست Endpoint** مقدار `vpn.zirra.ir` را بگذارید
(اگر رکورد DNS-only ندارید، همان IP سرور را بگذارید).

### ۲) گواهی TLS برای حالتِ پروکسی

وقتی ابر نارنجی روشن است، TLS در لبهٔ کلادفلر خاتمه می‌یابد و کلادفلر به سرور شما وصل می‌شود.
سه گزینه دارید:

| گزینهٔ SSL/TLS در کلادفلر | نیازمندی | توصیه |
|---|---|---|
| **Full (strict)** | گواهی معتبر روی سرور | ✅ بهترین — گواهی Origin نصب کنید |
| **Full** | هر گواهی (حتی self-signed) | ⚠️ کار می‌کند ولی اعتبارسنجی ندارد |
| **Flexible** | HTTP روی سرور | ❌ استفاده نکنید |

**Flexible را انتخاب نکنید**: در این حالت کلادفلر با HTTP به سرور وصل می‌شود، کوکی نشست پنل
`Secure` است و مرورگر آن را روی لینک HTTPS… ارسال می‌کند اما سرور شما را HTTP می‌بیند → رفتار
غیرقابل پیش‌بینی، و ترافیک بین کلادفلر و سرور بدون رمز عبور می‌کند.

### ۳) گواهی Origin کلادفلر (۱۵ ساله، رایگان)

```bash
# 1) در کلادفلر: SSL/TLS → Origin Server → Create Certificate
#    (Hostnames: app.zirra.ir)  سپس cert و key را ذخیره کنید
sudo portal tls origin.pem origin.key     # اعتبارسنجی + نصب + ری‌استارت خودکار

# 2) در کلادفلر: SSL/TLS → Overview → Full (strict)
```

`portal tls` قبل از نصب بررسی می‌کند که گواهی معتبر و **متعلق به همان کلید خصوصی** باشد،
سپس با مجوز `0644/0600` در `/etc/portal/tls/` می‌نشیند.

### ۴) اگر Let's Encrypt می‌خواهید

با ابر نارنجی روشن، `certbot --standalone` (چالش HTTP-01) کار **نمی‌کند** چون پورت ۸۰ در لبهٔ
کلادفلر است. یکی از این راه‌ها:

* موقتاً رکورد را **DNS only** کنید، گواهی بگیرید، بعد پروکسی را روشن کنید (گواهی ۹۰ روزه، تمدید باید تکرار شود)؛
* یا از **DNS-01** استفاده کنید:
  ```bash
  sudo apt install -y python3-certbot-dns-cloudflare
  sudo certbot certonly --dns-cloudflare --dns-cloudflare-credentials ~/.secrets/cf.ini        -d app.zirra.ir --deploy-hook /etc/letsencrypt/renewal-hooks/deploy/portal.sh
  ```
* یا همان **Origin Certificate** کلادفلر را نصب کنید (ساده‌ترین و پایدارترین).

### ۵) تنظیمات پیشنهادی کلادفلر برای پنل

| بخش | مقدار |
|---|---|
| SSL/TLS → Edge Certificates → **Always Use HTTPS** | On |
| SSL/TLS → **Minimum TLS Version** | TLS 1.2 |
| Speed → **Rocket Loader** | **Off** (JS را دستکاری می‌کند و SPA را می‌شکند) |
| Caching → **Cache Level** | Standard (فایل‌های `/assets/*` کش می‌شوند، `/api/*` نه) |
| Network → **WebSockets** | On |
| Security → **Bot Fight Mode** | در صورت استفاده از API با کلید، Off |
| Security → WAF → **Rate limiting** | اختیاری: ۶۰ درخواست در دقیقه برای `/api/*` |

هدر `Cache-Control` پنل برای `/api/*` برابر `no-store` است و برای فایل‌های استاتیک کش طولانی دارد؛
پس نیازی به Page Rule خاصی نیست.

### ۶) IP واقعی کاربران

پنل هدر `CF-Connecting-IP` را **فقط** وقتی می‌پذیرد که اتصال از محدودهٔ IPهای کلادفلر بیاید؛
یک مهاجم نمی‌تواند با جعل `X-Forwarded-For` لاگ/محدودیت نرخ را دور بزند.
اگر از nginx یا Caddy جلوی پنل استفاده می‌کنید، `PORTAL_TRUST_PROXY=1` را در سرویس ست کنید:

```bash
sudo systemctl edit portal-panel
# [Service]
# Environment=PORTAL_TRUST_PROXY=1
sudo systemctl restart portal-panel
```

---

## ۸. عیب‌یابی

### پنل باز نمی‌شود
```bash
portal status
journalctl -u portal-panel -n 100 --no-pager
ss -lptn 'sport = :443'
```

### «حالت شبیه‌سازی» در بنر
`wg` نصب نیست یا ماژول کرنل لود نمی‌شود:
```bash
apt install -y wireguard wireguard-tools
modprobe wireguard && lsmod | grep wireguard
portal restart
```
اگر کرنل اجازه نمی‌دهد، از پیاده‌سازی userspace استفاده کنید:
```bash
apt install -y wireguard-go   # یا boringtun
echo 'WG_QUICK_USERSPACE_IMPLEMENTATION=wireguard-go' >> /etc/default/wg-quick
```

### کاربر وصل می‌شود ولی اینترنت ندارد
```bash
sysctl net.ipv4.ip_forward          # 1
iptables -t nat -L POSTROUTING -n   # MASQUERADE برای 10.66.66.0/24
portal doctor
```
* در پنل، «اینترفیس خروجی» (`outIface`) را روی نام واقعی کارت شبکه بگذارید (`ip route get 1.1.1.1`).
* در ابرها (AWS/GCP) منبع/مقصد فورواردینگ باید فعال باشد.

### Handshake انجام می‌شود ولی سرعت پایین است
* MTU را روی 1380 یا 1280 تست کنید.
* مطمئن شوید `bbr` فعال است: `sysctl net.ipv4.tcp_congestion_control`.
* افت UDP می‌تواند ناشی از فیلترینگ باشد؛ پورت‌های جهش را فعال کنید.

### خطای «too many failed attempts»
`/etc/portal/config.json` و دیتابیس را نفیض نکنید؛ کافی است چند دقیقه صبر کنید یا سرویس را ری‌استارت کنید:
```bash
portal restart
```

### ریست رمز مالک
```bash
portal passwd            # تعاملی
portal passwd --password 'NewPass123!'
```

---

## ۹. حذف

```bash
sudo portal uninstall          # حذف اپ، نگه‌داشتن دیتابیس
sudo portal uninstall --purge  # حذف کامل
```

---

## ۱۰. مهاجرت به سرور جدید

```bash
# روی سرور قدیم
portal backup            # → /var/backups/portal/portal-<date>.json

# روی سرور جدید: نصب، سپس از پنل «سیستم → بازگردانی» فایل را بدهید
```

پس از بازگردانی، کلیدهای سرور هم منتقل می‌شوند و کاربران بدون تغییر کانفیگ وصل می‌شوند
(به شرط یکسان بودن IP/دامنه).

</div>
