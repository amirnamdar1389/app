'use strict';
/**
 * Runtime operations toolkit (v3.7):
 *   • request ring-buffer + slow-request tracking
 *   • error capture with stack traces
 *   • process / event-loop telemetry
 *   • password policy enforcement
 *   • idle-session tracking, account lock registry
 *   • trusted-proxy aware client IP resolution
 *
 * Everything here is dependency-free and safe to import from tests.
 */
const os = require('os');

const REQUEST_LIMIT = 400;
const ERROR_LIMIT = 120;
const SLOW_MS = 400;

const requests = [];
const errors = [];
const totals = { count: 0, byStatus: {}, byMethod: {}, slow: 0, since: Math.floor(Date.now() / 1000) };

let lag = { current: 0, max: 0, samples: 0 };
let lastTick = Date.now();

/* --------------------------------- telemetry -------------------------------- */
function startLagSampler() {
  const timer = setInterval(() => {
    const now = Date.now();
    const drift = Math.max(0, now - lastTick - 250);
    lastTick = now;
    lag = { current: drift, max: Math.max(lag.max, drift), samples: lag.samples + 1 };
  }, 250);
  if (timer.unref) timer.unref();
  return timer;
}

function recordRequest(entry) {
  const item = {
    ts: Math.floor(Date.now() / 1000),
    method: String(entry.method || 'GET').toUpperCase(),
    path: String(entry.path || '/').slice(0, 200),
    status: Number(entry.status) || 200,
    ms: Math.round(Number(entry.ms) || 0),
    ip: String(entry.ip || ''),
    kind: entry.kind || 'api',
  };
  requests.unshift(item);
  if (requests.length > REQUEST_LIMIT) requests.length = REQUEST_LIMIT;
  totals.count += 1;
  totals.byStatus[item.status] = (totals.byStatus[item.status] || 0) + 1;
  totals.byMethod[item.method] = (totals.byMethod[item.method] || 0) + 1;
  if (item.ms >= SLOW_MS && item.path.startsWith('/api/')) totals.slow += 1;
  return item;
}

function recordError(entry) {
  const item = {
    ts: Math.floor(Date.now() / 1000),
    path: String(entry.path || ''),
    method: String(entry.method || 'GET'),
    message: String(entry.message || 'error').slice(0, 500),
    stack: String(entry.stack || '').split('\n').slice(0, 8).join('\n'),
  };
  errors.unshift(item);
  if (errors.length > ERROR_LIMIT) errors.length = ERROR_LIMIT;
  return item;
}

function recentRequests(limit = 100) {
  return requests.slice(0, Math.max(1, Math.min(REQUEST_LIMIT, Number(limit) || 100)));
}

function slowRequests(windowSec = 3600) {
  const since = Math.floor(Date.now() / 1000) - windowSec;
  return requests.filter((r) => r.ts >= since && r.ms >= SLOW_MS)
    .sort((a, b) => b.ms - a.ms).slice(0, 40);
}

function recentErrors() {
  return errors.slice(0, ERROR_LIMIT);
}

function clearErrors() {
  const removed = errors.length;
  errors.length = 0;
  return removed;
}

function runtime() {
  const mem = process.memoryUsage();
  const load = os.loadavg ? os.loadavg() : [0, 0, 0];
  return {
    pid: process.pid,
    node: process.version,
    platform: `${os.type()} ${os.release()} ${os.arch()}`,
    hostname: os.hostname(),
    uptimeProcess: Math.round(process.uptime()),
    uptimeSystem: Math.round(os.uptime ? os.uptime() : 0),
    memory: {
      rss: mem.rss, heapUsed: mem.heapUsed, heapTotal: mem.heapTotal, external: mem.external || 0,
      systemFree: os.freemem ? os.freemem() : 0, systemTotal: os.totalmem ? os.totalmem() : 0,
    },
    load,
    eventLoop: { currentMs: lag.current, maxMs: lag.max, samples: lag.samples },
    cpu: os.cpus ? os.cpus().length : 1,
    requests: { ...totals, buffered: requests.length },
  };
}

/* ------------------------------ password rules ------------------------------ */
const COMMON = new Set([
  'password', 'password1', '12345678', '123456789', 'qwertyui', 'qwerty123', 'iloveyou',
  'admin123', 'portal123', 'wireguard', 'welcome1', 'letmein1', 'changeme', 'p@ssw0rd',
]);

function policy(store) {
  const sec = (store && store.settings && store.settings.security) || {};
  return {
    minLength: Math.max(8, Number(sec.passwordMin) || 10),
    requireStrong: sec.requireStrong !== false,
    requireClasses: Math.max(2, Number(sec.requireClasses) || 2),
  };
}

