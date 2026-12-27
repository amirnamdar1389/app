#!/bin/sh
set -eu

DOMAIN="${DOMAIN:-localhost}"
SERVER_IP="${SERVER_IP:-}"
ACTIVE_DIR="/etc/letsencrypt/live/zirra-active"

mkdir -p "$ACTIVE_DIR" /var/www/certbot

# Always ensure a valid SAN TLS certificate exists so Nginx NEVER crashes on port 443
if [ ! -f "$ACTIVE_DIR/fullchain.pem" ] || [ ! -f "$ACTIVE_DIR/privkey.pem" ]; then
  SAN="DNS:localhost,IP:127.0.0.1"
  if [ -n "$DOMAIN" ] && [ "$DOMAIN" != "localhost" ]; then
    SAN="DNS:${DOMAIN},DNS:www.${DOMAIN},${SAN}"
  fi
  if [ -n "$SERVER_IP" ]; then
    SAN="IP:${SERVER_IP},${SAN}"
  fi

  echo "[zirra-nginx] Generating bootstrap SAN TLS certificate ($SAN)..."
  TMP_CNF="$(mktemp)"
  cat > "$TMP_CNF" <<EOF
[req]
default_bits = 2048
prompt = no
default_md = sha256
x509_extensions = v3_req
distinguished_name = dn

[dn]
CN = ${DOMAIN}

[v3_req]
subjectAltName = ${SAN}
basicConstraints = CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
EOF

  openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
    -keyout "$ACTIVE_DIR/privkey.pem" \
    -out "$ACTIVE_DIR/fullchain.pem" \
    -config "$TMP_CNF" >/dev/null 2>&1
  rm -f "$TMP_CNF"
  chmod 600 "$ACTIVE_DIR/privkey.pem"
fi

# Verify config before launch
nginx -t
exec "$@"
