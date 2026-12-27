#!/usr/bin/env bash
# Portal — shared shell library for install/update/uninstall.
# Sourced by scripts/*.sh. No side effects on source.

PORTAL_NAME="Portal"
PORTAL_PREFIX="${PORTAL_PREFIX:-/opt/portal}"
PORTAL_DATA_DIR="${PORTAL_DATA_DIR:-/var/lib/portal}"
PORTAL_ETC_DIR="${PORTAL_ETC_DIR:-/etc/portal}"
PORTAL_LOG_DIR="${PORTAL_LOG_DIR:-/var/log/portal}"
BACKUP_DIR="${PORTAL_BACKUP_DIR:-/var/backups/portal}"
PORTAL_WG_DIR="${PORTAL_WG_DIR:-/etc/wireguard}"
PORTAL_SERVICE="${PORTAL_SERVICE:-portal-panel}"
PORTAL_USER="${PORTAL_USER:-portal}"
PORTAL_BIN="/usr/local/bin/portal"
PORTAL_DEFAULT_PORT="${PORTAL_DEFAULT_PORT:-443}"
PORTAL_DEFAULT_WG_PORT="${PORTAL_DEFAULT_WG_PORT:-51820}"
PORTAL_DEFAULT_DOMAIN="${PORTAL_DEFAULT_DOMAIN:-app.zirra.ir}"
PORTAL_REPO_URL="${PORTAL_REPO_URL:-https://github.com/amirnamdar1389/app.git}"
PORTAL_BRANCH="${PORTAL_BRANCH:-main}"

# ---------------------------------------------------------------- output ------
if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
  C_RESET=$'\033[0m'; C_DIM=$'\033[2m'; C_BOLD=$'\033[1m'
  C_RED=$'\033[31m'; C_GREEN=$'\033[32m'; C_YELLOW=$'\033[33m'; C_BLUE=$'\033[36m'; C_MAGENTA=$'\033[35m'
else
  C_RESET=""; C_DIM=""; C_BOLD=""; C_RED=""; C_GREEN=""; C_YELLOW=""; C_BLUE=""; C_MAGENTA=""
fi

log()   { printf '%s\n' "${C_DIM}·${C_RESET} $*"; }
info()  { printf '%s\n' "${C_BLUE}▸${C_RESET} $*"; }
ok()    { printf '%s\n' "${C_GREEN}✔${C_RESET} $*"; }
warn()  { printf '%s\n' "${C_YELLOW}!${C_RESET} $*" >&2; }
err()   { printf '%s\n' "${C_RED}✖${C_RESET} $*" >&2; }
step()  { printf '\n%s\n' "${C_BOLD}${C_MAGENTA}▎${C_RESET}${C_BOLD} $*${C_RESET}"; }
die()   { err "$*"; exit 1; }

DRY_RUN="${DRY_RUN:-0}"

run() {
  if [ "$DRY_RUN" = "1" ]; then
    printf '%s\n' "${C_DIM}  [dry-run] $*${C_RESET}"
    return 0
  fi
  "$@"
}

run_shell() {
  if [ "$DRY_RUN" = "1" ]; then
    printf '%s\n' "${C_DIM}  [dry-run] sh -c: $*${C_RESET}"
    return 0
  fi
  sh -c "$*"
}

require_root() {
  if [ "$(id -u)" != "0" ]; then
    if [ "$DRY_RUN" = "1" ]; then
      warn "not running as root — continuing because --dry-run was requested (nothing will change)"
      return 0
    fi
    if command -v sudo >/dev/null 2>&1; then
      err "this installer needs root. Re-run with: sudo bash $0 $*"
    else
      err "this installer needs root (uid 0)."
    fi
    exit 1
  fi
}

# ---------------------------------------------------------------- platform ----
detect_os() {
  OS_ID="unknown"; OS_LIKE=""; OS_VER=""
  if [ -r /etc/os-release ]; then
    # shellcheck disable=SC1091
    . /etc/os-release
    OS_ID="${ID:-unknown}"
    OS_LIKE="${ID_LIKE:-}"
    OS_VER="${VERSION_ID:-}"
  fi
  case "$OS_ID $OS_LIKE" in
    *debian*|*ubuntu*) PKG="apt" ;;
    *fedora*|*rhel*|*centos*|*rocky*|*alma*|*ol*) PKG="dnf" ;;
    *arch*|*manjaro*) PKG="pacman" ;;
    *suse*|*opensuse*) PKG="zypper" ;;
    *alpine*) PKG="apk" ;;
    *) PKG="${PKG:-apt}" ;;
  esac
  if ! command -v dnf >/dev/null 2>&1 && [ "$PKG" = "dnf" ]; then PKG="yum"; fi
  printf '%s' "$OS_ID"
}

