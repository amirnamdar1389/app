#!/usr/bin/env node
'use strict';
/**
 * `portal` — command line interface for a Portal installation.
 *
 *   portal status | start | stop | restart | logs | doctor | info
 *   portal cert status|preflight|issue|renew   (Let's Encrypt for the panel domain)
 *   portal bot status|pending|token            (sales bot)
 *   portal peers | passwd | backup | seed | migrate | update | uninstall
 */
const fs = require('fs');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const HOME = path.resolve(__dirname, '..');
const paths = require(path.join(HOME, 'lib', 'paths'));

const C = process.stdout.isTTY
  ? { r: '\u001b[0m', b: '\u001b[1m', d: '\u001b[2m', g: '\u001b[32m', y: '\u001b[33m', red: '\u001b[31m', c: '\u001b[36m', m: '\u001b[35m' }
  : { r: '', b: '', d: '', g: '', y: '', red: '', c: '', m: '' };

const say = (msg) => console.log(msg);
const ok = (msg) => console.log(`${C.g}✔${C.r} ${msg}`);
const warn = (msg) => console.error(`${C.y}!${C.r} ${msg}`);
const fail = (msg, code = 1) => {
  console.error(`${C.red}✖${C.r} ${msg}`);
  process.exit(code);
};
const head = (msg) => console.log(`\n${C.b}${C.m}▎${C.r}${C.b} ${msg}${C.r}`);

function arg(name, fallback = '') {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  return value && !value.startsWith('--') ? value : 'true';
}
function has(name) {
  return process.argv.includes(`--${name}`);
}
function positional(offset = 0) {
  // argv[2] is the command itself — positional arguments start after it
  const rest = process.argv.slice(2).filter((a) => !a.startsWith('-'));
  return rest[offset + 1] || '';
}

function installInfo() {
  try {
    return JSON.parse(fs.readFileSync(path.join(paths.mainConfigFile.replace(/config\.json$/, 'install.json')), 'utf8'));
  } catch {
    return {};
  }
}

function systemdAvailable() {
  // PID 1 must actually be systemd; containers often ship the binary but not the manager
  try {
    return fs.readFileSync('/proc/1/comm', 'utf8').trim() === 'systemd';
  } catch {
    return false;
  }
}

function serviceState(unit = 'portal-panel') {
  if (!systemdAvailable()) return { active: 'n/a (no systemd)', enabled: 'n/a' };
  const sysctl = (verb) => {
    try {
      return execFileSync('systemctl', [verb, unit], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch (err) {
      return ((err && err.stdout) || '').trim();
    }
  };
  const active = sysctl('is-active') || 'inactive';
  const enabled = sysctl('is-enabled') || 'disabled';
  return { active, enabled };
}

function panelPort() {
  try {
    const config = JSON.parse(fs.readFileSync(paths.mainConfigFile, 'utf8'));
    if (config.port) return Number(config.port);
  } catch { /* ignore */ }
  return Number(process.env.PORTAL_PORT || 443);
}

async function health(port) {
  for (const scheme of ['https', 'http']) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const res = await fetch(`${scheme}://127.0.0.1:${port}/api/health`, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) return await res.json();
    } catch { /* try next scheme */ }
  }
  return null;
}

function loadStore() {
  // read-only-ish access for CLI reporting; the panel owns the live copy
  const { Store } = require(path.join(HOME, 'lib', 'store'));
  return new Store(paths.DB_FILE);
}

