import crypto from 'node:crypto';

const SECRET = () => process.env.JWT_SECRET || 'onegram-dev-secret-change-in-production';
const b64url = (buf) => Buffer.from(buf).toString('base64url');

// ─── Password hashing (scrypt, no external deps) ─────────────────────────────
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 64).toString('hex');
  return `s2$${salt}$${hash}`;
}
export function verifyPassword(pw, stored) {
  try {
    const [, salt, hash] = String(stored).split('$');
    if (!salt || !hash) return false;
    const a = Buffer.from(hash, 'hex');
    const b = crypto.scryptSync(String(pw), salt, 64);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch { return false; }
}
export function hashCode(value) {
  return crypto.createHash('sha256').update(`${SECRET()}:${value}`).digest('hex');
}

// ─── Signed tokens (HMAC-SHA256, JWT-shaped) ──────────────────────────────────
export function signToken(payload, ttlSec = 60 * 60 * 24 * 30) {
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec, iat: Math.floor(Date.now() / 1000) }));
  const sig = crypto.createHmac('sha256', SECRET()).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}
export function verifyToken(token) {
  try {
    const [head, body, sig] = String(token || '').split('.');
    if (!head || !body || !sig) return null;
    const expect = crypto.createHmac('sha256', SECRET()).update(`${head}.${body}`).digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}

// ─── Cookies ──────────────────────────────────────────────────────────────────
export const COOKIE_NAME = 'onegram_session';
export function sessionCookie(token) {
  const secure = process.env.SITE_URL?.startsWith('https://') ? '; Secure' : '';
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}${secure}`;
}
export function clearCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}
export function parseCookies(req) {
  const raw = req.headers.get('cookie') || '';
  const out = {};
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
export function getBearer(req) {
  const h = req.headers.get('authorization') || '';
  return h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : null;
}
export function newSessionId() { return crypto.randomBytes(18).toString('hex'); }
export function randomFilename(ext) {
  return `${Date.now().toString(36)}-${crypto.randomBytes(9).toString('hex')}${ext || ''}`;
}
export function clientIp(req) {
  return (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || '';
}
export function userAgent(req) { return (req.headers.get('user-agent') || '').slice(0, 300); }
