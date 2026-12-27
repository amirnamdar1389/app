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
#   * NEVER re-installs on its own — if no installation is found it stops and
#     tells you what to do (a silent reinstall is what made the setup wizard
#     reappear after an upgrade). Pass --fresh to allow a first-time install.
set -Eeuo pipefail

REPO_SLUG="${PORTAL_REPO_SLUG:-amirnamdar1389/app}"
REPO_URL="${PORTAL_REPO_URL:-https://github.com/amirnamdar1389/app.git}"
REF="${PORTAL_REF:-}"
PREFIX_ARG=""
DOMAIN="${PORTAL_DOMAIN:-}"
DRY_RUN=0
ASSUME_YES=0
BACKUP_DIR="${PORTAL_BACKUP_DIR:-/var/backups/portal}"
CONFIG_DIR="${PORTAL_CONFIGDIR:-/etc/portal}"
ALLOW_FRESH=0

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

  --ref <git-ref>    tag or branch to install (default: the latest GitHub release tag,
                     falling back to main)
  --repo <url>       repository                          (default: ${REPO_URL})
  --prefix <dir>     panel directory                     (default: auto-detect)
  --domain <host>    domain, only used by the fresh-install fallback
  --backup-dir <dir> where the pre-upgrade archive goes   (default: ${BACKUP_DIR})
  --config-dir <dir> config directory                    (default: ${CONFIG_DIR})
  --fresh            install from scratch when nothing is found (default: refuse)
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
    --config-dir) CONFIG_DIR="${2:-}"; shift 2 ;;
    --config-dir=*) CONFIG_DIR="${1#*=}"; shift ;;
    --fresh) ALLOW_FRESH=1; shift ;;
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

  # 1) the systemd unit is the strongest signal — it is what the service runs
  if command -v systemctl >/dev/null 2>&1; then
    local from_unit
    from_unit="$(systemctl cat portal-panel 2>/dev/null | sed -n 's/.*ExecStart=.*\(\/[^ ]*\)\/server\.js.*/\1/p' | head -n1 || true)"
    if looks_like_portal "${from_unit:-}"; then printf '%s' "$from_unit"; return; fi
    from_unit="$(systemctl cat portal-panel 2>/dev/null | sed -n 's/^WorkingDirectory=//p' | head -n1 || true)"
    if looks_like_portal "${from_unit:-}"; then printf '%s' "$from_unit"; return; fi
  fi

  # 2) the node process that is actually serving the panel
  #    (with more than one candidate we prefer the one whose PORTAL_DATA_DIR
  #     matches install.json — that is the panel the operator is running)
  local preferred_data pid args dir entry env_data
  preferred_data="$(json_get "${CONFIG_DIR}/install.json" dataDir 2>/dev/null || true)"
  local -a cands=()
  for pid in $(pgrep -f 'server\.js' 2>/dev/null || true); do
    [ "$(cat "/proc/${pid}/comm" 2>/dev/null)" = "node" ] || continue
    args="$(tr '\0' ' ' < "/proc/${pid}/cmdline" 2>/dev/null || true)"
    dir="$(printf '%s\n' "$args" | sed -n 's#.*[ ]\(/[^ ]*\)/server\.js.*#\1#p' | head -n1)"
    if ! looks_like_portal "${dir:-}"; then
      dir="$(readlink -f "/proc/${pid}/cwd" 2>/dev/null || true)"
    fi
    looks_like_portal "${dir:-}" && cands+=("${dir}|${pid}")
  done

  if [ "${#cands[@]}" -eq 1 ]; then
    printf '%s' "${cands[0]%%|*}"
    return
  fi
  if [ "${#cands[@]}" -gt 1 ]; then
    for entry in "${cands[@]}"; do
      pid="${entry##*|}"
      env_data="$(tr '\0' '\n' < "/proc/${pid}/environ" 2>/dev/null | sed -n 's/^PORTAL_DATA_DIR=//p' | head -n1 || true)"
      if [ -n "$preferred_data" ] && [ -n "$env_data" ] \
        && [ "$(readlink -f "$env_data")" = "$(readlink -f "$preferred_data")" ]; then
        printf '%s' "${entry%%|*}"
        return
      fi
    done
    for entry in "${cands[@]}"; do
      pid="${entry##*|}"
      if [ -z "$preferred_data" ]; then
        printf '%s' "${entry%%|*}"
        return
      fi
    done
    # fall back to the first candidate so the panel is still repaired
    printf '%s' "${cands[0]%%|*}"
    return
  fi

  # 3) last resort: the conventional locations (only real installations)
  for candidate in /opt/portal /usr/local/portal /usr/lib/portal /srv/portal /var/www/portal \
      /root/portal /root/app /home/*/portal /home/*/app; do
    if looks_like_portal "$candidate"; then printf '%s' "$candidate"; return; fi
  done
  printf ''
}

