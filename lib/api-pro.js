'use strict';
/**
 * Portal v3.7 — "Pro" feature pack.
 *
 *   observability   runtime · request log · error log · slow queries
 *   self-healing    selfcheck · repair · snapshots/backups · disaster-recovery kit
 *   reports         top talkers · revenue · expiring · daily digest · forecasts
 *   peers          templates · reservations · bulk tagging · wg0.conf import · billing
 *   security        password policy · idle sessions · account locks · audit purge
 *   notifications   multi-channel (webhook/telegram/discord/slack) + test
 *   ux              global search · saved views · dashboard layout · changelog
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const paths = require('./paths');
const ops = require('./ops');
const svc = require('./peers');
const notify = require('./notify');
const zip = require('./zip');
const metrics = require('./metrics');
const auth = require('./auth');
const { ok, fail, send } = require('./http');
const { nowSec, bytesHuman, toInt, toBool, id } = require('./util');

const CHANGELOG_FILE = path.join(paths.HOME, 'CHANGELOG.md');
const CONFIG_DIR = process.env.PORTAL_CONFIGDIR || '/etc/portal';

function installInfoFile() {
  return path.join(CONFIG_DIR, 'install.json');
}

function readInstallInfo() {
  try {
    return JSON.parse(fs.readFileSync(installInfoFile(), 'utf8'));
  } catch {
    return null;
  }
}

function readMainConfig() {
  const file = process.env.PORTAL_CONFIG || path.join(CONFIG_DIR, 'config.json');
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** 1073741824 → "1073741824B" so the peer builder stores an exact byte count. */
function bytesOrUndefined(bytes) {
  const value = Number(bytes) || 0;
  return value > 0 ? `${Math.round(value)}B` : undefined;
}

function safeName(name) {
  return String(name || '').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
}

function ensureArray(store, key) {
  if (!Array.isArray(store.doc[key])) store.doc[key] = [];
  return store.doc[key];
}

/* --------------------------------- backups ---------------------------------- */
function backupDir() {
  try {
    fs.mkdirSync(paths.BACKUP_DIR, { recursive: true, mode: 0o700 });
  } catch { /* read-only */ }
  return paths.BACKUP_DIR;
}

