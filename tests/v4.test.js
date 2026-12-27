'use strict';
/**
 * Portal 4.0 integration tests — everything is booted for real:
 *   • the panel itself
 *   • a fake wg-easy REST API (to prove the remote backend works end to end)
 *   • a fake Telegram Bot API (to drive the sales bot through its webhook)
 * Nothing touches the network.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { startServer, client, waitFor } = require('./helpers');

const TOKEN = '998877:fake-token';

/* ------------------------------ fake wg-easy ------------------------------- */
function fakeWgEasy(token = 'wg-token') {
  const clients = [];
  let seq = 0;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const auth = String(req.headers.authorization || '');
      const send = (status, body, extra = {}) => {
        const payload = typeof body === 'string' ? body : JSON.stringify(body);
        res.writeHead(status, { 'content-type': 'application/json', ...extra });
        res.end(payload);
      };
      if (url.pathname === '/api/session' && req.method === 'POST') {
        return send(200, { ok: true }, { 'set-cookie': 'connect.sid=abc; Path=/' });
      }
      if (url.pathname.startsWith('/api/') && auth !== `Bearer ${token}`) {
        return send(401, { error: 'unauthorized' });
      }
      if (url.pathname === '/api/wireguard/client' && req.method === 'GET') {
        return send(200, clients);
      }
      if (url.pathname === '/api/wireguard/client' && req.method === 'POST') {
        const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
        seq += 1;
        const client = {
          id: `c${seq}`, name: body.name, publicKey: `pub${seq}`, address: `10.8.0.${seq + 1}`,
          enabled: true, transferRx: 0, transferTx: 0, latestHandshakeAt: null,
        };
        clients.push(client);
        return send(200, client);
      }
      const match = url.pathname.match(/^\/api\/wireguard\/client\/([^/]+)(\/.*)?$/);
      if (match) {
        const client = clients.find((row) => row.id === decodeURIComponent(match[1]));
        if (!client) return send(404, { error: 'not found' });
        const action = match[2] || '';
        if (req.method === 'DELETE') {
          clients.splice(clients.indexOf(client), 1);
          return send(200, { ok: true });
        }
        if (action === '/enable' || action === '/disable') {
          client.enabled = action === '/enable';
          return send(200, client);
        }
        if (action === '/configuration') {
          res.writeHead(200, { 'content-type': 'text/plain' });
          return res.end(`[Interface]\nPrivateKey = ${'k'.repeat(43)}=\nAddress = ${client.address}/24\n\n[Peer]\nPublicKey = ${'s'.repeat(43)}=\nEndpoint = 1.2.3.4:51820\nAllowedIPs = 0.0.0.0/0\n`);
        }
      }
      return send(404, { error: `no route ${req.method} ${url.pathname}` });
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const base = `http://127.0.0.1:${server.address().port}`;
      resolve({ base, token, clients, close: () => server.close() });
    });
  });
}

/* ----------------------------- fake Telegram ------------------------------- */
function fakeTelegram() {
  const calls = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const url = new URL(req.url, 'http://127.0.0.1');
      const method = url.pathname.split('/').pop();
      const token = (url.pathname.match(/^\/bot([^/]+)\//) || [])[1];
      const raw = Buffer.concat(chunks).toString('utf8');
      let body = {};
      if (raw && String(req.headers['content-type'] || '').includes('json')) {
        try { body = JSON.parse(raw); } catch { body = {}; }
      } else if (raw) {
        body = { multipart: raw.length, file: /filename="([^"]+)"/.exec(raw)?.[1] || '' };
      }
      calls.push({ method, body, at: Date.now() });
      if (token !== TOKEN) {
        res.writeHead(401, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, error_code: 401, description: 'Unauthorized' }));
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      let result = { message_id: calls.length };
      if (method === 'getMe') result = { id: 12345, is_bot: true, username: 'zirra_sales_bot', first_name: 'Zirra' };
      if (method === 'getWebhookInfo') result = { url: body.url || '', pending_update_count: 0 };
      res.end(JSON.stringify({ ok: true, result }));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        base: `http://127.0.0.1:${server.address().port}`,
        calls,
        sent: () => calls.filter((call) => call.method === 'sendMessage'),
        close: () => server.close(),
      });
    });
  });
}

/* ---------------------------------- suite ---------------------------------- */
let panel;
let api;
let wgEasy;
let telegram;
let botSecret = '';

test.before(async () => {
  telegram = await fakeTelegram();
  panel = await startServer({ PORTAL_TELEGRAM_API: telegram.base });
  api = client(panel.base);
  await api.post('/api/setup', {
    name: 'Amir', email: 'amir@zirra.ir', password: 'PortalTest1!',
    domain: 'app.zirra.ir', listenPort: 51820, serverName: 'Zirra-01', enableTls: false,
  });
  wgEasy = await fakeWgEasy();
});