PREFIX="$(detect_prefix)"
install_json="${CONFIG_DIR}/install.json"
[ -r "$install_json" ] || install_json=""

INSTALLED_REF=""
[ -n "$install_json" ] && INSTALLED_REF="$(json_get "$install_json" ref)"
latest_ref() {
  local tag=""
  tag="$(curl -fsSL -m 12 "https://api.github.com/repos/${REPO_SLUG}/releases/latest" 2>/dev/null \
    | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n1 || true)"
  if [ -z "$tag" ]; then
    tag="$(curl -fsSL -m 12 "https://api.github.com/repos/${REPO_SLUG}/tags?per_page=50" 2>/dev/null \
      | sed -n 's/.*"name"[[:space:]]*:[[:space:]]*"\(v[0-9][^"]*\)".*/\1/p' | sort -V | tail -n1 || true)"
  fi
  printf '%s' "${tag:-main}"
}

if [ -z "$REF" ]; then
  REF="$(latest_ref)"
  if [ -n "$INSTALLED_REF" ] && [ "$REF" != "$INSTALLED_REF" ]; then
    info "installed ref ${INSTALLED_REF} → ${REF}"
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
  if [ "$ALLOW_FRESH" != "1" ]; then
    warn "nothing that looks like a Portal install was found — refusing to re-install"
    say ""
    say "  This is deliberate: a silent reinstall would replace your config and"
    say "  bring the first-run wizard back. Point the script at the real folder:"
    say ""
    say "    ${C_BOLD}sudo bash upgrade.sh --prefix /path/to/portal${C_RESET}"
    say ""
    say "  Find it with:  ${C_DIM}systemctl cat portal-panel | grep -E 'ExecStart|WorkingDirectory'${C_RESET}"
    say "                 ${C_DIM}pgrep -af 'node .*server.js'${C_RESET}"
    say ""
    say "  To install Portal for the first time on this host add ${C_BOLD}--fresh${C_RESET}."
    exit 2
  fi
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
CONFIG_BACKUP="${BACKUP_FILE%.tar.gz}-etc.tar.gz"
if [ -d "$CONFIG_DIR" ]; then
  run tar -czf "$CONFIG_BACKUP" -C "$(dirname "$CONFIG_DIR")" "$(basename "$CONFIG_DIR")"
  [ "$DRY_RUN" = "1" ] || ok "config backup → ${CONFIG_BACKUP}"
fi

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
    doc.prefix = process.argv[4] || doc.prefix;
    doc.dataDir = process.argv[5] || doc.dataDir;
    doc.upgradedAt = new Date().toISOString();
    fs.writeFileSync(file, JSON.stringify(doc, null, 2));
  ' "$install_json" "$REF" "$NEW_VERSION" "$PREFIX" "${DATA_HINT:-}" 2>/dev/null || warn "could not update ${install_json}"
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

