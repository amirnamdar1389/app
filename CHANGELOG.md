# Changelog

All notable changes to Portal are documented here.
Versions follow [SemVer](https://semver.org) and are tagged `vX.Y.Z` in git —
`portal update` installs the newest tag.

## v1.4.1 — 2026-12-27

### Added
- **Separate WireGuard endpoint host** (`settings.wgDefaults.endpointHost`): peer
  configs now use a dedicated `Endpoint = <host>:<port>` value while the panel,
  subscription links and API keep using the public panel host. This makes the
  panel safe behind Cloudflare (orange cloud) — a proxied hostname can never
  carry WireGuard UDP traffic. Editable in *Settings → WireGuard*.
- `portal doctor` / System page now validates the endpoint: it fails when the
  endpoint host resolves to a Cloudflare edge IP and warns when a public
  hostname is used without an explicit DNS-only endpoint.
- Client IP detection understands `CF-Connecting-IP` and only trusts forwarding
  headers from loopback, private or Cloudflare peers (or `PORTAL_TRUST_PROXY=1`),
  so audit-log IPs and the login limiter cannot be spoofed with `X-Forwarded-For`.
- Docs: full Cloudflare chapter (DNS records, SSL modes, Origin Certificate,
  DNS-01 for Let's Encrypt, recommended settings) in `docs/INSTALL.md`.

### Fixed
- `util.parseCidr()` returned a signed 32-bit `base` for networks with the high
  bit set (172.64.0.0/13, 192.168.0.0/16 …), which broke CIDR membership tests
  and made Cloudflare detection unreliable.
- `.field.full` now spans both columns of a two-column settings grid.

## v1.4.0 — 2026-12-27

First public release of the Portal WireGuard control plane.

### Added
- **Installer** (`install.sh`, `scripts/install.sh`): one-command install for
  Debian/Ubuntu/RHEL-family/Arch/Alpine, Node.js ≥ 20 bootstrap, WireGuard tools,
  kernel tuning (`ip_forward`, `bbr`, `fq`, UDP buffers), firewall automation
  (ufw/firewalld/nftables), TLS provisioning (Let's Encrypt with renewal hook, or
  self-signed), systemd service, `portal` CLI and a first-run owner wizard.
  Flags: `--domain --email --port --wg-port --ref --no-tls --yes --force --dry-run`.
- **Updater** (`scripts/update.sh`, `portal update`): git tag based updates with
  app backup, database migration, health check and automatic rollback.
  `--check`, `--ref`, `--force`.
- **Panel** on 443/TLS with a zero-dependency Node.js core (no npm runtime deps).
- **Peers**: create/edit/delete, quota (`GB`), expiry (days/date), renew, reset
  traffic, rotate keys + PSK, enable/disable/suspend, tags, notes, search,
  filter, sort, bulk operations, live handshake/endpoint/online state.
- **Interfaces**: multiple WireGuard interfaces (`wgN`) with own UDP port,
  IPv4/IPv6 subnet, MTU, outbound interface and port-hopping redirects; live
  apply via `wg syncconf` (no tunnel drops) plus restart.
- **Delivery**: `.conf` download, ZIP export, QR as PNG and SVG, per-peer
  subscription link `/sub/<token>` with `text|base64|json|zip|qr` formats and
  `profile-title` / `subscription-userinfo` headers.
- **DNS presets**: Cloudflare, Google, Samsung (KR/KT), Amazon (Route 53),
  Quad9, AdGuard, OpenDNS, custom — globally or per peer.
- **API v1** with scoped (`read`/`write`) API keys, OpenAPI 3.0 document,
  CORS, rate limiting.
- **Notifications**: webhook and Telegram for peer created/disabled, quota
  exceeded, expiry warnings; test button.
- **Security**: scrypt password hashing, HMAC-signed HttpOnly session cookies,
  server-side session registry with revocation, CSRF origin checks, login
  lockout, TOTP 2FA with QR, security headers.
- **Operations**: audit log, system events, traffic sampling with SVG charts,
  host metrics dashboard, `portal doctor` diagnostics, rotating backups,
  backup download/restore, log viewer, uninstaller with `--purge`.
- **UI**: bilingual (fa/en) RTL-first SPA without a build step, dark/light
  themes, self-hosted Vazirmatn, PNG icon set, PWA manifest, fully responsive.
- **Simulation mode** so the panel can be demoed without WireGuard installed.
- **Tests**: 18 unit tests, 17 API integration tests and a headless jsdom UI
  walkthrough (every page, modal form submission, no console errors).