function listBackups() {
  const dir = backupDir();
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .filter((name) => /^portal-.*\.(json|tar\.gz)$/.test(name))
    .map((name) => {
      let stat = { size: 0, mtimeMs: Date.now() };
      try { stat = fs.statSync(path.join(dir, name)); } catch { /* ignore */ }
      return {
        name,
        size: stat.size,
        createdAt: Math.round(stat.mtimeMs / 1000),
        kind: name.endsWith('.json') ? 'state' : 'archive',
        protected: name.includes('.enc'),
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

function writeSnapshot(store, note = '') {
  const dir = backupDir();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const name = `portal-auto-${stamp}.json`;
  const payload = {
    kind: 'portal-backup',
    note: String(note || 'manual snapshot').slice(0, 200),
    version: paths.version,
    exportedAt: new Date().toISOString(),
    doc: store.doc,
  };
  fs.writeFileSync(path.join(dir, name), JSON.stringify(payload, null, 2), { mode: 0o600 });
  const keep = Math.max(1, Number(store.settings.maintenance.backupKeep) || 7);
  const snaps = listBackups().filter((b) => b.name.startsWith('portal-auto-'));
  for (const old of snaps.slice(keep)) {
    try { fs.unlinkSync(path.join(dir, old.name)); } catch { /* ignore */ }
  }
  store.event({ type: 'backup.created', name, note: payload.note });
  return { name, size: fs.statSync(path.join(dir, name)).size, createdAt: nowSec() };
}

function restoreSnapshot(store, name) {
  const file = path.join(backupDir(), safeName(name));
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const doc = raw.doc || raw;
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.peers)) {
    throw Object.assign(new Error('this file does not look like a Portal backup'), { statusCode: 422 });
  }
  const liveSessions = (store.doc.sessions || []).filter((s) => s.exp > nowSec());
  for (const key of Object.keys(store.doc)) delete store.doc[key];
  Object.assign(store.doc, doc);
  store.doc.sessions = liveSessions;
  store.migrate();
  store.save(true);
  return { peers: store.doc.peers.length, version: raw.version || null };
}

/* -------------------------------- self check -------------------------------- */
function check(id_, label, status, detail, fix) {
  return { id: id_, label, status, detail: detail || '', fix: fix || '' };
}

function selfCheck(store) {
  const checks = [];
  const info = readInstallInfo();
  const config = readMainConfig();

  // data directory
  let dataWritable = false;
  try {
    fs.accessSync(paths.DATA_DIR, fs.constants.W_OK);
    dataWritable = true;
  } catch { /* no */ }
  checks.push(check('data_dir', 'Panel data directory', dataWritable ? 'pass' : 'fail',
    `${paths.DATA_DIR}${dataWritable ? '' : ' (not writable)'}`, dataWritable ? '' : 'chmod 0700 ' + paths.DATA_DIR));

  // database
  let dbSize = 0;
  try { dbSize = fs.statSync(paths.DB_FILE).size; } catch { /* missing */ }
  checks.push(check('database', 'State database', dbSize > 0 ? 'pass' : 'fail',
    dbSize ? `${paths.DB_FILE} · ${bytesHuman(dbSize)}` : `${paths.DB_FILE} is missing`, dbSize ? '' : 'restore a backup'));

  // owner / setup
  checks.push(check('owner', 'Owner account', store.owner ? 'pass' : 'warn',
    store.owner ? `${store.owner.name} <${store.owner.email || 'no e-mail'}>` : 'panel is not initialised yet (setup wizard will appear)',
    store.owner ? '' : 'complete the first-run wizard or restore a backup'));

  // install.json vs live data dir — the classic "wizard came back" cause
  if (info) {
    const mismatch = info.dataDir && path.resolve(info.dataDir) !== path.resolve(paths.DATA_DIR);
    checks.push(check('install_json', 'install.json', mismatch ? 'warn' : 'pass',
      mismatch
        ? `install.json points at ${info.dataDir} but this process uses ${paths.DATA_DIR}`
        : `ref ${info.ref || '?'} · v${info.version || '?'} · data ${info.dataDir || paths.DATA_DIR}`,
      mismatch ? 'run the repair action to re-sync install.json' : ''));
  } else {
    checks.push(check('install_json', 'install.json', 'warn', `not readable at ${installInfoFile()}`, 'run the repair action'));
  }

  // config.json
  checks.push(check('config_json', 'config.json', config ? 'pass' : 'warn',
    config ? (config.domain || 'no domain') + ` · port ${config.port || config.panelPort || 443}` : 'falling back to defaults',
    config ? '' : 'run the installer or the repair action'));

  // session secret
  let secretOk = false;
  try { secretOk = fs.statSync(path.join(paths.DATA_DIR, 'secret.key')).size >= 16; } catch { /* missing */ }
  checks.push(check('session_secret', 'Session secret', secretOk ? 'pass' : 'warn',
    secretOk ? 'present' : 'generated in memory — sessions reset on restart', secretOk ? '' : 'repair'));

  // disk
  const disk = metrics.disk(paths.DATA_DIR);
  const freePct = disk.total ? Math.round((disk.free / disk.total) * 100) : 100;
  checks.push(check('disk', 'Free disk space', freePct < 5 ? 'fail' : freePct < 15 ? 'warn' : 'pass',
    `${bytesHuman(disk.free)} free (${freePct}%)`));

  // backups age
  const snaps = listBackups();
  const newest = snaps[0];
  const ageH = newest ? Math.round((nowSec() - newest.createdAt) / 3600) : null;
  checks.push(check('backups', 'Recent backup', newest ? (ageH > 72 ? 'warn' : 'pass') : 'warn',
    newest ? `${newest.name} · ${ageH}h old` : 'no backups yet', 'create a snapshot'));

  // servers / peers integrity
  const orphanPeers = store.doc.peers.filter((p) => !store.server(p.serverId));
  checks.push(check('peers', 'Peer records', orphanPeers.length ? 'warn' : 'pass',
    `${store.doc.peers.length} peer(s)${orphanPeers.length ? `, ${orphanPeers.length} orphaned` : ''}`,
    orphanPeers.length ? 'repair' : ''));

  // combined state verdict — this is the check that tells an operator whether
  // the panel will show the setup wizard again
  checks.push(check('state', 'Installation state', store.owner && dbSize > 0 ? 'pass' : 'fail',
    store.owner ? `${paths.DB_FILE} · owner ${store.owner.name}` : `${paths.DB_FILE} · no owner account`,
    store.owner ? '' : 'restore a backup (insights → backups)'));

  // schema
  checks.push(check('schema', 'Schema version', 'pass', `doc schema ${store.doc.schema || 0}`));

  // runtime
  checks.push(check('runtime', 'Node.js runtime', process.versions.node.split('.')[0] >= 20 ? 'pass' : 'fail', `v${process.versions.node}`));

  const summary = { pass: 0, warn: 0, fail: 0 };
  for (const item of checks) summary[item.status] += 1;
  return { checks, summary, dataDir: paths.DATA_DIR, version: paths.version, at: nowSec() };
}

function repair(store) {
  const actions = [];
  const info = readInstallInfo();
  try {
    for (const dir of [paths.DATA_DIR, paths.BACKUP_DIR, paths.LOG_DIR, CONFIG_DIR]) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o750 });
    }
    actions.push('directories ensured');
  } catch (err) {
    actions.push(`directories: ${err.message}`);
  }
  // session secret
  try {
    const file = path.join(paths.DATA_DIR, 'secret.key');
    if (!fs.existsSync(file) || fs.statSync(file).size < 16) {
      fs.writeFileSync(file, require('crypto').randomBytes(48), { mode: 0o600 });
      actions.push('session secret recreated');
    }
  } catch (err) {
    actions.push(`secret: ${err.message}`);
  }
  // install.json re-sync
  try {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
    const doc = Object.assign({}, info || {}, {
      version: paths.version,
      ref: (info && info.ref) || '',
      dataDir: paths.DATA_DIR,
      panelPort: store.settings.panelPort,
      domain: store.settings.domain,
      publicHost: store.settings.publicHost,
      repairedAt: new Date().toISOString(),
    });
    fs.writeFileSync(installInfoFile(), JSON.stringify(doc, null, 2));
    actions.push('install.json re-synced');
  } catch (err) {
    actions.push(`install.json: ${err.message}`);
  }
  // state hygiene
  const before = store.doc.sessions.length;
  store.doc.sessions = store.doc.sessions.filter((s) => s.exp > nowSec());
  if (before !== store.doc.sessions.length) actions.push(`${before - store.doc.sessions.length} expired session(s) removed`);
  // orphan peers
  const orphans = store.doc.peers.filter((p) => !store.server(p.serverId));
  if (orphans.length) {
    const fallback = store.doc.servers[0];
    for (const peer of orphans) {
      if (fallback) {
        peer.serverId = fallback.id;
        actions.push(`peer ${peer.name} re-attached to ${fallback.iface}`);
      }
    }
  }
  // migrations
  store.migrate();
  store.save(true);
  store.audit({ action: 'system.repair', actor: 'owner', detail: actions.join(' · ') });
  return { actions, checks: selfCheck(store).summary };
}

/* --------------------------------- reports ---------------------------------- */
function trafficWindow(store, key, windowSec) {
  const series = store.doc.traffic[key];
  if (!Array.isArray(series) || series.length < 2) return 0;
  const cutoff = nowSec() - windowSec;
  const points = series.filter((p) => p[0] >= cutoff);
  if (points.length < 2) return 0;
  const first = points[0];
  const last = points[points.length - 1];
  const rx = Math.max(0, last[1] - first[1]);
  const tx = Math.max(0, last[2] - first[2]);
  return rx + tx;
}