test.after(() => {
  if (panel) panel.stop();
  if (wgEasy) wgEasy.close();
  if (telegram) telegram.close();
});

/* ------------------------------- wg-easy ---------------------------------- */
test('wg-easy: an unreachable instance is rejected before anything is stored', async () => {
  const before = (await api.get('/api/servers')).json.servers.length;
  const res = await api.post('/api/servers', {
    name: 'remote-bad', backend: 'wgeasy',
    wgeasy: { url: 'http://127.0.0.1:9', token: 'x', insecure: true },
    iface: 'wg9', listenPort: 51999,
  });
  assert.equal(res.status, 422);
  assert.equal(res.json.error.code, 'wgeasy_unreachable');
  const after = (await api.get('/api/servers')).json.servers.length;
  assert.equal(after, before, 'a failed probe must not create a server');
});

test('wg-easy: test endpoint reports latency and client count', async () => {
  const res = await api.post('/api/servers/test-wgeasy', { wgeasy: { url: wgEasy.base, token: wgEasy.token, insecure: true } });
  assert.equal(res.status, 200);
  assert.equal(res.json.clients, 0);
  assert.equal(typeof res.json.latencyMs, 'number');
});

test('wg-easy: server is created, credentials are never exposed', async () => {
  const res = await api.post('/api/servers', {
    name: 'Remote-EU', backend: 'wgeasy',
    wgeasy: { url: wgEasy.base, token: wgEasy.token, insecure: true },
    iface: 'wg-remote', listenPort: 51821,
  });
  assert.equal(res.status, 201);
  assert.equal(res.json.server.backend, 'wgeasy');
  assert.equal(res.json.server.wgeasy.token, undefined, 'the token must not leak');
  assert.equal(res.json.server.wgeasy.hasToken, true);
  assert.equal(res.json.server.wgeasy.url, wgEasy.base);
});

test('wg-easy: creating a peer drives the remote API and deletion cleans up', async () => {
  const servers = (await api.get('/api/servers')).json.servers;
  const remote = servers.find((row) => row.name === 'Remote-EU');
  assert.ok(remote, 'remote server must exist');
  const created = await api.post('/api/peers', { name: 'laptop', serverId: remote.id });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  assert.equal(wgEasy.clients.length, 1);
  assert.equal(wgEasy.clients[0].name, 'laptop');

  const conf = await api.get(`/api/peers/${created.json.peer.id}/config`);
  assert.equal(conf.status, 200);
  assert.match(conf.text, /\[Interface\]/);
  assert.match(conf.text, /Endpoint = 1\.2\.3\.4:51820/, 'the config comes from wg-easy');

  const toggled = await api.patch(`/api/peers/${created.json.peer.id}`, { enabled: false });
  assert.equal(toggled.status, 200);
  assert.equal(wgEasy.clients[0].enabled, false, 'disable must propagate');

  const removed = await api.del(`/api/peers/${created.json.peer.id}`);
  assert.equal(removed.status, 200);
  assert.equal(wgEasy.clients.length, 0, 'delete must propagate');
});

test('wg-easy: existing remote clients can be imported once', async () => {
  wgEasy.clients.push({ id: 'x1', name: 'old-phone', publicKey: 'oldkey', address: '10.8.0.77', enabled: true, transferRx: 10, transferTx: 20 });
  const servers = (await api.get('/api/servers')).json.servers;
  const remote = servers.find((row) => row.name === 'Remote-EU');
  const first = await api.post(`/api/servers/${remote.id}/wgeasy/import`, {});
  assert.equal(first.status, 200);
  assert.equal(first.json.created.length, 1);
  const second = await api.post(`/api/servers/${remote.id}/wgeasy/import`, {});
  assert.equal(second.json.created.length, 0, 'import must be idempotent');
  assert.equal(second.json.skipped.length, 1);
});