const commands = {

  /* ------------------------------ certificates ----------------------------- */
  async cert() {
    const certbot = require(path.join(HOME, 'lib', 'certbot'));
    const store = safeStore();
    if (!store) fail('the panel database was not found — is Portal installed?');
    const action = (process.argv[3] || 'status').toLowerCase();
    const cfg = certbot.settings(store);
    if (arg('domain')) cfg.domain = String(arg('domain'));
    if (arg('email')) cfg.email = String(arg('email'));
    if (arg('method')) cfg.method = String(arg('method'));
    if (has('staging')) cfg.staging = true;
    head(`Certificate · ${cfg.domain}`);
    if (action === 'status') {
      const report = await certbot.dashboard(store, { simulate: has('simulate') });
      say(`  domain       ${report.effectiveDomain}`);
      say(`  method       ${report.method}`);
      say(`  certbot      ${report.detected.certbot ? report.detected.version || 'installed' : 'not installed'}`);
      say(`  certificate  ${report.certificate.notAfter || '—'}${report.expiresInDays !== null ? ` (${report.expiresInDays} days)` : ''}`);
      say(`  cert path    ${report.certPath}`);
      if (report.expiresInDays !== null && report.expiresInDays < 15) warn('the certificate expires soon — run: portal cert renew');
      return;
    }
    if (action === 'preflight') {
      const check = await certbot.preflight(store, { simulate: has('simulate') });
      for (const row of check.checks) say(`  ${row.ok ? `${C.g}✔${C.r}` : `${C.y}!${C.r}`} ${row.name.padEnd(12)} ${row.message}`);
      if (check.blocked) warn('preflight found a blocker — fix it before issuing');
      return;
    }
    if (action === 'issue' || action === 'renew') {
      const result = action === 'issue'
        ? await certbot.issue(store, { simulate: has('simulate') })
        : await certbot.renew(store, { simulate: has('simulate') });
      if (!result.ok) fail(result.message);
      ok(result.message);
      if (result.certPath) say(`  cert         ${result.certPath}`);
      if (result.keyPath) say(`  key          ${result.keyPath}`);
      say(`  ${C.d}restart the service to serve the new certificate:${C.r} sudo systemctl restart portal-panel`);
      return;
    }
    fail(`unknown cert action: ${action} (status | preflight | issue | renew)`);
  },

  /* -------------------------------- sales bot ------------------------------ */
  async bot() {
    const sales = require(path.join(HOME, 'lib', 'sales'));
    const store = safeStore();
    if (!store) fail('the panel database was not found — is Portal installed?');
    const action = (process.argv[3] || 'status').toLowerCase();
    const cfg = sales.settings(store);
    head('Sales bot');
    if (action === 'status') {
      const stats = sales.stats(store);
      say(`  enabled      ${cfg.enabled ? `${C.g}yes${C.r}` : 'no'}`);
      say(`  token        ${cfg.botToken ? 'configured' : `${C.y}missing${C.r} (set it in the panel → فروش و زیرساخت → فروش‌بات)`}`);
      say(`  card         ${cfg.cardNumber || '—'} ${cfg.cardHolder ? `(${cfg.cardHolder})` : ''}`);
      say(`  admins       ${cfg.admins.length ? cfg.admins.join(', ') : '—'}`);
      say(`  webhook      ${cfg.webhookUrl || 'not registered'}`);
      say(`  plans        ${sales.listPlans(store, { includeInactive: true }).length}`);
      say(`  orders       ${stats.orders} (${stats.pending} pending)`);
      say(`  revenue      ${stats.revenueTotal.toLocaleString('en-US')} ${stats.currency}`);
      return;
    }
    if (action === 'pending') {
      const rows = sales.pendingOrders(store);
      if (!rows.length) return ok('no order is waiting for approval');
      for (const order of rows) {
        say(`  ${order.id}  ${String(order.amount).padStart(9)} ${order.currency}  ${(order.planSnapshot || {}).name || order.kind}  user ${order.userId}`);
      }
      say(`  ${C.d}approve from the panel or the bot: /admin → سفارش‌های در انتظار${C.r}`);
      return;
    }
    if (action === 'token') {
      const token = arg('token');
      if (!token) fail('pass the BotFather token: portal bot token --token 123456:ABC');
      cfg.botToken = token;
      if (!cfg.botSecret) cfg.botSecret = require('crypto').randomBytes(16).toString('hex');
      store.save(true);
      ok('bot token stored — register the webhook from the panel (فروش‌بات → ثبت وبهوک)');
      return;
    }
    fail(`unknown bot action: ${action} (status | pending | token)`);
  },
  async status() {
    const info = installInfo();
    const service = serviceState();
    const port = panelPort();
    const live = await health(port);
    const store = safeStore();
    head('Portal status');
    say(`  version      ${C.b}v${paths.version}${C.r}${info.ref ? ` (${info.ref})` : ''}`);
    say(`  domain       ${(store && store.settings.domain) || info.domain || '—'}`);
    say(`  panel port   ${port}`);
    say(`  service      ${service.active === 'active' ? `${C.g}active${C.r}` : `${C.red}${service.active}${C.r}`} · ${service.enabled}`);
    say(`  health       ${live ? `${C.g}${live.status}${C.r} · mode ${live.mode}` : `${C.red}unreachable${C.r}`}`);
    if (store) {
      const peers = store.doc.peers.length;
      const servers = store.doc.servers.length;
      const online = store.doc.peers.filter((p) => p.online && !p.suspended && p.enabled).length;
      say(`  interfaces   ${servers}`);
      say(`  peers        ${peers} (${online} online)`);
      say(`  owner        ${store.owner ? store.owner.name : 'not configured yet (open the panel)'}`);
    }
    say(`  data dir     ${paths.DATA_DIR}`);
    say('');
  },

  start() {
    service('start');
    ok('portal-panel started');
  },
  stop() {
    service('stop');
    ok('portal-panel stopped');
  },
  restart() {
    service('restart');
    ok('portal-panel restarted');
  },

  logs() {
    const lines = Number(positional(0) || 100) || 100;
    const follow = has('follow') || process.argv.includes('-f');
    if (systemdAvailable() && which('journalctl') && journalReadable()) {
      const args = ['-u', 'portal-panel', '-n', String(lines), '--no-pager'];
      if (follow) args.push('-f');
      exec('journalctl', args, { stdio: 'inherit' });
      return;
    }
    const file = path.join(paths.LOG_DIR, 'portal.log');
    if (!fs.existsSync(file)) fail(`no log file at ${file}`);
    const tail = fs.readFileSync(file, 'utf8').split('\n').slice(-lines).join('\n');
    say(tail);
    if (follow) exec('tail', ['-n', '0', '-f', file], { stdio: 'inherit' });
  },

  async doctor() {
    const store = safeStore();
    if (!store) fail('no panel database found — is Portal installed?');
    const report = await require(path.join(HOME, 'lib', 'doctor')).run(store);
    head('Portal doctor');
    for (const check of report.checks) {
      const mark = check.status === 'pass' ? `${C.g}✔${C.r}` : check.status === 'warn' ? `${C.y}!${C.r}` : `${C.red}✖${C.r}`;
      say(` ${mark} ${check.label.padEnd(30)} ${C.d}${check.detail}${C.r}`);
    }
    say('');
    say(` ${C.b}summary${C.r}: ${report.summary.pass} ok · ${report.summary.warn} warnings · ${report.summary.fail} failures`);
    if (report.summary.fail > 0) process.exitCode = 1;
  },

  async info() {
    const info = installInfo();
    const store = safeStore();
    head('Portal info');
    for (const [key, value] of Object.entries(paths)) {
      if (typeof value === 'object' || typeof value === 'function') continue;
      say(`  ${key.padEnd(16)} ${value}`);
    }
    if (info.domain) say(`  ${'domain'.padEnd(16)} ${info.domain}`);
    if (store) {
      for (const server of store.doc.servers) {
        say(`  ${'interface'.padEnd(16)} ${server.iface} · udp ${server.listenPort} · ${server.subnetV4} · ${store.peersOf(server.id).length} peers`);
      }
      say(`  ${'subscription'.padEnd(16)} https://${store.settings.publicHost}/${store.settings.subscription.path}/<token>`);
    }
  },

  peers() {
    const store = safeStore();
    if (!store) fail('no panel database found');
    head(`Peers (${store.doc.peers.length})`);
    const pad = (v, n) => String(v).padEnd(n).slice(0, n);
    say(`  ${pad('name', 22)} ${pad('ip', 16)} ${pad('status', 11)} ${pad('used', 12)} ${pad('expires', 12)}`);
    for (const peer of store.doc.peers) {
      const status = peer.suspended ? 'suspended' : peer.enabled ? (peer.online ? 'online' : 'active') : 'disabled';
      const used = `${(peer.usedBytes / 1024 ** 3).toFixed(2)}G`;
      const expires = peer.expiresAt ? new Date(peer.expiresAt * 1000).toISOString().slice(0, 10) : 'never';
      say(`  ${pad(peer.name, 22)} ${pad(peer.ip, 16)} ${pad(status, 11)} ${pad(used, 12)} ${pad(expires, 12)}`);
    }
    say('');
  },

  passwd() {
    const store = safeStore();
    if (!store) fail('no panel database found');
    const auth = require(path.join(HOME, 'lib', 'auth'));
    let password = arg('password', '');
    if (!password) {
      const readline = require('readline');
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      password = rl.question('new owner password: ', (answer) => {
        rl.close();
        applyPassword(store, auth, answer);
      });
      if (!password) return;
      return;
    }
    applyPassword(store, auth, password);
  },

  backup() {
    const store = safeStore();
    if (!store) fail('no panel database found');
    let dir = paths.BACKUP_DIR;
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.accessSync(dir, fs.constants.W_OK);
    } catch {
      dir = path.join(paths.DATA_DIR, 'backups');
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    const file = path.join(dir, `portal-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(file, JSON.stringify({ kind: 'portal-backup', version: paths.version, exportedAt: new Date().toISOString(), doc: store.doc }, null, 2), { mode: 0o600 });
    ok(`backup written to ${file}`);
  },

  seed() {
    const { Store } = require(path.join(HOME, 'lib', 'store'));
    const store = new Store(paths.DB_FILE);
    const domain = arg('domain', store.settings.domain);
    const port = Number(arg('port', store.settings.panelPort)) || 443;
    const wgPort = Number(arg('wg-port', store.settings.wgDefaults.listenPort)) || 51820;
    const tls = arg('tls', '1') !== '0';
    store.settings.domain = domain;
    store.settings.publicHost = domain;
    store.settings.panelPort = port;
    store.settings.panelTls = tls;
    store.settings.wgDefaults.listenPort = wgPort;
    store.settings.subscription.baseUrl = `${tls ? 'https' : 'http'}://${domain}`;
    store.save(true);
    ok(`seeded domain=${domain} port=${port} wg=${wgPort}/udp tls=${tls}`);
  },

  migrate() {
    const { Store } = require(path.join(HOME, 'lib', 'store'));
    const store = new Store(paths.DB_FILE);
    store.migrate();
    store.save(true);
    ok(`schema ${store.doc.schema} · ${store.doc.servers.length} interface(s) · ${store.doc.peers.length} peer(s)`);
  },

  update() {
    const args = process.argv.slice(3);
    exec('bash', [path.join(HOME, 'scripts', 'update.sh'), ...args], { stdio: 'inherit' });
  },

  uninstall() {
    const args = process.argv.slice(3);
    exec('bash', [path.join(HOME, 'scripts', 'uninstall.sh'), ...args], { stdio: 'inherit' });
  },

  tls() {
    const crypto = require('crypto');
    const certFile = positional(0) || arg('cert', '');
    const keyFile = positional(1) || arg('key', '');
    if (!certFile || !keyFile) {
      fail('usage: portal tls <fullchain.pem> <privkey.pem>   (e.g. a Cloudflare Origin Certificate)');
    }
    const read = (file) => {
      try {
        return fs.readFileSync(file, 'utf8');
      } catch {
        return fail(`cannot read ${file}`);
      }
    };
    const certPem = read(certFile);
    const keyPem = read(keyFile);
    let x509;
    let key;
    try {
      x509 = new crypto.X509Certificate(certPem);
      key = crypto.createPrivateKey(keyPem);
    } catch (err) {
      fail(`invalid certificate or key: ${err.message}`);
    }
    if (!x509.checkPrivateKey(key)) fail('the certificate does not match the private key');
    const dir = paths.TLS_DIR;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, 'portal.crt'), certPem, { mode: 0o644 });
    fs.writeFileSync(path.join(dir, 'portal.key'), keyPem, { mode: 0o600 });
    ok(`certificate installed → ${path.join(dir, 'portal.crt')}`);
    say(`  subject   ${String(x509.subject).replace(/\n/g, ', ')}`);
    say(`  issuer    ${String(x509.issuer).replace(/\n/g, ', ')}`);
    say(`  valid to  ${x509.validTo}`);
    if (systemdAvailable()) {
      const res = spawnSync('systemctl', ['restart', 'portal-panel'], { stdio: 'ignore' });
      if (res.status === 0) ok('portal-panel restarted with the new certificate');
      else warn('certificate installed — restart the panel yourself: systemctl restart portal-panel');
    } else {
      warn('systemd not available — restart the panel yourself to load the certificate');
    }
  },

  version() {
    say(paths.version);
  },

  help() {
    say(`
${C.b}Portal${C.r} — WireGuard control plane (v${paths.version})

${C.b}Usage${C.r}: portal <command> [options]

  ${C.c}status${C.r}                 service, health, peers, counters
  ${C.c}start|stop|restart${C.r}     control the systemd service
  ${C.c}logs [n] [-f]${C.r}          journal output (default 100 lines)
  ${C.c}doctor${C.r}                 full health/diagnostics report
  ${C.c}info${C.r}                   paths, interfaces, subscription base
  ${C.c}peers${C.r}                  list peers with usage and expiry
  ${C.c}passwd${C.r}                 reset the owner password
  ${C.c}backup${C.r}                 write a JSON backup of the panel database
  ${C.c}tls <cert> <key>${C.r}       install a TLS certificate (e.g. Cloudflare Origin)
  ${C.c}update [--check]${C.r}       update to the newest release (with rollback)
  ${C.c}uninstall [--purge]${C.r}    remove the panel
  ${C.c}version${C.r}                print the installed version

${C.d}Also: seed · migrate (used by the installer/updater)${C.r}
`);
  },
};

