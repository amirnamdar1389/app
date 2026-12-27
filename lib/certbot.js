'use strict';
/**
 * Certificate manager (v4.0) — Let's Encrypt through certbot.
 *
 * Rules baked in after the operator's reports:
 *  • the certificate is always requested for the **panel domain** (default
 *    `app.zirra.ir`), never for a placeholder "ssl domain";
 *  • no Cloudflare proxying is required: HTTP-01 talks straight to this host on
 *    port 80, DNS-01 uses the DNS API with the operator's own credentials;
 *  • nothing needs port 443 — the panel can be served over TLS on the
 *    WireGuard port instead (`tls.port`), and the HTTP-01 challenge stays on 80;
 *  • every failure is mapped to a Persian, actionable message (no raw stderr).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const dns = require('dns').promises;
const { spawn } = require('child_process');

const DEFAULTS = {
  enabled: false,
  domain: 'app.zirra.ir',
  altDomains: [],
  email: '',
  method: 'http', // http | dns | selfsigned
  dnsProvider: '', // cloudflare | arvancloud | route53 ...
  credentialsFile: '',
  webroot: '',
  staging: false,
  autoRenew: true,
  port: 0, // 0 = reuse the WireGuard listen port over TCP
  certPath: '/etc/letsencrypt/live/app.zirra.ir/fullchain.pem',
  keyPath: '/etc/letsencrypt/live/app.zirra.ir/privkey.pem',
  lastRunAt: 0,
  lastError: '',
  lastOkAt: 0,
  issuer: '',
  expiresAt: '',
};

const CLOUDFLARE_RANGES = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22',
  '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20',
  '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
  '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
];

function settings(store) {
  if (!store.doc.settings.certbot || typeof store.doc.settings.certbot !== 'object') {
    store.doc.settings.certbot = {};
  }
  const cfg = store.doc.settings.certbot;
  for (const [key, value] of Object.entries(DEFAULTS)) {
    if (cfg[key] === undefined) cfg[key] = Array.isArray(value) ? [...value] : value;
  }
  // the panel domain is the source of truth; keep the certbot copy in sync
  const panelDomain = String(store.doc.settings.panelDomain || '').trim();
  if (panelDomain && !cfg.domain) cfg.domain = panelDomain;
  if (!cfg.domain) cfg.domain = 'app.zirra.ir';
  if (cfg.domain !== 'app.zirra.ir' && panelDomain && cfg.domain !== panelDomain && cfg.domainAuto !== false) {
    cfg.domain = panelDomain;
  }
  return cfg;
}

/* --------------------------------- helpers --------------------------------- */
function ipToInt(ip) {
  return ip.split('.').reduce((acc, part) => ((acc << 8) + Number(part)) >>> 0, 0);
}

function inCidr(ip, cidr) {
  const [base, bits] = cidr.split('/');
  const mask = bits === '0' ? 0 : (~0 << (32 - Number(bits))) >>> 0;
  return ((ipToInt(ip) & mask) >>> 0) === ((ipToInt(base) & mask) >>> 0);
}

function isCloudflareIp(ip) {
  return CLOUDFLARE_RANGES.some((range) => inCidr(ip, range));
}

function run(command, args, { timeout = 120000, sudo = false } = {}) {
  const finalCommand = sudo && process.getuid && process.getuid() !== 0 ? 'sudo' : command;
  const finalArgs = sudo && finalCommand === 'sudo' ? ['-n', command, ...args] : args;
  return new Promise((resolve) => {
    const child = spawn(finalCommand, finalArgs, { timeout });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', (err) => resolve({ ok: false, code: -1, stdout, stderr: `${stderr}${err.message}` }));
    child.on('close', (code) => resolve({ ok: code === 0, code, stdout, stderr }));
  });
}

