# زیرا | آموزش برنامه‌نویسی رایگان 🚀

سایت آموزش رایگان برنامه‌نویسی **زیرا** — با **بیش از ۱۲۰۰ آموزش و مقالهٔ رایگان** در ۱۲ مسیر تخصصی، طراحی مدرن (Dark UI)، فونت وزیرمتن، RTL کامل و سئوی فنی قوی (sitemap، robots، Schema.org، Open Graph، canonical).

> 🌐 دموی آنلاین پس از دیپلوی: `https://YOUR-DOMAIN.com`

---

## ✨ امکانات

- **۱۲۰۰ آموزش و مقاله** (۲۵ موضوع × ۴ نوع آموزش × ۱۲ دسته‌بندی)
- ۱۲ مسیر آموزشی: پایتون، جاوااسکریپت، HTML/CSS، ری‌اکت، نود.جی‌اس، جاوا، سی‌پلاس‌پلاس، پی‌اچ‌پی، SQL، گیت، فلاتر، هوش مصنوعی
- جستجوی زنده + فیلتر دسته‌بندی/سطح + مرتب‌سازی + صفحه‌بندی
- صفحات: خانه، همه آموزش‌ها، دسته‌بندی‌ها، ۱۲ صفحهٔ دسته‌بندی، ۱۲۰۰ صفحهٔ مقاله، درباره ما، تماس، سوالات متداول، ۴۰۴
- UI مدرن و چشم‌نواز: گرادیان‌ها، کارت‌های شیشه‌ای، انیمیشن ورود، حالت رسپانسیو کامل، هدر چسبان، نوار پیشرفت مطالعه، دکمهٔ کپی کد
- فونت فارسی **وزیرمتن** + فونت کد JetBrains Mono
- سئو: `sitemap.xml` (۱۲۰۰+ آدرس)، `robots.txt`، تگ‌های متا، Open Graph، Twitter Card، JSON-LD (WebSite / Article / FAQPage)، breadcrumb، لینک‌سازی داخلی
- استاتیک ۱۰۰٪ — بدون بک‌اند، سریع، رایگان برای میزبانی

---

## 🧰 پیش‌نیازها

- `git`
- `python3` (فقط برای بازتولید آموزش‌ها — اختیاری)
- یک حساب GitHub

---

## ⚡️ نصب و اجرای محلی (دستور نصب)

```bash
# 1) کلون پروژه
git clone https://github.com/amirnamdar1389/app.git
cd app

# 2) اجرای سرور محلی روی پورت 8080
python3 -m http.server 8080
# سپس در مرورگر باز کنید:  http://localhost:8080
```

یا با Node.js:

```bash
npx serve . -l 8080
```

### بازتولید آموزش‌ها (اختیاری)

همهٔ ۱۲۰۰ صفحه و `assets/js/data.js` و `sitemap.xml` و `robots.txt` به‌صورت خودکار ساخته می‌شوند:

```bash
# ابتدا دامنهٔ خود را در generate.py در متغیر SITE قرار دهید
python3 generate.py
```

---

## 🌍 انتشار روی اینترنت — دو روش پیشنهادی

### روش ۱ (پیشنهاد ما): Cloudflare Pages + پروکسی کلودفلر ⭐️

بدون هیچ تنظیم DNS دستی، دامنه به‌صورت خودکار از CDN و پروکسی کلودفلر عبور می‌کند.

1. وارد **dash.cloudflare.com** شوید → منوی **Workers & Pages** → **Create** → **Pages** → **Connect to Git**
2. ریپوی `amirnamdar1389/app` را انتخاب کنید
3. تنظیمات Build:
   - **Framework preset:** `None`
   - **Build command:** *(خالی بگذارید)*
   - **Build output directory:** `/`  (ریشهٔ پروژه)
4. **Save and Deploy** را بزنید
5. بعد از دیپلوی: **Custom domains** → **Set up a custom domain** → دامنه‌تان (مثلاً `zira.ir` یا `www.zira.ir`) را وارد کنید
6. اگر دامنه‌تان در کلودفلر است، رکورد CNAME به‌صورت خودکار ساخته می‌شود و **Proxy status = Proxied (ابر نارنجی)** فعال است ✅
7. پیشنهاد: در تب **SSL/TLS** حالت را روی **Full (strict)** بگذارید و **Always Use HTTPS** را روشن کنید

> نتیجه: سایت روی `https://zira.ir` با پروکسی کلودفلر بالا می‌آید.

### روش ۲: GitHub Pages + دامنهٔ سفارشی روی کلودفلر

