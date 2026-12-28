#!/usr/bin/env bash
set -euo pipefail

# Zirra (زیرا) Website Builder - Safe Update Script (Preserves db.json + Certbot SSL)
APP_DIR="${APP_DIR:-/opt/zirra}"
BRANCH="${BRANCH:-arena/f9a000e7-app}"
DOMAIN="${DOMAIN:-zirra.ir}"

echo "=================================================="
echo "  بروزرسانی سایت‌ساز زیرا (Zirra.ir) + حفظ اطلاعات"
echo "=================================================="

if [ "$(id -u)" -ne 0 ]; then
  echo "لطفاً با sudo یا root اجرا کنید."
  exit 1
fi

if [ ! -d "$APP_DIR/.git" ]; then
  echo "پوشه نصب در $APP_DIR یافت نشد. در حال اجرای نصب..."
  curl -fsSL https://raw.githubusercontent.com/amirnamdar1389/app/${BRANCH}/install.sh | bash
  exit 0
fi

# Backup database safely
DB_FILE="${APP_DIR}/zirra/data/db.json"
BACKUP_FILE="/tmp/zirra_db_backup_$(date +%Y%m%d_%H%M%S).json"
if [ -f "$DB_FILE" ]; then
  cp "$DB_FILE" "$BACKUP_FILE"
  echo "بکاپ دیتابیس ذخیره شد: $BACKUP_FILE"
fi

# Pull latest code
git -C "$APP_DIR" fetch origin "$BRANCH"
git -C "$APP_DIR" checkout "$BRANCH"
git -C "$APP_DIR" pull --ff-only origin "$BRANCH" || {
  git -C "$APP_DIR" reset --hard "origin/$BRANCH"
}

# Restore db.json if overwritten
if [ -f "$BACKUP_FILE" ]; then
  mkdir -p "${APP_DIR}/zirra/data"
  cp "$BACKUP_FILE" "$DB_FILE"
fi

# Restart service & reload Nginx
systemctl restart zirra.service
nginx -t && systemctl reload nginx

# Check Certbot renewal silently
if command -v certbot >/dev/null 2>&1; then
  certbot renew --quiet --nginx || true
fi

echo ""
echo "✅ بروزرسانی زیرا با موفقیت انجام شد!"
echo "🌐 آدرس: https://${DOMAIN}"
echo "🔒 SSL: Certbot (Let's Encrypt) فعال و آماده"
echo "📊 وضعیت سرویس: $(systemctl is-active zirra.service)"
echo "=================================================="
