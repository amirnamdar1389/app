#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
#  Zirra Chat (زیرا چت) — One-Command Production Installer
#  Deploys Next.js + Python FastAPI + Node.js Realtime + PostgreSQL + Nginx
#  Cloudflare SSL Ready • Zero Exposed Application Ports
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

# 1. Install Docker & Compose if missing
if ! command -v docker >/dev/null 2>&1; then
  echo "[+] در حال نصب Docker..."
  apt-get update -y
  apt-get install -y curl git openssl ca-certificates
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker
fi

if ! command -v git >/dev/null 2>&1; then
  apt-get update -y && apt-get install -y git openssl
fi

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

# 3. Interactive Configuration Prompts
read -r -p "دامنه اصلی: " INPUT_DOMAIN
DOMAIN="${INPUT_DOMAIN:-localhost}"

read -r -p "شماره موبایل مالک سرویس (مثال: 09XXXXXXXXX): " INPUT_ADMIN
if [ -z "${INPUT_ADMIN}" ]; then
  echo "[!] وارد کردن شماره مدیر اصلی الزامی است."
  exit 1
fi
# Normalize 09... to +989...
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

# 4. Generate strong secrets safely (never stored in Git)
SECRET_KEY="$(openssl rand -base64 48 | tr -d '\n/+=' | cut -c1-64)"
POSTGRES_PASSWORD="$(openssl rand -base64 24 | tr -d '\n/+=' | cut -c1-28)"

cat > "$INSTALL_DIR/.env" <<EOF
APP_NAME=Zirra Chat
APP_NAME_FA=زیرا چت
DOMAIN=${DOMAIN}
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
ALLOWED_ORIGINS=https://${DOMAIN},http://${DOMAIN}
MAX_UPLOAD_MB=25
RATE_LIMIT_PER_MINUTE=240
ACCESS_TOKEN_EXPIRE_MINUTES=20160
BACKEND_INTERNAL_URL=http://backend:8000
REALTIME_URL=http://realtime:4000
REALTIME_PORT=4000
EOF
chmod 600 "$INSTALL_DIR/.env"

# 5. Render Nginx config without exposed app ports
sed "s/__DOMAIN__/${DOMAIN}/g" "$INSTALL_DIR/deploy/nginx/zirra.conf.template" > "$INSTALL_DIR/deploy/nginx/zirra.conf"

# 6. Build and launch stack
echo "[+] در حال ساخت و راه‌اندازی سرویس‌های زیرا چت..."
docker compose up -d --build

echo ""
echo "=========================================================="
echo " ✅ نصب زیرا چت با موفقیت کامل شد!"
echo " 🌐 آدرس سایت: https://${DOMAIN}"
echo " 👑 شماره مدیر اصلی: ${ADMIN_PHONE}"
echo " 🛡️ پورت‌های داخلی بسته هستند (فقط پشت Nginx/Cloudflare)"
echo " 🔄 برای آپدیت‌های بعدی: cd ${INSTALL_DIR} && bash update.sh"
echo "=========================================================="
echo ""