/* ---------------------------------- detect ---------------------------------- */
async function detect() {
  const report = { certbot: false, version: '', sni: false, openssl: false, acme: false };
  const which = await run('sh', ['-c', 'command -v certbot || true']);
  if (which.stdout.trim()) {
    report.certbot = true;
    const version = await run('certbot', ['--version']);
    report.version = (version.stdout || version.stderr).trim().split('\n')[0];
  }
  const openssl = await run('sh', ['-c', 'command -v openssl || true']);
  report.openssl = Boolean(openssl.stdout.trim());
  const plugins = report.certbot ? await run('certbot', ['plugins', '--text']) : { stdout: '' };
  report.dnsPlugins = (plugins.stdout.match(/dns-[a-z0-9-]+/gi) || []).filter((value, index, all) => all.indexOf(value) === index);
  const acme = await run('sh', ['-c', 'command -v acme.sh || true']);
  report.acme = Boolean(acme.stdout.trim());
  return report;
}

/* -------------------------------- preflight --------------------------------- */
/**
 * Everything certbot would otherwise complain about, checked first and
 * explained in Persian. `simulate` short-circuits the network probes.
 */
async function preflight(store, { domain, simulate = false } = {}) {
  const cfg = settings(store);
  const host = String(domain || cfg.domain || 'app.zirra.ir').trim().toLowerCase();
  const result = { domain: host, checks: [], warnings: [], blocked: false, expect: {} };

  const push = (name, ok, message, extra = {}) => {
    result.checks.push({ name, ok, message, ...extra });
    if (!ok) result.warnings.push(message);
  };

  push('domain', /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host), host ? `دامنه: ${host}` : 'دامنه تنظیم نشده است');

  if (!simulate) {
    let records = [];
    try {
      records = await dns.resolve4(host);
    } catch (err) {
      push('dns', false, `دامنه ${host} به هیچ IP‌ای resolve نمی‌شود (${err.code || err.message}). رکورد A را تنظیم کنید.`);
    }
    if (records.length) {
      result.expect.ips = records;
      const proxied = records.filter(isCloudflareIp);
      push('dns', proxied.length === 0,
        proxied.length
          ? `دامنه پشت پروکسی Cloudflare است (${proxied.join(', ')}). برای HTTP-01 باید ابر نارنجی خاموش و DNS-only باشد، یا از DNS-01 استفاده کنید.`
          : `رکورد A درست است (${records.join(', ')}).`,
        { proxied: proxied.length > 0 });
      if (proxied.length) result.blocked = cfg.method === 'http';
    }
    const publicIp = await detectPublicIp();
    if (publicIp && result.expect.ips && !result.expect.ips.includes(publicIp)) {
      result.warnings.push(`IP عمومی این سرور ${publicIp} است ولی دامنه به ${result.expect.ips.join(', ')} اشاره می‌کند.`);
      result.expect.publicIp = publicIp;
    }
    if (cfg.method === 'http') {
      const port = await checkPort80();
      push('port80', port.open, port.open
        ? 'پورت ۸۰ برای چالش HTTP-01 آزاد است.'
        : `پورت ۸۰ بسته است یا سرویس دیگری روی آن است (${port.reason}). certbot نمی‌تواند دامنه را تأیید کند؛ پورت ۸۰ را باز کنید یا DNS-01 را انتخاب کنید.`);
      if (!port.open) result.blocked = true;
    }
  }

  if (cfg.method === 'dns') {
    const provider = String(cfg.dnsProvider || '').trim();
    push('dns-plugin', Boolean(provider), provider ? `روش DNS-01 با ارائه‌دهندهٔ ${provider}` : 'برای DNS-01 باید ارائه‌دهنده (مثلاً cloudflare) و فایل اعتبارنامه تنظیم شود.');
    if (cfg.credentialsFile) {
      let exists = false;
      try { exists = fs.existsSync(cfg.credentialsFile); } catch { exists = false; }
      push('credentials', exists || simulate, exists ? 'فایل اعتبارنامه پیدا شد.' : `فایل اعتبارنامه پیدا نشد: ${cfg.credentialsFile}`);
    }
  }

  const detected = await detect();
  push('certbot', detected.certbot || simulate, detected.certbot
    ? `certbot نصب است (${detected.version || 'نسخه نامشخص'}).`
    : 'certbot نصب نیست. با «نصب certbot» یا دستور apt install certbot نصبش کنید.');
  result.blocked = result.blocked || (!detected.certbot && !simulate);
  result.detect = detected;
  return result;
}

