import { randomBytes, createHash, scryptSync, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { query, initDb } from './db';
import { defaultProfile } from './demo';
import type { Profile } from './types';

export const demoMode = () => process.env.DEMO_MODE !== 'false';
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export function normalizePhone(value: string) { const digits = value.replace(/[^0-9]/g, ''); if (/^09\d{9}$/.test(digits)) return '+98' + digits.slice(1); if (/^98\d{10}$/.test(digits)) return '+' + digits; if (/^\+98\d{10}$/.test(value)) return value; return null; }
export function passwordHash(value: string) { const salt = randomBytes(16).toString('hex'); return salt + ':' + scryptSync(value, salt, 64).toString('hex'); }
export function passwordMatches(value: string, stored: string) { const [salt, key] = stored.split(':'); if (!salt || !key) return false; const actual = scryptSync(value, salt, 64); const expected = Buffer.from(key, 'hex'); return actual.length === expected.length && timingSafeEqual(actual, expected); }

export async function currentUser(): Promise<Profile | null> {
  await initDb();
  const token = (await cookies()).get('zirra_session')?.value;
  if (!token) return demoMode() ? defaultProfile : null;
  const rows = await query<{user_id: string; expires_at: string}>('SELECT user_id,expires_at FROM sessions WHERE token=?', [hash(token)]);
  if (!rows[0] || new Date(rows[0].expires_at).getTime() < Date.now()) return demoMode() ? defaultProfile : null;
  const users = await query<{payload: string}>('SELECT payload FROM users WHERE id=?', [rows[0].user_id]);
  if (!users[0]) return null; const user = JSON.parse(users[0].payload); if(user.banned) return null; delete user.passwordHash; return user;
}

export async function requireUser() { const user = await currentUser(); if (!user) throw new Error('UNAUTHORIZED'); return user; }
export async function requireAdmin() { const user = await requireUser(); if (user.role !== 'admin') throw new Error('FORBIDDEN'); return user; }
export async function makeSession(userId: string) {
  const token = randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await query('INSERT INTO sessions (token,user_id,expires_at) VALUES (?,?,?)', [hash(token), userId, expires.toISOString()]);
  (await cookies()).set('zirra_session', token, { httpOnly: true, sameSite: 'lax', secure: process.env.APP_URL?.startsWith('https://') || false, expires, path: '/' });
}
