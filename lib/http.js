'use strict';
const util = require('./util');
/** Tiny HTTP toolkit: router, JSON body parsing, static file serving, helpers. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

function mimeOf(file) {
  return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

/** Strip the proxy prefix and normalise the request path. */
function parseUrl(req) {
  const raw = req.url || '/';
  const url = new URL(raw, 'http://localhost');
  let pathname = decodeURIComponent(url.pathname);
  if (pathname.length > 1 && pathname.endsWith('/')) pathname = pathname.replace(/\/+$/, '');
  return { url, pathname, query: url.searchParams };
}

const TRUST_PROXY = /^(1|true|yes|on)$/i.test(String(process.env.PORTAL_TRUST_PROXY || ''));

/**
 * Real client address.
 *
 * Forwarding headers are only honoured when the TCP peer is a proxy we trust:
 * loopback (nginx/caddy on the same host), a Cloudflare edge (orange cloud) or
 * when PORTAL_TRUST_PROXY=1 is set explicitly. Accepting them unconditionally
 * would let anyone spoof audit-log IPs and dodge the login rate limiter.
 */
function clientIp(req) {
  const peer = util.normaliseIp((req.socket && req.socket.remoteAddress) || '');
  const trusted = TRUST_PROXY || util.isLoopbackIp(peer) || util.isCloudflareIp(peer);
  if (!trusted) return peer;

  const cf = req.headers['cf-connecting-ip'];
  if (typeof cf === 'string' && cf.trim()) return util.normaliseIp(cf.trim());
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return util.normaliseIp(fwd.split(',')[0].trim());
  const real = req.headers['x-real-ip'];
  if (typeof real === 'string' && real.trim()) return util.normaliseIp(real.trim());
  return peer;
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function parseJsonBody(req) {
  const buf = await readBody(req);
  if (!buf.length) return {};
  const text = buf.toString('utf8');
  try {
    const parsed = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    // accept urlencoded form payloads too
    if (/^[^=&\s]+=[^&]*/.test(text)) {
      const out = {};
      for (const [k, v] of new URLSearchParams(text)) out[k] = v;
      return out;
    }
    throw Object.assign(new Error('invalid JSON body'), { statusCode: 400 });
  }
}

function send(res, status, body, headers = {}) {
  if (res.writableEnded) return;
  const buffer = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ''), 'utf8');
  res.writeHead(status, {
    'content-length': buffer.length,
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  res.end(buffer);
}

function sendJson(res, status, payload, headers = {}) {
  send(res, status, JSON.stringify(payload), {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
}

function ok(res, data, status = 200, extra = {}) {
  sendJson(res, status, { ok: true, ...(data && typeof data === 'object' ? data : { data }) }, extra);
}

function fail(res, status, code, message, extra = {}) {
  sendJson(res, status, { ok: false, error: { code, message }, ...extra });
}

/* ---------------------------------- router --------------------------------- */
class Router {
  constructor() {
    this.routes = [];
  }

  add(method, pattern, handler, opts = {}) {
    const keys = [];
    const regex = new RegExp(`^${pattern
      .replace(/\/+$/, '')
      .replace(/[.+*?^${}()|[\]\\]/g, '\\$&')
      .replace(/\\\*/g, '.*')
      .replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, (_, key) => {
        keys.push(key);
        return '([^/]+)';
      })}$`);
    this.routes.push({ method, pattern, regex, keys, handler, opts });
    return this;
  }

  get(p, h, o) { return this.add('GET', p, h, o); }
  post(p, h, o) { return this.add('POST', p, h, o); }
  patch(p, h, o) { return this.add('PATCH', p, h, o); }
  put(p, h, o) { return this.add('PUT', p, h, o); }
  delete(p, h, o) { return this.add('DELETE', p, h, o); }

  match(method, pathname) {
    for (const route of this.routes) {
      if (route.method !== method) continue;
      const m = pathname.match(route.regex);
      if (!m) continue;
      const params = {};
      route.keys.forEach((key, i) => { params[key] = m[i + 1]; });
      return { route, params };
    }
    return null;
  }
}

/* --------------------------------- static ---------------------------------- */
const etagCache = new Map();

function serveStatic(req, res, rootDir, pathname, opts = {}) {
  const rel = pathname.replace(/^\/+/, '');
  const resolved = path.resolve(rootDir, rel || 'index.html');
  if (!resolved.startsWith(path.resolve(rootDir))) {
    return send(res, 403, 'forbidden', { 'content-type': 'text/plain' });
  }
  let stat;
  try {
    stat = fs.statSync(resolved);
  } catch {
    // SPA fallback
    if (opts.spa) return serveStatic(req, res, rootDir, '/index.html', { ...opts, spa: false });
    return send(res, 404, 'not found', { 'content-type': 'text/plain' });
  }
  if (stat.isDirectory()) return serveStatic(req, res, rootDir, `${pathname}/index.html`, opts);

  const etag = `W/"${stat.size.toString(16)}-${stat.mtimeMs.toString(16)}"`;
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { etag }).end();
    return null;
  }
  try {
    let data = fs.readFileSync(resolved);
    const mime = mimeOf(resolved);
    // code and markup must never be sticky after an upgrade; media may cache hard
    const isCode = /\.(js|css|html|json|webmanifest|txt)$/i.test(resolved);
    const cache = pathname.startsWith('/assets/')
      ? (isCode ? 'no-cache' : 'public, max-age=604800')
      : 'no-cache';
    if (opts.transform && /text|json|javascript|xml/i.test(mime)) {
      data = Buffer.from(opts.transform(data.toString('utf8'), pathname));
    }
    res.writeHead(200, {
      'content-type': mime,
      'content-length': data.length,
      etag,
      'cache-control': cache,
      'x-content-type-options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
    return null;
  } catch {
    return send(res, 500, 'read error', { 'content-type': 'text/plain' });
  }
}

function hash(input) {
  return crypto.createHash('sha256').update(String(input)).digest('hex');
}

module.exports = {
  Router, parseUrl, clientIp, readBody, parseJsonBody,
  send, sendJson, ok, fail, serveStatic, mimeOf, hash,
};
