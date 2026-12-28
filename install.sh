#!/usr/bin/env bash
set -euo pipefail

# Zirra (زیرا) Website Builder - Single-Command VPS Installer & Certbot SSL Ready
# Domain: zirra.ir (supports Let's Encrypt Certbot SSL & *.zirra.ir subdomains)

DOMAIN="${DOMAIN:-zirra.ir}"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@zirra.ir}"
APP_PORT="${PORT:-3000}"
APP_DIR="${APP_DIR:-/opt/zirra}"
REPO_URL="${REPO_URL:-https://github.com/amirnamdar1389/app.git}"
BRANCH="${BRANCH:-arena/f9a000e7-app}"
ADMIN_USER="${ADMIN_USER:-Amir}"
ADMIN_PASS="${ADMIN_PASS:-@Amir1389}"
ENABLE_CERTBOT="${ENABLE_CERTBOT:-1}"

echo "=================================================="
echo "  نصب خودکار سایت‌ساز زیرا (Zirra.ir) + Certbot SSL"
echo "=================================================="

if [ "$(id -u)" -ne 0 ]; then
  echo "لطفاً این اسکریپت را با دسترسی root یا sudo اجرا کنید."
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl git nginx ca-certificates gnupg certbot python3-certbot-nginx

# Install Node.js 22 if missing
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -d'.' -f1 | tr -d 'v')" -lt 18 ]; then
  echo "در حال نصب Node.js 22..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

# Clone or update repository
if [ -d "$APP_DIR/.git" ]; then
  echo "در حال بروزرسانی سورس‌کد زیرا..."
  git -C "$APP_DIR" fetch origin "$BRANCH"
  git -C "$APP_DIR" checkout "$BRANCH"
  git -C "$APP_DIR" pull origin "$BRANCH"
else
  echo "در حال دریافت سورس‌کد زیرا..."
  git clone -b "$BRANCH" "$REPO_URL" "$APP_DIR"
fi

SERVER_IP="$(curl -fsSL https://api.ipify.org || hostname -I | awk '{print $1}')"

# Create systemd service
cat >/etc/systemd/system/zirra.service <<EOF
[Unit]
Description=Zirra (زیرا) Website Builder
After=network.target

[Service]
Type=simple
WorkingDirectory=${APP_DIR}/zirra
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=3
Environment=NODE_ENV=production
Environment=HOST=0.0.0.0
Environment=PORT=${APP_PORT}
Environment=BASE_DOMAIN=${DOMAIN}
Environment=SERVER_IP=${SERVER_IP}
Environment=ADMIN_USER=${ADMIN_USER}
Environment=ADMIN_PASS=${ADMIN_PASS}

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now zirra.service

# Configure Nginx reverse proxy for zirra.ir and *.zirra.ir (Cloudflare SSL ready)
cat >/etc/nginx/sites-available/zirra <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN} *.${DOMAIN};

    client_max_body_size 20M;

    location / {
        proxy_pass http://127.0.0.1:${APP_PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}
EOF

ln -sf /etc/nginx/sites-available/zirra /etc/nginx/sites-enabled/zirra
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

if [ "$ENABLE_CERTBOT" = "1" ]; then
  echo "در حال دریافت / تمدید گواهی SSL رایگان با Certbot..."
  certbot --nginx --non-interactive --agree-tos --redirect -m "$ADMIN_EMAIL" -d "$DOMAIN" -d "www.$DOMAIN" || \
    echo "هشدار: دریافت خودکار SSL ناموفق بود. پس از تنظیم رکورد A دامنه روی ${SERVER_IP} دستور زیر را اجرا کنید: certbot --nginx -d ${DOMAIN} -d www.${DOMAIN}"
fi

echo ""
echo "=================================================="
echo "  نصب سایت‌ساز زیرا با موفقیت انجام شد!"
echo "=================================================="
echo "آدرس پنل اصلی:      https://${DOMAIN}"
echo "ساب‌دامنه دمو:      https://demo.${DOMAIN}"
echo "آی‌پی سرور (A):     ${SERVER_IP}"
echo "نام کاربری ادمین:   ${ADMIN_USER}"
echo ""
echo "۴ نیم‌سرور اختصاصی (NS) برای تنظیم در پنل دامنه:"
echo "  ns1.${DOMAIN} -> ${SERVER_IP}"
echo "  ns2.${DOMAIN} -> ${SERVER_IP}"
echo "  ns3.${DOMAIN} -> ${SERVER_IP}"
echo "  ns4.${DOMAIN} -> ${SERVER_IP}"
echo ""
echo "برای گواهی Wildcard روی همه ساب‌دامنه‌ها (*.${DOMAIN}):"
echo "  certbot certonly --manual --preferred-challenges dns -d ${DOMAIN} -d *.${DOMAIN}"
echo "وضعیت سرویس: systemctl status zirra"
echo "=================================================="
