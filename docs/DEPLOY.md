# 🚀 استقرار بدون پورت زیرا چت روی zirra.ir

هدف: آدرس نهایی **https://zirra.ir** بدون هیچ پورتی در URL.
برنامه روی شبکه داخلی Docker اجرا می‌شود و فقط پروکسی (Caddy یا Cloudflare Tunnel) به بیرون وصل است.

## روش ۱ — Caddy + HTTPS خودکار (پیش‌فرض نصب‌کننده)

نصب‌کننده از شما دامنه می‌پرسد (پیش‌فرض: `zirra.ir`) و خودش همه‌چیز را می‌سازد:

```bash
curl -fsSL https://raw.githubusercontent.com/amirnamdar1389/app/arena/4101de97-app/install.sh | bash
# یا:
git clone -b arena/4101de97-app https://github.com/amirnamdar1389/app.git zirachats && cd zirachats && sudo ./install.sh
```

در حالت `caddy`:
- Caddy روی **۸۰ و ۴۴۳** گوش می‌دهد و گواهی HTTPS را خودکار (Let's Encrypt) می‌گیرد.
- کانتینر برنامه (`zirachats:3000`) به هیچ پورتی روی هاست منتشر نمی‌شود.

دستی هم همین‌طور است:

```bash
cp Caddyfile.example Caddyfile   # دامنه را zirra.ir بگذارید
docker compose up -d --build
```

DNS: رکورد `A` برای `zirra.ir` و `www` به IP سرور اشاره کند.

## روش ۲ — Cloudflare Tunnel (بدون حتی یک پورت باز)

بهترین گزینه وقتی سرور پشت فایروال/NAT است یا نمی‌خواهید ۸۰/۴۴۳ باز باشد:

1. در Cloudflare Zero Trust ← Networks ← Tunnels یک تونل بسازید.
2. Public Hostname تعریف کنید: `zirra.ir` ← آدرس داخلی `http://zirachats:3000`
3. توکن تونل را در `.env` بگذارید (`CF_TUNNEL_TOKEN=...`) — نصب‌کننده در حالت `tunnel` آن را می‌پرسد.
4. اجرا:
   ```bash
   docker compose --profile tunnel up -d --build
   ```
   (در این حالت Caddy هم بالا می‌آید ولی چون UDP/TCP آن publish شده ممکن است تداخل کند؛
   اگر فقط تونل می‌خواهید، Caddy را حذف کنید: `docker compose --profile tunnel up -d zirachats cloudflared`)

SSL در این روش کاملاً سمت Cloudflare است (پایان‌به‌پایان با پروتکل اختصاصی تونل).

## روش ۳ — Caddy پشت Cloudflare (Proxy نارنجی)

اگر DNS کلودفلر را روی Proxy (ابر نارنجی) می‌گذارید:

1. SSL/TLS ← Overview: حالت **Full (Strict)**
2. برای Origin یک گواهی بسازید: SSL/TLS ← Origin Server ← Create Certificate
3. گواهی را در Caddy به‌صورت دستی سوار کنید (به‌جای Let's Encrypt خودکار).
   برای این کار در `Caddyfile` بنویسید:
   ```
   zirra.ir {
       tls /etc/caddy/origin.pem /etc/caddy/origin.key
       reverse_proxy zirachats:3000
   }
   ```
   و فایل‌ها را در compose به پوشه `/etc/caddy` مانت کنید. (یا همین روش ۲ تونل را بگیرید که ساده‌تر است.)

## روش ۴ — دسترسی مستقیم با پورت (توسعه/IP)

```bash
docker compose -f docker-compose.yml -f docker-compose.direct.yml up -d --build
# برنامه روی 127.0.0.1:3000 (قابل تغییر با HOST_PORT در .env)
```

## متغیرهای مهم `.env`

| متغیر | توضیح |
|---|---|
| `ADMIN_PHONE` | شماره مدیرکل (در نصب پرسیده می‌شود) |
| `ADMIN_NAME` | نام نمایش مدیرکل |
| `JWT_SECRET` | کلید امضای نشست‌ها (نصب‌کننده خودکار می‌سازد) |
| `SITE_URL` | آدرس نهایی `https://zirra.ir` |
| `SMSIR_API_KEY` / `SMSIR_VERIFY_TEMPLATE_ID` | کلیدهای SMS.ir برای کد ورود |
| `ALLOW_DEV_CODES` | `0` در تولید (با SMS.ir واقعی) |
| `SEED_DEMO` | `1` فقط برای دمو |
| `CF_TUNNEL_TOKEN` | توکن Cloudflare Tunnel (حالت tunnel) |
| `HOST_PORT` | پورت حالت direct |

## به‌روزرسانی و پشتیبان

```bash
sudo ./update.sh     # git pull + rebuild (داده‌ها حفظ می‌شوند)
./backup.sh          # بکاپ دیتابیس (WAL checkpoint) + آپلودها + .env
```

## عیب‌یابی سریع

- `https://zirra.ir/api/health` باید `{ "ok": true, "version": "2.0.0" }` برگرداند.
- لاگ‌ها: `docker compose logs -f zirachats` و `docker compose logs -f caddy`
- اگر گواهی صادر نشد: مطمئن شوید DNS به سرور اشاره می‌کند و پورت‌های ۸۰/۴۴۳ آزادند.
- ورود مدیر: با شماره `ADMIN_PHONE` کد پیامکی بگیرید؛ حساب خودکار مدیرکل می‌شود و پنل مدیریت در تنظیمات دیده می‌شود.
