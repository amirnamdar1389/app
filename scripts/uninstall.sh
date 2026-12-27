#!/usr/bin/env bash
# Portal — uninstaller.
#   sudo portal uninstall            # remove the panel, keep the database
#   sudo portal uninstall --purge    # remove everything (data, backups, config)
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
. "${SCRIPT_DIR}/lib/common.sh"

PURGE=0
KEEP_APP=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --purge) PURGE=1; shift ;;
    --keep-app) KEEP_APP=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help)
      printf 'Usage: sudo portal uninstall [--purge] [--keep-app] [--dry-run]\n'
      exit 0 ;;
    *) die "unknown option: $1" ;;
  esac
done

require_root "$@"
banner

step "Stopping the service"
run systemctl stop "$PORTAL_SERVICE" 2>/dev/null || true
run systemctl disable "$PORTAL_SERVICE" 2>/dev/null || true
run rm -f "/etc/systemd/system/${PORTAL_SERVICE}.service"
systemd_reload

step "Bringing interfaces down"
if [ -d "$PORTAL_WG_DIR" ]; then
  for conf in "$PORTAL_WG_DIR"/wg*.conf; do
    [ -f "$conf" ] || continue
    iface="$(basename "$conf" .conf)"
    info "wg-quick down ${iface}"
    run systemctl disable "wg-quick@${iface}" 2>/dev/null || true
    run wg-quick down "$iface" 2>/dev/null || true
    if [ "$PURGE" = "1" ]; then run rm -f "$conf"; fi
  done
fi

step "Removing the CLI and the application"
run rm -f "$PORTAL_BIN"
if [ "$KEEP_APP" = "0" ]; then
  run rm -rf "$PORTAL_PREFIX"
fi

if [ "$PURGE" = "1" ]; then
  step "Purging data, logs, config and sysctl tuning"
  run rm -rf "$PORTAL_DATA_DIR" "$PORTAL_LOG_DIR" "$PORTAL_ETC_DIR"
  run rm -f /etc/sysctl.d/99-portal.conf
  run rm -rf /var/backups/portal
  if id "$PORTAL_USER" >/dev/null 2>&1; then run userdel "$PORTAL_USER" 2>/dev/null || true; fi
  ok "everything removed"
else
  warn "kept: ${PORTAL_DATA_DIR} (database + backups), ${PORTAL_ETC_DIR} (config, TLS)"
  printf '%s\n' "${C_DIM}reinstall with the same command; your peers and settings will still be there${C_RESET}"
fi

ok "Portal has been uninstalled"
