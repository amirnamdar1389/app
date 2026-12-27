#!/usr/bin/env bash
# Portal — standalone upgrade (fixes/repairs any install layout).
#
#   curl -fsSL https://raw.githubusercontent.com/amirnamdar1389/app/main/scripts/upgrade.sh | sudo bash -s -- --ref v1.5.0
#
# Unlike scripts/update.sh (which needs git metadata), this script:
#   * finds the panel wherever it lives (/opt/portal, /usr/local/portal, the
#     systemd unit, a running `node .../server.js` process, …)
#   * backs the tree up, downloads the release archive and copies it over
#   * keeps /var/lib/portal (database), /etc/portal (config, TLS) untouched
#   * restarts the service, waits for /api/health and rolls back on failure
#   * falls back to a full install when no panel is found at all
set -Eeuo pipefail

REPO_SLUG="${PORTAL_REPO_SLUG:-amirnamdar1389/app}"
REPO_URL="${PORTAL_REPO_URL:-https://github.com/amirnamdar1389/app.git}"
REF="${PORTAL_REF:-}"
PREFIX_ARG=""
DOMAIN="${PORTAL_DOMAIN:-}"
DRY_RUN=0
ASSUME_YES=0
BACKUP_DIR="${PORTAL_BACKUP_DIR:-/var/backups/portal}"

C_RESET=$'\033[0m'; C_BOLD=$'\033[1m'; C_DIM=$'\033[2m'
C_RED=$'\033[31m'; C_GREEN=$'\033[32m'; C_YELLOW=$'\033[33m'; C_BLUE=$'\033[36m'

say()  { printf '%s\n' "$*"; }
info() { printf '%s▸%s %s\n' "$C_BLUE" "$C_RESET" "$*"; }
ok()   { printf '%s✔%s %s\n' "$C_GREEN" "$C_RESET" "$*"; }
warn() { printf '%s!%s %s\n' "$C_YELLOW" "$C_RESET" "$*" >&2; }
die()  { printf '%s✖%s %s\n' "$C_RED" "$C_RESET" "$*" >&2; exit 1; }
step() { printf '\n%s▎ %s%s\n' "$C_BOLD" "$*" "$C_RESET"; }
run()  {
  if [ "$DRY_RUN" = "1" ]; then
    printf '%s  [dry-run] %s%s\n' "$C_DIM" "$*" "$C_RESET"
    return 0
  fi
  "$@"
}

usage() {
  cat <<USAGE
${C_BOLD}Portal upgrade${C_RESET} — repair/refresh any installation layout

Usage: sudo bash upgrade.sh [options]

  --ref <git-ref>    tag or branch to install (default: the ref that is installed,
                     then v-latest tag, then main)
  --repo <url>       repository                          (default: ${REPO_URL})
  --prefix <dir>     panel directory                     (default: auto-detect)
  --domain <host>    domain, only used by the fresh-install fallback
  --backup-dir <dir> where the pre-upgrade archive goes   (default: ${BACKUP_DIR})
  --yes              non-interactive
  --dry-run          print the plan, change nothing
  -h, --help         this help
USAGE
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --ref) REF="${2:-}"; shift 2 ;;
    --ref=*) REF="${1#*=}"; shift ;;
    --repo) REPO_URL="${2:-}"; shift 2 ;;
    --repo=*) REPO_URL="${1#*=}"; shift ;;
    --prefix) PREFIX_ARG="${2:-}"; shift 2 ;;
    --prefix=*) PREFIX_ARG="${1#*=}"; shift ;;
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --domain=*) DOMAIN="${1#*=}"; shift ;;
    --backup-dir) BACKUP_DIR="${2:-}"; shift 2 ;;
    --yes|-y) ASSUME_YES=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown option: $1 (see --help)" ;;
  esac
done

if [ "$(id -u)" != "0" ] && [ "$DRY_RUN" != "1" ] && [ "${PORTAL_ALLOW_NONROOT:-0}" != "1" ]; then
  die "run as root: sudo bash upgrade.sh"