find_unit() {
  [ -d /run/systemd/system ] || return 0
  local unit
  for unit in portal-panel portal; do
    if systemctl cat "$unit" >/dev/null 2>&1; then printf '%s' "$unit"; return; fi
  done
  for unit in $(systemctl list-unit-files --type=service --no-legend 2>/dev/null | awk '{print $1}'); do
    if systemctl cat "$unit" 2>/dev/null | grep -q -- "$PREFIX/server.js\|WorkingDirectory=$PREFIX"; then
      printf '%s' "$unit"
      return
    fi
  done
}

step "Restarting the panel"
RESTARTED=0
SERVICE_UNIT="$(find_unit)"
if [ -n "$SERVICE_UNIT" ]; then
  if [ "$DRY_RUN" = "1" ]; then
    info "[dry-run] systemctl restart ${SERVICE_UNIT}"
  elif systemctl restart "$SERVICE_UNIT"; then
    RESTARTED=1
    ok "${SERVICE_UNIT} restarted"
  else
    warn "systemctl restart ${SERVICE_UNIT} failed — see: journalctl -u ${SERVICE_UNIT} -n 60"
  fi
elif command -v pm2 >/dev/null 2>&1 && pm2 describe portal >/dev/null 2>&1; then
  if [ "$DRY_RUN" = "1" ]; then
    info "[dry-run] pm2 restart portal"
  elif pm2 restart portal >/dev/null 2>&1; then
    RESTARTED=1
    ok "pm2 process 'portal' restarted"
  else
    warn "pm2 restart failed — run: pm2 restart portal"
  fi
else
  warn "no systemd unit serving ${PREFIX} was found"
  warn "the new files are in place — restart the panel yourself, e.g.:"
  warn "  cd ${PREFIX} && node server.js"
  warn "or, if it runs in tmux/screen/docker, restart it there"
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
    [ -n "$SERVICE_UNIT" ] && { systemctl restart "$SERVICE_UNIT" || true; }
    sleep 3
    if health; then
      warn "rolled back to v${OLD_VERSION}"
    else
      warn "rollback applied but the panel is still unhealthy — check the logs"
    fi
    exit 1
  fi
fi

# ----------------------------------------------------- state / wizard guard ----
DATA_DIR_CHECK="$(json_get "$install_json" dataDir)"
[ -n "$DATA_DIR_CHECK" ] || DATA_DIR_CHECK="${PORTAL_DATA_DIR:-/var/lib/portal}"
if [ "$DRY_RUN" != "1" ]; then
  step "Checking that the installation state survived"
  if [ -f "${DATA_DIR_CHECK}/portal.json" ]; then
    OWNER_STATE="$(node -e '
      try {
        const doc = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
        process.stdout.write(doc && doc.owner ? "owner:" + (doc.owner.name || "set") : "no-owner");
      } catch (e) { process.stdout.write("unreadable"); }
    ' "${DATA_DIR_CHECK}/portal.json" 2>/dev/null || echo unreadable)"
    case "$OWNER_STATE" in
      owner:*) ok "state intact in ${DATA_DIR_CHECK} (${OWNER_STATE#owner:})" ;;
      no-owner)
        warn "the database in ${DATA_DIR_CHECK} has NO owner account — the setup wizard will appear"
        warn "restore your backup: cp ${DATA_DIR_CHECK}/portal.json /root/portal-before-upgrade.json before retrying"
        ;;
      *) warn "cannot read ${DATA_DIR_CHECK}/portal.json — check permissions of the data directory" ;;
    esac
  else
    warn "no database found at ${DATA_DIR_CHECK}/portal.json"
    warn "if your data lives elsewhere, set PORTAL_DATA_DIR in the systemd unit and re-run"
  fi
  if [ "$RESTARTED" = "1" ]; then
    SETUP_REQUIRED="$(curl -ksS -m 5 "http://127.0.0.1:$(json_get "$install_json" panelPort || echo 443)/api/health" 2>/dev/null | sed -n 's/.*"setupRequired":\(true\|false\).*/\1/p' || true)"
    if [ "$SETUP_REQUIRED" = "true" ]; then
      warn "the running panel reports setupRequired=true — the wizard would show again"
      warn "that happens when the service uses a different data directory; the old state is safe in the backup"
    fi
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
