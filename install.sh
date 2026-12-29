#!/usr/bin/env bash
# ============================================================
#  digitalxsh | دیجیتال ایکسش — VPS Installer
#  گران نخرید، ارزان بخرید | Premium • Stars • Gram
#  Bot: @digitalxshagent  →  https://t.me/digitalxshagent
# ============================================================
#  نصب سریع (روی VPS اوبونتو/دبیان، با دسترسی root):
#
#    git clone https://github.com/amirnamdar1389/app.git
#    cd app
#    sudo bash install.sh digitalxsh.com
#
#  بدون دامنه (تست با IP):
#    sudo bash install.sh
#
#  چرا خطای 521 نمی‌گیرید؟
#  521 یعنی Cloudflare به origin وصل نشده. این اسکریپت:
#   1) Nginx را روی 0.0.0.0:80 (و 443 بعد از SSL) بالا می‌آورد
#   2) فایروال (ufw) را برای 22/80/443 باز می‌کند
#   3) گواهی SSL می‌گیرد (Certbot) تا حالت Full (Strict) کار کند
#   4) در پایان با curl روی localhost سلامت origin را چک می‌کند
# ============================================================
set -euo pipefail

REPO_URL="https://github.com/amirnamdar1389/app.git"
APP_DIR="/var/www/digitalxsh"
DOMAIN="${1:-}"
EMAIL="${2:-admin@${DOMAIN:-localhost}}"

log()  { printf '\033[1;36m[ digitalxsh ]\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m  ✓\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m  !\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m  ✗ %s\033[0m\n' "$*" >&2; exit 1; }

# ---------- 0) پیش‌نیازها ----------
[ "$(id -u)" -eq 0 ] || die "لطفاً با sudo اجرا کنید:  sudo bash install.sh [domain]"
command -v apt-get >/dev/null 2>&1 || die "این اسکریپت برای Ubuntu/Debian است (apt-get پیدا نشد)."

log "به‌روزرسانی سیستم و نصب Nginx و ابزارها…"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y nginx curl git ufw certbot python3-certbot-nginx ca-certificates

# ---------- 1) گرفتن فایل‌های سایت ----------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC_DIR=""

if [ -f "$SCRIPT_DIR/index.html" ]; then
  SRC_DIR="$SCRIPT_DIR"
  log "فایل‌ها از پوشهٔ فعلی خوانده می‌شوند: $SRC_DIR"
else
  TMP_DIR="$(mktemp -d)"
  log "کلون ریپو از گیت‌هاب…"
  git clone --depth 1 "$REPO_URL" "$TMP_DIR/app"
  SRC_DIR="$TMP_DIR/app"
fi

log "کپی سایت به $APP_DIR …"
mkdir -p "$APP_DIR"
cp -r "$SRC_DIR/index.html" "$SRC_DIR/404.html" "$SRC_DIR/robots.txt" "$SRC_DIR/sitemap.xml" "$APP_DIR/" 2>/dev/null || true
[ -d "$SRC_DIR/assets" ] && cp -r "$SRC_DIR/assets" "$APP_DIR/"
chown -R www-data:www-data "$APP_DIR"
chmod -R 755 "$APP_DIR"
ok "فایل‌های سایت کپی شدند."

# ---------- 2) کانفیگ Nginx ----------
NGINX_CONF="/etc/nginx/sites-available/digitalxsh"
log "نوشتن کانفیگ Nginx…"

if [ -n "$DOMAIN" ]; then
  SERVER_NAME="$DOMAIN www.$DOMAIN"
else
  SERVER_NAME="_"
fi

# کانفیگ پایه (HTTP) — همیشه فعال تا Cloudflare به origin برسد (ضد 521)
cat > "$NGINX_CONF" <<EOF
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name $SERVER_NAME;

    root $APP_DIR;
    index index.html;

    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml;
    gzip_min_length 1024;

    location / { try_files \$uri \$uri/ /404.html; }

    location ~* \.(css|js|png|jpg|jpeg|gif|svg|ico|woff2?)\$ {
        expires 7d;
        add_header Cache-Control "public, immutable";
        try_files \$uri =404;
    }

    location = /404.html { internal; }
    error_page 404 /404.html;
}
EOF