fi

# ---------------------------------------------------------------- detection ----
json_get() { # json_get <file> <key>
  [ -r "$1" ] || return 0
  node -e '
    try {
      const doc = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      const value = doc[process.argv[2]];
      if (value !== undefined && value !== null) process.stdout.write(String(value));
    } catch (e) { /* ignore */ }
  ' "$1" "$2" 2>/dev/null || true
}

looks_like_portal() {
  [ -n "$1" ] && [ -f "$1/server.js" ] && [ -f "$1/package.json" ] && [ -d "$1/lib" ] && [ -d "$1/web" ]
}

detect_prefix() {
  if [ -n "$PREFIX_ARG" ]; then
    looks_like_portal "$PREFIX_ARG" || die "$PREFIX_ARG does not contain a Portal installation (server.js + lib + web)"
    printf '%s' "$PREFIX_ARG"
    return
  fi
  local candidate
  for candidate in /opt/portal /usr/local/portal /usr/lib/portal /root/portal /root/app \
      /home/*/portal /home/*/app /srv/portal /var/www/portal; do
    if looks_like_portal "$candidate"; then printf '%s' "$candidate"; return; fi
  done
  # systemd unit
  if command -v systemctl >/dev/null 2>&1; then
    candidate="$(systemctl cat portal-panel 2>/dev/null | sed -n 's/.*ExecStart=.*\(\/[^ ]*\)\/server\.js.*/\1/p' | head -n1 || true)"
    if looks_like_portal "${candidate:-}"; then printf '%s' "$candidate"; return; fi
  fi
  # running process (absolute path in argv)
  candidate="$(ps -eo args 2>/dev/null | sed -n 's#.*node[^ ]* \([^ ]*\)/server\.js.*#\1#p' | head -n1 || true)"
  if looks_like_portal "${candidate:-}"; then printf '%s' "$candidate"; return; fi
  # running process started as `node server.js` → look at its working directory
  local pid
  for pid in $(pgrep -f 'node .*server\.js' 2>/dev/null || true); do
    candidate="$(readlink -f "/proc/${pid}/cwd" 2>/dev/null || true)"
    if looks_like_portal "${candidate:-}"; then printf '%s' "$candidate"; return; fi
  done
  printf ''
}

PREFIX="$(detect_prefix)"
install_json="${PORTAL_CONFIGDIR:-/etc/portal}/install.json"
[ -r "$install_json" ] || install_json=""

INSTALLED_REF=""
[ -n "$install_json" ] && INSTALLED_REF="$(json_get "$install_json" ref)"
if [ -z "$REF" ]; then
  if [ -n "$INSTALLED_REF" ]; then
    REF="$INSTALLED_REF"
  elif [ -n "$PREFIX" ] && [ -d "$PREFIX/.git" ]; then
    REF="$(git -C "$PREFIX" rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
    [ "$REF" = "HEAD" ] && REF=""
  fi
fi

# ------------------------------------------------------- no panel: fresh install
TMP_DIR="$(mktemp -d)"
cleanup() { rm -rf "$TMP_DIR"; }
trap cleanup EXIT

download_archive() { # download_archive <ref> <dest>
  local ref="$1" dest="$2"
  if curl -fsSL --retry 3 --connect-timeout 15 -o "$dest" \
      "https://codeload.github.com/${REPO_SLUG}/tar.gz/refs/tags/${ref}" 2>/dev/null; then
    return 0
  fi
  if curl -fsSL --retry 3 --connect-timeout 15 -o "$dest" \
      "https://codeload.github.com/${REPO_SLUG}/tar.gz/refs/heads/${ref}" 2>/dev/null; then
    return 0
  fi
  return 1
}

