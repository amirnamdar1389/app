'use strict';
/**
 * Authentication: scrypt password hashing, HMAC signed session cookies,
 * server-side session registry (revocable), lockout + rate limiting.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const paths = require('./paths');
const { nowSec } = require('./util');

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
const COOKIE = 'portal_sid';

let secretCache = null;
function secret() {
  if (secretCache) return secretCache;
  const file = path.join(paths.DATA_DIR, 'secret.key');
  try {
    secretCache = fs.readFileSync(file);
  } catch {
    secretCache = crypto.randomBytes(48);
    try {
      fs.writeFileSync(file, secretCache, { mode: 0o600 });
    } catch { /* keep in memory */ }
  }
  return secretCache;
}

/* --------------------------------- passwords -------------------------------- */
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, SCRYPT.keylen, SCRYPT);
  return { algo: 'scrypt', salt: salt.toString('hex'), hash: hash.toString('hex'), at: nowSec() };
}

function verifyPassword(password, record) {
  if (!record || !record.salt || !record.hash) return false;
  try {
    const expected = Buffer.from(record.hash, 'hex');
    const actual = crypto.scryptSync(String(password), Buffer.from(record.salt, 'hex'), expected.length, SCRYPT);
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function passwordScore(password) {
  const pw = String(password || '');
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (pw.length >= 12) score += 1;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^\w\s]/.test(pw)) score += 1;
  return Math.min(score, 5);
}

/* ---------------------------------- cookies --------------------------------- */
function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

function sign(payload) {
  return crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
}

function serializeCookie(name, value, opts = {}) {
  const bits = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (opts.secure) bits.push('Secure');
  if (opts.maxAge !== undefined) bits.push(`Max-Age=${opts.maxAge}`);
  return bits.join('; ');
}

/* --------------------------------- sessions --------------------------------- */
function createSession(store, { ip, ua, hours }) {
  const sid = crypto.randomBytes(18).toString('base64url');
  const ttl = Math.max(1, Number(hours) || 12) * 3600;
  const exp = nowSec() + ttl;
  const payload = JSON.stringify({ sid, exp });
  const token = `${Buffer.from(payload).toString('base64url')}.${sign(payload)}`;
  store.doc.sessions.unshift({
    sid,
    ip: ip || '',
    ua: String(ua || '').slice(0, 220),
    createdAt: nowSec(),
    lastSeen: nowSec(),
    exp,
  });
  store.doc.sessions = store.doc.sessions.filter((s) => s.exp > nowSec()).slice(0, 60);
  store.save();
  return { token, sid, exp };
}

function readSession(store, token) {
  if (!token || !token.includes('.')) return null;
  const [encoded, mac] = token.split('.');
  let payload;
  try {
    payload = Buffer.from(encoded, 'base64url').toString('utf8');
  } catch {
    return null;
  }
  const expected = sign(payload);
  if (mac.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  let data;
  try {
    data = JSON.parse(payload);
  } catch {
    return null;
  }
  if (!data.sid || !data.exp || data.exp <= nowSec()) return null;
  const session = store.doc.sessions.find((s) => s.sid === data.sid);
  if (!session) return null;
  if (session.exp <= nowSec()) return null;
  session.lastSeen = nowSec();
  return { session, exp: data.exp };
}

function destroySession(store, sid) {
  store.doc.sessions = store.doc.sessions.filter((s) => s.sid !== sid);
  store.save();
}

function destroyAllSessions(store, exceptSid) {
  store.doc.sessions = store.doc.sessions.filter((s) => s.sid === exceptSid);
  store.save();
}

/* -------------------------------- rate limits ------------------------------- */
const buckets = new Map();

function rateLimit(key, limit, windowSec) {
  const now = nowSec();
  const entry = buckets.get(key);
  if (!entry || entry.reset <= now) {
    buckets.set(key, { count: 1, reset: now + windowSec });
    return { ok: true, remaining: limit - 1, reset: now + windowSec };
  }
  entry.count += 1;
  return { ok: entry.count <= limit, remaining: Math.max(0, limit - entry.count), reset: entry.reset };
}

const failures = new Map();

function noteFailure(key, maxFailed, lockMinutes) {
  const entry = failures.get(key) || { count: 0, until: 0 };
  entry.count += 1;
  if (entry.count >= maxFailed) {
    entry.until = nowSec() + lockMinutes * 60;
    entry.count = 0;
  }
  failures.set(key, entry);
  return entry;
}

function lockStatus(key) {
  const entry = failures.get(key);
  if (entry && entry.until > nowSec()) return { locked: true, remaining: entry.until - nowSec() };
  return { locked: false, remaining: 0 };
}

function clearFailures(key) {
  failures.delete(key);
}

module.exports = {
  hashPassword, verifyPassword, passwordScore,
  parseCookies, serializeCookie, createSession, readSession, destroySession, destroyAllSessions,
  rateLimit, noteFailure, lockStatus, clearFailures, COOKIE, sign,
};