pkg_update() {
  case "$PKG" in
    apt)    run env DEBIAN_FRONTEND=noninteractive apt-get update -qq ;;
    dnf|yum) run "$PKG" -y -q makecache ;;
    pacman) run pacman -Sy --noconfirm --quiet ;;
    zypper) run zypper -q refresh ;;
    apk)    run apk update -q ;;
  esac
}

pkg_install() {
  [ "$#" -gt 0 ] || return 0
  case "$PKG" in
    apt)     run env DEBIAN_FRONTEND=noninteractive apt-get install -yqq --no-install-recommends "$@" ;;
    dnf|yum) run "$PKG" -y -q install "$@" ;;
    pacman)  run pacman -S --noconfirm --needed --quiet "$@" ;;
    zypper)  run zypper -q -n install "$@" ;;
    apk)     run apk add --no-cache -q "$@" ;;
  esac
}

have() { command -v "$1" >/dev/null 2>&1; }

version_ge() {
  # version_ge 20.11.0 20  -> true
  [ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n1)" = "$2" ]
}

node_ok() {
  have node || return 1
  local v
  v="$(node -v 2>/dev/null | sed 's/^v//')"
  [ -n "$v" ] || return 1
  version_ge "$v" "20.0.0"
}

# --------------------------------------------------------------- network ------
http_get() {
  if have curl; then curl -fsSL --retry 3 --connect-timeout 12 "$1"; else wget -qO- --tries=3 "$1"; fi
}

http_file() {
  if have curl; then curl -fsSL --retry 3 --connect-timeout 15 -o "$2" "$1"; else wget -qO "$2" "$1"; fi
}

public_ip() {
  local ip=""
  for url in https://api.ipify.org https://ifconfig.me/ip https://icanhazip.com; do
    ip="$(http_get "$url" 2>/dev/null | tr -d '[:space:]')"
    case "$ip" in *[0-9].[0-9]*.[0-9]*.[0-9]*) printf '%s' "$ip"; return 0 ;; esac
  done
  ip="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src") print $(i+1)}' | head -n1)"
  printf '%s' "$ip"
}

domain_resolves() {
  local domain="$1" ip="$2"
  have getent || return 1
  local resolved
  resolved="$(getent ahostsv4 "$domain" 2>/dev/null | awk '{print $1}' | sort -u | head -n5)"
  [ -n "$resolved" ] || return 1
  printf '%s\n' "$resolved" | grep -qx "$ip" && return 0
  return 1
}

# ---------------------------------------------------------------- sysctl ------
write_sysctl() {
  local file="/etc/sysctl.d/99-portal.conf"
  info "writing kernel tuning → $file"
  if [ "$DRY_RUN" = "1" ]; then
    printf '%s\n' "${C_DIM}  [dry-run] write $file${C_RESET}"
    return 0
  fi
  cat >"$file" <<'SYSCTL'
# Portal — WireGuard tuning
net.ipv4.ip_forward = 1
net.ipv6.conf.all.forwarding = 1
net.ipv4.conf.all.src_valid_mark = 1
net.core.default_qdisc = fq
net.ipv4.tcp_congestion_control = bbr
net.core.rmem_max = 26214400
net.core.wmem_max = 26214400
net.core.rmem_default = 1048576
net.core.wmem_default = 1048576
net.ipv4.udp_mem = 65536 131072 262144
net.ipv4.ping_group_range = 0 2147483647
SYSCTL
  sysctl -q --system >/dev/null 2>&1 || sysctl -q -p /etc/sysctl.d/99-portal.conf >/dev/null 2>&1 || true
}