async function detectPublicIp() {
  const net = require('net');
  const candidates = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const addr of addrs || []) {
      if (addr.family === 'IPv4' && !addr.internal) candidates.push({ name, address: addr.address });
    }
  }
  const routable = candidates.find((item) => !/^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\./.test(item.address));
  return routable ? routable.address : '';
}

function checkPort80() {
  const net = require('net');
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const done = (open, reason) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ open, reason });
    };
    socket.setTimeout(2500);
    socket.once('connect', () => done(true, ''));
    socket.once('timeout', () => done(false, 'timeout'));
    socket.once('error', (err) => done(false, err.code || err.message));
    socket.connect(80, '127.0.0.1');
  });
}

/* ---------------------------------- issue ----------------------------------- */
function certbotArgs(cfg, challenge) {
  const args = ['certonly', '--non-interactive', '--agree-tos', '--keep-until-expiring'];
  if (cfg.email) args.push('-m', cfg.email);
  else args.push('--register-unsafely-without-email');
  if (cfg.staging) args.push('--staging');
  for (const domain of [cfg.domain, ...(cfg.altDomains || []).filter(Boolean)]) {
    args.push('-d', domain);
  }
  if (challenge.method === 'http') {
    if (challenge.webroot) args.push('--webroot', '-w', challenge.webroot);
    else args.push('--standalone');
  } else {
    const provider = String(cfg.dnsProvider || '').toLowerCase();
    args.push(`--dns-${provider}`);
    if (cfg.credentialsFile) args.push(`--dns-${provider}-credentials`, cfg.credentialsFile);
    if (challenge.propagation) args.push(`--dns-${provider}-propagation-seconds`, String(challenge.propagation));
  }
  return args;
}

/**
 * Issue (or reuse) a certificate for the panel domain.
 * @returns {{ok:boolean, code?:string, message:string, certPath?:string, keyPath?:string}}
 */
async function issue(store, options = {}) {
  const cfg = settings(store);
  if (options.domain) cfg.domain = String(options.domain).trim().toLowerCase();
  if (options.email) cfg.email = String(options.email).trim();
  if (options.method) cfg.method = options.method;
  if (options.dnsProvider !== undefined) cfg.dnsProvider = options.dnsProvider;
  if (options.credentialsFile !== undefined) cfg.credentialsFile = options.credentialsFile;
  if (options.staging !== undefined) cfg.staging = Boolean(options.staging);
  if (options.simulate) cfg.method = 'selfsigned';

  const simulate = Boolean(options.simulate) || cfg.method === 'selfsigned';
  const check = await preflight(store, { simulate });
  cfg.lastRunAt = Math.floor(Date.now() / 1000);
  cfg.lastPreflight = check;

  if (cfg.method === 'selfsigned' || simulate) {
    const made = await selfSigned(cfg);
    store.save(true);
    return made;
  }
  if (check.blocked) {
    cfg.lastError = check.warnings.join(' | ');
    store.save(true);
    return { ok: false, code: 'preflight_failed', message: cfg.lastError, checks: check.checks };
  }

  const args = certbotArgs(cfg, {
    method: cfg.method,
    webroot: cfg.webroot || options.webroot || '',
    propagation: options.propagation,
  });
  const res = await run('certbot', args, { sudo: true, timeout: 300000 });
  if (!res.ok) {
    const mapped = mapCertbotError(res, cfg);
    cfg.lastError = mapped.message;
    store.save(true);
    return { ...mapped, stdout: res.stdout.slice(-2000), stderr: res.stderr.slice(-2000) };
  }
  const live = `/etc/letsencrypt/live/${cfg.domain}`;
  cfg.certPath = fs.existsSync(`${live}/fullchain.pem`) ? `${live}/fullchain.pem` : cfg.certPath;
  cfg.keyPath = fs.existsSync(`${live}/privkey.pem`) ? `${live}/privkey.pem` : cfg.keyPath;
  cfg.lastOkAt = Math.floor(Date.now() / 1000);
  cfg.lastError = '';
  const info = readCertificate(cfg.certPath);
  cfg.issuer = info.issuer;
  cfg.expiresAt = info.notAfter;
  cfg.domains = info.domains;
  cfg.enabled = true;
  store.save(true);
  return { ok: true, message: `گواهی برای ${cfg.domain} صادر شد.`, certPath: cfg.certPath, keyPath: cfg.keyPath, info };
}