ln -sf "$NGINX_CONF" /etc/nginx/sites-enabled/digitalxsh
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable nginx
systemctl restart nginx
ok "Nginx روی پورت 80 بالا آمد (ضد خطای 521)."

# ---------- 3) فایروال ----------
log "باز کردن پورت‌های 22 / 80 / 443 در فایروال…"
ufw allow OpenSSH >/dev/null 2>&1 || ufw allow 22/tcp >/dev/null 2>&1 || true
ufw allow 80/tcp >/dev/null 2>&1 || true
ufw allow 443/tcp >/dev/null 2>&1 || true
ufw --force enable >/dev/null 2>&1 || true
ok "فایروال تنظیم شد."

# ---------- 4) SSL (برای Cloudflare Full Strict) ----------
if [ -n "$DOMAIN" ]; then
  log "درخواست گواهی SSL برای $DOMAIN …"
  if certbot certonly --nginx -d "$DOMAIN" -d "www.$DOMAIN" \
        --email "$EMAIL" --agree-tos --non-interactive --keep-until-expiring 2>/dev/null; then
    # فعال‌سازی HTTPS روی 443
    cat > "$NGINX_CONF" <<EOF
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name $SERVER_NAME;
    return 301 https://\$host\$request_uri;
}
server {
    listen 443 ssl http2 default_server;
    listen [::]:443 ssl http2 default_server;
    server_name $SERVER_NAME;

    ssl_certificate     /etc/letsencrypt/live/$DOMAIN/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$DOMAIN/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers on;

    root $APP_DIR;
    index index.html;

    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml;
    gzip_min_length 1024;

    location / { try_files \$uri \$uri/ /404.html; }
    location ~* \.(css|js|png|jpg|jpeg|gif|svg|ico|woff2?)\$ {
        expires 7d;
        add_header Cache-Control "public, immutable";
        try_files \$uri =404;
    }
    location = /404.html { internal; }
    error_page 404 /404.html;
}
EOF
    nginx -t && systemctl reload nginx
    ok "SSL فعال شد — حالا در Cloudflare حالت Full (Strict) را بگذارید."
  else
    warn "گواهی SSL گرفته نشد (DNS هنوز نرسیده؟). سایت روی HTTP بالا است."
    warn "در Cloudflare موقتاً SSL را روی Flexible بگذارید، بعد از انتشار DNS دوباره:"
    warn "  sudo certbot certonly --nginx -d $DOMAIN -d www.$DOMAIN"
  fi
else
  warn "دامنه داده نشد — سایت با IP و HTTP در دسترس است."
fi

# ---------- 5) تست سلامت origin (ضد 521) ----------
log "تست سلامت origin…"
sleep 1
if curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1/ | grep -q "200"; then
  ok "Origin سالم است (HTTP 200 از localhost) — Cloudflare دیگر 521 نمی‌دهد."
else
  warn "پاسخ localhost بررسی شود:  curl -I http://127.0.0.1/"
fi
ss -tlnp | grep -E ':(80|443)\b' || true

# ---------- 6) نتیجه ----------
echo ""
echo "============================================================"
echo "  ✅ digitalxsh نصب شد!"
echo "  🤖 ربات خرید: https://t.me/digitalxshagent"
if [ -n "$DOMAIN" ]; then
  echo "  🌐 سایت: https://$DOMAIN"
  echo ""
  echo "  تنظیمات Cloudflare (مهم برای عدم خطای 521):"
  echo "   1) DNS → رکورد A برای @ و www به IP سرور، Proxy = روشن 🟠"
  echo "   2) SSL/TLS → Overview → Full (Strict)"
  echo "   3) SSL/TLS → Edge Certificates → Always Use HTTPS = روشن"
else
  echo "  🌐 سایت: http://$(hostname -I | awk '{print $1}')"
  echo "  برای دامنه: sudo bash install.sh yourdomain.com"
fi
echo "============================================================"