if [ -z "$PREFIX" ]; then
  step "No existing installation found"
  [ -n "$REF" ] || REF="main"
  if [ "$DRY_RUN" = "1" ]; then
    info "[dry-run] would install ${REF} from ${REPO_URL} into /opt/portal (full installer)"
    exit 0
  fi
  info "installing ${REF} from scratch — existing data in /var/lib/portal is reused"
  download_archive "$REF" "${TMP_DIR}/portal.tar.gz" || die "cannot download ${REF} from ${REPO_SLUG}"
  tar -xzf "${TMP_DIR}/portal.tar.gz" -C "$TMP_DIR"
  SRC="$(find "$TMP_DIR" -maxdepth 1 -mindepth 1 -type d | head -n1)"
  [ -f "$SRC/scripts/install.sh" ] || die "the downloaded archive has no installer"
  args=(--ref "$REF" --repo "$REPO_URL")
  [ -n "$DOMAIN" ] && args+=(--domain "$DOMAIN")
  [ "$ASSUME_YES" = "1" ] && args+=(--yes)
  printf '%s\n' "${C_DIM}→ bash $SRC/scripts/install.sh ${args[*]}${C_RESET}"
  exec bash "$SRC/scripts/install.sh" "${args[@]}"
fi

# ---------------------------------------------------------------- plan ---------
OLD_VERSION="$(node -p "require('${PREFIX}/package.json').version" 2>/dev/null || echo '?')"
SERVICE_USER="root"
if command -v systemctl >/dev/null 2>&1; then
  unit_user="$(systemctl cat portal-panel 2>/dev/null | sed -n 's/^User=//p' | head -n1 || true)"
  [ -n "$unit_user" ] && SERVICE_USER="$unit_user"
fi
DATA_HINT="$(json_get "$install_json" dataDir)"
[ -n "$DATA_HINT" ] || DATA_HINT="/var/lib/portal"

step "Upgrading Portal"
say "  ${C_DIM}installation${C_RESET} ${PREFIX}"
say "  ${C_DIM}installed${C_RESET}    v${OLD_VERSION}"
say "  ${C_DIM}target ref${C_RESET}   ${REF}"
say "  ${C_DIM}data dir${C_RESET}     ${DATA_HINT} ${C_DIM}(left untouched)${C_RESET}"
[ "$DRY_RUN" = "1" ] && say "  ${C_DIM}mode${C_RESET}          dry-run — nothing will be written"

# ------------------------------------------------------------------ backup -----
step "Backing up the current tree"
if ! run mkdir -p "$BACKUP_DIR" 2>/dev/null; then
  BACKUP_DIR="${TMP_DIR}/backups"
  warn "cannot write the default backup dir — using ${BACKUP_DIR}"
fi
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_FILE="$BACKUP_DIR/portal-upgrade-${STAMP}.tar.gz"
run tar --exclude=.git --exclude=node_modules --exclude=.data --exclude=.devdata \
  --exclude='*.log' -czf "$BACKUP_FILE" -C "$PREFIX" .
[ "$DRY_RUN" = "1" ] || ok "backup → ${BACKUP_FILE}"

# ---------------------------------------------------------------- download -----
step "Downloading ${REF}"
ARCHIVE="${TMP_DIR}/portal.tar.gz"
if [ "$DRY_RUN" != "1" ]; then
  download_archive "$REF" "$ARCHIVE" || die "cannot download '${REF}' from ${REPO_SLUG}
   check the ref name, or pass an existing tag/branch:  --ref v1.5.0"
  tar -xzf "$ARCHIVE" -C "$TMP_DIR"
  SRC="$(find "$TMP_DIR" -maxdepth 1 -mindepth 1 -type d ! -name backups | head -n1)"
  [ -n "$SRC" ] && [ -f "$SRC/server.js" ] || die "the archive does not look like Portal"
  NEW_VERSION="$(node -p "require('${SRC}/package.json').version" 2>/dev/null || echo '?')"
  ok "downloaded v${NEW_VERSION}"
else
  NEW_VERSION="?"
fi

