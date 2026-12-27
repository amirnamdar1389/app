'use strict';
/**
 * wg-easy backend driver (v4.0).
 *
 * Portal can drive a remote **wg-easy** instance instead of the local
 * WireGuard installation. That is the practical answer for hosts where the
 * kernel module / wg-quick is unavailable (containers, NAT-limited VPS) or
 * where the operator already runs wg-easy in Docker.
 *
 * Supported API surface (wg-easy 13/14/15 and compatible forks):
 *   POST   /api/session                     { password } -> cookie
 *   GET    /api/wireguard/client            list clients
 *   POST   /api/wireguard/client            { name } create
 *   DELETE /api/wireguard/client/:id
 *   GET    /api/wireguard/client/:id/configuration   (text/plain .conf)
 *   GET    /api/wireguard/client/:id/qrcode.svg
 *   POST   /api/wireguard/client/:id/enable|disable
 *
 * Authentication: an API token (`Authorization: Bearer …`) is preferred, the
 * legacy password login is supported as a fallback and cached per instance.
 */
const http = require('http');
const https = require('https');

const sessions = new Map(); // instance key -> { cookie, at }

class WgEasyError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'WgEasyError';
    this.status = status || 0;
    this.statusCode = 502;
  }
}

function instance(config = {}) {
  const url = String(config.url || '').trim().replace(/\/+$/, '');
  if (!url) throw new WgEasyError('wg-easy URL is missing');
  if (!/^https?:\/\//i.test(url)) throw new WgEasyError('wg-easy URL must start with http:// or https://');
  return {
    url,
    token: String(config.token || ''),
    password: String(config.password || ''),
    insecure: config.insecure !== false, // homelab instances usually use self-signed TLS
  };
}

function request(cfg, { method = 'GET', path, body, headers = {}, raw = false, timeout = 12000 }) {
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = new URL(`${cfg.url}${path}`);
    } catch (err) {
      reject(new WgEasyError(`invalid wg-easy URL: ${err.message}`));
      return;
    }
    const lib = target.protocol === 'https:' ? https : http;
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const finalHeaders = {
      accept: raw ? '*/*' : 'application/json',
      'user-agent': 'Portal-Panel',
      ...headers,
    };
    if (payload) {
      finalHeaders['content-type'] = finalHeaders['content-type'] || 'application/json';
      finalHeaders['content-length'] = payload.length;
    }
    if (cfg.token) finalHeaders.authorization = `Bearer ${cfg.token}`;

    const req = lib.request({
      hostname: target.hostname,
      port: target.port || (target.protocol === 'https:' ? 443 : 80),
      path: `${target.pathname}${target.search}`,
      method,
      headers: finalHeaders,
      timeout,
      rejectUnauthorized: !cfg.insecure,
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        const text = buffer.toString('utf8');
        const status = res.statusCode || 0;
        if (status === 204) return resolve({ status, text: '', headers: res.headers, buffer });
        if (status >= 400) {
          let message = text.slice(0, 300);
          try {
            const parsed = JSON.parse(text);
            message = parsed.message || parsed.error || message;
          } catch { /* plain text */ }
          return reject(new WgEasyError(`wg-easy ${method} ${path} → ${status}: ${message || 'request failed'}`, status));
        }
        if (raw) return resolve({ status, text, headers: res.headers, buffer });
        try {
          return resolve({ status, json: text ? JSON.parse(text) : {}, text, headers: res.headers, buffer });
        } catch {
          return resolve({ status, json: null, text, headers: res.headers, buffer });
        }
      });
    });
    req.on('timeout', () => {
      req.destroy();
      reject(new WgEasyError('wg-easy did not answer in time (is the container reachable?)'));
    });
    req.on('error', (err) => {
      reject(new WgEasyError(`cannot reach wg-easy: ${err.message}`));
    });
    if (payload) req.write(payload);
    req.end();
  });
}

