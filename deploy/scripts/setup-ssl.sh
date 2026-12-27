#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
#  Zirra Chat — Automatic Certbot SSL Setup (BOTH Domain + Public IPv4)
#  • Uses official certbot/certbot:latest container (Certbot 5.4+ supports
#    --ip-address & --preferred-profile shortlived for public IP SSL!)
#  • Falls back cleanly to bootstrap SAN self-signed TLS if HTTP-01 is blocked
#    (e.g., Cloudflare Proxy active or firewall closed) so port 443 NEVER fails.
# ==============================================================================

INSTALL_DIR="${INSTALL_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
cd "$INSTALL_DIR"

if [ -f ".env" ]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

DOMAIN="${DOMAIN:-localhost}"
SERVER_IP="${SERVER_IP:-}"

if [ -z "$SERVER_IP" ]; then
  SERVER_IP="$(curl -4fsS --max-time 5 https://api.ipify.org 2>/dev/null || curl -4fsS --max-time 5 https://ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}' || true)"
fi

render_nginx_conf() {
  local d_fc="$1" d_pk="$2" ip_fc="$3" ip_pk="$4"
  local ip_opt=""
  if [ -n "$SERVER_IP" ]; then
    ip_opt="$SERVER_IP"
  fi
  sed \
    -e "s|__DOMAIN__|${DOMAIN}|g" \
    -e "s|__SERVER_IP_OPT__|${ip_opt}|g" \
    -e "s|__DOMAIN_FULLCHAIN__|${d_fc}|g" \
    -e "s|__DOMAIN_PRIVKEY__|${d_pk}|g" \
    -e "s|__IP_FULLCHAIN__|${ip_fc}|g" \
    -e "s|__IP_PRIVKEY__|${ip_pk}|g" \
    "$INSTALL_DIR/deploy/nginx/zirra.conf.template" > "$INSTALL_DIR/deploy/nginx/zirra.conf"
}

ACTIVE_FC="/etc/letsencrypt/live/zirra-active/fullchain.pem"
ACTIVE_PK="/etc/letsencrypt/live/zirra-active/privkey.pem"

# 1. Start stack first with safe bootstrap SAN cert so /.well-known/acme-challenge/ is live
mkdir -p "$INSTALL_DIR/deploy/nginx"
if [ ! -f "$INSTALL_DIR/deploy/nginx/zirra.conf" ]; then
  render_nginx_conf "$ACTIVE_FC" "$ACTIVE_PK" "$ACTIVE_FC" "$ACTIVE_PK"
fi

# Resolve volume names matching docker compose project
PROJECT_NAME="$(docker compose config --format json 2>/dev/null | python3 -c 'import sys,json; print(json.load(sys.stdin).get("name",""))' 2>/dev/null || basename "$INSTALL_DIR" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9]//g')"
CERTS_VOL="${PROJECT_NAME}_zirra_certs"
WEBROOT_VOL="${PROJECT_NAME}_zirra_certbot_www"

CERTBOT_EMAIL_ARG="--register-unsafely-without-email"
if [ -n "${SSL_EMAIL:-}" ]; then
  CERTBOT_EMAIL_ARG="--email ${SSL_EMAIL}"
fi

# Pull latest Certbot (5.4+ supports IP certificates with --preferred-profile shortlived)
echo "[+] آماده‌سازی Certbot (نسخه جدید با پشتیبانی از SSL دامنه و IP)..."
docker pull certbot/certbot:latest >/dev/null 2>&1 || true

# 2. Request Let's Encrypt certificate for DOMAIN (90-day classic)
DOMAIN_FC="$ACTIVE_FC"
DOMAIN_PK="$ACTIVE_PK"
if [ "$DOMAIN" != "localhost" ] && [[ "$DOMAIN" == *.* ]]; then
  echo "[+] درخواست گواهی SSL از Certbot برای دامنه..."
  if docker run --rm \
    -v "${CERTS_VOL}:/etc/letsencrypt" \
    -v "${WEBROOT_VOL}:/var/www/certbot" \
    certbot/certbot:latest certonly \
      --webroot -w /var/www/certbot \
      -d "$DOMAIN" \
      --cert-name zirra-domain \
      --agree-tos --non-interactive --keep-until-expiring \
      $CERTBOT_EMAIL_ARG; then
    DOMAIN_FC="/etc/letsencrypt/live/zirra-domain/fullchain.pem"
    DOMAIN_PK="/etc/letsencrypt/live/zirra-domain/privkey.pem"
    echo "[✓] گواهی SSL معتبر Let's Encrypt برای دامنه صادر شد."
  else
    echo "[!] صدور مستقیم SSL برای دامنه ناموفق بود (معمولاً به دلیل فعال بودن پروکسی Cloudflare یا بسته بودن پورت 80). گواهی SAN روی پورت 443 فعال باقی می‌ماند."
  fi
fi

# 3. Request Let's Encrypt short-lived certificate for PUBLIC IPv4 (GA Jan 2026!)
IP_FC="$ACTIVE_FC"
IP_PK="$ACTIVE_PK"
if [ -n "$SERVER_IP" ] && [[ "$SERVER_IP" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  # Skip RFC1918/loopback private IPs
  if [[ ! "$SERVER_IP" =~ ^(10\.|127\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[0-1])\.) ]]; then
    echo "[+] درخواست گواهی SSL رسمی Let's Encrypt برای IP سرور ($SERVER_IP)..."
    if docker run --rm \
      -v "${CERTS_VOL}:/etc/letsencrypt" \
      -v "${WEBROOT_VOL}:/var/www/certbot" \
      certbot/certbot:latest certonly \
        --webroot -w /var/www/certbot \
        --ip-address "$SERVER_IP" \
        --preferred-profile shortlived \
        --cert-name zirra-ip \
        --agree-tos --non-interactive --keep-until-expiring \
        --register-unsafely-without-email; then
      IP_FC="/etc/letsencrypt/live/zirra-ip/fullchain.pem"
      IP_PK="/etc/letsencrypt/live/zirra-ip/privkey.pem"
      echo "[✓] گواهی SSL رسمی (shortlived) برای IP سرور صادر شد."
    else
      echo "[!] صدور خودکار SSL برای IP انجام نشد (احتمالاً پورت 80 بسته است یا نسخه Certbot کش‌شده قدیمی است). گواهی SAN روی پورت 443 فعال است."
    fi
  fi
fi

# 4. Render final Nginx config and reload cleanly
render_nginx_conf "$DOMAIN_FC" "$DOMAIN_PK" "$IP_FC" "$IP_PK"
docker compose exec -T nginx nginx -t
docker compose exec -T nginx nginx -s reload
echo "[✓] تنظیمات Nginx و SSL با موفقیت اعمال و بازخوانی شد."

# 5. Install automatic renewal cron (every 12 hours — required for 6-day IP certs)
cat > /etc/cron.d/zirra-ssl-renew <<EOF
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin
17 */12 * * * root docker run --rm -v ${CERTS_VOL}:/etc/letsencrypt -v ${WEBROOT_VOL}:/var/www/certbot certbot/certbot:latest renew --quiet && (cd ${INSTALL_DIR} && docker compose exec -T nginx nginx -s reload) >/dev/null 2>&1
EOF
chmod 644 /etc/cron.d/zirra-ssl-renew
