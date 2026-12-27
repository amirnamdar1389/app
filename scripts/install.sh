#!/usr/bin/env bash
# Portal — WireGuard panel installer.
#   sudo bash scripts/install.sh --domain app.zirra.ir [--email you@example.com]
# Idempotent: re-running upgrades the existing installation in place.
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
. "${SCRIPT_DIR}/lib/common.sh"

DOMAIN=""
EMAIL=""
PANEL_PORT=""
WG_PORT=""
REF=""
NO_TLS=0
FORCE=0
ASSUME_YES=0
UPGRADE_ONLY=0
NODE_MAJOR_MIN=20

usage() {
  cat <<USAGE
${C_BOLD}Portal installer${C_RESET}

Usage: sudo bash install.sh [options]

  --domain <host>      panel domain, e.g. app.zirra.ir      (default: ${PORTAL_DEFAULT_DOMAIN})
  --email <address>    e-mail for Let's Encrypt certificates (optional)
  --port <n>           panel HTTPS port                     (default: ${PORTAL_DEFAULT_PORT})
  --wg-port <n>        default WireGuard UDP port           (default: ${PORTAL_DEFAULT_WG_PORT})
  --ref <git-ref>      install a specific tag/branch       (default: ${PORTAL_BRANCH})
  --repo <url>         git repository                      (default: ${PORTAL_REPO_URL})
  --no-tls             serve plain HTTP (not recommended)
  --yes                non-interactive, accept defaults
  --force              continue even if preflight checks warn
  --dry-run            print the plan without changing the system
  --upgrade            only refresh the code of an existing install (no re-setup)
  -h, --help           this help

After install:  https://<domain>/   ·   portal doctor   ·   portal update
USAGE
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --domain=*) DOMAIN="${1#*=}"; shift ;;
    --email) EMAIL="${2:-}"; shift 2 ;;
    --email=*) EMAIL="${1#*=}"; shift ;;
    --port) PANEL_PORT="${2:-}"; shift 2 ;;
    --port=*) PANEL_PORT="${1#*=}"; shift ;;
    --wg-port) WG_PORT="${2:-}"; shift 2 ;;
    --wg-port=*) WG_PORT="${1#*=}"; shift ;;
    --ref) REF="${2:-}"; shift 2 ;;
    --ref=*) REF="${1#*=}"; shift ;;
    --repo) PORTAL_REPO_URL="${2:-}"; shift 2 ;;
    --repo=*) PORTAL_REPO_URL="${1#*=}"; shift ;;
    --no-tls) NO_TLS=1; shift ;;
    --yes|-y) ASSUME_YES=1; shift ;;
    --force) FORCE=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    --upgrade) UPGRADE_ONLY=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown option: $1 (try --help)" ;;
  esac
done

trap 'err "installer failed on line $LINENO"' ERR

# ------------------------------------------- existing installation guard ------
# Re-running the installer must never resurrect the first-run wizard: if a live
# database with an owner account exists anywhere, adopt that data directory
# instead of starting a fresh one.
if [ "$DRY_RUN" != "1" ]; then
  EXISTING_DB=""
  for candidate in \
      "${PORTAL_DATA_DIR}" \
      "$(node -p "try{require('${PORTAL_ETC_DIR}/install.json').dataDir}catch(e){''}" 2>/dev/null || true)" \
      /var/lib/portal \
      "${PORTAL_PREFIX}/.data" \
      "$(pwd)/.data" \
      /root/portal/.data; do
    [ -n "$candidate" ] || continue
    if [ -f "${candidate}/portal.json" ] && node -e '
        try { const d = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); process.exit(d && d.owner ? 0 : 1); }
        catch (e) { process.exit(1); }' "${candidate}/portal.json" 2>/dev/null; then
      EXISTING_DB="${candidate}"
      break
    fi
  done

  if [ -n "$EXISTING_DB" ]; then
    if [ "$EXISTING_DB" != "$PORTAL_DATA_DIR" ]; then
      warn "found an initialised panel in ${EXISTING_DB} — keeping that data directory"
      warn "instead of ${PORTAL_DATA_DIR} (this is what prevents the setup wizard from coming back)"
      PORTAL_DATA_DIR="$EXISTING_DB"
    else
      ok "existing installation detected (${PORTAL_DATA_DIR}) — the owner account is preserved"
    fi
  fi