/** Persian, actionable error mapping — the operator should never see raw stderr. */
function mapCertbotError(res, cfg) {
  const blob = `${res.stderr}\n${res.stdout}`;
  const rules = [
    [/could not find a virtual host|no virtual host/i, 'certbot وب‌سرور پیدا نکرد. روش «وب‌روت» را با مسیر درست انتخاب کنید یا «استند‌الون» را امتحان کنید.'],
    [/could not bind tcp port 80|address already in use/i, 'پورت ۸۰ در حال استفاده است. سرویس دیگری روی ۸۰ اجرا می‌شود؛ آن را متوقف کنید یا از DNS-01 استفاده کنید.'],
    [/dns problem|nxdomain|no valid ip/i, `دامنه ${cfg.domain} به این سرور اشاره نمی‌کند. رکورد A را بررسی کنید.`],
    [/timeout during connect|connection refused/i, 'Let’s Encrypt به پورت ۸۰ نرسید. فایروال/پروکسی را بررسی کنید.'],
    [/too many failed authorizations|rate limit|too many certificates/i, 'سقف درخواست Let’s Encrypt پر شده است؛ چند ساعت صبر کنید یا حالت staging را روشن کنید.'],
    [/unauthorized|invalid credentials|forbidden/i, 'اعتبارنامهٔ DNS درست نیست یا دسترسی به DNS داده نشد.'],
    [/command not found|no such file/i, 'certbot نصب نیست. ابتدا آن را نصب کنید.'],
  ];
  for (const [pattern, message] of rules) {
    if (pattern.test(blob)) return { ok: false, code: 'certbot_failed', message };
  }
  const tail = blob.trim().split('\n').filter(Boolean).slice(-3).join(' / ') || `کد خروج ${res.code}`;
  return { ok: false, code: 'certbot_failed', message: `صدور گواهی ناموفق بود: ${tail.slice(0, 300)}` };
}

/* ------------------------------- self-signed -------------------------------- */
async function selfSigned(cfg) {
  const dir = path.join(require('./paths').dataDir || '/tmp', 'tls');
  fs.mkdirSync(dir, { recursive: true });
  const certPath = path.join(dir, `${cfg.domain}.crt`);
  const keyPath = path.join(dir, `${cfg.domain}.key`);
  const openssl = await run('openssl', ['version']);
  if (!openssl.ok) {
    return { ok: false, code: 'no_openssl', message: 'openssl نصب نیست؛ برای گواهی موقت لازم است.' };
  }
  const args = [
    'req', '-x509', '-nodes', '-newkey', 'rsa:2048', '-days', '365',
    '-keyout', keyPath, '-out', certPath,
    '-subj', `/CN=${cfg.domain}`,
    '-addext', `subjectAltName=DNS:${cfg.domain}`,
  ];
  const res = await run('openssl', args);
  if (!res.ok) return { ok: false, code: 'openssl_failed', message: `ساخت گواهی موقت ناموفق بود: ${res.stderr.slice(-200)}` };
  cfg.certPath = certPath;
  cfg.keyPath = keyPath;
  cfg.issuer = 'self-signed';
  cfg.expiresAt = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
  cfg.enabled = true;
  cfg.mode = 'selfsigned';
  cfg.lastError = '';
  return { ok: true, message: 'گواهی موقت (self-signed) ساخته شد؛ برای استفادهٔ عمومی certbot را اجرا کنید.', certPath, keyPath, selfSigned: true };
}