function score(password) {
  const pw = String(password || '');
  let points = 0;
  if (pw.length >= 10) points += 1;
  if (pw.length >= 14) points += 1;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) points += 1;
  if (/\d/.test(pw)) points += 1;
  if (/[^\w\s]/.test(pw)) points += 1;
  if (pw.length >= 20) points += 1;
  return Math.min(points, 6);
}

/** Returns { ok, message, score, classes }. */
function checkPassword(store, password) {
  const pw = String(password || '');
  const rule = policy(store);
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^\w\s]/].filter((re) => re.test(pw)).length;
  const result = { ok: true, message: '', score: score(pw), classes };
  if (pw.length < rule.minLength) {
    return { ...result, ok: false, message: `password must be at least ${rule.minLength} characters`, code: 'weak_password' };
  }
  if (COMMON.has(pw.toLowerCase()) || /^(.)\1+$/.test(pw)) {
    return { ...result, ok: false, message: 'this password is too common — pick something unique', code: 'weak_password' };
  }
  if (rule.requireStrong && classes < rule.requireClasses) {
    return {
      ...result,
      ok: false,
      message: `use at least ${rule.requireClasses} of: lowercase, uppercase, digits, symbols`,
      code: 'weak_password',
    };
  }
  return result;
}

/* ----------------------------- session hardening ---------------------------- */
/** Idle timeout in seconds (0 = disabled). */
function idleTimeout(store) {
  const minutes = Number((store && store.settings && store.settings.security && store.settings.security.idleMinutes) || 0);
  return minutes > 0 ? minutes * 60 : 0;
}

/** Called from readSession(); returns true when the session must be dropped. */
function sessionIdleExpired(store, session) {
  const limit = idleTimeout(store);
  if (!limit) return false;
  const last = Number(session.lastSeen || session.createdAt || 0);
  return last > 0 && Math.floor(Date.now() / 1000) - last > limit;
}

/* -------------------------------- lock registry ----------------------------- */
/**
 * Account-level brute-force registry. auth.noteFailure() keeps the in-memory
 * per-IP map; this one survives restarts and is exposed in the UI.
 */
function lockKey(store, kind, value) {
  store.doc.security = store.doc.security || { locks: [] };
  if (!Array.isArray(store.doc.security.locks)) store.doc.security.locks = [];
  return store.doc.security.locks.find((l) => l.kind === kind && l.value === value);
}

function noteFailure(store, kind, value, limit = 8, lockMinutes = 15) {
  const now = Math.floor(Date.now() / 1000);
  const entry = lockKey(store, kind, value) || { kind, value, count: 0, until: 0, lastAt: now };
  entry.count += 1;
  entry.lastAt = now;
  if (entry.count >= limit) {
    entry.until = now + lockMinutes * 60;
    entry.count = 0;
    entry.lockedAt = now;
  }
  if (!lockKey(store, kind, value)) {
    store.doc.security.locks.unshift(entry);
    if (store.doc.security.locks.length > 60) store.doc.security.locks.length = 60;
  }
  store.save();
  return entry;
}

function isLocked(store, kind, value) {
  const entry = lockKey(store, kind, value);
  return Boolean(entry && entry.until > Math.floor(Date.now() / 1000));
}

function locks(store) {
  const now = Math.floor(Date.now() / 1000);
  const list = (store.doc.security && store.doc.security.locks) || [];
  return list.filter((l) => l.until > now || l.lastAt > now - 86400)
    .map((l) => ({ ...l, remaining: Math.max(0, l.until - now), active: l.until > now }));
}

function clearLocks(store, which) {
  if (!store.doc.security) return 0;
  const before = (store.doc.security.locks || []).length;
  store.doc.security.locks = which
    ? (store.doc.security.locks || []).filter((l) => !(l.kind === which.kind && l.value === which.value))
    : [];
  store.save();
  return before - (store.doc.security.locks || []).length;
}

/* -------------------------------- client IPs -------------------------------- */
function normalise(ip) {
  const value = String(ip || '').trim();
  if (value.startsWith('::ffff:')) return value.slice(7);
  return value;
}

/** Resolves the real client address, honouring X-Forwarded-For for trusted proxies. */
function clientIp(req, trusted = []) {
  const socketIp = normalise(req.socket && (req.socket.remoteAddress || (req.socket.socket && req.socket.socket.remoteAddress)));
  if (!trusted.length) return socketIp;
  const isTrusted = trusted.some((entry) => entry === '*' || entry === socketIp);
  if (!isTrusted) return socketIp;
  const header = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || '');
  const first = header.split(',')[0].trim();
  return first ? normalise(first) : socketIp;
}

module.exports = {
  startLagSampler, recordRequest, recordError, recentRequests, recentErrors, clearErrors,
  slowRequests, runtime, policy, checkPassword, score,
  idleTimeout, sessionIdleExpired,
  noteFailure, isLocked, locks, clearLocks,
  clientIp, normalise,
  SLOW_MS,
};
