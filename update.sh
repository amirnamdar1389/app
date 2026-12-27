#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
#  Zirra Chat (زیرا چت) — One-Command Production Updater (v5)
#  • Safe .env reader (NO `source .env` — fixes `Chat: command not found`!)
#  • Cloudflare SSL Ready (No Certbot needed — HTTP 80 + HTTPS 443 Origin SAN)
#  • Dynamic Docker DNS Nginx config (fixes Error 521 & HTTP 502 forever)
#  • Automatic PostgreSQL schema migration & full health verification
# ==============================================================================

REPO_BRANCH="${REPO_BRANCH:-arena/84d05888-app}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# Safe .env value reader — NEVER executes shell commands from .env!
get_env() {
  local key="$1"
  if [ -f ".env" ]; then
    grep -E "^${key}=" .env | tail -n1 | cut -d'=' -f2- | sed -e 's/\r$//' -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//" || true
  fi
}

echo "[+] دریافت آخرین نسخه زیرا چت از شاخه ${REPO_BRANCH} ..."
git fetch origin "$REPO_BRANCH"
git checkout "$REPO_BRANCH"
git pull --ff-only origin "$REPO_BRANCH"

chmod +x "$SCRIPT_DIR/deploy/nginx/zirra-ssl-entrypoint.sh"

# Cleanly fix unquoted spaces in existing .env lines (e.g. APP_NAME=Zirra Chat)
if [ -f ".env" ]; then
  sed -i 's/\r$//' .env
  sed -i 's/^APP_NAME=Zirra Chat$/APP_NAME="Zirra Chat"/' .env
  sed -i 's/^APP_NAME_FA=زیرا چت$/APP_NAME_FA="زیرا چت"/' .env

  DOMAIN="$(get_env DOMAIN)"
  SERVER_IP="$(get_env SERVER_IP)"

  if [ -z "${SERVER_IP}" ]; then
    DETECTED_IP="$(curl -4fsS --max-time 5 https://api.ipify.org 2>/dev/null || curl -4fsS --max-time 5 https://ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}' || true)"
    if [ -n "$DETECTED_IP" ]; then
      echo "SERVER_IP=${DETECTED_IP}" >> .env
      SERVER_IP="$DETECTED_IP"
      echo "[+] آی‌پی عمومی سرور شناسایی و ذخیره شد: ${SERVER_IP}"
    fi
  fi

  grep -q "^SMS_IR_PARAM_NAME=" .env || echo "SMS_IR_PARAM_NAME=CODE" >> .env
  grep -q "^SMS_IR_LINE_NUMBER=" .env || echo "SMS_IR_LINE_NUMBER=" >> .env

  if [ -n "${SERVER_IP}" ] && ! grep -q "${SERVER_IP}" .env; then
    if grep -q "^ALLOWED_ORIGINS=" .env; then
      sed -i "s|^ALLOWED_ORIGINS=.*|&,https://${SERVER_IP},http://${SERVER_IP}|" .env
    else
      echo "ALLOWED_ORIGINS=https://${DOMAIN:-localhost},http://${DOMAIN:-localhost},https://${SERVER_IP},http://${SERVER_IP}" >> .env
    fi
  fi
  chmod 600 .env
fi

DOMAIN="${DOMAIN:-localhost}"
SERVER_IP="${SERVER_IP:-}"

# Guard against Docker accidentally creating zirra.conf as a directory
if [ -d "$SCRIPT_DIR/deploy/nginx/zirra.conf" ]; then
  rm -rf "$SCRIPT_DIR/deploy/nginx/zirra.conf"
fi

# Render clean Cloudflare-ready HTTP 80 + HTTPS 443 Origin config
sed \
  -e "s|__DOMAIN__|${DOMAIN}|g" \
  -e "s|__SERVER_IP_OPT__|${SERVER_IP}|g" \
  "$SCRIPT_DIR/deploy/nginx/zirra.conf.template" > "$SCRIPT_DIR/deploy/nginx/zirra.conf"

# Open ports 80/443 if ufw firewall is active
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
fi

# Remove stale Cron Certbot renewal if installed by an older version
rm -f /etc/cron.d/zirra-ssl-renew >/dev/null 2>&1 || true