/* --------------------------------- tokens --------------------------------- */
test('tokens: a scoped service token only reaches its own capability', async () => {
  const created = await api.post('/api/tokens', { name: 'billing', scopes: ['sales:read', 'sales:write'] });
  assert.equal(created.status, 201);
  assert.match(created.json.token, /^pt_/);
  const bearer = { authorization: `Bearer ${created.json.token}` };
  const asToken = async (url) => {
    const res = await fetch(`${panel.base}${url}`, { headers: bearer });
    return { status: res.status, json: await res.json().catch(() => null) };
  };

  const salesOk = await asToken('/api/sales/overview');
  assert.equal(salesOk.status, 200, JSON.stringify(salesOk.json));

  const peersDenied = await asToken('/api/peers');
  assert.equal(peersDenied.status, 403);
  assert.equal(peersDenied.json.error.code, 'scope_denied');

  const serversDenied = await asToken('/api/servers');
  assert.equal(serversDenied.status, 403);

  const listed = await api.get('/api/tokens');
  const record = listed.json.tokens.find((row) => row.name === 'billing');
  assert.ok(record);
  assert.equal(record.hash, undefined, 'hashes must never be listed');

  const revoked = await api.del(`/api/tokens/${record.id}`);
  assert.equal(revoked.status, 200);
  const afterRevoke = await asToken('/api/sales/overview');
  assert.equal(afterRevoke.status, 401, 'a revoked token is dead');
});

test('tokens: invalid scopes are rejected', async () => {
  const res = await api.post('/api/tokens', { name: 'bad', scopes: ['root:everything'] });
  assert.equal(res.status, 422);
});

/* --------------------------------- certbot -------------------------------- */
test('certbot: defaults to the panel domain app.zirra.ir', async () => {
  const res = await api.get('/api/certbot');
  assert.equal(res.status, 200);
  assert.equal(res.json.domain, 'app.zirra.ir');
  assert.equal(res.json.method, 'http');
  assert.ok(Array.isArray(res.json.detected.dnsPlugins));
});

test('certbot: self-signed fallback produces real files in simulate mode', async () => {
  const res = await api.post('/api/certbot/issue', { simulate: true, domain: 'app.zirra.ir' });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.ok(fs.existsSync(res.json.certPath));
  assert.ok(fs.existsSync(res.json.keyPath));
  const dashboard = await api.get('/api/certbot');
  assert.equal(dashboard.json.certificate.domains.includes('app.zirra.ir'), true);
});

test('certbot: HTTP-01 preflight explains a blocked domain instead of failing silently', async () => {
  const res = await api.get('/api/certbot/preflight?domain=app.zirra.ir');
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.json.checks));
  const names = res.json.checks.map((check) => check.name);
  assert.ok(names.includes('domain'));
  assert.ok(names.includes('certbot'));
});

/* --------------------------------- sales ---------------------------------- */
test('sales: bot token is validated against Telegram before it is stored', async () => {
  const bad = await api.patch('/api/sales/settings', { botToken: 'not-a-token' });
  assert.ok([422, 502].includes(bad.status), `unexpected ${bad.status}`);
  const good = await api.patch('/api/sales/settings', { botToken: TOKEN, cardNumber: '6037991111111111', cardHolder: 'Amir N.', enabled: true });
  assert.equal(good.status, 200);
  assert.equal(good.json.settings.hasToken, true);
  botSecret = good.json.settings.botSecret;
  assert.ok(botSecret.length >= 16);
  assert.equal(good.json.settings.botToken, undefined, 'the token itself is never returned');
});

test('sales: plans can be created and listed', async () => {
  const one = await api.post('/api/sales/plans', { name: 'ماهانه', days: 30, quota: '50GB', price: 120000 });
  assert.equal(one.status, 201);
  const two = await api.post('/api/sales/plans', { name: 'سه‌ماهه', days: 90, quota: '150GB', price: 300000 });
  assert.equal(two.status, 201);
  const list = await api.get('/api/sales/plans');
  assert.equal(list.json.plans.length, 2);
  assert.equal(list.json.plans[0].quotaBytes, 50 * 1024 ** 3);
});

test('sales bot: /start, plan checkout and card-to-card receipt end in a live config', async () => {
  const send = (update) => api.post(`/tg/${botSecret}`, update);
  const from = { id: 5550001, is_bot: false, first_name: 'Sara', username: 'sara' };
  const message = (text, extra = {}) => send({ update_id: 1, message: { message_id: 10, from, chat: { id: from.id, type: 'private' }, text, ...extra } });
  const callback = (data) => send({ update_id: 2, callback_query: { id: `cb${Math.random()}`, from, data, message: { message_id: 11, chat: { id: from.id, type: 'private' } } } });

  await message('/start');
  await waitFor(() => telegram.sent().some((call) => String(call.body.text || '').includes('سلام')));

  const plans = (await api.get('/api/sales/plans')).json.plans;
  await callback(`plan:${plans[0].id}`);
  await waitFor(() => telegram.sent().some((call) => String(call.body.text || '').includes('6037991111111111')));

  const orders = (await api.get('/api/sales/orders')).json.orders;
  assert.equal(orders.length, 1);
  assert.equal(orders[0].status, 'awaiting_payment');
  const orderId = orders[0].id;

  await callback(`order:${orderId}:paid`);
  await message('', { photo: [{ file_id: 'photo-small', width: 90, height: 90 }, { file_id: 'photo-big', width: 900, height: 900 }] });
  await waitFor(async () => {
    const list = (await api.get('/api/sales/orders')).json.orders;
    return list[0].status === 'pending';
  });

  const approved = await api.post(`/api/sales/orders/${orderId}/approve`, {});
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  assert.ok(approved.json.peer && approved.json.peer.id, 'approval provisions a peer');

  const overview = (await api.get('/api/sales/overview')).json;
  assert.equal(overview.stats.approved, 1);
  assert.equal(overview.stats.revenueTotal, 120000);
  assert.equal(overview.customers.length >= 1, true);
});