# --------------------------------------------------------------- firewall -----
open_ports() {
  local tcp_ports=" $1 " udp_ports=" $2 "
  local port
  if have ufw && ufw status 2>/dev/null | grep -qi active; then
    for port in $tcp_ports; do run ufw allow "${port}/tcp" >/dev/null 2>&1 || true; done
    for port in $udp_ports; do run ufw allow "${port}/udp" >/dev/null 2>&1 || true; done
    ok "firewall (ufw) updated"
    return 0
  fi
  if have firewall-cmd && firewall-cmd --state >/dev/null 2>&1; then
    for port in $tcp_ports; do run firewall-cmd --permanent --add-port="${port}/tcp" >/dev/null 2>&1 || true; done
    for port in $udp_ports; do run firewall-cmd --permanent --add-port="${port}/udp" >/dev/null 2>&1 || true; done
    run firewall-cmd --reload >/dev/null 2>&1 || true
    ok "firewall (firewalld) updated"
    return 0
  fi
  if have nft; then
    if [ "$DRY_RUN" != "1" ]; then
      cat >/etc/nftables.d/portal.nft 2>/dev/null <<NFT || true
table inet portal {
  chain input {
    type filter hook input priority -10; policy accept;
$(for port in $tcp_ports; do printf '    tcp dport %s accept\n' "$port"; done)
$(for port in $udp_ports; do printf '    udp dport %s accept\n' "$port"; done)
  }
}
NFT
    else
      printf '%s\n' "${C_DIM}  [dry-run] nft rules for tcp:${tcp_ports} udp:${udp_ports}${C_RESET}"
    fi
    ok "firewall (nftables) rules written"
    return 0
  fi
  warn "no active firewall detected — open tcp:${tcp_ports# } and udp:${udp_ports# } in your cloud security group"
}

# --------------------------------------------------------------- systemd ------
systemd_reload() {
  run systemctl daemon-reload || true
}

service_enable_start() {
  local unit="$1"
  run systemctl enable "$unit" >/dev/null 2>&1 || true
  run systemctl restart "$unit" >/dev/null 2>&1 || run systemctl start "$unit" >/dev/null 2>&1 || true
}

wait_health() {
  local url="$1" tries="${2:-30}" i=0
  if [ "$DRY_RUN" = "1" ]; then log "would wait for $url"; return 0; fi
  while [ "$i" -lt "$tries" ]; do
    if have curl; then
      if curl -fsk -m 3 "$url" >/dev/null 2>&1; then return 0; fi
    else
      if node -e "fetch('$url').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then return 0; fi
    fi
    i=$((i + 1))
    sleep 1
  done
  return 1
}

# ------------------------------------------------------------- arg helpers ----
ask() {
  # ask <var> <prompt> <default>
  local __var="$1" __prompt="$2" __default="${3:-}" __answer=""
  if [ -n "${__default}" ]; then
    read -r -p "${C_BOLD}?${C_RESET} ${__prompt} [${__default}]: " __answer || true
    __answer="${__answer:-$__default}"
  else
    read -r -p "${C_BOLD}?${C_RESET} ${__prompt}: " __answer || true
  fi
  printf -v "$__var" '%s' "$__answer"
}

valid_port() {
  case "$1" in
    ''|*[!0-9]*) return 1 ;;
  esac
  [ "$1" -ge 1 ] && [ "$1" -le 65535 ]
}

valid_domain() {
  printf '%s' "$1" | grep -Eq '^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}$'
}

banner() {
  printf '\n%s\n' "${C_BOLD}${C_MAGENTA}"
  cat <<'ART'
   ██████╗  ██████╗ ██████╗ ████████╗ █████╗ ██╗
   ██╔══██╗██╔═══██╗██╔══██╗╚══██╔══╝██╔══██╗██║
   ██████╔╝██║   ██║██████╔╝   ██║   ███████║██║
   ██╔═══╝ ██║   ██║██╔══██╗   ██║   ██╔══██║██║
   ██║     ╚██████╔╝██║  ██║   ██║   ██║  ██║███████╗
   ╚═╝      ╚═════╝ ╚═╝  ╚═╝   ╚═╝   ╚═╝  ╚═╝╚══════╝
ART
  printf '%s\n' "${C_RESET}${C_DIM}   WireGuard control plane · installer v$(portal_version)${C_RESET}"
}

portal_version() {
  if [ -r "${PORTAL_PREFIX}/package.json" ]; then
    node -pe "require('${PORTAL_PREFIX}/package.json').version" 2>/dev/null || printf '0.0.0'
  elif [ -r "$(dirname "${BASH_SOURCE[0]}")/../../package.json" ]; then
    node -pe "require('$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/package.json').version" 2>/dev/null || printf '0.0.0'
  else
    printf '0.0.0'
  fi
}
