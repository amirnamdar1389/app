'use strict';
/** Diagnostics used by `portal doctor` and the panel's System page. */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { promisify } = require('util');
const paths = require('./paths');
const wg = require('./wg');
const metrics = require('./metrics');
const util = require('./util');
const dns = require('dns').promises;

const run = promisify(execFile);

async function sh(cmd, args = []) {
  try {
    const { stdout } = await run(cmd, args, { timeout: 8000 });
    return { ok: true, out: String(stdout).trim() };
  } catch (err) {
    return { ok: false, out: String(err.stderr || err.message || '').trim() };
  }
}

function readable(file) {
  try {
    fs.accessSync(file, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

function writable(dir) {
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

async function runDoctor(store) {
  const checks = [];
  const add = (id, label, status, detail) => checks.push({ id, label, status, detail });

  const [major] = process.versions.node.split('.').map(Number);
  add('node', 'Node.js runtime', major >= 20 ? 'pass' : 'fail', `v${process.versions.node} (>= 20 required)`);

  const info = await wg.detect(true);
  add('wg-binary', 'WireGuard tools (wg)', info.mode === 'real' ? 'pass' : 'warn',
    info.mode === 'real' ? `wg available${info.version ? ` · ${info.version}` : ''}` : 'wg not found — panel runs in simulation mode');
  const quick = await wg.has('wg-quick');
  add('wg-quick', 'wg-quick helper', quick ? 'pass' : 'warn', quick ? 'found' : 'missing (interface bring-up needs it)');

  const link = await sh('ip', ['link', 'show', 'wg0']);
  add('iface', 'Default interface wg0', link.ok ? 'pass' : 'warn', link.ok ? 'present' : 'not created yet (created on first apply)');

  let forward = '0';
  try {
    forward = fs.readFileSync('/proc/sys/net/ipv4/ip_forward', 'utf8').trim();
  } catch { /* ignore */ }
  add('forwarding', 'IPv4 forwarding', forward === '1' ? 'pass' : 'warn',
    forward === '1' ? 'enabled' : 'disabled — run `sysctl -w net.ipv4.ip_forward=1` (installer does this)');

  add('wg-dir', 'WireGuard config dir', writable(paths.WG_DIR) ? 'pass' : 'warn',
    `${paths.WG_DIR} ${writable(paths.WG_DIR) ? 'is writable' : 'is not writable (run as root)'}`);

  add('data-dir', 'Panel data dir', writable(paths.DATA_DIR) ? 'pass' : 'fail', `${paths.DATA_DIR}`);

  // The "setup wizard came back after an upgrade" symptom is almost always a
  // data-directory mismatch: the service reads one folder, install.json says
  // another. Report both plus whether the owner account is present.
  let ownerState = 'no state file';
  try {
    const doc = JSON.parse(fs.readFileSync(paths.DB_FILE, 'utf8'));
    ownerState = doc && doc.owner ? `owner: ${doc.owner.name}` : 'no owner (wizard will show)';
  } catch { /* missing db */ }
  add('state', 'Installation state', ownerState.startsWith('owner:') ? 'pass' : 'fail',
    `${paths.DB_FILE} · ${ownerState}`);

  try {
    const info = JSON.parse(fs.readFileSync(path.join(process.env.PORTAL_CONFIGDIR || '/etc/portal', 'install.json'), 'utf8'));
    const mismatch = info.dataDir && path.resolve(info.dataDir) !== path.resolve(paths.DATA_DIR);
    add('install-json', 'install.json', mismatch ? 'warn' : 'pass',
      mismatch ? `says ${info.dataDir}, running from ${paths.DATA_DIR} (repair: panel → insights → auto-repair)`
        : `ref ${info.ref || '?'} · v${info.version || '?'}`);
  } catch {
    add('install-json', 'install.json', 'warn', 'not readable — re-run the installer or `sudo portal doctor --fix`');
  }

  const disk = metrics.disk('/');
  const freeGb = disk.free / 1024 ** 3;
  add('disk', 'Free disk space', freeGb > 1 ? 'pass' : 'warn', `${freeGb.toFixed(1)} GiB free on /`);

  const certFile = path.join(paths.TLS_DIR, 'portal.crt');
  if (readable(certFile)) {
    const cert = await sh('openssl', ['x509', '-enddate', '-noout', '-in', certFile]);
    add('tls', 'TLS certificate', 'pass', cert.ok ? cert.out : certFile);
  } else {
    add('tls', 'TLS certificate', store.settings.panelTls ? 'warn' : 'pass',
      store.settings.panelTls ? 'no certificate at /etc/portal/tls/portal.crt' : 'TLS disabled');
  }

  const unit = await sh('systemctl', ['is-enabled', 'portal-panel']);
  add('service', 'portal-panel service', unit.ok ? 'pass' : 'warn', unit.out || 'not installed as a service');

  const wgService = await sh('systemctl', ['is-enabled', 'wg-quick@wg0']);
  add('wg-service', 'wg-quick@wg0 service', wgService.ok ? 'pass' : 'warn', wgService.out || 'not enabled yet');

  const ipt = await sh('sh', ['-c', 'command -v iptables || command -v nft']);
  add('firewall', 'iptables / nftables', ipt.ok && ipt.out ? 'pass' : 'warn', ipt.out || 'no firewall tool found');

  // Endpoint host: must stay DNS-only. Cloudflare (or any HTTP CDN) proxies
  // TCP 443 only — a proxied hostname can never carry WireGuard UDP traffic.
  const wgSettings = store.settings.wgDefaults || {};
  const endpointHost = wgSettings.endpointHost || store.settings.publicHost || store.settings.domain;
  let addresses = [];
  try {
    addresses = (await dns.lookup(endpointHost, { all: true })).map((entry) => entry.address);
  } catch { /* unresolved is reported below */ }
  if (!addresses.length) {
    add('endpoint', 'WireGuard endpoint', 'warn',
      `${endpointHost} does not resolve — clients cannot reach the tunnel by name (use the server IP)`);
  } else if (addresses.some((ip) => util.isCloudflareIp(ip))) {
    add('endpoint', 'WireGuard endpoint', 'fail',
      `${endpointHost} → ${addresses[0]} is a Cloudflare proxy — set a DNS-only endpoint host (settings → WireGuard)`);
  } else if (!wgSettings.endpointHost && !util.ipToInt(endpointHost)) {
    add('endpoint', 'WireGuard endpoint', 'warn',
      `${endpointHost} → ${addresses[0]} — if this name is proxied by a CDN, set a DNS-only endpoint host`);
  } else {
    add('endpoint', 'WireGuard endpoint', 'pass', `${endpointHost} → ${addresses[0]}`);
  }

  add('host', 'Host', 'pass', `${os.hostname()} · ${os.type()} ${os.release()} · ${os.arch()}`);

  const summary = {
    pass: checks.filter((c) => c.status === 'pass').length,
    warn: checks.filter((c) => c.status === 'warn').length,
    fail: checks.filter((c) => c.status === 'fail').length,
  };
  return { checks, summary, ok: summary.fail === 0, mode: info.mode, at: new Date().toISOString() };
}

function plainText(report) {
  const icon = { pass: '✔', warn: '!', fail: '✖' };
  const lines = [`Portal doctor — ${report.at}`, `mode: ${report.mode}`, ''];
  for (const check of report.checks) {
    lines.push(` ${icon[check.status] || '·'} ${check.label.padEnd(28)} ${check.detail}`);
  }
  lines.push('', `summary: ${report.summary.pass} ok · ${report.summary.warn} warnings · ${report.summary.fail} failures`);
  return lines.join('\n');
}

module.exports = { run: runDoctor, plainText };