function topTalkers(store, windowSec = 86400, limit = 12) {
  const rows = store.doc.peers.map((peer) => {
    const bytes = trafficWindow(store, peer.id, windowSec);
    return {
      id: peer.id, name: peer.name, tags: peer.tags || [], bytes,
      usedHuman: bytesHuman(bytes),
      totalHuman: bytesHuman(peer.usedBytes || 0),
      quotaBytes: peer.quotaBytes || 0,
      online: Boolean(peer.online),
      suspended: Boolean(peer.suspended),
    };
  }).sort((a, b) => b.bytes - a.bytes);
  const total = rows.reduce((sum, row) => sum + row.bytes, 0);
  return {
    window: windowSec,
    total,
    totalHuman: bytesHuman(total),
    peers: rows.slice(0, limit).map((row) => ({ ...row, share: total ? Math.round((row.bytes / total) * 100) : 0 })),
  };
}

function forecast(store, peer) {
  const windowSec = 7 * 86400;
  const past = trafficWindow(store, peer.id, windowSec) || 0;
  const perDay = past / 7;
  const remaining = peer.quotaBytes > 0 ? Math.max(0, peer.quotaBytes - (peer.usedBytes || 0)) : 0;
  const daysToQuota = peer.quotaBytes > 0 && perDay > 0 ? Math.round((remaining / perDay) * 10) / 10 : null;
  return {
    perDay, perDayHuman: bytesHuman(perDay),
    perMonthHuman: bytesHuman(perDay * 30),
    remaining, remainingHuman: bytesHuman(remaining),
    daysToQuota,
    expiresIn: peer.expiresAt ? Math.ceil((peer.expiresAt - nowSec()) / 86400) : null,
    sampleDays: 7,
  };
}

function revenue(store) {
  const cycles = { monthly: 1, quarterly: 3, yearly: 12 };
  let monthly = 0;
  const rows = [];
  for (const peer of store.doc.peers) {
    const price = Number(peer.billing && peer.billing.price) || 0;
    const cycle = (peer.billing && peer.billing.cycle) || 'monthly';
    const months = cycles[cycle] || 1;
    const perMonth = price / months;
    if (perMonth > 0 && !peer.suspended) monthly += perMonth;
    if (price > 0) {
      rows.push({
        id: peer.id, name: peer.name, price, cycle,
        currency: (peer.billing && peer.billing.currency) || 'IRR',
        perMonth: Math.round(perMonth),
        paidUntil: (peer.billing && peer.billing.paidUntil) || null,
        overdue: Boolean(peer.billing && peer.billing.paidUntil && peer.billing.paidUntil < nowSec()),
      });
    }
  }
  const currency = (rows[0] && rows[0].currency) || 'IRR';
  return {
    currency,
    monthly: Math.round(monthly),
    yearly: Math.round(monthly * 12),
    payingPeers: rows.length,
    activePeers: store.doc.peers.filter((p) => !p.suspended).length,
    rows: rows.sort((a, b) => b.perMonth - a.perMonth),
  };
}

function digest(store) {
  const now = nowSec();
  const peers = store.doc.peers;
  const dayAgo = now - 86400;
  const suspended = peers.filter((p) => p.suspended);
  const expiring = peers.filter((p) => p.expiresAt && p.expiresAt > now && p.expiresAt - now < 3 * 86400);
  const bytes24h = peers.reduce((sum, peer) => sum + trafficWindow(store, peer.id, 86400), 0);
  return {
    at: now,
    peers: { total: peers.length, active: peers.filter((p) => p.enabled && !p.suspended).length, online: peers.filter((p) => p.online).length, suspended: suspended.length },
    traffic24h: { bytes: bytes24h, human: bytesHuman(bytes24h) },
    expiring: expiring.map((p) => ({ id: p.id, name: p.name, days: Math.ceil((p.expiresAt - now) / 86400) })),
    suspendedPeers: suspended.slice(0, 10).map((p) => ({ id: p.id, name: p.name, reason: p.suspendReason || 'manual' })),
    alerts: (store.doc.alerts || []).filter((a) => !a.closed).length,
    sessions: (store.doc.sessions || []).filter((s) => s.exp > now).length,
    backups: listBackups().length,
    newEvents24h: (store.doc.events || []).filter((e) => e.ts >= dayAgo).length,
    billing: revenue(store).monthly,
  };
}

/* ------------------------------ peer templates ------------------------------- */
function templateDefaults() {
  return {
    id: '', name: '', note: '', createdAt: 0, updatedAt: 0,
    quotaBytes: 0, dailyQuotaBytes: 0, expiresInDays: 0, limitMbps: 0,
    dnsPreset: '', allowedIps: '', tags: [], ipv6: true, extraPorts: [],
  };
}

function normaliseTemplate(input = {}) {
  const base = templateDefaults();
  return {
    ...base,
    name: String(input.name || '').trim().slice(0, 60),
    note: String(input.note || '').slice(0, 200),
    quotaBytes: toInt(input.quotaBytes, 0),
    dailyQuotaBytes: toInt(input.dailyQuotaBytes, 0),
    expiresInDays: toInt(input.expiresInDays, 0),
    limitMbps: toInt(input.limitMbps, 0),
    dnsPreset: String(input.dnsPreset || '').slice(0, 60),
    allowedIps: String(input.allowedIps || '').slice(0, 120),
    ipv6: input.ipv6 === undefined ? true : toBool(input.ipv6),
    tags: Array.isArray(input.tags) ? input.tags.map((t) => String(t).slice(0, 24)).slice(0, 8) : [],
    extraPorts: Array.isArray(input.extraPorts) ? input.extraPorts.map(Number).filter(Boolean).slice(0, 8) : [],
  };
}

