# راهنمای نصب روی VPS (Ubuntu 24.04)

## روش پیشنهادی: Docker (یک‌کلیکه)

```bash
git clone https://github.com/amirnamdar1389/app.git zirahame
cd zirahame
cp .env.example .env
# APP_SECRET قوی بگذارید:
sed -i "s/change-me-to-a-long-random-string/$(openssl rand -hex 32)/" .env
docker compose up -d --build
curl http://127.0.0.1:3000/api/health
```

سپس مرورگر را روی دامنه باز کنید — نصب‌کننده فارسی مراحل زیر را راهنمایی می‌کند:
بررسی سرور ← اطلاعات سایت (نام، دامنه، ایمیل پشتیبانی) ← ساخت مالک با تأیید پیامکی ← تنظیم SMS.ir ← ورود.

> دیتا در volume به نام `zira-data` ذخیره می‌شود (دیتابیس + آپلودها) و با آپدیت کد پاک نمی‌شود.

## اتصال دامنه app.zirra.ir + HTTPS

1. رکورد DNS نوع A برای `app.zirra.ir` به IP سرور بسازید.
2. Nginx هاست را با کانفیگ [../nginx/zirahame.conf](../nginx/zirahame.conf) فعال کنید:
   ```bash
   sudo cp nginx/zirahame.conf /etc/nginx/sites-available/zirahame
   sudo ln -s /etc/nginx/sites-available/zirahame /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   ```
3. گواهی TLS:
   ```bash
   sudo apt install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d app.zirra.ir
   ```

## روش بدون Docker (Node مستقیم + PM2)

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs nginx
git clone https://github.com/amirnamdar1389/app.git zirahame && cd zirahame
(cd backend && npm ci --omit=dev)
(cd frontend && npm ci && npm run build)
sudo pm2 start backend/src/server.js --name zirahame --env production
# APP_SECRET و ALLOW_DEV_OTP=false را در env پروسس تنظیم کنید؛ سپس بخش Nginx بالا.
```

## بروزرسانی و بازگشت

```bash
bash scripts/backup.sh            # قبل از آپدیت حتماً بکاپ بگیرید
bash scripts/update.sh            # آخرین نسخه
bash scripts/update.sh v1.1.0     # نسخه مشخص
bash scripts/rollback.sh v1.0.0   # بازگشت در صورت مشکل (دیتا دست نخورده می‌ماند)
```
