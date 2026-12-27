'use strict';
const crypto = require('node:crypto');

const now = () => new Date().toISOString();
const uid = (p = '') => p + crypto.randomUUID().replace(/-/g, '').slice(0, 24);
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const APP_SECRET = () => process.env.APP_SECRET || 'dev-secret-change-in-production';

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pw), salt, 64);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}
function verifyPassword(pw, stored) {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const [, saltHex, keyHex] = stored.split('$');
  const key = crypto.scryptSync(String(pw), Buffer.from(saltHex, 'hex'), 64);
  const expected = Buffer.from(keyHex, 'hex');
  return crypto.timingSafeEqual(key, expected);
}
function encryptText(plain) {
  if (plain == null || plain === '') return '';
  const key = crypto.createHash('sha256').update(APP_SECRET()).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return `enc1:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${enc.toString('hex')}`;
}
function decryptText(stored) {
  if (!stored) return '';
  if (!stored.startsWith('enc1:')) return stored;
  try {
    const [, ivHex, tagHex, dataHex] = stored.split(':');
    const key = crypto.createHash('sha256').update(APP_SECRET()).digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
  } catch { return ''; }
}
// Minimal HS256 JWT (no external dependency)
const b64url = (buf) => Buffer.from(buf).toString('base64url');
function signJwt(payload, secret, ttlSec = 60 * 60 * 24 * 30) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const body = { ...payload, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + ttlSec };
  const data = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(body))}`;
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}
function verifyJwt(token, secret) {
  try {
    const [h, p, s] = String(token).split('.');
    if (!h || !p || !s) return null;
    const expected = crypto.createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected))) return null;
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}
// TOTP (RFC 6238) with stdlib — manual base32 (Buffer encoding varies by Node build)
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32encode(buf) {
  let out = '', bits = 0, val = 0;
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function b32decode(str) {
  const clean = String(str).toUpperCase().replace(/=+$/, '');
  let bits = 0, val = 0; const bytes = [];
  for (const ch of clean) { const idx = B32.indexOf(ch); if (idx < 0) continue; val = (val << 5) | idx; bits += 5; if (bits >= 8) { bytes.push((val >>> (bits - 8)) & 0xff); bits -= 8; } }
  return Buffer.from(bytes);
}
function totpCode(secretBase32 = null, window = 0) {
  const secret = secretBase32 || b32encode(crypto.randomBytes(20));
  const counter = Math.floor(Date.now() / 30000) + window;
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const key = b32decode(secret);
  const hmac = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = hmac[19] & 0xf;
  const binary = ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) | ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff);
  return { code: String(binary % 1000000).padStart(6, '0'), secret };
}
function verifyTotp(code, secret) {
  if (!secret || !code) return false;
  for (const w of [-1, 0, 1]) if (totpCode(secret, w).code === String(code).padStart(6, '0')) return true;
  return false;
}
function normalizePhone(raw) {
  if (!raw) return null;
  let p = String(raw).replace(/[\s\-()]/g, '');
  if (p.startsWith('+98')) p = '0' + p.slice(3);
  else if (p.startsWith('989')) p = '0' + p.slice(2);
  else if (p.startsWith('+')) return p;
  return p;
}
const isValidPhone = (p) => /^(\+?\d{10,15}|09\d{9})$/.test(normalizePhone(p) || '');
const isValidUsername = (u) => /^[a-zA-Z0-9_]{3,32}$/.test(u || '');
const clientIp = (req) => (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
function parseJson(s, fallback) { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } }
const safeUser = (u) => u && ({
  id: u.id, phone: u.phone, email: u.email, username: u.username, display_name: u.display_name,
  bio: u.bio, avatar_url: u.avatar_url, role: u.role, status: u.status, is_verified: !!u.is_verified,
  twofa_enabled: !!u.twofa_enabled, created_at: u.created_at, last_seen_at: u.last_seen_at,
  profile_complete: !!(u.display_name && u.username),
});
module.exports = { now, uid, sha256, hashPassword, verifyPassword, encryptText, decryptText, signJwt, verifyJwt, totpCode, verifyTotp, normalizePhone, isValidPhone, isValidUsername, clientIp, parseJson, safeUser };
