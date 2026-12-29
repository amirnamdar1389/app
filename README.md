# digitalxsh | دیجیتال ایکسش ✨

**گران نخرید، ارزان بخرید** — پریمیوم | استارز | گرام

سایت معرفی خدمات **digitalxsh (دیجیتال ایکسش)** با طراحی اختصاصی، انیمیشن‌های جذاب و پشتیبانی از **۳ زبان (فارسی / English / العربية)**. خرید همهٔ خدمات فقط از طریق ربات تلگرام:

🤖 **[@digitalxshagent](https://t.me/digitalxshagent)** — https://t.me/digitalxshagent

---

## ✨ امکانات

- 🎨 طراحی اختصاصی Dark Premium با گرادیان بنفش/آبی، کارت‌های شیشه‌ای و افکت‌های نوری
- 🌍 **۳ زبانه:** فارسی (RTL) • English (LTR) • العربية (RTL) — با دکمهٔ FA/EN/ع در هدر و ذخیره در مرورگر
- 📱 کاملاً ریسپانسیو: دسکتاپ، تبلت و موبایل + منوی موبایل
- 🎬 انیمیشن‌ها: ستاره‌های متحرک (Canvas)، کارت‌های شناور، شمارندهٔ آمار، افکت Tilt سه‌بعدی روی کارت‌ها، Reveal هنگام اسکرول، Marquee، نوار پیشرفت
- 💎 خدمات: **Premium** (پریمیوم تلگرام) • **Stars** (استارز) • **Gram** (گرام)
- 💰 بخش قیمت‌ها با تب‌های جداگانه + دکمهٔ سفارش به ربات
- ❓ سوالات متداول (آکاردئون)، دکمهٔ شناور تلگرام، کپی آیدی ربات
- ⚡ استاتیک ۱۰۰٪ — بدون بک‌اند، سریع، سبک (مناسب VPS و Cloudflare)

---

## ⚡️ نصب روی VPS — دستور نصب

روی سرور (Ubuntu/Debian) با دسترسی root:

```bash
git clone https://github.com/amirnamdar1389/app.git
cd app
sudo bash install.sh digitalxsh.com
```

> `digitalxsh.com` را با دامنهٔ خودتان جایگزین کنید. بدون دامنه هم کار می‌کند: `sudo bash install.sh`

اسکریپت `install.sh` به‌صورت خودکار:

1. Nginx + ابزارها را نصب می‌کند
2. سایت را به `/var/www/digitalxsh` کپی می‌کند
3. کانفیگ Nginx را می‌سازد و فعال می‌کند
4. فایروال را برای پورت‌های `22 / 80 / 443` باز می‌کند
5. گواهی SSL (Let's Encrypt) می‌گیرد تا HTTPS فعال شود
6. در پایان سلامت origin را با `curl` چک می‌کند

### اجرای محلی (تست)

```bash
python3 -m http.server 8080
# باز کنید: http://localhost:8080
```

---

## ☁️ اتصال به Cloudflare — بدون خطای 521

خطای **521** یعنی Cloudflare نمی‌تواند به سرور (origin) وصل شود. برای اینکه هرگز 521 نگیرید:

| قدم | کار |
|------|------|
| 1 | در Cloudflare → **DNS** رکورد `A` برای `@` و `www` به IP سرور بسازید و **Proxy = روشن 🟠** باشد |
| 2 | `install.sh` را با دامنه اجرا کنید تا Nginx روی `80/443` بالا بیاید و SSL گرفته شود |
| 3 | در Cloudflare → **SSL/TLS → Overview** حالت را روی **Full (Strict)** بگذارید |
| 4 | **Always Use HTTPS** را روشن کنید |

> ⚠️ اگر SSL هنوز صادر نشده (DNS تازه ساخته شده)، موقتاً حالت را روی **Flexible** بگذارید تا گواهی صادر شود، بعد دوباره **Full (Strict)** کنید. حالت Flexible دائمی باعث حلقهٔ ریدایرکت می‌شود.
>
> 🔍 عیب‌یابی 521: روی سرور `curl -I http://127.0.0.1/` باید `200` بدهد و `ss -tlnp` باید پورت 80 را نشان دهد. `install.sh` هر دو را خودکار چک می‌کند.

### روش جایگزین: Cloudflare Pages (بدون VPS)

1. dash.cloudflare.com → **Workers & Pages → Create → Pages → Connect to Git**
2. ریپوی `amirnamdar1389/app` را انتخاب کنید
3. **Build command:** خالی • **Output directory:** `/`
4. **Custom domains** → دامنه‌تان را اضافه کنید (پروکسی خودکار فعال می‌شود)

---

## 🗂 ساختار پروژه

```
.
├── index.html                  # صفحهٔ اصلی (تک‌صفحه‌ای، ۳ زبانه)
├── 404.html                    # صفحهٔ خطا
├── install.sh                  # اسکریپت نصب VPS (ضد 521)
├── deploy/nginx/digitalxsh.conf# کانفیگ مرجع Nginx
├── assets/
│   ├── css/style.css           # استایل کامل (Dark UI + انیمیشن‌ها)
│   └── js/app.js               # ترجمه‌ها (FA/EN/AR) + انیمیشن‌ها
├── robots.txt  sitemap.xml
└── .nojekyll
```

## 🎨 شخصی‌سازی سریع

| چه چیزی | کجا |
|--------|------|
| رنگ اصلی | `assets/css/style.css` → متغیرهای `--accent`, `--accent-2` |
| آیدی ربات | جستجو/جایگزینی `@digitalxshagent` در همهٔ فایل‌ها |
| دامنه | `install.sh` (آرگومان) + `index.html` (canonical) + `sitemap.xml` |
| متن‌ها | `assets/js/app.js` → آبجکت `T` (fa/en/ar) |

---

ساخته‌شده با ❤️ برای **digitalxsh | دیجیتال ایکسش** — گران نخرید، ارزان بخرید.
