#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
#  Zirra Chat (زیرا چت) — One-Command Production Installer (v5)
#  Cloudflare SSL Ready (No Certbot Needed) • HTTP 80 + HTTPS 443 Origin SAN
#  Next.js + FastAPI + Node.js Realtime + PostgreSQL + Nginx
# ==============================================================================

REPO_URL="${REPO_URL:-https://github.com/amirnamdar1389/app.git}"
REPO_BRANCH="${REPO_BRANCH:-arena/84d05888-app}"
INSTALL_DIR="${INSTALL_DIR:-/opt/zirra-chat}"

echo ""
echo "=========================================================="
echo "   نصب‌کننده اختصاصی پیام‌رسان زیرا چت (Zirra Chat)"
echo "=========================================================="
echo ""

if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  echo "[!] لطفاً این اسکریپت را با دسترسی root اجرا کنید (sudo bash install.sh)"
  exit 1
fi

# 1. Install Docker & base tools if missing
if ! command -v docker >/dev/null 2>&1; then
  echo "[+] در حال نصب Docker..."
  apt-get update -y
  apt-get install -y curl git openssl ca-certificates
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker
fi

for pkg in git curl openssl; do
  if ! command -v "$pkg" >/dev/null 2>&1; then
    apt-get update -y && apt-get install -y "$pkg"
  fi
done

# 2. Clone or update repository
if [ -d "$INSTALL_DIR/.git" ]; then
  echo "[+] به‌روزرسانی مخزن در $INSTALL_DIR ..."
  cd "$INSTALL_DIR"
  git fetch origin "$REPO_BRANCH"
  git checkout "$REPO_BRANCH"
  git pull --ff-only origin "$REPO_BRANCH"
else
  echo "[+] دریافت پروژه زیرا چت از گیت‌هاب..."
  git clone -b "$REPO_BRANCH" "$REPO_URL" "$INSTALL_DIR"
  cd "$INSTALL_DIR"
fi

# 3. Auto-detect server public IPv4
DETECTED_IP="$(curl -4fsS --max-time 5 https://api.ipify.org 2>/dev/null || curl -4fsS --max-time 5 https://ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}' || true)"

# 4. Interactive Configuration Prompts
read -r -p "دامنه اصلی: " INPUT_DOMAIN
DOMAIN="${INPUT_DOMAIN:-localhost}"

read -r -p "آی‌پی عمومی سرور (پیش‌فرض: ${DETECTED_IP:-خالی}): " INPUT_IP
SERVER_IP="${INPUT_IP:-$DETECTED_IP}"

read -r -p "شماره موبایل مالک سرویس (مثال: 09XXXXXXXXX): " INPUT_ADMIN
if [ -z "${INPUT_ADMIN}" ]; then
  echo "[!] وارد کردن شماره مالک سرویس الزامی است."
  exit 1
fi
ADMIN_PHONE="${INPUT_ADMIN// /}"
if [[ "$ADMIN_PHONE" == 09* ]]; then
  ADMIN_PHONE="+98${ADMIN_PHONE:1}"
elif [[ "$ADMIN_PHONE" == 98* ]]; then
  ADMIN_PHONE="+${ADMIN_PHONE}"
fi

read -r -p "کلید X-API-KEY سرویس sms.ir (اختیاری): " SMS_IR_API_KEY
read -r -p "شناسه قالب Template ID در sms.ir (پیش‌فرض: 100000): " INPUT_TPL
SMS_IR_TEMPLATE_ID="${INPUT_TPL:-100000}"
read -r -p "نام پارامتر قالب پیامک (پیش‌فرض: CODE): " INPUT_PARAM
SMS_IR_PARAM_NAME="${INPUT_PARAM:-CODE}"
read -r -p "شماره خط ارسال‌کننده (اختیاری): " SMS_IR_LINE_NUMBER

if [ -z "$SMS_IR_API_KEY" ]; then
  DEMO_OTP_MODE="true"
else
  DEMO_OTP_MODE="false"
fi

# 5. Generate strong secrets safely (quoted values with spaces!)
SECRET_KEY="$(openssl rand -base64 48 | tr -d '\n/+=' | cut -c1-64)"
POSTGRES_PASSWORD="$(openssl rand -base64 24 | tr -d '\n/+=' | cut -c1-28)"