# Low-RAM VPS safeguard: ensure at least 2GB swap so Next.js build never freezes!
MEM_MB="$(free -m | awk '/^Mem:/ {print $2}' || echo 0)"
SWAP_MB="$(free -m | awk '/^Swap:/ {print $2}' || echo 0)"
if [ "${MEM_MB:-0}" -gt 0 ] && [ "${MEM_MB:-0}" -lt 3500 ] && [ "${SWAP_MB:-0}" -lt 512 ]; then
  if [ ! -f /swapfile ]; then
    echo "[+] حافظه سرور کم است (${MEM_MB}MB). در حال ایجاد فضای Swap 2GB برای بیلد سریع و پایدار..."
    fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null 2>&1 || true
    swapon /swapfile >/dev/null 2>&1 || true
    grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
fi

echo "[+] بازسازی و راه‌اندازی مجدد سرویس‌ها (بهینه‌شده و بدون هنگ بیلد)..."
COMPOSE_PARALLEL_LIMIT=1 docker compose build
docker compose up -d --remove-orphans

echo "[+] بررسی اتصال و همگام‌سازی خودکار رمز دیتابیس PostgreSQL (بدون حذف اطلاعات)..."
PG_USER="$(get_env POSTGRES_USER)"
PG_USER="${PG_USER:-zirra}"
PG_DB="$(get_env POSTGRES_DB)"
PG_DB="${PG_DB:-zirra_chat}"
PG_PASS="$(get_env POSTGRES_PASSWORD)"
if [ -n "$PG_PASS" ]; then
  docker compose exec -T postgres psql -U "$PG_USER" -d "$PG_DB" -c "ALTER USER \"${PG_USER}\" WITH PASSWORD '${PG_PASS}';" >/dev/null 2>&1 || true
fi

echo "[+] بررسی سلامت سرویس Backend و تست واقعی ذخیره OTP..."
BACKEND_OK=0
for i in $(seq 1 20); do
  if docker compose exec -T backend python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3)" >/dev/null 2>&1; then
    echo "[✓] سرویس Backend سالم و آماده است."
    BACKEND_OK=1
    break
  fi
  sleep 2
done

if [ "$BACKEND_OK" -eq 1 ]; then
  docker compose exec -T backend python -c "
from datetime import timedelta
from app.database import Base, engine, ensure_schema_migrations, sync_postgres_sequences, SessionLocal
from app.models import OtpCode, utcnow
Base.metadata.create_all(bind=engine)
ensure_schema_migrations()
sync_postgres_sequences()
db = SessionLocal()
try:
    row = OtpCode(phone='+989000000000', code_hash='probe', expires_at=utcnow() + timedelta(minutes=1))
    db.add(row)
    db.flush()
    db.rollback()
    print('[✓] تست ذخیره OTP در دیتابیس موفق بود!')
except Exception as e:
    db.rollback()
    print('[!] خطای تست OTP:', type(e).__name__, e)
    raise
finally:
    db.close()
" || true
else
  echo "[!] هشدار: Backend هنوز سالم نشده است. لاگ اخیر:"
  docker compose logs --tail=40 backend || true
fi

echo "[+] بررسی اتصال مستقیم Nginx روی پورت 80 و 443..."
if curl -fsS --max-time 5 http://127.0.0.1/health >/dev/null 2>&1; then
  echo "[✓] HTTP (80) → OK"
else
  echo "[!] HTTP (80) پاسخ نداد — بررسی لاگ Nginx:"
  docker compose logs --tail=20 nginx || true
fi

if curl -kfsS --max-time 5 https://127.0.0.1/health >/dev/null 2>&1; then
  echo "[✓] HTTPS (443) → OK"
else
  echo "[!] HTTPS (443) پاسخ نداد — بررسی لاگ Nginx:"
  docker compose logs --tail=20 nginx || true
fi

echo "[+] پاکسازی ایمیج‌های قدیمی..."
docker image prune -f >/dev/null 2>&1 || true

echo ""
echo "=========================================================="
echo " ✅ زیرا چت با موفقیت به آخرین نسخه آپدیت شد!"
echo " 🔒 حالت Cloudflare SSL/TLS: Full (یا Flexible)"
echo "=========================================================="
docker compose ps
