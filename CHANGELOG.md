# Changelog

All notable changes to Portal are documented here.
Versions follow [SemVer](https://semver.org) and are tagged `vX.Y.Z` in git —
`portal update` installs the newest tag.

## v1.5.2 — 2026-12-27

### Changed
- **`scripts/upgrade.sh` detection is now reliable.** The order is: explicit
  `--prefix`, then the `portal-panel` (or any other) systemd unit whose
  `ExecStart`/`WorkingDirectory` points at the panel, then the `node` process
  that is actually serving it (argument path or `/proc/<pid>/cwd`), and only
  then the conventional directories (`/opt/portal`, `/usr/local/portal`, …).
  Installations that live outside `/opt/portal` are found without `--prefix`.
- **`--ref` is optional**: without it the script asks the GitHub API for the
  newest release tag (falling back to `main`), instead of reinstalling the ref
  that is already installed. This is what "update" should mean.
- Restart step: finds any systemd unit that serves the detected directory (not
  just `portal-panel`), understands `pm2`, and prints the exact manual restart
  command when the panel runs unmanaged.

## v1.5.1 — 2026-12-27

### Added
- **`scripts/upgrade.sh`** — standalone repair/upgrade that works with *any*
  installation layout (git checkout, tarball copy, custom directory):
  auto-detects the panel through `/opt/portal`, `/usr/local/portal`, the
  systemd unit or a running `node …/server.js`, backs the tree up, downloads
  the requested tag/branch, replaces the files (data and config untouched),
  records the ref in `/etc/portal/install.json`, restarts the service, waits
  for `/api/health` and rolls back automatically if the check fails. Falls back
  to a full install when no panel is present.
- `scripts/update.sh` reads the installed ref from `install.json` when the tree
  has no git metadata, so `portal update` no longer needs `--ref`.

Usage:
```bash
curl -fsSL https://raw.githubusercontent.com/amirnamdar1389/app/main/scripts/upgrade.sh \
  | sudo bash -s -- --ref v1.5.1
```

## v1.5.0 — 2026-12-27

### Fixed (critical)
- **First-run wizard could not advance**: `paint()` bailed out for standalone
  (auth) views, so the wizard's "Next" button changed the state without
  repainting. Standalone views now re-render through `renderAuth()`.
- **Login did not open the panel**: after a successful `/api/login` the app set
  `#/dashboard` while `state.me` was still empty and bounced back to the login
  screen. Both login and setup now call `ctx.reboot()`, which re-reads
  `/api/bootstrap` + `/api/me` with a single set of event listeners.
- Regression tests for both flows were added to `tests/ui.test.js`.

### Added — 30 new features
1. Peer CSV export (`/api/export/peers.csv`)
2. Bulk peer import from text or CSV with duplicate detection
3. Duplicate a peer
4. Move a peer between interfaces (fresh addresses + reapply both)
5. Per-peer config history (10 versions) with version fetch
6. Expiring one-time configuration links (`/l/<token>`, TTL + max uses)
7. Link management API (list + revoke)
8. Self-service page `/me/<token>` (HTML + JSON)
9. Prometheus `/metrics` endpoint
10. Metrics bearer token (generate/revoke)
11. Deep health check `/api/health?deep=1`
12. Audit log CSV export
13. API key rotation (old token invalidated immediately)
14. TOTP recovery codes (10, single use, accepted at login)
15. Device labels and session age in the session list
16. Panel IP allowlist (IPv4/IPv6 CIDR, loopback always allowed)
17. Maintenance mode (API-key writes rejected with 503, owner keeps access)
18. Scheduled maintenance window (`HH:MM`–`HH:MM`)
19. Encrypted backups (AES-256-GCM + scrypt, `.portalenc`)
20. Alert rules engine (quota %, disk %, offline minutes)
21. Alerts panel (open list, manual evaluate, close all)
22. Webhook retry queue with exponential backoff (max 5 attempts)
23. Custom DNS preset editor
24. Per-peer daily quota
25. Timed pause with automatic resume
26. Monthly usage reset
27. Server config diff preview and dry-run apply
28. Printable QR sheet for every profile
29. Quota exhaustion projection (daily average + ETA)
30. Command palette (`Ctrl/⌘+K`)

### Changed
- `portal doctor` reports the WireGuard endpoint as a failure when it points at
  a Cloudflare edge (kept from 1.4.1) and the dashboard exposes projections.
- `settings.updates` gained `channel` (stable/beta) and `auto` (daily check);
  the scheduler surfaces `updateAvailable` events.
- Tests: 41 unit/API + 2 jsdom UI scenarios.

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
