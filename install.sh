#!/usr/bin/env bash
# =============================================================================
# digitalxsh | دیجیتال ایکسش — install.sh
# Static site helper: local preview + Cloudflare Pages deploy guide.
# Pure static = no backend = no Cloudflare Error 521.
# =============================================================================
set -euo pipefail

APP="digitalxsh"
PORT="${PORT:-8080}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

info()  { printf "\033[1;36m==>\033[0m %s\n" "$*"; }
ok()    { printf "\033[1;32m✔\033[0m  %s\n" "$*"; }
warn()  { printf "\033[1;33m!\033[0m  %s\n" "$*"; }
die()   { printf "\033[1;31m✘\033[0m  %s\n" "$*"; exit 1; }

usage() {
  cat <<EOF
digitalxsh install/serve/deploy helper

Usage:
  ./install.sh serve [port]     Start a local static preview (default port 8080)
  ./install.sh check            Validate that required files exist
  ./install.sh deploy           Show Cloudflare Pages deploy steps (and run them if 'wrangler' is available)
  ./install.sh help             Show this help

This site is 100% static. There is no build step and no backend server,
which is what avoids Cloudflare Error 521 when proxied.
EOF
}

files_exist() {
  local missing=0
  for f in index.html assets/css/style.css assets/js/app.js assets/js/config.js assets/img/logo.svg assets/img/favicon.svg; do
    if [ ! -f "$ROOT/$f" ]; then warn "missing: $f"; missing=1; fi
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
    die "Need python3 or npx to serve locally. Install python3 and retry."
  fi
}

cmd_check() {
  info "Checking required files in $ROOT"
  if files_exist; then ok "All required files present."; else die "Some files are missing (see above)."; fi
}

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
  serve)  cmd_serve "${2:-}";;
  check)  cmd_check;;
  deploy) cmd_deploy;;
  help|-h|--help) usage;;
  *) warn "Unknown command: $1"; usage; exit 1;;
esac