/* --------------------------------- wg import -------------------------------- */
function parseWgConf(text) {
  const peers = [];
  const lines = String(text || '').split(/\r?\n/);
  let current = null;
  let section = '';
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      // "# office" or "# name: office" right under a [Peer] becomes its label
      const label = line.replace(/^#+\s*/, '').replace(/^name\s*[:=]\s*/i, '').trim();
      if (section === 'peer' && current && !current.name && label && label.length <= 60 && !label.includes('=')) {
        current.name = label;
      }
      continue;
    }
    const header = /^\[(\w+)\]$/i.exec(line);
    if (header) {
      section = header[1].toLowerCase();
      if (section === 'peer') {
        current = { publicKey: '', presharedKey: '', allowedIps: '', endpoint: '', name: '', persistentKeepalive: 0 };
        peers.push(current);
      }
      continue;
    }
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim().toLowerCase();
    const value = line.slice(eq + 1).trim();
    if (section === 'peer' && current) {
      if (key === 'publickey') current.publicKey = value;
      else if (key === 'presharedkey') current.presharedKey = value;
      else if (key === 'allowedips') current.allowedIps = value;
      else if (key === 'endpoint') current.endpoint = value;
      else if (key === 'persistentkeepalive') current.persistentKeepalive = toInt(value, 0);
      else if (key === 'comment' || key === 'name') current.name = value;
    }
  }
  return peers.filter((p) => p.publicKey);
}

/* ------------------------------- notification ------------------------------- */
const CHANNEL_TYPES = notify.CHANNEL_TYPES;
const CHANNEL_EVENTS = notify.CHANNEL_EVENTS;
const channelTarget = notify.channelTarget;
const channelPayload = notify.channelPayload;
const dispatchChannels = notify.dispatchChannels;

