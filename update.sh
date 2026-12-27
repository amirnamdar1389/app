#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
#  Zirra Chat (زیرا چت) — One-Command Production Updater (v4)
#  • Pulls latest release cleanly from GitHub
#  • Auto-detects public IP & updates .env safely (preserves all existing keys)
#  • Re-renders hardened HTTP/HTTPS Nginx config (no stale Docker DNS 502s)
#  • Rebuilds containers with healthchecks & automatic DB schema migration
#  • Issues/renews Certbot SSL for BOTH Domain AND Public IPv4 automatically
# ==============================================================================

REPO_BRANCH="${REPO_BRANCH:-arena/84d05888-app}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "[+] دریافت آخرین نسخه زیرا چت از شاخه ${REPO_BRANCH} ..."
git fetch origin "$REPO_BRANCH"
git checkout "$REPO_BRANCH"
git pull --ff-only origin "$REPO_BRANCH"

chmod +x "$SCRIPT_DIR/deploy/scripts/setup-ssl.sh" "$SCRIPT_DIR/deploy/nginx/zirra-ssl-entrypoint.sh"

# Ensure .env has SERVER_IP & sms.ir v1 defaults without overwriting user secrets
if [ -f ".env" ]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a

  if [ -z "${SERVER_IP:-}" ]; then
    DETECTED_IP="$(curl -4fsS --max-time 5 https://api.ipify.org 2>/dev/null || curl -4fsS --max-time 5 https://ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}' || true)"
    if [ -n "$DETECTED_IP" ]; then
      echo "SERVER_IP=${DETECTED_IP}" >> .env
      SERVER_IP="$DETECTED_IP"
      echo "[+] آی‌پی عمومی سرور شناسایی و ذخیره شد: ${SERVER_IP}"
    fi
  fi

  grep -q "^SMS_IR_PARAM_NAME=" .env || echo "SMS_IR_PARAM_NAME=CODE" >> .env
  grep -q "^SMS_IR_LINE_NUMBER=" .env || echo "SMS_IR_LINE_NUMBER=" >> .env

  # Make sure ALLOWED_ORIGINS includes both domain and direct IP
  if [ -n "${SERVER_IP:-}" ] && ! grep -q "$SERVER_IP" .env; then
    if grep -q "^ALLOWED_ORIGINS=" .env; then
      sed -i "s|^ALLOWED_ORIGINS=.*|&,https://${SERVER_IP},http://${SERVER_IP}|" .env
    else
      echo "ALLOWED_ORIGINS=https://${DOMAIN:-localhost},http://${DOMAIN:-localhost},https://${SERVER_IP},http://${SERVER_IP}" >> .env
    fi
  fi
fi

DOMAIN="${DOMAIN:-localhost}"
SERVER_IP="${SERVER_IP:-}"

# Guard against Docker accidentally creating zirra.conf as a directory
if [ -d "$SCRIPT_DIR/deploy/nginx/zirra.conf" ]; then
  rm -rf "$SCRIPT_DIR/deploy/nginx/zirra.conf"
fi

# Pre-render valid HTTP+HTTPS bootstrap config BEFORE rebuilding Nginx
ACTIVE_FC="/etc/letsencrypt/live/zirra-active/fullchain.pem"
ACTIVE_PK="/etc/letsencrypt/live/zirra-active/privkey.pem"
sed \
  -e "s|__DOMAIN__|${DOMAIN}|g" \
  -e "s|__SERVER_IP_OPT__|${SERVER_IP}|g" \
  -e "s|__DOMAIN_FULLCHAIN__|${ACTIVE_FC}|g" \
  -e "s|__DOMAIN_PRIVKEY__|${ACTIVE_PK}|g" \
  -e "s|__IP_FULLCHAIN__|${ACTIVE_FC}|g" \
  -e "s|__IP_PRIVKEY__|${ACTIVE_PK}|g" \
  "$SCRIPT_DIR/deploy/nginx/zirra.conf.template" > "$SCRIPT_DIR/deploy/nginx/zirra.conf"

# Open ports 80/443 if ufw firewall is active
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
fi

echo "[+] بازسازی و راه‌اندازی مجدد سرویس‌ها..."
docker compose up -d --build

echo "[+] بررسی سلامت سرویس داخلی..."
for i in $(seq 1 15); do
  if docker compose exec -T backend python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3)" >/dev/null 2>&1; then
    echo "[✓] سرویس Backend سالم و آماده است."
    break
  fi
  sleep 2
done

echo "[+] بررسی و صدور/تمدید گواهی SSL با Certbot (دامنه + IP)..."
bash "$SCRIPT_DIR/deploy/scripts/setup-ssl.sh" || true

echo "[+] پاکسازی ایمیج‌های قدیمی..."
docker image prune -f >/dev/null 2>&1 || true

echo ""
echo "✅ زیرا چت با موفقیت به آخرین نسخه آپدیت شد!"
echo " 🌐 https://${DOMAIN}"
if [ -n "$SERVER_IP" ]; then
  echo " 🌐 https://${SERVER_IP}"
fi
docker compose ps
echo ""
echo "[ℹ️] بررسی سریع خطاهای احتمالی اخیر backend:"
docker compose logs --tail=15 backend || true