function exec(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, { stdio: 'inherit', ...options });
  if (result.error) fail(`${cmd} failed: ${result.error.message}`);
  if (result.status && result.status !== 0) process.exit(result.status);
}

function which(bin) {
  const result = spawnSync('sh', ['-c', `command -v ${bin}`], { stdio: ['ignore', 'pipe', 'ignore'] });
  return result.status === 0;
}

function service(verb) {
  requireSystemd();
  const result = spawnSync('systemctl', [verb, 'portal-panel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.error) fail(`systemctl ${verb} failed: ${result.error.message}`);
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim().split('\n').pop();
    fail(`could not ${verb} portal-panel${detail ? ` — ${detail}` : ''}`);
  }
}

function journalReadable() {
  const probe = spawnSync('journalctl', ['-u', 'portal-panel', '-n', '1', '--no-pager', '-q'], { stdio: 'ignore' });
  return probe.status === 0;
}

function requireSystemd() {
  if (!systemdAvailable()) {
    fail('systemd is not running on this host — start the panel with `node server.js` or run the installer');
  }
}

function safeStore() {
  try {
    return loadStore();
  } catch {
    return null;
  }
}

function applyPassword(store, auth, password) {
  if (!store.owner) fail('the panel has no owner yet — open the panel and finish the setup wizard');
  if (String(password || '').length < 8) fail('password must be at least 8 characters');
  store.owner.password = auth.hashPassword(password);
  store.doc.sessions = [];
  store.save(true);
  ok('owner password updated and all sessions revoked');
}

async function main() {
  const command = (process.argv[2] || 'help').toLowerCase();
  const handler = commands[command];
  if (!handler) {
    warn(`unknown command: ${command}`);
    commands.help();
    process.exit(1);
  }
  await handler();
}

main().catch((err) => fail(err && err.stack ? err.stack : String(err)));