# ------------------------------------------------------------------ deploy -----
step "Installing the new files"
if [ "$DRY_RUN" != "1" ]; then
  tar -cf - -C "$SRC" --exclude=.git --exclude=node_modules --exclude=.data --exclude=.devdata \
    --exclude='*.log' . | tar -xf - -C "$PREFIX"
  chmod +x "$PREFIX/scripts/"*.sh "$PREFIX/bin/portal.js" "$PREFIX/install.sh" 2>/dev/null || true
  if id "$SERVICE_USER" >/dev/null 2>&1; then
    chown -R "${SERVICE_USER}:${SERVICE_USER}" "$PREFIX" 2>/dev/null || true
  fi
  ok "files updated in ${PREFIX}"
fi

# --------------------------------------------------------------- metadata ------
step "Recording the new release"
if [ "$DRY_RUN" != "1" ] && [ -n "$install_json" ]; then
  node -e '
    const fs = require("fs");
    const file = process.argv[1];
    const ref = process.argv[2];
    const version = process.argv[3];
    let doc = {};
    try { doc = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { doc = {}; }
    doc.ref = ref;
    doc.version = version;
    doc.upgradedAt = new Date().toISOString();
    fs.writeFileSync(file, JSON.stringify(doc, null, 2));
  ' "$install_json" "$REF" "$NEW_VERSION" 2>/dev/null || warn "could not update ${install_json}"
  ok "install.json → ref=${REF} version=${NEW_VERSION}"
else
  info "[dry-run] would record ref=${REF} in ${install_json:-/etc/portal/install.json}"
fi

# ------------------------------------------------------------- restart ---------
health() {
  local port
  port="$(json_get "$install_json" panelPort)"
  [ -n "$port" ] || port="$(node -p "try{require('${PREFIX}/lib/store').defaultSettings().panelPort}catch(e){443}" 2>/dev/null || echo 443)"
  local scheme answer
  for scheme in https http; do
    for _ in $(seq 1 40); do
      answer="$(curl -ksS -m 2 -o /dev/null -w '%{http_code}' "${scheme}://127.0.0.1:${port}/api/health" 2>/dev/null || true)"
      [ "$answer" = "200" ] && return 0
      sleep 1
    done
  done
  return 1
}

step "Restarting the panel"
RESTARTED=0
if command -v systemctl >/dev/null 2>&1 && systemctl cat portal-panel >/dev/null 2>&1; then
  if [ "$DRY_RUN" = "1" ]; then
    info "[dry-run] systemctl restart portal-panel"
  elif systemctl restart portal-panel; then
    RESTARTED=1
    ok "portal-panel restarted"
  else
    warn "systemctl restart failed — see: journalctl -u portal-panel -n 60"
  fi
else
  warn "no portal-panel.service found — start the panel manually (node ${PREFIX}/server.js)"
fi

if [ "$DRY_RUN" = "1" ]; then
  say ""
  ok "dry-run finished — re-run without --dry-run to apply"
  exit 0
fi

if [ "$RESTARTED" = "1" ]; then
  step "Health check"
  if health; then
    ok "panel is answering on /api/health"
  else
    warn "health check failed — rolling back to the backup"
    tar -xzf "$BACKUP_FILE" -C "$PREFIX"
    systemctl restart portal-panel || true
    sleep 3
    if health; then
      warn "rolled back to v${OLD_VERSION}"
    else
      warn "rollback applied but the panel is still unhealthy — check the logs"
    fi
    exit 1
  fi
fi

FINAL_VERSION="$(node -p "require('${PREFIX}/package.json').version" 2>/dev/null || echo '?')"
printf '\n%s══════════════════════════════════════════════════════════%s\n' "$C_BOLD" "$C_RESET"
printf '  %sPortal upgraded: v%s → v%s%s\n' "$C_BOLD" "$OLD_VERSION" "$FINAL_VERSION" "$C_RESET"
printf '%s══════════════════════════════════════════════════════════%s\n' "$C_BOLD" "$C_RESET"
say "  backup     ${BACKUP_FILE}"
say "  next       portal status   ·   portal doctor"
say "  browser    hard-refresh the panel (Ctrl+Shift+R) to drop cached assets"
say ""
