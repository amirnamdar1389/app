'use strict';
/**
 * End-to-end UI test (headless, jsdom).
 *
 *   npm install --no-save jsdom
 *   node --test tests/ui.test.js
 *
 * It boots the real server on a random port, initialises the panel, logs in,
 * then loads the real frontend bundle in jsdom and walks every page. Any
 * console error, missing i18n key ("[[...]]"), literal "undefined" or failed
 * request fails the test — this is the guard against frontend/backend drift.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

let JSDOM;
try {
  ({ JSDOM } = require('jsdom'));
} catch {
  JSDOM = null;
}

const ROOT = path.resolve(__dirname, '..');
const PAGES = ['#/dashboard', '#/peers', '#/servers', '#/insights', '#/sales', '#/settings', '#/api', '#/logs', '#/system'];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(fn, timeout = 8000, interval = 60) {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error('timeout waiting for condition');
    await sleep(interval);
  }
}

async function startServer() {
  const port = 19000 + Math.floor(Math.random() * 800);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-test-'));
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
  }, 12000);
  return { child, base, dataDir, logs: () => output };
}

function loadScripts(window) {
  const files = [
    'web/assets/js/i18n.js',
    'web/assets/js/core.js',
    'web/assets/js/views-app.js',
    'web/assets/js/views-admin.js',
    'web/assets/js/views-insights.js',
    'web/assets/js/views-v4.js',
    'web/assets/js/app.js',
  ];
  for (const file of files) {
    const code = fs.readFileSync(path.join(ROOT, file), 'utf8');
    window.eval(code);
  }
}

function makeFetch(window, base, cookie) {
  return (input, init = {}) => {
    const url = typeof input === 'string' ? new URL(input, base).toString() : input;
    const headers = { ...(init.headers || {}) };
    if (cookie) headers.cookie = cookie;
    return fetch(url, {
      ...init,
      headers,
      redirect: 'manual',
    });
  };
}

test('Portal UI boots and every page renders without errors', { timeout: 120000 }, async (t) => {
  if (!JSDOM) {
    t.skip('jsdom is not installed (npm install --no-save jsdom)');
    return;
  }
  const server = await startServer();
  let dom = null;
  t.after(() => {
    try { if (dom) dom.window.close(); } catch { /* ignore */ }
    try { server.child.kill('SIGTERM'); } catch { /* ignore */ }
    try { fs.rmSync(server.dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  // 1. first-run setup through the public API (the wizard uses the same call)
  const setupRes = await fetch(`${server.base}/api/setup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'UI Test', email: 'ui@test.local', password: 'PortalTest1!',
      domain: 'app.zirra.ir', listenPort: 51820, serverName: 'UI-01',
    }),
  });
  assert.equal(setupRes.status, 201, 'setup should succeed');
  const cookieHeader = setupRes.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  assert.ok(cookieHeader.includes('portal_sid'), 'session cookie issued');

  // 2. two peers so the table has content
  for (const peer of [{ name: 'Ali-Mobile', quota: 25, days: 30 }, { name: 'Sara-Laptop', quota: 0, days: 0 }]) {
    const res = await fetch(`${server.base}/api/peers`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: cookieHeader },
      body: JSON.stringify(peer),
    });
    assert.equal(res.status, 201);
  }

  // 3. boot the real frontend in jsdom
  const html = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8')
    .replace(/<script src="[^"]+"><\/script>/g, '');
  dom = new JSDOM(html, {
    url: `${server.base}/#/dashboard`,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  const errors = [];
  window.addEventListener('error', (event) => errors.push(`window.error: ${event.message}`));
  window.addEventListener('unhandledrejection', (event) => errors.push(`rejection: ${event.reason && event.reason.message}`));
  const originalError = window.console.error;
  window.console.error = (...args) => { errors.push(`console.error: ${args.map(String).join(' ')}`); originalError.apply(window.console, args); };
  const originalWarn = window.console.warn;
  window.console.warn = (...args) => { errors.push(`console.warn: ${args.map(String).join(' ')}`); originalWarn.apply(window.console, args); };
  window.fetch = makeFetch(window, server.base, cookieHeader);
  window.navigator.clipboard = { writeText: () => Promise.resolve() };

  loadScripts(window);

  const bodyText = () => window.document.body.textContent || '';

  await waitFor(() => window.document.querySelector('.sidebar') && window.document.querySelector('.stat'), 12000);
  t.diagnostic(`dashboard rendered · "${(window.document.getElementById('page-title') || {}).textContent}"`);
  assert.ok(window.document.querySelectorAll('.nav-item').length >= 7, 'sidebar navigation present');
  assert.ok(window.document.querySelectorAll('.stat').length >= 4, 'KPI cards present');
  assert.ok(!bodyText().includes('[['), 'no missing i18n keys on the dashboard');

  // 4. walk every page
  for (const page of PAGES) {
    window.location.hash = page;
    await waitFor(() => {
      const content = window.document.getElementById('content');
      return content && !content.querySelector('.spinner');
    }, 12000);
    await sleep(220);
    const content = window.document.getElementById('content');
    const text = content.textContent || '';
    t.diagnostic(`${page} · ${text.trim().length} chars`);
    assert.ok(text.trim().length > 40, `${page} rendered content`);
    assert.ok(!text.includes('[['), `${page} has no missing i18n keys`);
    assert.ok(!/undefined/.test(text), `${page} does not leak "undefined"`);
    assert.ok(!content.innerHTML.includes('loading-overlay'), `${page} finished loading`);
  }

  // 5. peer detail page (QR, config, subscription)
  const peersRes = await fetch(`${server.base}/api/peers`, { headers: { cookie: cookieHeader } }).then((r) => r.json());
  const peerId = peersRes.peers[0].id;
  window.location.hash = `#/peers/${peerId}`;
  await waitFor(() => (window.document.getElementById('content') || {}).textContent.includes('[Interface]'), 12000);
  const detail = window.document.getElementById('content');
  assert.ok(detail.querySelector('img[src*="/qr.png"]'), 'QR image rendered');
  assert.ok(detail.querySelector('[data-config]').textContent.includes('[Peer]'), 'config block rendered');
  assert.ok(detail.textContent.includes('/sub/'), 'subscription link rendered');

  // 6. open the create-peer modal and submit the form
  window.location.hash = '#/peers';
  await waitFor(() => window.document.querySelector('[data-action="openCreate"]'), 12000);
  window.document.querySelector('[data-action="openCreate"]').click();
  await waitFor(() => window.document.querySelector('#peer-form'), 4000);
  const form = window.document.getElementById('peer-form');
  form.querySelector('input[name="name"]').value = 'Modal-Peer';
  form.querySelector('input[name="quota"]').value = '5';
  window.document.querySelector('[data-submit="peer-form"]').click();
  await waitFor(async () => {
    const res = await fetch(`${server.base}/api/peers?q=Modal-Peer`, { headers: { cookie: cookieHeader } }).then((r) => r.json());
    return res.peers && res.peers.length === 1;
  }, 8000);
  t.diagnostic('peer created through the UI form');

  assert.deepEqual(errors, [], `frontend must not log errors (${errors.join(' | ')})`);
  assert.ok(server.logs().includes('listen'), 'server logged startup');
});

test('first-run wizard advances through all steps and the login form works', { timeout: 120000 }, async (t) => {
  if (!JSDOM) {
    t.skip('jsdom is not installed (npm install --no-save jsdom)');
    return;
  }
  const server = await startServer();
  const doms = [];
  t.after(() => {
    for (const item of doms) { try { item.window.close(); } catch { /* ignore */ } }
    try { server.child.kill('SIGTERM'); } catch { /* ignore */ }
    try { fs.rmSync(server.dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  const jar = new Map();
  const cookie = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  const netFetch = (input, init = {}) => {
    const url = typeof input === 'string' ? new URL(input, server.base).toString() : input;
    const headers = { ...(init.headers || {}) };
    if (jar.size) headers.cookie = cookie();
    return fetch(url, { ...init, headers, redirect: 'manual' }).then((res) => {
      for (const raw of res.headers.getSetCookie()) {
        const [pair] = raw.split(';');
        const at = pair.indexOf('=');
        jar.set(pair.slice(0, at), pair.slice(at + 1));
      }
      return res;
    });
  };

  const mount = (hash) => {
    const html = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8').replace(/<script src="[^"]+"><\/script>/g, '');
    const dom = new JSDOM(html, { url: `${server.base}/${hash}`, runScripts: 'outside-only', pretendToBeVisual: true });
    const { window } = dom;
    window.console.error = () => {};
    window.fetch = (input, init) => netFetch(input, init);
    window.navigator.clipboard = { writeText: () => Promise.resolve() };
    loadScripts(window);
    doms.push(dom);
    return window;
  };

  // --- wizard -------------------------------------------------------------
  const window = mount('#/setup');
  const doc = window.document;
  const stepOf = () => ((doc.querySelector('form[data-form="setupStep"]') || {}).getAttribute
    ? doc.querySelector('form[data-form="setupStep"]').getAttribute('data-step') : null);
  await waitFor(() => doc.querySelector('form[data-form="setupStep"]'), 12000);

  const fill = (name, value) => {
    const input = doc.querySelector(`[name="${name}"]`);
    assert.ok(input, `wizard field ${name} exists`);
    input.value = value;
  };
  const next = () => doc.querySelector('form[data-form="setupStep"] button[type="submit"]').click();

  fill('name', 'Wizard Owner');
  fill('email', 'owner@test.local');
  fill('password', 'PortalTest1!');
  fill('password2', 'PortalTest1!');
  next();
  await waitFor(() => stepOf() === '2', 6000);
  t.diagnostic('wizard reached step 2');

  fill('serverName', 'Zirra-01');
  fill('listenPort', '51820');
  next();
  await waitFor(() => stepOf() === '3', 6000);
  t.diagnostic('wizard reached step 3');

  next();
  await waitFor(() => doc.querySelector('.sidebar'), 15000);
  assert.ok(doc.querySelectorAll('.nav-item').length >= 7, 'shell rendered after the wizard');
  assert.equal(doc.querySelector('.auth'), null, 'auth screen replaced by the panel');

  // --- login --------------------------------------------------------------
  jar.clear();
  const loginWindow = mount('#/login');
  const loginDoc = loginWindow.document;
  await waitFor(() => loginDoc.querySelector('#pw'), 12000);
  loginDoc.querySelector('#pw').value = 'PortalTest1!';
  loginDoc.querySelector('form[data-form="login"] button[type="submit"]').click();
  await waitFor(() => loginDoc.querySelector('.sidebar'), 15000);
  assert.ok(loginDoc.querySelectorAll('.nav-item').length >= 7, 'login lands inside the panel');
  t.diagnostic('login form opened the panel');
});
