#!/usr/bin/env bash
# Portal — updater. Git-versioned, health-checked, automatically rolled back.
#   sudo portal update            # install the newest release
#   sudo portal update --check    # only report whether a newer release exists
#   sudo portal update --ref v1.5.0
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
. "${SCRIPT_DIR}/lib/common.sh"

TARGET_REF=""
CHECK_ONLY=0
FORCE=0
AUTO=0

usage() {
  cat <<USAGE
${C_BOLD}Portal updater${C_RESET}

Usage: sudo portal update [options]

  --check           report the available version and exit
  --ref <git-ref>   update to a specific tag/branch (default: newest tag, else ${PORTAL_BRANCH})
  --force           update even when already up to date
  --dry-run         show what would happen
  -h, --help        this help
USAGE
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --check) CHECK_ONLY=1; shift ;;
    --ref) TARGET_REF="${2:-}"; shift 2 ;;
    --ref=*) TARGET_REF="${1#*=}"; shift ;;
    --force) FORCE=1; shift ;;
    --auto) AUTO=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown option: $1" ;;
  esac
done

[ -d "$PORTAL_PREFIX/.git" ] || die "no installation found at $PORTAL_PREFIX (is the service running as a copy?). Run the installer first."

current_version() { node -p "require('${PORTAL_PREFIX}/package.json').version" 2>/dev/null || echo "0.0.0"; }
current_commit()  { git -C "$PORTAL_PREFIX" rev-parse --short HEAD 2>/dev/null || echo "?"; }

step "Checking for updates"
info "installed: v$(current_version) (${current_commit()}) on $(git -C "$PORTAL_PREFIX" rev-parse --abbrev-ref HEAD 2>/dev/null || echo '?')"

run git -C "$PORTAL_PREFIX" fetch --all --tags --prune --quiet

# newest semver tag, if any
LATEST_TAG="$(git -C "$PORTAL_PREFIX" tag --list 'v*' --sort=-v:refname | head -n1 || true)"
if [ -z "$TARGET_REF" ]; then
  if [ -n "$LATEST_TAG" ]; then
    TARGET_REF="$LATEST_TAG"
  else
    TARGET_REF="$PORTAL_BRANCH"
  fi
fi
REMOTE_REF="origin/$PORTAL_BRANCH"
git -C "$PORTAL_PREFIX" rev-parse --verify --quiet "$REMOTE_REF" >/dev/null && REMOTE_REF="$REMOTE_REF" || REMOTE_REF="$TARGET_REF"

TARGET_VERSION="?"
if git -C "$PORTAL_PREFIX" cat-file -e "${TARGET_REF}:package.json" 2>/dev/null; then
  TARGET_VERSION="$(git -C "$PORTAL_PREFIX" show "${TARGET_REF}:package.json" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{process.stdout.write(JSON.parse(d).version)}catch(e){process.stdout.write('?')}})")"
fi

info "candidate: ${TARGET_REF} → v${TARGET_VERSION}"

if [ "$CHECK_ONLY" = "1" ]; then
  if [ "$(current_version)" = "$TARGET_VERSION" ] && [ "$FORCE" = "0" ]; then
    ok "already up to date (v$(current_version))"
  else
    printf '%s\n' "${C_YELLOW}⬆${C_RESET} update available: v$(current_version) → v${TARGET_VERSION}"
    printf '%s\n' "   run: sudo portal update"
  fi
  exit 0
fi

if [ "$(current_version)" = "$TARGET_VERSION" ] && [ "$FORCE" = "0" ] && [ "$AUTO" = "0" ]; then
  ok "already up to date (v$(current_version)) — use --force to reinstall"
  exit 0
fi

PREV_COMMIT="$(git -C "$PORTAL_PREFIX" rev-parse HEAD)"

step "Backing up the current release"
BACKUP_DIR="/var/backups/portal"
DATE_TAG="$(date -u +%Y%m%d-%H%M%S)"
run install -d -m 0700 "$BACKUP_DIR"
if [ "$DRY_RUN" != "1" ]; then
  tar -czf "${BACKUP_DIR}/portal-app-${DATE_TAG}.tar.gz" -C "$PORTAL_PREFIX" \
    --exclude=.git --exclude=node_modules --exclude=.data . || warn "app backup failed (continuing)"
  ok "backup → ${BACKUP_DIR}/portal-app-${DATE_TAG}.tar.gz"
  ls -1t "${BACKUP_DIR}"/portal-app-*.tar.gz 2>/dev/null | tail -n +6 | xargs -r rm -f
fi

step "Applying ${TARGET_REF} (v${TARGET_VERSION})"
run git -C "$PORTAL_PREFIX" checkout -f "$TARGET_REF"
if git -C "$PORTAL_PREFIX" rev-parse --verify --quiet "origin/$PORTAL_BRANCH" >/dev/null 2>&1 && [ "$TARGET_REF" = "$PORTAL_BRANCH" ]; then
  run git -C "$PORTAL_PREFIX" reset --hard "origin/$PORTAL_BRANCH"
fi
chmod +x "$PORTAL_PREFIX/scripts/"*.sh 2>/dev/null || true
chmod +x "$PORTAL_PREFIX/bin/portal.js" 2>/dev/null || true

step "Running data migrations"
if [ "$DRY_RUN" != "1" ]; then
  PORTAL_DATA_DIR="$PORTAL_DATA_DIR" node "$PORTAL_PREFIX/bin/portal.js" migrate >/dev/null 2>&1 \
    && ok "database schema is up to date" \
    || warn "migration reported a problem — the panel will migrate on boot"
fi

step "Restarting the panel"
run systemctl restart "$PORTAL_SERVICE" || warn "systemctl restart failed — start it manually: systemctl start $PORTAL_SERVICE"

if wait_health "https://127.0.0.1:$(node -p "require('${PORTAL_ETC_DIR}/config.json').port" 2>/dev/null || echo 443)/api/health" 40 \
   || wait_health "http://127.0.0.1:$(node -p "require('${PORTAL_ETC_DIR}/config.json').port" 2>/dev/null || echo 443)/api/health" 10; then
  ok "v$(current_version) is healthy"
  printf '\n%s\n' "${C_GREEN}Update complete: v${TARGET_VERSION}${C_RESET}"
  printf '%s\n\n' "${C_DIM}rollback if needed: sudo portal update --ref ${PREV_COMMIT}${C_RESET}"
else
  warn "health check failed — rolling back to ${PREV_COMMIT}"
  run git -C "$PORTAL_PREFIX" checkout -f "$PREV_COMMIT"
  run systemctl restart "$PORTAL_SERVICE" || true
  if wait_health "https://127.0.0.1:443/api/health" 20 || wait_health "http://127.0.0.1:443/api/health" 10; then
    ok "rollback finished — the previous version is running again"
  else
    err "rollback also failed; inspect: journalctl -u ${PORTAL_SERVICE} -n 100 --no-pager"
  fi
  exit 1
fi
