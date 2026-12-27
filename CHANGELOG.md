# Changelog

All notable changes to Portal are documented here.
Versions follow [SemVer](https://semver.org) and are tagged `vX.Y.Z` in git —
`portal update` installs the newest tag.

## v4.0.0 — 2026-12-27

نسخهٔ ۴.۰ سه شکایت اصلی را از ریشه حل می‌کند و یک بخش تازه به پنل اضافه می‌کند:
سرورها از طریق **wg-easy** کار می‌کنند، گواهی **برای `app.zirra.ir`** و بدون پروکسی
Cloudflare صادر می‌شود، و **فروش‌بات تلگرام با پرداخت کارت‌به‌کارت** به پنل اضافه شده است.

### Fixed — «سرورها کار نمی‌کند»
- **بک‌اند ریموت wg-easy.** هر سرور می‌تواند `backend: "local"` یا `backend: "wgeasy"` باشد.
  ساخت/حذف/فعال‌سازی/چرخش کلید کلاینت‌ها روی نمونهٔ wg-easy اجرا می‌شود و کانفیگ
  کلاینت همان است که wg-easy تحویل می‌دهد (Endpoint و AllowedIPs واقعی).
- **اتصال پیش از ذخیره اعتبارسنجی می‌شود.** `POST /api/servers` با `backend=wgeasy`
  اول `probe` می‌کند (توکن API یا لاگین رمز) و اگر نمونه در دسترس نبود با
  `422 wgeasy_unreachable` رد می‌شود؛ سرور نیمه‌کاره ساخته نمی‌شود.
- **رول‌بک خودکار.** اگر ساخت کلاینت روی wg-easy شکست بخورد، کلاینت در پنل هم
  حذف می‌شود (بدون رکورد یتیم) و خطای `502 wgeasy_failed` برمی‌گردد.
- **همگام‌سازی مصرف و وضعیت.** `collectStats` کلاینت‌های wg-easy را می‌خواند و
  rx/tx، handshake، آنلاین بودن و غیرفعال‌شدن از سمت ریموت را روی کلاینت اعمال می‌کند.
- **ایمپورت کلاینت‌های موجود.** `POST /api/servers/:id/wgeasy/import` کلاینت‌های
  قبلی wg-easy را بدون ساختن کلاینت تکراری به پنل می‌آورد (idempotent).
- **تست اتصال از UI.** `POST /api/servers/test-wgeasy` و فرم «اتصال به wg-easy» در
  بخش تازه، با نمایش latency و تعداد کلاینت.

### Fixed — گواهی SSL (بدون پروکسی Cloudflare)
- **دامنه درست.** گواهی همیشه برای **دامنهٔ پنل** (`app.zirra.ir`) درخواست می‌شود؛
  مقدار placeholder حذف شد و `settings.certbot.domain` با `panelDomain` هم‌گام است.
- **پیش‌بررسی قبل از درخواست.** resolve شدن دامنه، تشخیص IPهای Cloudflare (حالت
  پروکسی)، آزاد بودن پورت ۸۰، نصب بودن certbot و وجود فایل اعتبارنامه بررسی و
  به فارسی توضیح داده می‌شود — دیگر خطای خام certbot دیده نمی‌شود.
- **دو روش واقعی چالش.** HTTP-01 (webroot یا standalone روی پورت ۸۰) و DNS-01
  (مثل `--dns-cloudflare` با فایل اعتبارنامه) — هیچ‌کدام به پورت ۴۴۳ یا پروکسی
  Cloudflare نیاز ندارند.
- **بدون نیاز به ۴۴۳.** TLS پنل می‌تواند روی همان شمارهٔ پورت WireGuard (TCP) سرو
  شود؛ `settings.certbot.port = 0` یعنی «هم‌شماره با پورت WireGuard».
- **گواهی موقت امن.** در حالت شبیه‌سازی یا نبود certbot، یک self-signed واقعی با
  openssl ساخته می‌شود تا پنل هرگز بدون TLS نماند.
- **نگاشت خطاها.** خطاهای certbot (پورت اشغال، DNS اشتباه، rate-limit، اعتبارنامه)
  به پیام فارسی قابل‌اجرا تبدیل می‌شوند؛ `portal cert status|preflight|issue|renew`
  هم در CLI اضافه شد.

### Added — بخش تازه «فروش و زیرساخت» (`#/sales`)
- تب‌های نمای کلی، سفارش‌ها، پلن‌ها، مشتریان، فروش‌بات، گواهی SSL، بک‌اند سرورها و توکن‌ها.
- **توکن‌های تخصصی و اختصاصی** (`/api/tokens`): دسترسی‌های `servers:*`، `peers:*`,
  `sales:*`، `certbot:*`، `metrics:read`، `backup:write`، `sub:read` و `*`؛
  توکن هش‌شده ذخیره می‌شود، فقط یک‌بار نمایش داده می‌شود، قابل چرخش و ابطال است و
  می‌تواند به یک سرور خاص محدود شود. کلیدهای قدیمی v3 دست‌نخورده کار می‌کنند.
- **آینهٔ نسخه‌دار** `/api/v4/status` برای اتوماسیون و پایش بیرونی.

### Added — فروش‌بات تلگرام (۱۰۰ قابلیت)
پرداخت **کارت به کارت** با تأیید رسید، پنل مدیریت **داخل خود ربات**، و تحویل
خودکار کانفیگ. فهرست کامل قابلیت‌ها در `docs/SALES-BOT.md`.

**فروش و سفارش:** ۱) لیست پلن ۲) جزئیات پلن ۳) خرید پلن ۴) تمدید سرویس ۵) افزایش موجودی
۶) سرویس آزمایشی ۷) سفارش با کد تخفیف ۸) نمایش سفارش‌های من ۹) لغو سفارش ۱۰) وضعیت سفارش
۱۱) شمارهٔ سفارش یکتا ۱۲) اسنپ‌شات پلن در سفارش ۱۳) چند دستگاهی ۱۴) واحد پول قابل تنظیم
۱۵) قیمت‌گذاری تومانی ۱۶) آمار درآمد امروز/ماه/کل ۱۷) میانگین سفارش ۱۸) پرفروش‌ترین پلن‌ها
۱۹) شمارش مشتریان فعال ۲۰) سفارش‌های در انتظار در یک نگاه.

