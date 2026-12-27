'use strict';
/**
 * Service tokens (v4.0) — «توکن‌های تخصصی و اختصاصی».
 *
 * v3 only knew `read` / `write`. An operator who wants the sales bot, a billing
 * worker or a monitoring agent to talk to the panel could hand out a key that
 * was far too powerful. Service tokens are scoped per capability and per
 * server, so each integration gets exactly one job:
 *
 *   servers:read   servers:write   peers:read   peers:write
 *   sales:read     sales:write     certbot:read certbot:write
 *   metrics:read   backup:write    sub:read     *
 *
 * Tokens are stored hashed (same as API keys) with `kind: 'service'`.
 */
const crypto = require('crypto');
const { nowSec, toInt } = require('./util');

const SCOPES = {
  'servers:read': 'خواندن سرورها (فهرست، وضعیت)',
  'servers:write': 'ساخت/تغییر/حذف سرور و اتصال wg-easy',
  'peers:read': 'خواندن کلاینت‌ها و کانفیگ‌ها',
  'peers:write': 'ساخت/حذف/فعال‌سازی کلاینت',
  'sales:read': 'خواندن فروش، سفارش‌ها و پلن‌ها',
  'sales:write': 'تأیید سفارش، مدیریت پلن و کد تخفیف',
  'certbot:read': 'خواندن وضعیت گواهی',
  'certbot:write': 'صدور و تمدید گواهی',
  'metrics:read': 'خواندن متریک‌ها و سلامت',
  'backup:write': 'تهیهٔ پشتیبان',
  'sub:read': 'دسترسی به لینک‌های اشتراک',
  '*': 'دسترسی کامل (برای اتوماسیون داخلی)',
};

/** Path → capability prefix. Longest match wins. */
const ROUTE_SCOPES = [
  [/^\/api\/v1\/peers|\/api\/peers|\/api\/clients/, 'peers'],
  [/^\/api\/v1\/servers|\/api\/servers/, 'servers'],
  [/^\/api\/v1\/sales|\/api\/sales/, 'sales'],
  [/^\/api\/v1\/certbot|\/api\/certbot|\/api\/tls/, 'certbot'],
  [/^\/api\/v1\/metrics|\/metrics/, 'metrics'],
  [/^\/api\/v1\/backups|\/api\/backups|\/api\/snapshots/, 'backup'],
  [/^\/sub\/|\/qr\//, 'sub'],
];

const hash = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

function prefixFor(prefix) {
  return `${prefix}_${crypto.randomBytes(9).toString('base64url')}`;
}

function ensure(store) {
  if (!Array.isArray(store.doc.apiKeys)) store.doc.apiKeys = [];
  return store.doc.apiKeys;
}

function createServiceToken(store, input = {}) {
  ensure(store);
  const name = String(input.name || '').trim().slice(0, 60) || 'service';
  const requested = Array.isArray(input.scopes) && input.scopes.length ? input.scopes : ['*'];
  const scopes = requested
    .map((scope) => String(scope).trim())
    .filter((scope) => SCOPES[scope])
    .filter((scope, index, all) => all.indexOf(scope) === index);
  if (!scopes.length) {
    throw Object.assign(new Error('هیچ دسترسی معتبری انتخاب نشده است'), { statusCode: 422, code: 'invalid_scopes' });
  }
  const days = toInt(input.expiresInDays, 0);
  const token = prefixFor('pt');
  const record = {
    id: `key_${crypto.randomBytes(4).toString('hex')}`,
    name,
    kind: 'service',
    hash: hash(token),
    prefix: token.slice(0, 11),
    scopes,
    serverId: input.serverId ? String(input.serverId) : '',
    note: String(input.note || '').slice(0, 200),
    createdAt: nowSec(),
    lastUsed: 0,
    revoked: false,
    expiresAt: days > 0 ? nowSec() + days * 86400 : null,
    createdBy: input.actor || 'owner',
  };
  store.doc.apiKeys.push(record);
  store.save(true);
  if (store.audit) {
    store.audit({ action: 'token.create', actor: record.createdBy, target: record.id, detail: scopes.join(',') });
  }
  return { token, record: publicView(record) };
}

function publicView(record) {
  return {
    id: record.id,
    name: record.name,
    kind: record.kind || 'api',
    prefix: record.prefix || '',
    scopes: record.scopes || [],
    scopeLabels: (record.scopes || []).map((scope) => SCOPES[scope] || scope),
    serverId: record.serverId || '',
    note: record.note || '',
    createdAt: record.createdAt,
    lastUsed: record.lastUsed || 0,
    expiresAt: record.expiresAt || null,
    revoked: Boolean(record.revoked),
  };
}

const list = (store) => ensure(store).map(publicView).sort((a, b) => b.createdAt - a.createdAt);

function revoke(store, id) {
  const record = ensure(store).find((row) => row.id === id || row.prefix === id);
  if (!record) return { revoked: false };
  record.revoked = true;
  record.revokedAt = nowSec();
  store.save(true);
  return { revoked: true, id: record.id };
}

const rotate = (store, id, actor = 'owner') => {
  const record = ensure(store).find((row) => row.id === id);
  if (!record) throw Object.assign(new Error('token not found'), { statusCode: 404 });
  const token = prefixFor('pt');
  record.hash = hash(token);
  record.prefix = token.slice(0, 11);
  record.createdAt = nowSec();
  record.revoked = false;
  record.createdBy = actor;
  store.save(true);
  return { token, record: publicView(record) };
};

/* -------------------------------- authorising ------------------------------- */
function capabilityFor(method, pathname) {
  const write = !['GET', 'HEAD', 'OPTIONS'].includes(String(method || 'GET').toUpperCase());
  let family = 'panel';
  for (const [pattern, name] of ROUTE_SCOPES) {
    if (pattern.test(pathname)) { family = name; break; }
  }
  if (family === 'panel') return null; // not scoped: only read/write semantics
  return { family, scope: `${family}:${write ? 'write' : 'read'}` };
}

/**
 * Returns {ok, reason}. Service tokens are restricted to their scopes; plain
 * API keys keep the v3 behaviour (read/write). When the token is bound to one
 * server, only that server's resources are reachable.
 */
function authorise(record, ctx) {
  if (!record || (record.kind !== 'service' && !record.scoped)) return { ok: true };
  const scopes = record.scopes || [];
  if (scopes.includes('*')) return { ok: true };
  const need = capabilityFor(ctx.method, ctx.pathname);
  if (!need) return { ok: true };
  if (scopes.includes(need.scope)) return { ok: true, family: need.family };
  const readFallback = `${need.family}:read`;
  if (need.scope.endsWith(':read') && scopes.includes(readFallback)) return { ok: true };
  return { ok: false, reason: `این توکن دسترسی «${SCOPES[need.scope] || need.scope}» ندارد`, scope: need.scope };
}

/** Enforce per-server binding: /api/servers/<id>/... and ?server= filters. */
function serverAllowed(record, serverId) {
  if (!record || !record.serverId) return true;
  return String(record.serverId) === String(serverId);
}

module.exports = { SCOPES, createServiceToken, list, revoke, rotate, authorise, serverAllowed, publicView, hash, capabilityFor, ROUTE_SCOPES };