```bash
# در ریشهٔ پروژه
echo "zira.ir" > CNAME          # دامنهٔ خود را جایگزین کنید
git add CNAME
git commit -m "set custom domain"
git push origin main
```

سپس در GitHub: **Settings → Pages**

- **Source:** `Deploy from a branch`
- **Branch:** `main` / folder: `/ (root)` → **Save**

بعد از فعال‌شدن، در همان صفحه **Custom domain** را روی `zira.ir` بگذارید و **Enforce HTTPS** را تیک بزنید.

سپس در پنل DNS کلودفلر این رکوردها را بسازید (Proxy **روشن**):

| Type | Name | Content | Proxy |
|------|------|---------|-------|
| A | `@` | `185.199.108.153` | 🟠 Proxied |
| A | `@` | `185.199.109.153` | 🟠 Proxied |
| A | `@` | `185.199.110.153` | 🟠 Proxied |
| A | `@` | `185.199.111.153` | 🟠 Proxied |
| CNAME | `www` | `amirnamdar1389.github.io` | 🟠 Proxied |

نکته‌ها:
- برای تأیید دامنه در GitHub، ممکن است لازم باشد موقتاً پروکسی (`DNS only`) باشد تا گواهی SSL صادر شود، بعد دوباره Proxied کنید.
- در کلودفلر **SSL/TLS → Overview** را روی **Full (strict)** بگذارید. حالت «Flexible» باعث حلقهٔ ریدایرکت می‌شود.
- اگر گواهی GitHub Pages هنوز صادر نشده، در **Settings → Pages** دکمهٔ **Check again** را بزنید.

---

## 🔎 تنظیمات سئو پس از انتشار (مهم)

1. **دامنه را در پروژه جایگزین کنید** (تا canonical و sitemap درست شوند):

```bash
# در generate.py مقدار SITE را عوض کنید
SITE = "https://zira.ir"

# و در فایل‌های index.html / tutorials.html / categories.html / about.html / contact.html / faq.html
# آدرس https://zira.example.com را با دامنهٔ خود جایگزین کنید
grep -rl "zira.example.com" --include="*.html" . | xargs sed -i 's|https://zira.example.com|https://zira.ir|g'
python3 generate.py   # بازتولید مقالات و sitemap با دامنهٔ جدید
```

2. در **Google Search Console** دامنه را ثبت کنید و `https://zira.ir/sitemap.xml` را Submit کنید
3. همین کار را در **Bing Webmaster Tools** انجام دهید
4. در **Cloudflare → Caching → Configuration** سطح کش را روی `Standard` بگذارید و **Brotli** را فعال کنید
5. سرعت: در **Speed → Optimization** گزینهٔ `Auto Minify` (HTML/CSS/JS) را روشن کنید
6. صفحات را با **PageSpeed Insights** و **Rich Results Test** بررسی کنید

---

## 🗂 ساختار پروژه

```
.
├── index.html                # صفحه اصلی
├── tutorials.html            # همه آموزش‌ها (جستجو/فیلتر/صفحه‌بندی)
├── categories.html           # فهرست دسته‌بندی‌ها
├── about.html  contact.html  faq.html  404.html
├── categories/               # ۱۲ صفحهٔ دسته‌بندی
├── articles/                 # ۱۲۰۰ صفحهٔ آموزش (SEO-ready)
├── assets/
│   ├── css/style.css         # استایل کامل سایت (Dark UI + RTL)
│   └── js/
│       ├── data.js           # دادهٔ ۱۲۰۰ آموزش (تولیدشده)
│       └── app.js            # جستجو، فیلتر، منو، انیمیشن‌ها
├── generate.py               # تولیدکنندهٔ محتوا، sitemap و robots
├── sitemap.xml  robots.txt
└── .nojekyll
```

---

## 🎨 شخصی‌سازی سریع

| چه چیزی | کجا |
|---|---|
| رنگ اصلی سایت | `assets/css/style.css` → متغیرهای `--accent`, `--accent-2` |
| نام سایت | جستجو/جایگزینی «زیرا» در فایل‌های HTML و `generate.py` |
| دامنه | `generate.py` → `SITE` و متاتگ‌های HTML |
| تعداد آموزش‌ها | `generate.py` → `topics` هر دسته (هر موضوع ۴ آموزش می‌سازد) |
| فونت | `@import` ابتدای `style.css` |

---

## 📄 لایسنس

محتوا و کد این پروژه آزاد است؛ استفاده، تغییر و انتشار آن با ذکر منبع «زیرا» مجاز است.

ساخته‌شده با ❤️ برای برنامه‌نویسان فارسی‌زبان.