ALLOWED="https://${DOMAIN},http://${DOMAIN}"
if [ -n "$SERVER_IP" ]; then
  ALLOWED="${ALLOWED},https://${SERVER_IP},http://${SERVER_IP}"
fi

cat > "$INSTALL_DIR/.env" <<EOF
APP_NAME="Zirra Chat"
APP_NAME_FA="زیرا چت"
DOMAIN=${DOMAIN}
SERVER_IP=${SERVER_IP}
ENV=production
SECRET_KEY=${SECRET_KEY}
ADMIN_PHONE=${ADMIN_PHONE}
POSTGRES_DB=zirra_chat
POSTGRES_USER=zirra
POSTGRES_PASSWORD=${POSTGRES_PASSWORD}
DATABASE_URL=postgresql://zirra:${POSTGRES_PASSWORD}@postgres:5432/zirra_chat
SMS_IR_API_KEY=${SMS_IR_API_KEY}
SMS_IR_TEMPLATE_ID=${SMS_IR_TEMPLATE_ID}
SMS_IR_PARAM_NAME=${SMS_IR_PARAM_NAME}
SMS_IR_LINE_NUMBER=${SMS_IR_LINE_NUMBER}
DEMO_OTP_MODE=${DEMO_OTP_MODE}
ALLOWED_ORIGINS=${ALLOWED}
MAX_UPLOAD_MB=25
RATE_LIMIT_PER_MINUTE=240
OTP_COOLDOWN_SEC=60
OTP_MAX_PER_HOUR=8
ACCESS_TOKEN_EXPIRE_MINUTES=20160
BACKEND_INTERNAL_URL=http://backend:8000
REALTIME_URL=http://realtime:4000
REALTIME_PORT=4000
EOF
chmod 600 "$INSTALL_DIR/.env"

# 6. Pre-render Cloudflare-ready Nginx config (HTTP 80 + HTTPS 443 Origin SAN)
rm -rf "$INSTALL_DIR/deploy/nginx/zirra.conf"
sed \
  -e "s|__DOMAIN__|${DOMAIN}|g" \
  -e "s|__SERVER_IP_OPT__|${SERVER_IP}|g" \
  "$INSTALL_DIR/deploy/nginx/zirra.conf.template" > "$INSTALL_DIR/deploy/nginx/zirra.conf"

# 7. Ensure firewall allows 80/443 if ufw is active
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
fi

# Low-RAM VPS safeguard: ensure 2GB swap so Next.js build never freezes
MEM_MB="$(free -m | awk '/^Mem:/ {print $2}' || echo 0)"
SWAP_MB="$(free -m | awk '/^Swap:/ {print $2}' || echo 0)"
if [ "${MEM_MB:-0}" -gt 0 ] && [ "${MEM_MB:-0}" -lt 3500 ] && [ "${SWAP_MB:-0}" -lt 512 ]; then
  if [ ! -f /swapfile ]; then
    echo "[+] در حال ایجاد Swap 2GB برای بیلد سریع و بدون هنگ..."
    fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null 2>&1 || true
    swapon /swapfile >/dev/null 2>&1 || true
    grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
fi

# 8. Build and launch stack
chmod +x "$INSTALL_DIR/deploy/nginx/zirra-ssl-entrypoint.sh"
echo "[+] در حال ساخت و راه‌اندازی سرویس‌های زیرا چت..."
COMPOSE_PARALLEL_LIMIT=1 docker compose build
docker compose up -d --remove-orphans

echo "[+] بررسی سلامت سرویس‌ها..."
sleep 4
if curl -fsS http://127.0.0.1/health >/dev/null 2>&1; then
  echo "[✓] Nginx HTTP (80) → Backend سالم است."
fi
if curl -kfsS https://127.0.0.1/health >/dev/null 2>&1; then
  echo "[✓] Nginx HTTPS (443) → Backend سالم است."
fi

echo ""
echo "=========================================================="
echo " ✅ نصب زیرا چت با موفقیت کامل شد!"
echo " 🌐 آدرس سایت (پشت Cloudflare SSL): https://${DOMAIN}"
echo " 🔒 حالت پیشنهادی Cloudflare SSL/TLS: Full (یا Flexible)"
echo " 🔄 برای آپدیت‌های بعدی: cd ${INSTALL_DIR} && sudo bash update.sh"
echo "=========================================================="
echo ""
docker compose ps
