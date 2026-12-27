# راهنمای نصب و بهره‌برداری — Portal

<div dir="rtl">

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