fi

if [ "$UPGRADE_ONLY" = "1" ]; then
  info "update-only mode — handing over to scripts/upgrade.sh"
  upgrade_args=(--prefix "$PORTAL_PREFIX")
  [ -n "$REF" ] && upgrade_args+=(--ref "$REF")
  exec bash "${SCRIPT_DIR}/upgrade.sh" "${upgrade_args[@]}"
fi

# ---------------------------------------------------------------- preflight ---
banner
require_root "$@"
detect_os >/dev/null
info "distribution: ${OS_ID} (${PKG:-unknown}) · kernel $(uname -r) · $(uname -m)"

if [ "$DRY_RUN" != "1" ]; then
  [ -r /etc/os-release ] || warn "cannot read /etc/os-release — package handling may be imperfect"
  case "$(uname -m)" in
    x86_64|aarch64|armv7l|arm64) : ;;
    *) warn "architecture $(uname -m) is untested" ;;
  esac
fi

if [ -z "$DOMAIN" ]; then
  if [ "$ASSUME_YES" = "1" ]; then
    DOMAIN="$PORTAL_DEFAULT_DOMAIN"
  else
    ask DOMAIN "Panel domain (used for TLS + client endpoints)" "$PORTAL_DEFAULT_DOMAIN"
  fi
fi
valid_domain "$DOMAIN" || die "invalid domain: $DOMAIN"
[ -n "$PANEL_PORT" ] || PANEL_PORT="$PORTAL_DEFAULT_PORT"
[ -n "$WG_PORT" ] || WG_PORT="$PORTAL_DEFAULT_WG_PORT"
valid_port "$PANEL_PORT" || die "invalid panel port: $PANEL_PORT"
valid_port "$WG_PORT" || die "invalid WireGuard port: $WG_PORT"
[ -n "$REF" ] || REF="$PORTAL_BRANCH"

info "domain: ${DOMAIN} · panel: ${PANEL_PORT}/tcp · wireguard: ${WG_PORT}/udp · ref: ${REF}"

# --------------------------------------------------------------- packages -----
step "Installing system prerequisites"
pkg_update
case "$PKG" in
  apt)
    pkg_install ca-certificates curl git openssl iproute2 procps iptables iputils-ping rsync unzip tar
    pkg_install wireguard wireguard-tools || pkg_install wireguard-tools || warn "could not install wireguard-tools via apt"
    ;;
  dnf|yum)
    pkg_install ca-certificates curl git openssl iproute procps-ng iptables iputils rsync unzip tar
    pkg_install wireguard-tools || warn "install wireguard-tools manually (epel-release may be required)"
    ;;
  pacman)
    pkg_install ca-certificates curl git openssl iproute2 procps-ng iptables rsync unzip tar wireguard-tools
    ;;
  zypper|apk)
    pkg_install ca-certificates curl git openssl iproute2 procps iptables rsync unzip tar || true
    pkg_install wireguard-tools || warn "install wireguard-tools manually"
    ;;
esac

# kernel module check (userspace fallback is documented, not fatal)
if [ "$DRY_RUN" != "1" ]; then
  if modprobe wireguard >/dev/null 2>&1 || lsmod 2>/dev/null | grep -q '^wireguard'; then
    ok "WireGuard kernel module available"
  else
    warn "kernel module 'wireguard' is not loadable — the panel will still run, but tunnels need wireguard-go/boringtun"
    if [ "$PKG" = "apt" ]; then pkg_install wireguard-go >/dev/null 2>&1 || true; fi
  fi
fi

# ------------------------------------------------------------------- node -----
step "Ensuring Node.js >= ${NODE_MAJOR_MIN}"
if node_ok; then
  ok "node $(node -v) already installed"