**پرداخت کارت به کارت:** ۲۱) نمایش شماره کارت ۲۲) نام صاحب کارت ۲۳) مبلغ دقیق سفارش
۲۴) متن راهنمای پرداخت ۲۵) دکمهٔ «پرداخت کردم» ۲۶) دریافت رسید عکس ۲۷) دریافت رسید فایل
۲۸) ثبت رسید روی سفارش ۲۹) ارسال رسید برای ادمین‌ها ۳۰) تأیید با یک کلیک ۳۱) رد با دلیل
۳۲) اعلام نتیجه به مشتری ۳۳) جلوگیری از تأیید دوباره ۳۴) یادداشت ادمین روی سفارش ۳۵) مبلغ قابل اصلاح هنگام تأیید.

**تحویل و سرویس:** ۳۶) ساخت خودکار کلاینت WireGuard ۳۷) ارسال فایل `.conf` ۳۸) ارسال QR
۳۹) لینک اشتراک ۴۰) نمایش انقضا ۴۱) نمایش مصرف ۴۲) وضعیت فعال/غیرفعال ۴۳) تمدید بدون ساخت کلاینت تازه
۴۴) اعمال حجم و انقضا روی پلن ۴۵) تحویل روی wg-easy یا سرور محلی.

**پنل مدیریت داخل ربات:** ۴۶) `/admin` ۴۷) آمار فروش ۴۸) فهرست سفارش‌های در انتظار
۴۹) جزئیات سفارش با رسید ۵۰) تأیید/رد از داخل ربات ۵۱) فهرست مشتریان ۵۲) موجودی و خرید هر مشتری
۵۳) بلاک/آنبلاک مشتری ۵۴) ساخت پلن با یک پیام ۵۵) فعال/غیرفعال کردن پلن ۵۶) تغییر شماره کارت
۵۷) تغییر نام صاحب کارت ۵۸) افزودن ادمین ۵۹) روشن/خاموش کردن ربات ۶۰) روشن/خاموش کردن سرویس آزمایشی
۶۱) تنظیم روز و حجم آزمایشی ۶۲) ثبت وبهوک ۶۳) تغییر سکرت وبهوک ۶۴) پیام همگانی ۶۵) مشاهدهٔ آخرین خطا.

**اعلان و امنیت:** ۶۶) وبهوک با سکرت در مسیر ۶۷) بررسی هدر `X-Telegram-Bot-Api-Secret-Token`
۶۸) اعتبارسنجی توکن ربات با `getMe` قبل از ذخیره ۶۹) عدم بازگشت توکن در پاسخ‌های API
۷۰) محدودسازی ادمین‌ها به آیدی عددی ۷۱) رد کردن آپدیت‌های گروهی ۷۲) نادیده گرفتن ربات خاموش
۷۳) پاسخ فوری به تلگرام و پردازش غیرهم‌زمان ۷۴) ثبت خطا در تنظیمات ۷۵) پشتیبانی از `/cancel`.

**تجربهٔ کاربری:** ۷۶) `/start` ۷۷) `/plans` ۷۸) `/orders` ۷۹) `/account` ۸۰) `/trial`
۸۱) `/support` ۸۲) `/admin` ۸۳) `/help` ۸۴) منوی اینلاین کامل ۸۵) دکمه‌های بازگشت
۸۶) متن‌های فارسی و RTL ۸۷) HTML امن و escape شده ۸۸) شناسهٔ سفارش در پیام
۸۹) راهنمای پرداخت گام‌به‌گام ۹۰) پاسخ «متوجه نشدم» با منو.

