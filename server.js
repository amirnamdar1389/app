'use strict';
/**
 * Portal — WireGuard control plane.
 * Single process, zero runtime dependencies, HTTP + HTTPS capable.
 */
const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');
const crypto = require('crypto');

const paths = require('./lib/paths');
const { store: getStore, DNS_PRESETS } = require('./lib/store');
const auth = require('./lib/auth');
const httpLib = require('./lib/http');
const apiCore = require('./lib/api-core');
const apiAdmin = require('./lib/api-admin');
const sub = require('./lib/sub');
const selfservice = require('./lib/selfservice');
const apiExtras = require('./lib/api-extras');
const apiPro = require('./lib/api-pro');
const apiV4 = require('./lib/api-v4');
const serviceTokens = require('./lib/service-tokens');
const ops = require('./lib/ops');
const prometheus = require('./lib/prometheus');
const openapi = require('./lib/openapi');
const wg = require('./lib/wg');
const svc = require('./lib/peers');
const { createScheduler } = require('./lib/scheduler');
const util = require('./lib/util');
const { nowSec } = require('./lib/util');

const { Router, parseUrl, clientIp, ok, fail, send, serveStatic, hash } = httpLib;

const store = getStore();
const router = new Router();
const startedAt = nowSec();
const bootStamp = Date.now();