test('sales bot: an inline approval from the bot admin panel works too', async () => {
  const settings = (await api.get('/api/tokens')).status;
  assert.equal(settings, 200);
  // promote the panel owner's Telegram id and drive the admin panel
  await api.patch('/api/sales/settings', { admins: ['7770001'] });
  const admin = { id: 7770001, is_bot: false, first_name: 'Admin', username: 'admin' };
  const customer = { id: 5550002, is_bot: false, first_name: 'Ali', username: 'ali' };
  const post = (update) => api.post(`/tg/${botSecret}`, update);

  await post({ update_id: 3, message: { message_id: 20, from: customer, chat: { id: customer.id, type: 'private' }, text: '/start' } });
  const plans = (await api.get('/api/sales/plans')).json.plans;
  await post({ update_id: 4, callback_query: { id: 'cb1', from: customer, data: `plan:${plans[0].id}`, message: { message_id: 21, chat: { id: customer.id } } } });
  const order = (await api.get('/api/sales/orders')).json.orders[0];
  await post({ update_id: 5, callback_query: { id: 'cb2', from: customer, data: `order:${order.id}:paid`, message: { message_id: 22, chat: { id: customer.id } } } });
  await post({ update_id: 6, message: { message_id: 23, from: customer, chat: { id: customer.id, type: 'private' }, document: { file_id: 'doc-1', file_name: 'receipt.jpg' } } });

  await post({ update_id: 7, message: { message_id: 30, from: admin, chat: { id: admin.id, type: 'private' }, text: '/admin' } });
  await waitFor(() => telegram.sent().some((call) => String(call.body.chat_id) === '7770001' && String(call.body.text || '').includes('پنل مدیریت')));
  await post({ update_id: 8, callback_query: { id: 'cb3', from: admin, data: `adm:approve:${order.id}`, message: { message_id: 31, chat: { id: admin.id } } } });
  await waitFor(async () => {
    const list = (await api.get('/api/sales/orders')).json.orders;
    return list.find((row) => row.id === order.id).status === 'approved';
  });
  const docs = telegram.calls.filter((call) => call.method === 'sendDocument');
  assert.ok(docs.length >= 1, 'the customer receives the .conf file');
});

test('sales bot: the webhook refuses a wrong secret', async () => {
  const res = await api.post('/tg/wrong-secret', { update_id: 9, message: { message_id: 1, from: { id: 1 }, chat: { id: 1 }, text: '/start' } });
  assert.equal(res.status, 403);
});

test('sales: coupon, top-up and rejection flows', async () => {
  const coupon = await api.post('/api/sales/coupons', { code: 'NOWRUZ', percent: 25, maxUses: 10 });
  assert.equal(coupon.status, 201);
  const settings = await api.get('/api/sales/overview');
  const customer = settings.json.customers[0];
  const order = await api.post('/api/sales/orders', { userId: customer.id, kind: 'topup', amount: 50000, coupon: 'NOWRUZ' });
  assert.equal(order.status, 201);
  assert.equal(order.json.order.amount, 37500);
  const rejected = await api.post(`/api/sales/orders/${order.json.order.id}/reject`, { reason: 'رسید ناخوانا' });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.json.order.status, 'rejected');
});

test('v4 status endpoint aggregates servers, sales, certbot and tokens', async () => {
  const res = await api.get('/api/v4/status');
  assert.equal(res.status, 200);
  assert.equal(res.json.version, require('../package.json').version);
  assert.ok(res.json.servers.some((row) => row.backend === 'wgeasy'));
  assert.equal(typeof res.json.sales.revenueTotal, 'number');
  assert.equal(res.json.certbot.domain, 'app.zirra.ir');
});

test('v4: no pre-existing endpoint regressed (spot check)', async () => {
  for (const url of ['/api/health', '/api/dashboard', '/api/peers', '/api/servers', '/api/settings', '/api/sales/plans', '/api/v4/status']) {
    const res = await api.get(url);
    assert.equal(res.status, 200, `${url} → ${res.status}`);
  }
});