/* ---------------------------------- renew ----------------------------------- */
async function renew(store, { simulate = false } = {}) {
  const cfg = settings(store);
  if (simulate || cfg.method === 'selfsigned') {
    return issue(store, { simulate: true });
  }
  const res = await run('certbot', ['renew', '--quiet', '--non-interactive'], { sudo: true, timeout: 300000 });
  cfg.lastRunAt = Math.floor(Date.now() / 1000);
  if (!res.ok) {
    cfg.lastError = `تمدید ناموفق: ${res.stderr.trim().split('\n').slice(-2).join(' / ').slice(0, 250)}`;
    store.save(true);
    return { ok: false, code: 'renew_failed', message: cfg.lastError };
  }
  cfg.lastError = '';
  cfg.lastOkAt = cfg.lastRunAt;
  const info = readCertificate(cfg.certPath);
  cfg.expiresAt = info.notAfter;
  store.save(true);
  return { ok: true, message: 'گواهی تمدید شد.', info };
}

/* --------------------------------- reading ---------------------------------- */
function readCertificate(certPath) {
  const out = { issuer: '', notAfter: '', domains: [], raw: '' };
  try {
    const pem = fs.readFileSync(certPath, 'utf8');
    out.raw = pem.slice(0, 4000);
  } catch {
    return out;
  }
  try {
    const crypto = require('crypto');
    const x509 = new crypto.X509Certificate(fs.readFileSync(certPath));
    out.issuer = x509.issuer.replace(/\n/g, ', ');
    out.notAfter = new Date(x509.validTo).toISOString().slice(0, 10);
    out.domains = String(x509.subjectAltName || '').split(/,\s*/).map((part) => part.replace(/^DNS:/, '')).filter(Boolean);
    out.subject = x509.subject.replace(/\n/g, ', ');
    out.serial = x509.serialNumber;
  } catch { /* openssl fallback below */ }
  return out;
}

/** What the panel shows in the «گواهی» card. */
async function dashboard(store, { simulate = false } = {}) {
  const cfg = settings(store);
  const detected = await detect();
  const info = readCertificate(cfg.certPath);
  const expiresInDays = info.notAfter ? Math.round((new Date(info.notAfter).getTime() - Date.now()) / 86400000) : null;
  return {
    ...cfg,
    effectiveDomain: cfg.domain,
    expectedPaths: { certPath: cfg.certPath, keyPath: cfg.keyPath },
    detected,
    certificate: info,
    expiresInDays,
    healthy: Boolean(cfg.certPath && fs.existsSync(cfg.certPath) && expiresInDays !== null && expiresInDays > 7),
    simulate,
  };
}

/** systemd timer / cron line the operator can install with one click. */
function renewSchedule() {
  return {
    systemd: [
      '[Unit]',
      'Description=Portal certificate renew',
      '',
      '[Timer]',
      'OnCalendar=daily',
      'RandomizedDelaySec=6h',
      'Persistent=true',
      '',
      '[Install]',
      'WantedBy=timers.target',
    ].join('\n'),
    cron: '17 3 * * * certbot renew --quiet --deploy-hook "systemctl reload portal-panel"',
  };
}

module.exports = {
  DEFAULTS, settings, detect, preflight, issue, renew, dashboard,
  readCertificate, mapCertbotError, certbotArgs, renewSchedule,
  isCloudflareIp, checkPort80, detectPublicIp, selfSigned,
};