**زیرساخت:** ۹۱) ران‌تایم بدون وابستگی npm ۹۲) کلاینت Bot API دستی (JSON + multipart)
۹۳) آپلود فایل با multipart ۹۴) ارسال بی‌درنگ به چند ادمین ۹۵) تحمل خطای ارسال
۹۶) ذخیره‌سازی در همان `portal.json` ۹۷) مهاجرت خودکار اسکیما به نسخهٔ ۵
۹۸) API پنل برای پلن/سفارش/کد تخفیف/تنظیمات ۹۹) CLI `portal bot status|pending|token`
۱۰۰) آزمون‌های end-to-end با Bot API و wg-easy جعلی.

### Added — زیرساخت و ابزار
- `portal cert …` و `portal bot …` در CLI.
- هفت تب تازه در UI، ۱۵۸ کلید i18n تازه (فارسی/انگلیسی) و آیکون‌های جدید.
- اسکیمای داده از ۴ به **۵** ارتقا یافت (پلن‌ها، سفارش‌ها، مشتریان، کدهای تخفیف، تنظیمات فروش).

### Compatibility
- هیچ اندپوینت، کلید API، فایل کانفیگ یا مسیر داده‌ای حذف نشد؛ همهٔ کلیدهای v3
  بدون تغییر کار می‌کنند و `portal.json` قدیمی بدون دست‌کاری مهاجرت می‌کند.
- تست‌ها: ۶۲ تست قبلی + ۱۸ تست تازه = **۸۰ تست واحد/API** و ۲ تست UI، همه سبز.

## v3.7.1 — 2026-12-27

### Fixed (why the panel asked for setup again / why "Next" did nothing)
- **An upgrade can no longer reinstall by accident.** `scripts/upgrade.sh` used to
  fall back to a full install when it could not find the panel; that is exactly
  what replaced the config and brought the wizard back. It now stops with
  instructions and only installs when `--fresh` is passed.
- **The wizard never reappears because of a data-directory mix-up.** The
  installer now adopts an existing `portal.json` (the one that has an owner
  account) instead of pointing the service at an empty `/var/lib/portal`, and
  the upgrade script compares `install.json` with the live data dir, then asks
  `/api/health` whether `setupRequired` is still true.
- **`Next` in the first-run wizard cannot silently fail any more.** The form is
  `novalidate`, validation runs in the view with an inline red banner, the button
  shows a busy state, and the API refuses setup when an owner already exists.
- **Stale JavaScript after an upgrade** was the other cause of "the button does
  nothing": `index.html` now loads every asset as `…js?v=<version>` (injected by
  the server) and code/markup is served `no-cache` while media stays cacheable.
- `portal doctor` gained `state` and `install.json` checks that spell out the
  owner account and any data-directory mismatch.

### Added — 58 new capabilities
- **Observability:** `/api/system/runtime` (memory, event-loop lag, load, disk),
  request ring buffer + `/api/system/requests`, `/api/system/slow`,
  error capture + `/api/system/errors` (+ clear), Prometheus now exports 11 more
  metrics, `/api/health` reports owner/schema/dataWritable/templates/channels.
- **Self-healing:** `/api/system/selfcheck` (13 checks) with JSON download,
  `/api/system/repair` (directories, session secret, install.json, expired
  sessions, orphan peers, migrations), snapshots (`/api/backups` create/list/
  download/delete), restore with explicit `{"confirm":"RESTORE"}` + automatic
  safety snapshot, and a disaster-recovery ZIP (`/api/export/dr-kit`).
- **Reports:** top talkers (1h/24h/7d/30d), revenue per billing cycle,
  per-peer billing fields, expiring report, daily digest, usage forecast,
  manual enforcement sweep and an aggregate `/api/reports/overview`.
- **Peers:** templates (CRUD + create-from-template), IP reservations,
  bulk tagging, `wg0.conf` import that preserves public keys/PSKs and never
  pretends to know a private key, imported-peer flag.
- **Security:** password policy (length, character classes, common-password
  blocklist) enforced on setup and password change, persistent lock registry
  that survives restarts, locks API (list/clear/unlock), idle-session timeout,
  trusted proxies (real client IP behind nginx/Cloudflare), CSP and HSTS
  toggles, enforced two-factor (cannot be disabled while the policy is on),
  audit log filters and retention purge.
- **Notifications:** webhook / Telegram / Discord / Slack channels with
  per-event subscriptions, delivery status, test button and HMAC-signed
  webhooks (`x-portal-signature`).
- **UX/API:** a new **Insights** page (overview, traffic, security, backups,
  templates, channels), global search API, saved peer views, dashboard layout,
  changelog viewer, `v1` aliases for the new endpoints, versioned asset URLs.

### Changed
- Schema 4: `templates`, `reservations`, `notifyChannels`, `savedViews`,
  `security.locks` and the new security settings are migrated automatically.
- `install.sh --upgrade` runs the code refresh only; `upgrade.sh --config-dir`
  chooses which config directory is snapshotted.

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