else
  warn "Node.js ${NODE_MAJOR_MIN}+ not found — installing"
  case "$PKG" in
    apt)
      run_shell "curl -fsSL https://deb.nodesource.com/setup_22.x | bash -" || true
      pkg_install nodejs || true
      ;;
    dnf|yum)
      run_shell "curl -fsSL https://rpm.nodesource.com/setup_22.x | bash -" || true
      pkg_install nodejs || true
      ;;
    pacman) pkg_install nodejs npm || true ;;
    *) pkg_install nodejs npm || true ;;
  esac
  if ! node_ok; then
    info "falling back to the official Node.js tarball"
    NODE_VER="$(http_get https://nodejs.org/dist/latest-v22.x/ 2>/dev/null | grep -oE 'node-v22\.[0-9]+\.[0-9]+' | head -n1)"
    if [ -n "$NODE_VER" ]; then
      case "$(uname -m)" in
        x86_64) NODE_ARCH="linux-x64" ;;
        aarch64|arm64) NODE_ARCH="linux-arm64" ;;
        armv7l) NODE_ARCH="linux-armv7l" ;;
        *) NODE_ARCH="linux-x64" ;;
      esac
      TMP_TAR="$(mktemp -d)/node.tar.xz"
      if http_file "https://nodejs.org/dist/latest-v22.x/${NODE_VER}-${NODE_ARCH}.tar.xz" "$TMP_TAR"; then
        run tar -xJf "$TMP_TAR" -C /usr/local --strip-components=1 --exclude=CHANGELOG.md --exclude=LICENSE --exclude=README.md
        rm -f "$TMP_TAR"
      fi
    fi
  fi
  if ! node_ok && [ "$DRY_RUN" != "1" ]; then
    die "Node.js ${NODE_MAJOR_MIN}+ is required. Install it and re-run (https://nodejs.org)."
  fi
  ok "node $(node -v 2>/dev/null || echo '(dry-run)') ready"
fi

# ------------------------------------------------------------------- dirs -----
step "Creating directories and the service account"
run install -d -m 0755 "$PORTAL_PREFIX"
run install -d -m 0750 "$PORTAL_DATA_DIR" "$PORTAL_LOG_DIR" "$PORTAL_ETC_DIR"
run install -d -m 0700 "$PORTAL_ETC_DIR/tls" "$PORTAL_DATA_DIR/backups" "$BACKUP_DIR" "$PORTAL_WG_DIR"
if ! id "$PORTAL_USER" >/dev/null 2>&1; then
  run useradd --system --home "$PORTAL_PREFIX" --shell /usr/sbin/nologin "$PORTAL_USER" 2>/dev/null \
    || run useradd -r -d "$PORTAL_PREFIX" -s /sbin/nologin "$PORTAL_USER" || warn "could not create system user (service runs as root anyway)"
fi

# -------------------------------------------------------------------- code ----
step "Fetching Portal ${REF}"
if [ -d "$PORTAL_PREFIX/.git" ]; then
  info "existing installation detected — updating the work tree"
  run git -C "$PORTAL_PREFIX" fetch --all --tags --prune
  run git -C "$PORTAL_PREFIX" checkout -f "$REF"
  run git -C "$PORTAL_PREFIX" reset --hard "origin/$REF" 2>/dev/null || run git -C "$PORTAL_PREFIX" reset --hard "$REF"
elif [ "$DRY_RUN" = "1" ]; then
  printf '%s\n' "${C_DIM}  [dry-run] git clone ${PORTAL_REPO_URL} → ${PORTAL_PREFIX}${C_RESET}"
else
  if git clone --depth 1 --branch "$REF" "$PORTAL_REPO_URL" "$PORTAL_PREFIX" 2>/dev/null && [ -f "$PORTAL_PREFIX/server.js" ]; then
    ok "cloned ${PORTAL_REPO_URL} (${REF})"
  else
    # Either the clone failed (offline / private) or the ref does not contain the
    # panel itself — fall back to the sources this installer was started from.
    if [ -d "$PORTAL_PREFIX" ] && [ -f "$PORTAL_PREFIX/server.js" ]; then
      ok "kept the existing checkout in ${PORTAL_PREFIX}"
    else
      warn "no usable clone for ref '${REF}' — copying the local source tree instead"
      [ -r "${SCRIPT_DIR}/../server.js" ] || die "ref '${REF}' does not contain Portal and no local sources were found next to $SCRIPT_DIR"
      rm -rf "$PORTAL_PREFIX"
      run install -d -m 0755 "$PORTAL_PREFIX"
      (cd "${SCRIPT_DIR}/.." && tar -cf - --exclude=.git --exclude=node_modules --exclude=.devdata --exclude=.data . ) | tar -xf - -C "$PORTAL_PREFIX"
      ok "copied local sources (${PORTAL_PREFIX})"
      [ -z "${PORTAL_SOURCE_REF:-}" ] || info "source branch: ${PORTAL_SOURCE_REF} — run the installer again from a tagged release to enable 'portal update'"
    fi
  fi
  run git -C "$PORTAL_PREFIX" config --global --add safe.directory "$PORTAL_PREFIX" 2>/dev/null || true