/* ---------------------------------- logging --------------------------------- */
const logFile = path.join(paths.LOG_DIR, 'portal.log');
function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.join(' ')}`;
  console.log(line);
  try {
    if (fs.statSync(logFile).size > 5 * 1024 * 1024) fs.truncateSync(logFile, 0);
  } catch { /* first write */ }
  try {
    fs.appendFileSync(logFile, `${line}\n`, { mode: 0o640 });
  } catch { /* not writable */ }
}

/* ----------------------------------- routes --------------------------------- */
apiCore.register(router, store);
apiAdmin.register(router, store);
apiExtras.register(router, store);
apiPro.register(router, store);
apiV4.register(router, store);

router.get('/healthz', (ctx) => ok(ctx.res, { status: 'ok', uptime: nowSec() - startedAt, version: paths.version }), { auth: 'public' });
router.get('/api/openapi.json', (ctx) => ok(ctx.res, { spec: openapi.spec(store) }), { auth: 'public' });
router.get('/openapi.json', (ctx) => httpLib.sendJson(ctx.res, 200, openapi.spec(store)));
router.get('/api/v1/subscriptions', (ctx) => ok(ctx.res, {
  subscriptions: store.doc.peers.map((p) => ({
    id: p.id, name: p.name, url: svc.subscriptionUrl(store, p), token: p.subToken,
  })),
}));

/* ------------------------------ api v1 mapping ------------------------------ */
const V1_MAP = {
  '/api/v1/peers': '/api/peers',
  '/api/v1/servers': '/api/servers',
  '/api/v1/stats': '/api/dashboard',
  '/api/v1/health': '/api/health',
  '/api/v1/audit': '/api/audit',
  '/api/v1/system': '/api/system',
  '/api/v1/subs': '/api/v1/subscriptions',
  '/api/v1/subscriptions': '/api/v1/subscriptions',
  // v3.7 surface
  '/api/v1/insights': '/api/reports/overview',
  '/api/v1/reports/top': '/api/reports/top',
  '/api/v1/reports/revenue': '/api/reports/revenue',
  '/api/v1/selfcheck': '/api/system/selfcheck',
  '/api/v1/runtime': '/api/system/runtime',
  '/api/v1/backups': '/api/backups',
  '/api/v1/templates': '/api/templates',
  '/api/v1/security': '/api/security/policy',
};

function mapV1(pathname) {
  if (V1_MAP[pathname]) return V1_MAP[pathname];
  const m = pathname.match(/^\/api\/v1\/(peers|servers)\/(.+)$/);
  if (m) return `/api/${m[1]}/${m[2]}`;
  return null;
}

/* ------------------------------ authentication ------------------------------ */
function resolveAuth(ctx) {
  const cookies = auth.parseCookies(ctx.req.headers.cookie);
  const token = cookies[auth.COOKIE];
  if (token) {
    const session = auth.readSession(store, token);
    if (session && ops.sessionIdleExpired(store, session.session)) {
      auth.destroySession(store, session.session.sid);
      return;
    }
    if (session) {
      ctx.auth = { type: 'session', session: session.session };
      ctx.csrfToken = auth.sign(`csrf:${session.session.sid}`);
      return;
    }
  }
  const header = String(ctx.req.headers.authorization || '');
  const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const apiKey = bearer || String(ctx.req.headers['x-api-key'] || '').trim();
  if (apiKey) {
    const digest = hash(apiKey);
    const record = store.doc.apiKeys.find((k) => k.hash === digest && !k.revoked);
    if (record && (!record.expiresAt || record.expiresAt > nowSec()) && store.settings.api.enabled) {
      record.lastUsed = nowSec();
      ctx.auth = { type: 'api', key: record };
    }
  }
}

function requireAuth(ctx, level) {
  if (level === 'public') return true;
  if (!ctx.auth) {
    fail(ctx.res, 401, 'unauthorized', 'authentication required');
    return false;
  }
  if (ctx.auth.type === 'api') {
    // v4 service tokens: capability scopes + optional single-server binding
    const decision = serviceTokens.authorise(ctx.auth.key, ctx);
    if (!decision.ok) {
      fail(ctx.res, 403, 'scope_denied', decision.reason);
      return false;
    }
    if (ctx.auth.key.serverId) {
      const candidate = (ctx.params && (ctx.params.id || ctx.params.serverId)) || ctx.query.get('server') || '';
      const isServerScoped = /^\/api\/(v1\/)?servers\//.test(ctx.pathname);
      if (candidate && isServerScoped && !serviceTokens.serverAllowed(ctx.auth.key, candidate)) {
        fail(ctx.res, 403, 'scope_denied', 'این توکن فقط به یک سرور مشخص دسترسی دارد');
        return false;
      }
    }
  }
  if (level === 'write' && ctx.auth.type === 'api' && ctx.auth.key.kind !== 'service' && !ctx.auth.key.scopes.includes('write')) {
    fail(ctx.res, 403, 'forbidden', 'this API key is read-only');
    return false;
  }
  if (level === 'owner' && !store.owner) {
    fail(ctx.res, 409, 'setup_required', 'panel is not initialised yet');
    return false;
  }
  return true;
}

function csrfOk(ctx) {
  if (!ctx.auth || ctx.auth.type !== 'session') return true;
  if (['GET', 'HEAD', 'OPTIONS'].includes(ctx.method)) return true;
  const origin = ctx.req.headers.origin;
  if (!origin) return true; // non-browser client (curl, mobile app)
  try {
    const originHost = new URL(origin).host;
    const hostHeader = String(ctx.req.headers['x-forwarded-host'] || ctx.req.headers.host || '');
    return originHost === hostHeader || hostHeader === '';
  } catch {
    return false;
  }
}


/** CIDR/address match used by the panel IP allowlist (IPv4 + IPv6 prefixes). */
function ipAllowed(ip, list) {
  const value = util.normaliseIp(ip);
  if (value === '127.0.0.1' || value === '::1') return true; // never lock out the host itself
  for (const entryRaw of list) {
    const entry = String(entryRaw || '').trim();
    if (!entry) continue;
    if (!entry.includes('/')) {
      if (util.normaliseIp(entry) === value) return true;
      continue;
    }
    const [base, bitsRaw] = entry.split('/');
    const bits = Number(bitsRaw);
    if (value.includes(':')) {
      const a = util.expandV6(value);
      const b = util.expandV6(base);
      if (!a || !b || !Number.isFinite(bits)) continue;
      const aBits = a.map((h) => Number.parseInt(h, 16).toString(2).padStart(16, '0')).join('');
      const bBits = b.map((h) => Number.parseInt(h, 16).toString(2).padStart(16, '0')).join('');
      if (aBits.slice(0, bits) === bBits.slice(0, bits)) return true;
    } else {
      const parsed = util.parseCidr(entry);
      const asInt = util.ipToInt(value);
      if (!parsed || asInt === null) continue;
      if (((asInt & parsed.mask) >>> 0) === parsed.base) return true;
    }
  }
  return false;
}

/* --------------------------------- dispatch --------------------------------- */
/**
 * Every HTML page gets the running version stamped into it, so upgrading the
 * panel invalidates cached JS/CSS immediately (this is what caused the
 * "Next button does nothing" wizard bug after an upgrade).
 */
function injectVersion(html, pathname) {
  if (!/\.html$|\/$/.test(pathname) && pathname !== '/index.html') return html;
  return String(html)
    .replace(/__PORTAL_VERSION__/g, paths.version)
    .replace(/__PORTAL_BUILD__/g, String(Number(process.env.PORTAL_BUILD_TS) || bootStamp));
}

async function handleRequest(req, res) {
  const started = Date.now();
  const { pathname, query } = parseUrl(req);
  const ip = ops.clientIp(req, store.settings.security.trustedProxies || []) || clientIp(req);
  const method = (req.method || 'GET').toUpperCase();
  const secure = Boolean(req.socket.encrypted) || String(req.headers['x-forwarded-proto'] || '') === 'https';

  const ctx = {
    req, res, pathname, query, ip, method, secure,
    params: {}, auth: null,
    body: async () => {
      if (ctx._body) return ctx._body;
      ctx._body = await httpLib.parseJsonBody(req);
      return ctx._body;
    },
    json: (payload, status = 200) => send(res, status, JSON.stringify(payload), { 'content-type': 'application/json; charset=utf-8' }),
    html: (markup, status = 200) => send(res, status, markup, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex',
    }),
  };

  res.setHeader('referrer-policy', 'same-origin');
  res.setHeader('x-frame-options', 'SAMEORIGIN');
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('permissions-policy', 'geolocation=(), microphone=(), camera=()');
  if (store.settings.security.hsts !== false && secure) {
    res.setHeader('strict-transport-security', 'max-age=31536000; includeSubDomains');
  }
  if (store.settings.security.csp !== false) {
    res.setHeader('content-security-policy', [
      "default-src 'self'",
      "img-src 'self' data: blob:",
      "style-src 'self' 'unsafe-inline'",
      "script-src 'self'",
      "font-src 'self'",
      "connect-src 'self'",
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '));
  }

  try {
    // CORS for the public API (API key clients only — cookies are never cross-origin here)
    if (pathname.startsWith('/api/v1/')) {
      res.setHeader('access-control-allow-origin', '*');
      res.setHeader('access-control-allow-headers', 'authorization,content-type,x-api-key');
      res.setHeader('access-control-allow-methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      if (method === 'OPTIONS') return send(res, 204, '');
    }

    // subscriptions: /sub/<token>
    if (pathname.startsWith('/sub/')) {
      if (!store.settings.subscription.enabled) return send(res, 404, '# subscriptions are disabled\n', { 'content-type': 'text/plain' });
      const token = pathname.split('/')[2] || '';
      return sub.handleSubscription(ctx, store, token);
    }

    // self-service page and expiring config links
    if (pathname.startsWith('/me/')) {
      return selfservice.handleMe(ctx, store, pathname.split('/')[2] || '');
    }
    if (pathname.startsWith('/l/')) {
      return selfservice.handleLink(ctx, store, pathname.split('/')[2] || '');
    }

    // Prometheus metrics (optional bearer token from settings.api.metricsToken)
    if (pathname === '/metrics') {
      const expected = (store.settings.api && store.settings.api.metricsToken) || '';
      if (expected) {
        const header = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        const given = header || String(req.headers['x-metrics-token'] || '');
        if (given !== expected) return send(res, 401, 'unauthorized\n', { 'content-type': 'text/plain' });
      }
      return send(res, 200, prometheus.render(store, startedAt), {
        'content-type': 'text/plain; version=0.0.4; charset=utf-8',
        'cache-control': 'no-store',
      });
    }

    // the OpenAPI document is also served at the conventional root path
    if (pathname === '/openapi.json') {
      return httpLib.sendJson(res, 200, openapi.spec(store));
    }

    // static assets
    if (pathname.startsWith('/vendor/')) {
      return serveStatic(req, res, paths.VENDOR_DIR, pathname.replace('/vendor', ''));
    }
    if (pathname.startsWith('/assets/')) {
      // assets never fall back to index.html — a missing file is a real 404
      return serveStatic(req, res, paths.WEB_DIR, pathname);
    }
    if (pathname.startsWith('/api/') || pathname.startsWith('/tg/')) {
      resolveAuth(ctx);

      const allowlist = store.settings.security.allowedCidrs || [];
      if (allowlist.length && !ipAllowed(ip, allowlist)) {
        return fail(res, 403, 'ip_blocked', 'this address is not allowed to reach the panel');
      }
      if (store.settings.maintenance.mode && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
        const isOwnerSession = ctx.auth && ctx.auth.type === 'session';
        if (!isOwnerSession) {
          return fail(res, 503, 'maintenance', store.settings.maintenance.notice || 'the panel is in maintenance mode');
        }
      }
      let target = pathname;
      let remapped = false;
      if (pathname.startsWith('/api/v1/')) {
        const mapped = mapV1(pathname);
        if (!mapped) return fail(res, 404, 'not_found', `unknown v1 endpoint: ${pathname}`);
        target = mapped;
        remapped = true;
      }
      const match = router.match(method, target) || (method === 'HEAD' ? router.match('GET', target) : null);
      if (!match) return fail(res, 404, 'not_found', `no route for ${method} ${target}`);

      ctx.params = match.params;
      const mutating = !['GET', 'HEAD', 'OPTIONS'].includes(method);
      const opts = match.route.opts || {};
      const level = opts.auth === 'public' ? 'public' : (mutating ? 'write' : 'api');
      if (!requireAuth(ctx, level)) return;
      if (!csrfOk(ctx)) return fail(res, 403, 'csrf', 'cross-origin state change rejected');

      const limit = auth.rateLimit(`api:${ip}`, 600, 60);
      if (!limit.ok) return fail(res, 429, 'rate_limited', 'too many requests');

      if (remapped) res.setHeader('x-portal-api', 'v1');
      return await match.route.handler(ctx);
    }

    if (method !== 'GET' && method !== 'HEAD') {
      return send(res, 405, 'method not allowed', { 'content-type': 'text/plain' });
    }
    const hasExtension = /\.[a-z0-9]{1,8}$/i.test(pathname);
    return serveStatic(req, res, paths.WEB_DIR, pathname, { spa: !hasExtension, transform: injectVersion });
  } catch (err) {
    const status = err.statusCode || 500;
    if (status >= 500) {
      log('ERROR', `${method} ${pathname}`, err.stack || err.message);
      ops.recordError({ path: pathname, method, message: err.message, stack: err.stack });
    }
    if (!res.writableEnded) fail(res, status, status === 500 ? 'internal_error' : 'bad_request', err.message || 'unexpected error');
    return null;
  } finally {
    try {
      ops.recordRequest({
        method, path: pathname, status: res.statusCode || 0, ms: Date.now() - started,
        ip, kind: pathname.startsWith('/api/') ? 'api' : 'web',
      });
    } catch { /* telemetry must never break a request */ }
  }
}

/* ------------------------------- TLS bootstrap ------------------------------ */
function ensureCertificate() {
  const certFile = process.env.PORTAL_TLS_CERT || path.join(paths.TLS_DIR, 'portal.crt');
  const keyFile = process.env.PORTAL_TLS_KEY || path.join(paths.TLS_DIR, 'portal.key');
  if (fs.existsSync(certFile) && fs.existsSync(keyFile)) {
    return { cert: fs.readFileSync(certFile), key: fs.readFileSync(keyFile), certFile, keyFile };
  }
  return null;
}

function selfSigned(domain) {
  const { execFileSync } = require('child_process');
  const certFile = path.join(paths.TLS_DIR, 'portal.crt');
  const keyFile = path.join(paths.TLS_DIR, 'portal.key');
  try {
    fs.mkdirSync(paths.TLS_DIR, { recursive: true, mode: 0o700 });
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-days', '825', '-nodes',
      '-keyout', keyFile, '-out', certFile,
      '-subj', `/CN=${domain || 'portal.local'}`,
      '-addext', `subjectAltName=DNS:${domain || 'portal.local'},DNS:localhost,IP:127.0.0.1`,
    ], { stdio: 'ignore', timeout: 60000 });
    fs.chmodSync(keyFile, 0o600);
    log('tls', `generated self-signed certificate for ${domain || 'portal.local'}`);
    return true;
  } catch (err) {
    log('tls', `self-signed generation skipped: ${err.message}`);
    return false;
  }
}

/* ---------------------------------- startup --------------------------------- */
async function main() {
  const info = await wg.detect(true);
  log('boot', `Portal v${paths.version} · data=${paths.DATA_DIR} · mode=${info.mode}${info.reason ? ` (${info.reason})` : ''}`);

  const wantTls = store.settings.panelTls && String(process.env.PORTAL_TLS || '1') !== '0';
  let tls = ensureCertificate();
  if (wantTls && !tls && String(process.env.PORTAL_TLS_AUTOGEN || '1') === '1') {
    if (selfSigned(store.settings.publicHost || store.settings.domain)) tls = ensureCertificate();
  }

  const port = Number(process.env.PORTAL_PORT || process.env.PORT || store.settings.panelPort || 443);
  const host = process.env.PORTAL_BIND || '0.0.0.0';

  const server = tls
    ? https.createServer({ cert: tls.cert, key: tls.key, minVersion: 'TLSv1.2' }, wrap)
    : http.createServer(wrap);

  function wrap(req, res) {
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      if (req.url.startsWith('/api') || req.url.startsWith('/sub') || res.statusCode >= 400) {
        log('http', `${req.method} ${req.url} ${res.statusCode} ${ms.toFixed(1)}ms`);
      }
    });
    handleRequest(req, res).catch((err) => {
      log('ERROR', 'dispatch', err.stack || err.message);
      if (!res.writableEnded) send(res, 500, 'internal error', { 'content-type': 'text/plain' });
    });
  }

  server.keepAliveTimeout = 65000;
  server.headersTimeout = 70000;
  server.on('clientError', (err, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
  });

  server.listen(port, host, () => {
    const scheme = tls ? 'https' : 'http';
    log('listen', `${scheme}://${host}:${port} (panel "${store.settings.branding.panelName}")`);
    if (!store.owner) log('setup', 'first run detected — open the panel to complete the owner wizard');
  });

  server.on('error', (err) => {
    log('ERROR', `listen failed on port ${port}: ${err.message}`);
    if (err.code === 'EACCES') {
      log('hint', `port ${port} requires root; try PORTAL_PORT=8443 or run as root`);
    }
    process.exitCode = 1;
  });

  const scheduler = createScheduler(store);
  scheduler.start();
  ops.startLagSampler();

  const shutdown = (signal) => {
    log('shutdown', `${signal} received`);
    scheduler.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 4000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    log('ERROR', 'unhandledRejection', String(reason));
    ops.recordError({ path: 'process', method: 'PROMISE', message: String(reason), stack: (reason && reason.stack) || '' });
  });
  process.on('uncaughtException', (err) => {
    log('ERROR', 'uncaughtException', err.stack || err.message);
    ops.recordError({ path: 'process', method: 'THROW', message: err.message, stack: err.stack });
  });

  // export for tests
  main.server = server;
}

if (require.main === module) {
  main();
}

module.exports = { main, handleRequest, store, router, DNS_PRESETS };