/* --------------------------------- register --------------------------------- */
function register(router, store) {
  const actorName = () => (store.owner ? store.owner.name : 'owner');

  /* ------------------------------ observability ------------------------------ */
  router.get('/api/system/runtime', (ctx) => {
    const disk = metrics.disk(paths.DATA_DIR);
    ok(ctx.res, {
      ...ops.runtime(),
      disk: { total: disk.total, free: disk.free, used: disk.used, path: disk.path, freeHuman: bytesHuman(disk.free) },
      cpu: metrics.cpuSample(),
      memoryHuman: {
        rss: bytesHuman(process.memoryUsage().rss),
        systemFree: bytesHuman(os.freemem ? os.freemem() : 0),
        systemTotal: bytesHuman(os.totalmem ? os.totalmem() : 0),
      },
    });
  });

  router.get('/api/system/requests', (ctx) => {
    const limit = Number(ctx.query.get('limit')) || 120;
    ok(ctx.res, { requests: ops.recentRequests(limit), totals: ops.runtime().requests });
  });

  router.get('/api/system/errors', (ctx) => ok(ctx.res, { errors: ops.recentErrors() }));

  router.post('/api/system/errors/clear', (ctx) => {
    const removed = ops.clearErrors();
    store.audit({ action: 'system.errors.clear', actor: actorName(), target: 'errors', detail: String(removed), ip: ctx.ip });
    ok(ctx.res, { removed });
  });

  router.get('/api/system/slow', (ctx) => {
    const windowSec = Number(ctx.query.get('window')) || 3600;
    ok(ctx.res, { window: windowSec, slow: ops.slowRequests(windowSec) });
  });

  /* -------------------------------- self check ------------------------------- */
  router.get('/api/system/selfcheck', (ctx) => {
    const report = selfCheck(store);
    if (ctx.query.get('download') === '1') {
      send(ctx.res, 200, JSON.stringify(report, null, 2), {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="portal-selfcheck-${new Date().toISOString().slice(0, 10)}.json"`,
        'cache-control': 'no-store',
      });
      return null;
    }
    return ok(ctx.res, report);
  });

  router.post('/api/system/repair', (ctx) => {
    const result = repair(store);
    ok(ctx.res, result);
  });

  /* --------------------------------- backups --------------------------------- */
  router.get('/api/backups', (ctx) => ok(ctx.res, {
    dir: backupDir(),
    backups: listBackups(),
    schedule: {
      autoBackup: store.settings.maintenance.autoBackup,
      keep: store.settings.maintenance.backupKeep,
    },
  }));

  router.post('/api/backups', (ctx) => {
    const note = ctx.query.get('note') || '';
    return ctx.body().then((body) => {
      const created = writeSnapshot(store, (body && body.note) || note);
      store.audit({ action: 'backup.created', actor: actorName(), target: created.name, ip: ctx.ip });
      ok(ctx.res, created, 201);
    });
  });

  router.get('/api/backups/:name', (ctx) => {
    const file = path.join(backupDir(), safeName(ctx.params.name));
    let data;
    try {
      data = fs.readFileSync(file);
    } catch {
      return fail(ctx.res, 404, 'not_found', 'backup not found');
    }
    send(ctx.res, 200, data, {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="${path.basename(file)}"`,
      'cache-control': 'no-store',
    });
    return null;
  });

  router.delete('/api/backups/:name', (ctx) => {
    const file = path.join(backupDir(), safeName(ctx.params.name));
    try {
      fs.unlinkSync(file);
    } catch {
      return fail(ctx.res, 404, 'not_found', 'backup not found');
    }
    store.audit({ action: 'backup.deleted', actor: actorName(), target: path.basename(file), ip: ctx.ip });
    ok(ctx.res, { deleted: path.basename(file) });
    return null;
  });

  router.post('/api/backups/restore', async (ctx) => {
    const body = await ctx.body();
    const name = safeName(body.name || '');
    if (!name) return fail(ctx.res, 422, 'validation_error', 'name is required');
    if (String(body.confirm || '').toUpperCase() !== 'RESTORE') {
      return fail(ctx.res, 428, 'confirm_required', 'send {"confirm":"RESTORE"} to overwrite the live state');
    }
    const safety = writeSnapshot(store, `pre-restore safety copy (${name})`);
    let result;
    try {
      result = restoreSnapshot(store, name);
    } catch (err) {
      return fail(ctx.res, err.statusCode || 500, 'restore_failed', err.message);
    }
    store.audit({ action: 'backup.restored', actor: actorName(), target: name, detail: `${result.peers} peers · safety ${safety.name}`, ip: ctx.ip });
    return ok(ctx.res, { ...result, safety: safety.name });
  });

  router.get('/api/export/dr-kit', (ctx) => {
    const files = [];
    const stamp = new Date().toISOString().slice(0, 10);
    files.push({
      name: 'portal-state.json',
      data: JSON.stringify({ kind: 'portal-backup', exportedAt: new Date().toISOString(), doc: store.doc }, null, 2),
    });
    const info = readInstallInfo();
    if (info) files.push({ name: 'install.json', data: JSON.stringify(info, null, 2) });
    for (const peer of store.doc.peers) {
      const server = store.server(peer.serverId);
      if (!server) continue;
      files.push({ name: `peers/${safeName(peer.name || peer.id)}.conf`, data: svc.clientConfig(store, peer, { server }) });
    }
    files.push({
      name: 'README.txt',
      data: [
        'Portal disaster-recovery kit',
        `created: ${new Date().toISOString()}`,
        `version: ${paths.version}`,
        `domain:  ${store.settings.domain}`,
        '',
        'How to restore:',
        '  1. install Portal on the new host (same domain):',
        '     curl -fsSL https://raw.githubusercontent.com/amirnamdar1389/app/main/install.sh | sudo bash -s -- --domain <your-domain>',
        '  2. copy portal-state.json to the data directory (/var/lib/portal/portal.json)',
        '     or use the panel: system → backups → restore.',
        '  3. restart: systemctl restart portal-panel',
        '  4. verify: curl -s localhost/api/health',
        '',
        'This archive contains WireGuard private keys — store it encrypted.',
      ].join('\n'),
    });
    const archive = zip.createZip(files);
    send(ctx.res, 200, archive, {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="portal-dr-kit-${stamp}.zip"`,
      'cache-control': 'no-store',
    });
    return null;
  });

  /* --------------------------------- reports --------------------------------- */
  router.get('/api/reports/top', (ctx) => {
    const windowKey = String(ctx.query.get('window') || '24h');
    const map = { '1h': 3600, '24h': 86400, '7d': 7 * 86400, '30d': 30 * 86400 };
    const limit = Number(ctx.query.get('limit')) || 12;
    ok(ctx.res, topTalkers(store, map[windowKey] || 86400, limit));
  });

  router.get('/api/reports/revenue', (ctx) => ok(ctx.res, revenue(store)));

  router.get('/api/reports/expiring', (ctx) => {
    const days = Number(ctx.query.get('days')) || 7;
    const now = nowSec();
    const rows = store.doc.peers
      .filter((p) => p.expiresAt && p.expiresAt > now && p.expiresAt - now <= days * 86400)
      .map((p) => ({
        id: p.id, name: p.name, expiresAt: p.expiresAt, days: Math.ceil((p.expiresAt - now) / 86400),
        usedHuman: bytesHuman(p.usedBytes || 0), quotaBytes: p.quotaBytes || 0,
        email: p.email || '',
      }))
      .sort((a, b) => a.days - b.days);
    ok(ctx.res, { days, total: rows.length, peers: rows });
  });

  router.get('/api/reports/digest', (ctx) => ok(ctx.res, digest(store)));

  router.post('/api/system/sweep', async (ctx) => {
    const events = await svc.enforceLimits(store);
    const soon = svc.expiringSoon(store, 3);
    store.audit({ action: 'system.sweep', actor: actorName(), detail: `${events.length} enforcement event(s)`, ip: ctx.ip });
    ok(ctx.res, {
      enforced: events.map((e) => ({ id: e.peer.id, name: e.peer.name, reason: e.reason })),
      expiring: soon.map((row) => ({ id: row.peer.id, name: row.peer.name, days: row.days })),
    });
  });

  router.get('/api/peers/:id/forecast', (ctx) => {
    const peer = store.peer(ctx.params.id);
    if (!peer) return fail(ctx.res, 404, 'not_found', 'peer not found');
    return ok(ctx.res, forecast(store, peer));
  });

  router.patch('/api/peers/:id/billing', async (ctx) => {
    const peer = store.peer(ctx.params.id);
    if (!peer) return fail(ctx.res, 404, 'not_found', 'peer not found');
    const body = await ctx.body();
    const current = peer.billing || {};
    peer.billing = {
      price: Math.max(0, toInt(body.price, current.price || 0)),
      currency: String(body.currency || current.currency || 'IRR').slice(0, 8),
      cycle: ['monthly', 'quarterly', 'yearly'].includes(body.cycle) ? body.cycle : (current.cycle || 'monthly'),
      paidUntil: body.paidUntil === null ? null : toInt(body.paidUntil, current.paidUntil || 0) || null,
      note: String(body.note || current.note || '').slice(0, 140),
    };
    store.save();
    store.audit({ action: 'peer.billing', actor: actorName(), target: peer.id, detail: `${peer.billing.price} ${peer.billing.currency}/${peer.billing.cycle}`, ip: ctx.ip });
    return ok(ctx.res, { peer: svc.publicPeer(store, peer), billing: peer.billing });
  });

  /* -------------------------------- templates -------------------------------- */
  router.get('/api/templates', (ctx) => ok(ctx.res, { templates: ensureArray(store, 'templates') }));

  router.post('/api/templates', async (ctx) => {
    const body = await ctx.body();
    const template = normaliseTemplate(body);
    if (!template.name) return fail(ctx.res, 422, 'validation_error', 'template name is required');
    template.id = id('tpl');
    template.createdAt = nowSec();
    template.updatedAt = nowSec();
    ensureArray(store, 'templates').unshift(template);
    store.save();
    store.audit({ action: 'template.created', actor: actorName(), target: template.id, detail: template.name, ip: ctx.ip });
    return ok(ctx.res, { template }, 201);
  });

  router.patch('/api/templates/:id', async (ctx) => {
    const template = ensureArray(store, 'templates').find((t) => t.id === ctx.params.id);
    if (!template) return fail(ctx.res, 404, 'not_found', 'template not found');
    const body = await ctx.body();
    Object.assign(template, normaliseTemplate({ ...template, ...body }), { id: template.id, createdAt: template.createdAt, updatedAt: nowSec() });
    store.save();
    return ok(ctx.res, { template });
  });

  router.delete('/api/templates/:id', (ctx) => {
    const before = ensureArray(store, 'templates').length;
    store.doc.templates = store.doc.templates.filter((t) => t.id !== ctx.params.id);
    if (store.doc.templates.length === before) return fail(ctx.res, 404, 'not_found', 'template not found');
    store.save();
    return ok(ctx.res, { deleted: ctx.params.id });
  });

  router.post('/api/peers/from-template', async (ctx) => {
    const body = await ctx.body();
    const template = ensureArray(store, 'templates').find((t) => t.id === body.templateId);
    if (!template) return fail(ctx.res, 422, 'validation_error', 'template not found');
    const server = body.serverId ? store.server(body.serverId) : store.doc.servers[0];
    if (!server) return fail(ctx.res, 409, 'no_server', 'create a server first');
    const payload = {
      name: body.name || `peer-${store.nextPeerSeq()}`,
      email: body.email || '',
      serverId: server.id,
      // buildPeer() accepts human sizes ("1GB"); a bare number means ONES of GB,
      // so existing byte counts are passed through as an explicit "B" suffix.
      quota: bytesOrUndefined(template.quotaBytes || toInt(body.quotaBytes, 0)),
      dailyQuota: bytesOrUndefined(template.dailyQuotaBytes || toInt(body.dailyQuotaBytes, 0)),
      limitMbps: template.limitMbps || toInt(body.limitMbps, 0),
      tags: (template.tags || []).concat(Array.isArray(body.tags) ? body.tags : []),
      ipv6: template.ipv6,
      dnsPreset: template.dnsPreset || undefined,
      allowedIps: template.allowedIps || undefined,
      expiresAt: template.expiresInDays ? nowSec() + template.expiresInDays * 86400 : undefined,
      extraPorts: template.extraPorts,
    };
    const { peer } = await svc.createPeer(store, payload);
    store.audit({ action: 'peer.created', actor: actorName(), target: peer.id, detail: `template ${template.name}`, ip: ctx.ip });
    return ok(ctx.res, { peer: svc.publicPeer(store, peer) }, 201);
  });

  /* ------------------------------- reservations ------------------------------ */
  router.get('/api/reservations', (ctx) => ok(ctx.res, { reservations: ensureArray(store, 'reservations') }));

  router.post('/api/reservations', async (ctx) => {
    const body = await ctx.body();
    const ip = String(body.ip || '').trim();
    if (!/^[0-9a-fA-F:.]+$/.test(ip)) return fail(ctx.res, 422, 'validation_error', 'a valid IPv4/IPv6 address is required');
    const taken = store.doc.peers.some((p) => p.ip === ip || p.ip6 === ip);
    if (taken) return fail(ctx.res, 409, 'in_use', 'this address already belongs to a peer');
    const existing = ensureArray(store, 'reservations').find((r) => r.ip === ip);
    if (existing) return fail(ctx.res, 409, 'duplicate', 'this address is already reserved');
    const reservation = { id: id('rsv'), ip, note: String(body.note || '').slice(0, 140), createdAt: nowSec() };
    ensureArray(store, 'reservations').unshift(reservation);
    store.save();
    return ok(ctx.res, { reservation }, 201);
  });

  router.delete('/api/reservations/:id', (ctx) => {
    const list = ensureArray(store, 'reservations');
    const before = list.length;
    store.doc.reservations = list.filter((r) => r.id !== ctx.params.id);
    if (store.doc.reservations.length === before) return fail(ctx.res, 404, 'not_found', 'reservation not found');
    store.save();
    return ok(ctx.res, { deleted: ctx.params.id });
  });

  /* -------------------------------- bulk tags -------------------------------- */
  router.post('/api/peers/bulk-tag', async (ctx) => {
    const body = await ctx.body();
    const ids = Array.isArray(body.ids) ? body.ids : [];
    const add = (Array.isArray(body.addTags) ? body.addTags : []).map((t) => String(t).slice(0, 24)).filter(Boolean);
    const remove = (Array.isArray(body.removeTags) ? body.removeTags : []).map((t) => String(t).slice(0, 24)).filter(Boolean);
    let changed = 0;
    for (const peer of store.doc.peers) {
      if (!ids.includes(peer.id)) continue;
      const tags = new Set(peer.tags || []);
      add.forEach((t) => tags.add(t));
      remove.forEach((t) => tags.delete(t));
      peer.tags = [...tags];
      changed += 1;
    }
    store.save();
    store.audit({ action: 'peer.tags', actor: actorName(), detail: `${changed} peer(s) +${add.join(',')} -${remove.join(',')}`, ip: ctx.ip });
    return ok(ctx.res, { changed, add, remove });
  });

  /* ------------------------------- wg0 import -------------------------------- */
  router.post('/api/import/wgconf', async (ctx) => {
    const body = await ctx.body();
    const parsed = parseWgConf(body.text || body.conf || '');
    if (!parsed.length) return fail(ctx.res, 422, 'validation_error', 'no [Peer] blocks found in that config');
    const server = body.serverId ? store.server(body.serverId) : store.doc.servers[0];
    if (!server) return fail(ctx.res, 409, 'no_server', 'create a server first');
    const created = [];
    const skipped = [];
    for (const entry of parsed) {
      if (store.doc.peers.some((p) => p.publicKey === entry.publicKey)) {
        skipped.push(entry.publicKey);
        continue;
      }
      const address = (entry.allowedIps || '').split(',')[0].trim().split('/')[0] || '';
      const { peer } = await svc.createPeer(store, {
        name: entry.name || `imported-${created.length + 1}`,
        serverId: server.id,
        ip: address && !address.includes(':') ? address : undefined,
      });
      // an imported peer keeps the key it already has — the panel never learns
      // its private key, so client-config export is disabled for it
      peer.publicKey = entry.publicKey;
      peer.privateKey = '';
      peer.imported = true;
      peer.importedAt = nowSec();
      peer.notes = (entry.endpoint ? `endpoint ${entry.endpoint}` : '') || peer.notes;
      if (entry.presharedKey) peer.presharedKey = entry.presharedKey;
      store.save(true);
      created.push({ id: peer.id, name: peer.name, ip: peer.ip });
    }
    store.audit({ action: 'peer.import', actor: actorName(), detail: `${created.length} imported, ${skipped.length} skipped`, ip: ctx.ip });
    return ok(ctx.res, { created, skipped, parsed: parsed.length });
  });

  /* --------------------------------- security -------------------------------- */
  router.get('/api/security/policy', (ctx) => {
    const sec = store.settings.security;
    ok(ctx.res, {
      policy: {
        passwordMin: sec.passwordMin || 10,
        requireStrong: sec.requireStrong !== false,
        requireClasses: sec.requireClasses || 2,
        idleMinutes: sec.idleMinutes || 0,
        totpRequired: Boolean(sec.totpRequired),
        trustedProxies: sec.trustedProxies || [],
        csp: sec.csp !== false,
        hsts: sec.hsts !== false,
        sessionHours: sec.sessionHours,
        maxFailed: sec.maxFailed,
        lockMinutes: sec.lockMinutes,
      },
      score: { sample: ops.score('Portal-2026!') },
      locks: ops.locks(store),
    });
  });

  router.patch('/api/security/policy', async (ctx) => {
    const body = await ctx.body();
    const sec = store.settings.security;
    if (body.passwordMin !== undefined) sec.passwordMin = Math.min(64, Math.max(8, toInt(body.passwordMin, 10)));
    if (body.requireStrong !== undefined) sec.requireStrong = toBool(body.requireStrong);
    if (body.requireClasses !== undefined) sec.requireClasses = Math.min(4, Math.max(1, toInt(body.requireClasses, 2)));
    if (body.idleMinutes !== undefined) sec.idleMinutes = Math.min(1440, Math.max(0, toInt(body.idleMinutes, 0)));
    if (body.totpRequired !== undefined) sec.totpRequired = toBool(body.totpRequired);
    if (body.csp !== undefined) sec.csp = toBool(body.csp);
    if (body.hsts !== undefined) sec.hsts = toBool(body.hsts);
    if (body.sessionHours !== undefined) sec.sessionHours = Math.min(720, Math.max(1, toInt(body.sessionHours, 12)));
    if (body.maxFailed !== undefined) sec.maxFailed = Math.min(50, Math.max(3, toInt(body.maxFailed, 8)));
    if (body.lockMinutes !== undefined) sec.lockMinutes = Math.min(1440, Math.max(1, toInt(body.lockMinutes, 15)));
    if (Array.isArray(body.trustedProxies)) {
      sec.trustedProxies = body.trustedProxies.map((entry) => String(entry).trim()).filter(Boolean).slice(0, 20);
    }
    store.save();
    store.audit({ action: 'security.policy', actor: actorName(), detail: JSON.stringify(sec).slice(0, 200), ip: ctx.ip });
    return ok(ctx.res, { policy: sec });
  });

  router.get('/api/security/locks', (ctx) => {
    const all = store.doc.security && store.doc.security.locks ? store.doc.security.locks : [];
    ok(ctx.res, {
      locks: ops.locks(store),
      history: all.slice(0, 40).map((l) => ({ ...l, active: l.until > nowSec() })),
    });
  });

  router.post('/api/security/locks/clear', async (ctx) => {
    const body = await ctx.body();
    const removed = ops.clearLocks(store, body && body.kind ? { kind: body.kind, value: body.value } : null);
    if (body && body.ip) {
      auth.clearFailures(`ip:${body.ip}`);
      auth.clearFailures(`account:${String(body.account || store.settings.domain)}`);
    }
    store.audit({ action: 'security.locks.clear', actor: actorName(), detail: String(removed), ip: ctx.ip });
    return ok(ctx.res, { removed });
  });

  router.post('/api/audit/purge', async (ctx) => {
    const body = await ctx.body();
    const keep = Math.min(5000, Math.max(50, toInt(body.keep, 200)));
    const before = store.doc.audit.length;
    store.doc.audit = store.doc.audit.slice(0, keep);
    store.save();
    store.audit({ action: 'audit.purged', actor: actorName(), detail: `${before - store.doc.audit.length} entries`, ip: ctx.ip });
    return ok(ctx.res, { before, after: store.doc.audit.length, kept: keep });
  });

  /* ------------------------------ notifications ------------------------------ */
  router.get('/api/notify/channels', (ctx) => ok(ctx.res, {
    channels: ensureArray(store, 'notifyChannels'),
    types: CHANNEL_TYPES,
    events: CHANNEL_EVENTS,
  }));

  router.post('/api/notify/channels', async (ctx) => {
    const body = await ctx.body();
    const type = CHANNEL_TYPES.includes(body.type) ? body.type : 'webhook';
    const channel = {
      id: id('ch'),
      type,
      name: String(body.name || type).slice(0, 60),
      enabled: body.enabled === undefined ? true : toBool(body.enabled),
      config: {
        url: String((body.config && body.config.url) || '').slice(0, 500),
        token: String((body.config && body.config.token) || '').slice(0, 200),
        chatId: String((body.config && body.config.chatId) || '').slice(0, 80),
      },
      secret: String(body.secret || '').slice(0, 120),
      events: Array.isArray(body.events) && body.events.length
        ? body.events.filter((e) => CHANNEL_EVENTS.includes(e))
        : CHANNEL_EVENTS.slice(),
      createdAt: nowSec(),
    };
    if (!channelTarget(channel)) return fail(ctx.res, 422, 'validation_error', 'this channel needs a target URL or bot token + chat id');
    ensureArray(store, 'notifyChannels').unshift(channel);
    store.save();
    store.audit({ action: 'notify.channel.added', actor: actorName(), detail: `${channel.type}:${channel.name}`, ip: ctx.ip });
    return ok(ctx.res, { channel }, 201);
  });

  router.patch('/api/notify/channels/:id', async (ctx) => {
    const channel = ensureArray(store, 'notifyChannels').find((c) => c.id === ctx.params.id);
    if (!channel) return fail(ctx.res, 404, 'not_found', 'channel not found');
    const body = await ctx.body();
    if (body.name !== undefined) channel.name = String(body.name).slice(0, 60);
    if (body.enabled !== undefined) channel.enabled = toBool(body.enabled);
    if (body.config) {
      channel.config = {
        url: String(body.config.url !== undefined ? body.config.url : channel.config.url).slice(0, 500),
        token: String(body.config.token !== undefined ? body.config.token : channel.config.token).slice(0, 200),
        chatId: String(body.config.chatId !== undefined ? body.config.chatId : channel.config.chatId).slice(0, 80),
      };
    }
    if (Array.isArray(body.events)) channel.events = body.events.filter((e) => CHANNEL_EVENTS.includes(e));
    if (body.secret !== undefined) channel.secret = String(body.secret).slice(0, 120);
    store.save();
    return ok(ctx.res, { channel });
  });

  router.delete('/api/notify/channels/:id', (ctx) => {
    const list = ensureArray(store, 'notifyChannels');
    const before = list.length;
    store.doc.notifyChannels = list.filter((c) => c.id !== ctx.params.id);
    if (store.doc.notifyChannels.length === before) return fail(ctx.res, 404, 'not_found', 'channel not found');
    store.save();
    return ok(ctx.res, { deleted: ctx.params.id });
  });

  router.post('/api/notify/channels/:id/test', async (ctx) => {
    const channel = ensureArray(store, 'notifyChannels').find((c) => c.id === ctx.params.id);
    if (!channel) return fail(ctx.res, 404, 'not_found', 'channel not found');
    const target = channelTarget(channel);
    if (!target) return fail(ctx.res, 422, 'validation_error', 'this channel has no target');
    const payload = channelPayload(channel, `✅ Portal test message — ${store.settings.domain} · v${paths.version}`);
    const result = await notify.post(target, payload);
    channel.lastResult = { at: nowSec(), ok: result.ok, error: result.error || '' };
    store.save();
    return ok(ctx.res, { ok: result.ok, status: result.status || 0, error: result.error || '' });
  });

  /* ----------------------------------- ux ------------------------------------ */
  router.get('/api/search', (ctx) => {
    const q = String(ctx.query.get('q') || '').trim().toLowerCase();
    if (q.length < 2) return ok(ctx.res, { query: q, peers: [], servers: [], audit: [], pages: [] });
    const peers = store.doc.peers
      .filter((p) => [p.name, p.email, p.ip, p.ip6, (p.tags || []).join(' '), p.id].some((v) => String(v || '').toLowerCase().includes(q)))
      .slice(0, 12)
      .map((p) => ({ id: p.id, name: p.name, ip: p.ip, tags: p.tags || [], suspended: Boolean(p.suspended) }));
    const servers = store.doc.servers
      .filter((s) => [s.name, s.iface, s.addressV4, s.id].some((v) => String(v || '').toLowerCase().includes(q)))
      .slice(0, 6)
      .map((s) => ({ id: s.id, name: s.name, iface: s.iface }));
    const audit = store.doc.audit
      .filter((a) => [a.action, a.target, a.detail, a.actor].some((v) => String(v || '').toLowerCase().includes(q)))
      .slice(0, 8)
      .map((a) => ({ ts: a.at || a.ts, action: a.action, target: a.target, detail: a.detail }));
    const pages = [
      ['dashboard', 'dashboard'], ['peers', 'peers'], ['servers', 'servers'], ['system', 'system'],
      ['insights', 'insights'], ['settings', 'settings'], ['api', 'api'], ['logs', 'logs'],
    ].filter(([name]) => name.includes(q)).map(([name]) => ({ name, href: `#/${name}` }));
    return ok(ctx.res, { query: q, peers, servers, audit, pages });
  });

  router.get('/api/views', (ctx) => ok(ctx.res, { views: ensureArray(store, 'savedViews') }));

  router.post('/api/views', async (ctx) => {
    const body = await ctx.body();
    const name = String(body.name || '').trim().slice(0, 40);
    if (!name) return fail(ctx.res, 422, 'validation_error', 'view name is required');
    const view = {
      id: id('view'), name,
      query: String(body.query || ''), status: String(body.status || ''),
      tag: String(body.tag || ''), sort: String(body.sort || 'newest'),
      createdAt: nowSec(),
    };
    ensureArray(store, 'savedViews').unshift(view);
    store.save();
    return ok(ctx.res, { view }, 201);
  });

  router.delete('/api/views/:id', (ctx) => {
    const list = ensureArray(store, 'savedViews');
    const before = list.length;
    store.doc.savedViews = list.filter((v) => v.id !== ctx.params.id);
    if (store.doc.savedViews.length === before) return fail(ctx.res, 404, 'not_found', 'view not found');
    store.save();
    return ok(ctx.res, { deleted: ctx.params.id });
  });

  router.get('/api/me/layout', (ctx) => {
    const layout = (store.owner && store.owner.layout) || { widgets: ['stats', 'traffic', 'top', 'expiring', 'servers'] };
    ok(ctx.res, layout);
  });

  router.patch('/api/me/layout', async (ctx) => {
    if (!store.owner) return fail(ctx.res, 409, 'setup_required', 'panel is not initialised yet');
    const body = await ctx.body();
    const allowed = ['stats', 'traffic', 'top', 'expiring', 'servers', 'revenue', 'errors'];
    const widgets = (Array.isArray(body.widgets) ? body.widgets : []).filter((w) => allowed.includes(w));
    store.owner.layout = { widgets: widgets.length ? widgets : ['stats', 'traffic'] };
    store.save();
    return ok(ctx.res, store.owner.layout);
  });

  router.get('/api/changelog', (ctx) => {
    let text = '';
    try { text = fs.readFileSync(CHANGELOG_FILE, 'utf8'); } catch { /* missing */ }
    const releases = text.split(/^## /m).slice(1).map((block) => {
      const [head, ...rest] = block.split('\n');
      return { title: head.trim(), body: rest.join('\n').trim() };
    }).slice(0, 12);
    ok(ctx.res, { version: paths.version, releases });
  });

  /* ------------------------------- meta helpers ------------------------------- */
  router.get('/api/reports/overview', (ctx) => ok(ctx.res, {
    digest: digest(store),
    top: topTalkers(store, 86400, 5),
    revenue: revenue(store),
    selfcheck: selfCheck(store).summary,
    backups: listBackups().slice(0, 5),
    locks: ops.locks(store).length,
    runtime: ops.runtime(),
  }));
}

module.exports = { register, selfCheck, dispatchChannels, parseWgConf, CHANNEL_EVENTS, CHANNEL_TYPES };