function cookieFrom(headers) {
  const raw = headers && headers['set-cookie'];
  if (!raw) return '';
  const list = Array.isArray(raw) ? raw : [raw];
  const parts = list.map((line) => String(line).split(';')[0]).filter(Boolean);
  return parts.join('; ');
}

async function login(cfg) {
  if (!cfg.password) throw new WgEasyError('wg-easy needs either an API token or the admin password');
  const key = `${cfg.url}|${cfg.password}`;
  const cached = sessions.get(key);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.cookie;
  const res = await request(cfg, { method: 'POST', path: '/api/session', body: { password: cfg.password } });
  const cookie = cookieFrom(res.headers);
  if (!cookie) throw new WgEasyError('wg-easy accepted the login but returned no session cookie');
  sessions.set(key, { cookie, at: Date.now() });
  return cookie;
}

async function call(config, options) {
  const cfg = instance(config);
  const attempt = async (withCookie) => {
    const headers = { ...(options.headers || {}) };
    if (withCookie) headers.cookie = withCookie;
    return request(cfg, { ...options, headers });
  };
  // a token is preferred; fall back to password login on 401/403
  if (cfg.token) {
    try {
      return await attempt('');
    } catch (err) {
      if (!cfg.password || ![401, 403].includes(err.status)) throw err;
    }
  }
  const cookie = await login(cfg);
  return attempt(cookie);
}

/* ---------------------------------- public ---------------------------------- */
async function ping(config) {
  const started = Date.now();
  const res = await call(config, { path: '/api/wireguard/client' });
  const clients = Array.isArray(res.json) ? res.json : (res.json && res.json.clients) || [];
  return {
    ok: true,
    latencyMs: Date.now() - started,
    clients: clients.length,
    version: String((res.headers && (res.headers['x-powered-by'] || res.headers.server)) || 'wg-easy'),
  };
}

function normaliseClient(row) {
  return {
    id: String(row.id || ''),
    name: row.name || row.publicKey || '',
    publicKey: row.publicKey || '',
    address: row.address || row.ipv4Address || '',
    enabled: row.enabled !== false,
    latestHandshakeAt: row.latestHandshakeAt || null,
    transferRx: Number(row.transferRx) || 0,
    transferTx: Number(row.transferTx) || 0,
    persistentKeepalive: row.persistentKeepalive || null,
  };
}

async function listClients(config) {
  const res = await call(config, { path: '/api/wireguard/client' });
  const rows = Array.isArray(res.json) ? res.json : (res.json && (res.json.clients || res.json.data)) || [];
  return rows.map(normaliseClient);
}

async function createClient(config, name) {
  const res = await call(config, { method: 'POST', path: '/api/wireguard/client', body: { name } });
  const created = res.json || {};
  const client = normaliseClient(created.client || created);
  if (!client.id) {
    // some versions answer 200 without a body — look the client up by name
    const all = await listClients(config);
    const match = all.find((row) => row.name === name);
    if (match) return match;
  }
  return client;
}

async function deleteClient(config, id) {
  await call(config, { method: 'DELETE', path: `/api/wireguard/client/${encodeURIComponent(id)}` });
  return { deleted: id };
}

async function setEnabled(config, id, enabled) {
  await call(config, { method: 'POST', path: `/api/wireguard/client/${encodeURIComponent(id)}/${enabled ? 'enable' : 'disable'}` });
  return { id, enabled };
}

async function clientConfig(config, id) {
  const res = await call(config, { path: `/api/wireguard/client/${encodeURIComponent(id)}/configuration`, raw: true });
  return res.text;
}

async function clientQr(config, id) {
  const res = await call(config, { path: `/api/wireguard/client/${encodeURIComponent(id)}/qrcode.svg`, raw: true });
  return res.buffer;
}

/**
 * Verify an instance and return a short, human readable report — used by the
 * "connect wg-easy" dialog so a wrong token/URL is caught immediately.
 */
async function probe(config) {
  const report = await ping(config);
  return report;
}

module.exports = {
  WgEasyError, ping, probe, listClients, createClient, deleteClient, setEnabled,
  clientConfig, clientQr, normaliseClient, instance,
};
