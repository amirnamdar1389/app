'use strict';
/** Shared helpers for the test-suite: boots a real panel instance on a random port. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(fn, timeout = 12000, interval = 60) {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error('timeout waiting for condition');
    await sleep(interval);
  }
}

async function startServer(env = {}) {
  const port = 19000 + Math.floor(Math.random() * 900);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-api-'));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORTAL_PORT: String(port),
      PORTAL_TLS: '0',
      PORTAL_TLS_AUTOGEN: '0',
      PORTAL_SIMULATE: '1',
      PORTAL_DATA_DIR: dataDir,
      PORTAL_LOG_DIR: path.join(dataDir, 'logs'),
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  const base = `http://127.0.0.1:${port}`;
  await waitFor(async () => {
    try {
      const res = await fetch(`${base}/api/health`);
      return res.ok;
    } catch {
      return false;
    }
  });
  return {
    base,
    dataDir,
    child,
    output: () => output,
    stop() {
      try { child.kill('SIGTERM'); } catch { /* ignore */ }
      try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
    },
  };
}

function client(base) {
  let cookie = '';
  const call = async (method, url, body, extraHeaders = {}) => {
    const headers = { ...extraHeaders };
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${url}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    });
    const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    if (setCookie.length) {
      const session = setCookie.map((c) => c.split(';')[0]).filter((c) => c.startsWith('portal_sid='));
      if (session.length && !session[0].endsWith('portal_sid=')) cookie = session.join('; ');
      if (session.length && session[0] === 'portal_sid=') cookie = '';
    }
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { status: res.status, headers: res.headers, text, json, buffer: Buffer.from(text, 'binary') };
  };
  return {
    get: (url, headers) => call('GET', url, undefined, headers),
    post: (url, body, headers) => call('POST', url, body === undefined ? {} : body, headers),
    patch: (url, body, headers) => call('PATCH', url, body, headers),
    del: (url, headers) => call('DELETE', url, undefined, headers),
    raw: async (url, headers = {}) => {
      const res = await fetch(`${base}${url}`, { headers: { ...headers, ...(cookie ? { cookie } : {}) } });
      return { status: res.status, headers: res.headers, buffer: Buffer.from(await res.arrayBuffer()) };
    },
    get cookie() { return cookie; },
    set cookie(value) { cookie = value; },
  };
}

module.exports = { ROOT, sleep, waitFor, startServer, client };
