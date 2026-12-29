#!/usr/bin/env bash
# =============================================================================
# digitalxsh | دیجیتال ایکسش — install.sh
# Static site helper:
#   serve     local preview (no root needed)
#   install   deploy on a server + keep origin alive (needs root)
#   deploy    Cloudflare Pages steps (no origin server = no 521)
#   check     validate required files
#
# Pure static site = no backend = no Cloudflare Error 521, as long as the
# origin web server keeps running (we use systemd Restart=always for that).
# =============================================================================
set -euo pipefail

APP="digitalxsh"
PORT="${PORT:-80}"
INSTALL_DIR="${INSTALL_DIR:-/var/www/digitalxsh}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

info()  { printf "\033[1;36m==>\033[0m %s\n" "$*"; }
ok()    { printf "\033[1;32m✔\033[0m  %s\n" "$*"; }
warn()  { printf "\033[1;33m!\033[0m  %s\n" "$*"; }
die()   { printf "\033[1;31m✘\033[0m  %s\n" "$*"; exit 1; }

usage() {
  cat <<EOF
digitalxsh install / serve / deploy helper

Usage:
  ./install.sh serve [port]     Local preview only (default 8080, no root)
  ./install.sh install          Install on THIS server as the origin for Cloudflare
                               (root; copies files to $INSTALL_DIR, sets up nginx
                                or a systemd static server on port $PORT)
  ./install.sh deploy           Print Cloudflare Pages steps (no origin, no 521)
  ./install.sh check            Validate required files exist
  ./install.sh help             Show this help

Env overrides for 'install':
  INSTALL_DIR=/var/www/digitalxsh   PORT=80

This site is 100% static. There is no build step and no backend.
EOF
}

files_exist() {
  local missing=0
  for f in index.html assets/css/style.css assets/js/app.js assets/js/config.js assets/img/logo.svg assets/img/favicon.svg; do
    [ -f "$ROOT/$f" ] || { warn "missing: $f"; missing=1; }
  done
  return $missing
}

cmd_serve() {
  [ -n "${1:-}" ] && PORT="$1"
  info "Starting local preview on http://localhost:$PORT"
  if command -v python3 >/dev/null 2>&1; then
    cd "$ROOT" && exec python3 -m http.server "$PORT"
  elif command -v npx >/dev/null 2>&1; then
    cd "$ROOT" && exec npx --yes serve -l "$PORT" .
  else
    die "Need python3 or npx to serve locally."
  fi
}

cmd_check() {
  info "Checking required files in $ROOT"
  if files_exist; then ok "All required files present."; else die "Some files are missing (see above)."; fi
}

# ---------------------------------------------------------------------------
# install: put the static site on THIS server and keep it alive for Cloudflare
# ---------------------------------------------------------------------------
cmd_install() {
  [ "$(id -u)" -eq 0 ] || die "Run install as root:  sudo ./install.sh install"
  files_exist || die "Required files missing — run from the repo root."

  info "Installing '$APP' to $INSTALL_DIR (port $PORT)"
  mkdir -p "$INSTALL_DIR"
  cp -r "$ROOT/index.html" "$ROOT/404.html" "$ROOT/robots.txt" "$ROOT/sitemap.xml" "$ROOT/assets" "$INSTALL_DIR/" 2>/dev/null
  find "$INSTALL_DIR" -type f -name '*.html' -exec chmod 644 {} \; 2>/dev/null || true
  ok "Files copied to $INSTALL_DIR"

  # open firewall if ufw is present
  if command -v ufw >/dev/null 2>&1; then ufw allow "${PORT}/tcp" >/dev/null 2>&1 || true; ok "Firewall: allowed port $PORT"; fi

  if command -v nginx >/dev/null 2>&1; then
    info "nginx detected — writing vhost"
    local conf
    if [ -d /etc/nginx/sites-available ]; then
      conf=/etc/nginx/sites-available/$APP
      cat > "$conf" <<'NGINX'
server {
    listen 80;
    server_name digitalxsh.ir www.digitalxsh.ir;
    root __DIR__;
    index index.html;
    location / { try_files $uri $uri/ /index.html; }
    location ~* \.(svg|css|js|png|jpg|jpeg|gif|ico|webp|woff2?)$ { add_header Cache-Control "public, max-age=604800"; }
}
NGINX
      sed -i "s#__DIR__#$INSTALL_DIR#g" "$conf"
      ln -sf "$conf" /etc/nginx/sites-enabled/$APP
    else
      conf=/etc/nginx/conf.d/$APP.conf
      cat > "$conf" <<NGINX
server {
    listen 80;
    server_name digitalxsh.ir www.digitalxsh.ir;
    root $INSTALL_DIR;
    index index.html;
    location / { try_files \$uri \$uri/ /index.html; }
}
NGINX
    fi
    nginx -t || die "nginx config test failed — fix above, then re-run."
    systemctl enable --now nginx >/dev/null 2>&1 || systemctl restart nginx
    ok "nginx configured and (re)started"
  else
    warn "nginx not found — installing a systemd static server (python3) on port $PORT"
    cat > /etc/systemd/system/$APP.service <<UNIT
[Unit]
Description=$APP static site (Cloudflare origin)
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=$INSTALL_DIR
ExecStart=/usr/bin/python3 -m http.server $PORT --directory $INSTALL_DIR --bind 0.0.0.0
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
    systemctl daemon-reload
    systemctl enable --now $APP
    ok "systemd service '$APP' is running on port $PORT (auto-restart on)"
  fi

  ok "Install complete."
  warn "Next: in Cloudflare, point the A record for digitalxsh.ir to THIS server's public IP and keep the proxy (orange cloud) ON."
  warn "The origin stays up via systemd Restart=always → Cloudflare Error 521 cannot occur."
  echo
  printf "   Local check:  curl -I http://localhost:%s/  (expect 200)\n" "$PORT"
}

# ---------------------------------------------------------------------------
# deploy: Cloudflare Pages (no origin server at all)
# ---------------------------------------------------------------------------
cmd_deploy() {
  info "Cloudflare Pages deployment (recommended — prevents Error 521)"
  cat <<EOF

  1. Push this folder to GitHub:
       git add -A && git commit -m "digitalxsh site" && git push

  2. Cloudflare → Workers & Pages → Create → Pages → connect the repo.
       Framework preset : None
       Build command    : (empty)
       Output directory : /   (repository root)

  3. Deploy. Use the *.pages.dev URL, then optionally add your custom domain.

  Because the site is served directly by Cloudflare's edge (no external origin),
  Cloudflare Error 521 cannot occur.

EOF
  if command -v wrangler >/dev/null 2>&1; then
    read -r -p "  'wrangler' detected. Run 'wrangler pages deploy' now? [y/N] " ans
    if [ "${ans:-n}" = "y" ] || [ "${ans:-n}" = "Y" ]; then
      cd "$ROOT" && wrangler pages deploy . --project-name "$APP"
    fi
  else
    warn "'wrangler' CLI not found — install it to deploy from the CLI:"
    warn "  npm install -g wrangler && wrangler login"
  fi
}

case "${1:-serve}" in
  serve)    cmd_serve "${2:-}";;
  install)  cmd_install;;
  check)    cmd_check;;
  deploy)   cmd_deploy;;
  help|-h|--help) usage;;
  *) warn "Unknown command: $1"; usage; exit 1;;
esac