fi

chmod +x "$PORTAL_PREFIX/scripts/"*.sh 2>/dev/null || true
[ -f "$PORTAL_PREFIX/bin/portal.js" ] && chmod +x "$PORTAL_PREFIX/bin/portal.js" 2>/dev/null || true

if [ -f "$PORTAL_PREFIX/package.json" ] && [ -d "$PORTAL_PREFIX/node_modules" ]; then
  info "refreshing node_modules"
fi
# Portal ships with zero runtime dependencies; nothing to npm install.

# ------------------------------------------------------------------ config ----
step "Writing configuration"
if [ "$DRY_RUN" = "1" ]; then
  printf '%s\n' "${C_DIM}  [dry-run] write ${PORTAL_ETC_DIR}/config.json, ${PORTAL_ETC_DIR}/install.json${C_RESET}"
else
  cat >"${PORTAL_ETC_DIR}/config.json" <<JSON
{
  "dataDir": "${PORTAL_DATA_DIR}",
  "logDir": "${PORTAL_LOG_DIR}",
  "port": ${PANEL_PORT},
  "host": "0.0.0.0",
  "domain": "${DOMAIN}",
  "tls": $([ "$NO_TLS" = "1" ] && echo false || echo true),
  "installedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
JSON
  cat >"${PORTAL_ETC_DIR}/install.json" <<JSON
{
  "domain": "${DOMAIN}",
  "email": "${EMAIL}",
  "panelPort": ${PANEL_PORT},
  "wgPort": ${WG_PORT},
  "ref": "${REF}",
  "repo": "${PORTAL_REPO_URL}",
  "installedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "installer": "scripts/install.sh"
}
JSON
  chmod 0600 "${PORTAL_ETC_DIR}/config.json" "${PORTAL_ETC_DIR}/install.json"
  ok "config written to ${PORTAL_ETC_DIR}"
fi

# ------------------------------------------------------------------ sysctl ----
step "Tuning the kernel for WireGuard"
write_sysctl

# ---------------------------------------------------------------- firewall ----
step "Opening firewall ports"
TCP_PORTS="${PANEL_PORT}"
[ "$NO_TLS" = "1" ] && [ "$PANEL_PORT" != "80" ] && TCP_PORTS="${PANEL_PORT} 80"
open_ports "$TCP_PORTS" "${WG_PORT} 51821 51822 51823"

# --------------------------------------------------------------------- TLS ----
step "Provisioning TLS"
TLS_CERT="${PORTAL_ETC_DIR}/tls/portal.crt"
TLS_KEY="${PORTAL_ETC_DIR}/tls/portal.key"
SERVER_IP="${PUBLIC_IP:-}"
if [ -z "$SERVER_IP" ]; then SERVER_IP="$(public_ip || true)"; fi
info "public IP: ${SERVER_IP:-unknown}"

if [ "$NO_TLS" = "1" ]; then
  warn "TLS disabled by --no-tls"
else
  CERT_OK=0
  if [ -f "$TLS_CERT" ] && [ -f "$TLS_KEY" ] && [ "$FORCE" = "0" ]; then
    if openssl x509 -checkend 604800 -noout -in "$TLS_CERT" >/dev/null 2>&1; then
      ok "existing certificate is valid — keeping it"
      CERT_OK=1
    fi
  fi
  if [ "$CERT_OK" = "0" ] && [ -n "$EMAIL" ] && [ -n "$SERVER_IP" ] && domain_resolves "$DOMAIN" "$SERVER_IP"; then
    info "domain resolves to this host — requesting a Let's Encrypt certificate"
    if ! have certbot; then pkg_install certbot || true; fi
    if have certbot; then
      run systemctl stop "$PORTAL_SERVICE" 2>/dev/null || true
      if run certbot certonly --standalone --non-interactive --agree-tos -m "$EMAIL" -d "$DOMAIN" \
        --preferred-challenges http --http-01-port 80 2>/dev/null; then
        run install -m 0644 "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" "$TLS_CERT"
        run install -m 0600 "/etc/letsencrypt/live/${DOMAIN}/privkey.pem" "$TLS_KEY"
        CERT_OK=1
        ok "Let's Encrypt certificate installed"
        run install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
        if [ "$DRY_RUN" != "1" ]; then
          cat >/etc/letsencrypt/renewal-hooks/deploy/portal.sh <<HOOK
#!/bin/sh
set -e
install -m 0644 /etc/letsencrypt/live/${DOMAIN}/fullchain.pem ${TLS_CERT}
install -m 0600 /etc/letsencrypt/live/${DOMAIN}/privkey.pem ${TLS_KEY}
systemctl restart ${PORTAL_SERVICE} || true
HOOK
          chmod +x /etc/letsencrypt/renewal-hooks/deploy/portal.sh
        fi
      else
        warn "certbot failed — falling back to a self-signed certificate"
      fi
      run systemctl start "$PORTAL_SERVICE" 2>/dev/null || true
    fi
  else
    [ -n "$EMAIL" ] && warn "domain does not resolve to ${SERVER_IP:-this host} yet — using a self-signed certificate"
  fi
  if [ "$CERT_OK" = "0" ]; then
    info "generating a self-signed certificate for ${DOMAIN}"
    if [ "$DRY_RUN" = "1" ]; then
      printf '%s\n' "${C_DIM}  [dry-run] openssl req -x509 ... → ${TLS_CERT}${C_RESET}"
    fi
    if [ "$DRY_RUN" != "1" ]; then
      openssl req -x509 -newkey rsa:2048 -sha256 -days 825 -nodes \
        -keyout "$TLS_KEY" -out "$TLS_CERT" \
        -subj "/CN=${DOMAIN}/O=Portal" \
        -addext "subjectAltName=DNS:${DOMAIN},DNS:localhost,IP:127.0.0.1" >/dev/null 2>&1 || warn "openssl failed"
      chmod 0600 "$TLS_KEY"; chmod 0644 "$TLS_CERT"
      ok "self-signed certificate created (replace it with a real one any time)"
    fi
  fi
fi

# ---------------------------------------------------------------- seed panel --
step "Seeding panel defaults"
if [ "$DRY_RUN" = "1" ]; then
  printf '%s\n' "${C_DIM}  [dry-run] portal seed --domain ${DOMAIN} --port ${PANEL_PORT} --wg-port ${WG_PORT}${C_RESET}"
fi
if [ "$DRY_RUN" != "1" ]; then
  PORTAL_DATA_DIR="$PORTAL_DATA_DIR" node "$PORTAL_PREFIX/bin/portal.js" seed \
    --domain "$DOMAIN" --port "$PANEL_PORT" --wg-port "$WG_PORT" --tls "$([ "$NO_TLS" = "1" ] && echo 0 || echo 1)" \
    >/dev/null 2>&1 && ok "defaults written to the panel database" || warn "could not seed defaults (the setup wizard will ask for them)"
fi

# ------------------------------------------------------------------- systemd --
step "Installing the systemd service"
if [ "$DRY_RUN" = "1" ]; then
  printf '%s\n' "${C_DIM}  [dry-run] install ${PORTAL_SERVICE}.service${C_RESET}"
else
  cat >"/etc/systemd/system/${PORTAL_SERVICE}.service" <<UNIT
[Unit]
Description=Portal — WireGuard control plane
Documentation=https://github.com/amirnamdar1389/app
After=network-online.target systemd-sysctl.service
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
Type=simple
WorkingDirectory=${PORTAL_PREFIX}
ExecStart=/usr/bin/env node ${PORTAL_PREFIX}/server.js
Environment=PORTAL_DATA_DIR=${PORTAL_DATA_DIR}
Environment=PORTAL_LOG_DIR=${PORTAL_LOG_DIR}
Environment=PORTAL_BACKUP_DIR=${BACKUP_DIR}
Environment=PORTAL_CONFIG=${PORTAL_ETC_DIR}/config.json
Environment=PORTAL_TLS_CERT=${PORTAL_ETC_DIR}/tls/portal.crt
Environment=PORTAL_TLS_KEY=${PORTAL_ETC_DIR}/tls/portal.key
Environment=PORTAL_PORT=${PANEL_PORT}
Environment=PORTAL_BIND=0.0.0.0
Environment=NODE_ENV=production
Environment=NODE_OPTIONS=--max-old-space-size=384
Restart=always
RestartSec=2
LimitNOFILE=65535
UMask=0077
SyslogIdentifier=portal
StandardOutput=journal
StandardError=journal
TimeoutStopSec=20

[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload
  systemctl enable "$PORTAL_SERVICE" >/dev/null 2>&1 || true
fi

# --------------------------------------------------------------------- cli ----
step "Installing the portal CLI"
if [ "$DRY_RUN" = "1" ]; then
  printf '%s\n' "${C_DIM}  [dry-run] ln -sf ${PORTAL_PREFIX}/bin/portal.js ${PORTAL_BIN}${C_RESET}"
fi
if [ -f "$PORTAL_PREFIX/bin/portal.js" ]; then
  run ln -sf "$PORTAL_PREFIX/bin/portal.js" "$PORTAL_BIN"
  run chmod +x "$PORTAL_PREFIX/bin/portal.js"
  ok "portal CLI → ${PORTAL_BIN}"
fi

# ------------------------------------------------------------------- start ----
step "Starting the panel"
service_enable_start "$PORTAL_SERVICE"
if wait_health "https://127.0.0.1:${PANEL_PORT}/api/health" 40; then
  ok "panel is answering on port ${PANEL_PORT}"
else
  if wait_health "http://127.0.0.1:${PANEL_PORT}/api/health" 10; then
    ok "panel is answering on port ${PANEL_PORT} (http)"
  else
    warn "the panel did not answer yet — check: journalctl -u ${PORTAL_SERVICE} -n 50 --no-pager"
  fi
fi

# ------------------------------------------------------------------ summary ---
SCHEME="https"; [ "$NO_TLS" = "1" ] && SCHEME="http"
VERSION="$(node -p "require('${PORTAL_PREFIX}/package.json').version" 2>/dev/null || portal_version)"
printf '\n%s\n' "${C_GREEN}${C_BOLD}══════════════════════════════════════════════════════════${C_RESET}"
printf '%s\n' "${C_BOLD}  Portal v${VERSION} installed${C_RESET}"
printf '%s\n' "${C_GREEN}${C_BOLD}══════════════════════════════════════════════════════════${C_RESET}"
printf '  %s\n' "Panel URL      ${C_BOLD}${SCHEME}://${DOMAIN}/${C_RESET}"
if [ "$NO_TLS" != "1" ] && [ "$CERT_OK" = "0" ]; then
  printf '  %s\n' "${C_YELLOW}Note${C_RESET}           self-signed certificate — your browser will warn once"
fi
printf '  %s\n' "WireGuard UDP  ${C_BOLD}${WG_PORT}${C_RESET} (+51821-51823 hopping)"
printf '  %s\n' "First login    set the owner name, e-mail and password (asked once)"
printf '  %s\n' "Subscription   ${SCHEME}://${DOMAIN}/sub/<token>"
printf '  %s\n' "API            ${SCHEME}://${DOMAIN}/api/v1 (keys in the panel)"
printf '\n  %s\n' "${C_DIM}portal status | portal doctor | portal logs | portal update${C_RESET}"
printf '  %s\n\n' "${C_DIM}config: ${PORTAL_ETC_DIR} · data: ${PORTAL_DATA_DIR} · app: ${PORTAL_PREFIX}${C_RESET}"
