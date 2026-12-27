'use strict';
/** v3.7 "Pro" pack — integration tests for the new endpoints. */
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { startServer, client } = require('./helpers');

let server;
let api;
let hook;
let hookCalls = 0;

test.before(async () => {
  // local webhook receiver so channel tests never touch the internet
  hook = http.createServer((req, res) => {
    hookCalls += 1;
    req.resume();
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
  await new Promise((resolve) => hook.listen(0, '127.0.0.1', resolve));

  server = await startServer();
  api = client(server.base);
  const setup = await api.post('/api/setup', {
    name: 'Pro Owner', email: 'pro@zirra.ir', password: 'PortalTest1!', domain: 'app.zirra.ir',
  });
  assert.equal(setup.status, 201);
});

test.after(() => {
  if (server) server.stop();
  if (hook) hook.close();
});

test('runtime telemetry reports process, memory and request counters', async () => {
  const res = await api.get('/api/system/runtime');
  assert.equal(res.status, 200);
  assert.ok(res.json.pid > 0);
  assert.ok(res.json.node.startsWith('v'));
  assert.ok(res.json.memory.rss > 0);
  assert.ok(res.json.requests.count >= 1, 'the request log counts this very call');
  assert.ok(res.json.disk.total > 0);
});

test('request log and slow-request report are readable', async () => {
  await api.get('/api/peers');
  const log = await api.get('/api/system/requests?limit=10');
  assert.equal(log.status, 200);
  assert.ok(Array.isArray(log.json.requests));
  assert.ok(log.json.requests.length > 0);
  assert.ok(log.json.requests.every((row) => ['GET', 'POST', 'PATCH', 'DELETE', 'HEAD'].includes(row.method)));

  const slow = await api.get('/api/system/slow');
  assert.equal(slow.status, 200);
  assert.ok(Array.isArray(slow.json.slow));
});

test('error log can be read and cleared', async () => {
  const list = await api.get('/api/system/errors');
  assert.equal(list.status, 200);
  assert.ok(Array.isArray(list.json.errors));
  const cleared = await api.post('/api/system/errors/clear');
  assert.equal(cleared.status, 200);
  assert.ok(cleared.json.removed >= 0);
});

test('selfcheck flags the installation state and repair is idempotent', async () => {
  const check = await api.get('/api/system/selfcheck');
  assert.equal(check.status, 200);
  const ids = check.json.checks.map((row) => row.id);
  for (const id of ['data_dir', 'database', 'owner', 'schema', 'state']) assert.ok(ids.includes(id), `${id} check missing`);
  const owner = check.json.checks.find((row) => row.id === 'owner');
  assert.equal(owner.status, 'pass', 'an initialised panel must report a healthy owner check');
  assert.equal(check.json.summary.fail, 0, 'no failing checks on a fresh install');

  const repair = await api.post('/api/system/repair');
  assert.equal(repair.status, 200);
  assert.ok(Array.isArray(repair.json.actions));
  const again = await api.get('/api/system/selfcheck');
  assert.equal(again.json.summary.fail, 0);
});

test('backups can be created, listed, downloaded and guarded on restore', async () => {
  const created = await api.post('/api/backups', { note: 'test snapshot' });
  assert.equal(created.status, 201);
  assert.ok(created.json.name.endsWith('.json'));

  const list = await api.get('/api/backups');
  assert.equal(list.status, 200);
  assert.ok(list.json.backups.some((row) => row.name === created.json.name));

  const file = await api.raw(`/api/backups/${encodeURIComponent(created.json.name)}`);
  assert.equal(file.status, 200);
  const parsed = JSON.parse(file.buffer.toString('utf8'));
  assert.equal(parsed.kind, 'portal-backup');
  assert.ok(Array.isArray(parsed.doc.peers));

  const unguarded = await api.post('/api/backups/restore', { name: created.json.name });
  assert.equal(unguarded.status, 428, 'restore needs an explicit confirmation');

  const restored = await api.post('/api/backups/restore', { name: created.json.name, confirm: 'RESTORE' });
  assert.equal(restored.status, 200);
  assert.ok(restored.json.safety, 'a safety snapshot is taken before restoring');
  assert.ok((await api.get('/api/me')).status === 200, 'session survives a restore');

  const deleted = await api.del(`/api/backups/${encodeURIComponent(created.json.name)}`);
  assert.equal(deleted.status, 200);
});

test('disaster-recovery kit is a real zip with state and peer configs', async () => {
  await api.post('/api/peers', { name: 'dr-peer', quotaBytes: 1024 * 1024 });
  const kit = await api.raw('/api/export/dr-kit');
  assert.equal(kit.status, 200);
  assert.equal(kit.headers.get('content-type'), 'application/zip');
  assert.equal(kit.buffer.slice(0, 2).toString('utf8'), 'PK');
  const text = kit.buffer.toString('latin1');
  assert.ok(text.includes('portal-state.json'));
  assert.ok(text.includes('README.txt'));
  assert.ok(text.includes('peers/'));
});

test('traffic reports: top talkers, expiring peers, revenue and digest', async () => {
  const top = await api.get('/api/reports/top?window=7d');
  assert.equal(top.status, 200);
  assert.ok(Array.isArray(top.json.peers));
  assert.ok(top.json.total >= 0);

  const created = await api.post('/api/peers', { name: 'paid-peer' });
  const billing = await api.patch(`/api/peers/${created.json.peer.id}/billing`, {
    price: 120000, currency: 'IRR', cycle: 'monthly',
  });
  assert.equal(billing.status, 200);
  assert.equal(billing.json.billing.price, 120000);

  const revenue = await api.get('/api/reports/revenue');
  assert.equal(revenue.status, 200);
  assert.ok(revenue.json.monthly >= 120000);
  assert.ok(revenue.json.rows.some((row) => row.name === 'paid-peer'));

  const expiring = await api.get('/api/reports/expiring?days=30');
  assert.equal(expiring.status, 200);
  assert.ok(Array.isArray(expiring.json.peers));

  const digest = await api.get('/api/reports/digest');
  assert.equal(digest.status, 200);
  assert.ok(digest.json.peers.total >= 1);
  assert.ok(typeof digest.json.traffic24h.human === 'string');

  const overview = await api.get('/api/reports/overview');
  assert.equal(overview.status, 200);
  assert.ok(overview.json.digest && overview.json.revenue && overview.json.runtime);

  const forecast = await api.get(`/api/peers/${created.json.peer.id}/forecast`);
  assert.equal(forecast.status, 200);
  assert.ok(forecast.json.perDay >= 0);
});

test('peer templates drive peer creation', async () => {
  const empty = await api.post('/api/templates', { name: '' });
  assert.equal(empty.status, 422);

  const tpl = await api.post('/api/templates', { name: '1GB / 30d', quotaBytes: 1024 ** 3, expiresInDays: 30, limitMbps: 20 });
  assert.equal(tpl.status, 201);
  assert.ok(tpl.json.template.id.startsWith('tpl_'));

  const list = await api.get('/api/templates');
  assert.ok(list.json.templates.some((row) => row.id === tpl.json.template.id));

  const peer = await api.post('/api/peers/from-template', { templateId: tpl.json.template.id, name: 'tpl-peer' });
  assert.equal(peer.status, 201);
  assert.equal(peer.json.peer.name, 'tpl-peer');
  assert.equal(peer.json.peer.quotaBytes, 1024 ** 3);
  assert.ok(peer.json.peer.expiresAt > 0);

  const patched = await api.patch(`/api/templates/${tpl.json.template.id}`, { note: 'updated' });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.template.note, 'updated');

  const removed = await api.del(`/api/templates/${tpl.json.template.id}`);
  assert.equal(removed.status, 200);
});

test('IP reservations refuse duplicates and addresses in use', async () => {
  const created = await api.post('/api/reservations', { ip: '10.66.66.250', note: 'gateway backup' });
  assert.equal(created.status, 201);
  const duplicate = await api.post('/api/reservations', { ip: '10.66.66.250' });
  assert.equal(duplicate.status, 409);

  const peer = await api.post('/api/peers', { name: 'ip-owner' });
  const taken = await api.post('/api/reservations', { ip: peer.json.peer.ip });
  assert.equal(taken.status, 409);

  const invalid = await api.post('/api/reservations', { ip: 'not-an-ip' });
  assert.equal(invalid.status, 422);

  const list = await api.get('/api/reservations');
  assert.ok(list.json.reservations.some((row) => row.ip === '10.66.66.250'));
  assert.equal((await api.del(`/api/reservations/${created.json.reservation.id}`)).status, 200);
});

test('bulk tagging updates several peers at once', async () => {
  const a = await api.post('/api/peers', { name: 'tag-a' });
  const b = await api.post('/api/peers', { name: 'tag-b' });
  const res = await api.post('/api/peers/bulk-tag', {
    ids: [a.json.peer.id, b.json.peer.id], addTags: ['vip'], removeTags: [],
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.changed, 2);

  const list = await api.get('/api/peers?tag=vip');
  assert.ok(list.json.peers.length >= 2);

  const cleaned = await api.post('/api/peers/bulk-tag', { ids: [a.json.peer.id], addTags: [], removeTags: ['vip'] });
  assert.equal(cleaned.status, 200);
});

test('wg0.conf import creates peers and skips duplicates', async () => {
  const conf = [
    '[Interface]',
    'PrivateKey = aGVsbG8=',
    'Address = 10.66.66.1/24',
    '',
    '[Peer]',
    '# office',
    'PublicKey = ImporTedKey1111111111111111111111111111111=',
    'AllowedIPs = 10.66.66.77/32',
    'Endpoint = 1.2.3.4:51820',
    '',
    '[Peer]',
    'PublicKey = ImporTedKey2222222222222222222222222222222=',
    'AllowedIPs = 10.66.66.78/32',
  ].join('\n');
  const first = await api.post('/api/import/wgconf', { text: conf });
  assert.equal(first.status, 200);
  assert.equal(first.json.created.length, 2);
  assert.equal(first.json.created[0].ip, '10.66.66.77');

  const again = await api.post('/api/import/wgconf', { text: conf });
  assert.equal(again.status, 200);
  assert.equal(again.json.created.length, 0);
  assert.equal(again.json.skipped.length, 2);

  const empty = await api.post('/api/import/wgconf', { text: 'nothing here' });
  assert.equal(empty.status, 422);
});

test('security policy is enforced by the password rules and reflected in locks', async () => {
  const policy = await api.get('/api/security/policy');
  assert.equal(policy.status, 200);
  assert.ok(policy.json.policy.passwordMin >= 8);

  const patched = await api.patch('/api/security/policy', {
    passwordMin: 14, requireStrong: true, idleMinutes: 30, trustedProxies: ['10.0.0.1'],
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.policy.passwordMin, 14);
  assert.equal(patched.json.policy.idleMinutes, 30);

  const weak = await api.post('/api/me/password', { current: 'PortalTest1!', next: 'short' });
  assert.equal(weak.status, 422, 'the new policy rejects short passwords');

  // relax again so the rest of the suite keeps its credentials
  await api.patch('/api/security/policy', { passwordMin: 10, idleMinutes: 0, trustedProxies: [] });

  const locks = await api.get('/api/security/locks');
  assert.equal(locks.status, 200);
  assert.ok(Array.isArray(locks.json.locks));
  const cleared = await api.post('/api/security/locks/clear', {});
  assert.equal(cleared.status, 200);
});

test('notification channels are validated, delivered and testable', async () => {
  const bad = await api.post('/api/notify/channels', { type: 'webhook', name: 'broken', config: {} });
  assert.equal(bad.status, 422);

  const port = hook.address().port;
  const created = await api.post('/api/notify/channels', {
    type: 'webhook', name: 'local hook',
    config: { url: `http://127.0.0.1:${port}/hook` },
    events: ['peerCreated'],
  });
  assert.equal(created.status, 201);

  const testResult = await api.post(`/api/notify/channels/${created.json.channel.id}/test`);
  assert.equal(testResult.status, 200);
  assert.equal(testResult.json.ok, true);
  assert.ok(hookCalls > 0, 'the webhook actually received a request');

  const disabled = await api.patch(`/api/notify/channels/${created.json.channel.id}`, { enabled: false });
  assert.equal(disabled.status, 200);
  assert.equal(disabled.json.channel.enabled, false);

  const list = await api.get('/api/notify/channels');
  assert.ok(list.json.types.includes('telegram'));

  assert.equal((await api.del(`/api/notify/channels/${created.json.channel.id}`)).status, 200);
});

test('global search, saved views and dashboard layout', async () => {
  await api.post('/api/peers', { name: 'searchable-peer', email: 'find@example.com' });
  const search = await api.get('/api/search?q=searchable');
  assert.equal(search.status, 200);
  assert.ok(search.json.peers.some((row) => row.name === 'searchable-peer'));

  const short = await api.get('/api/search?q=s');
  assert.equal(short.json.peers.length, 0);

  const view = await api.post('/api/views', { name: 'VIP', tag: 'vip', status: 'active' });
  assert.equal(view.status, 201);
  assert.equal((await api.get('/api/views')).json.views.length, 1);
  assert.equal((await api.del(`/api/views/${view.json.view.id}`)).status, 200);

  const layout = await api.get('/api/me/layout');
  assert.equal(layout.status, 200);
  const changed = await api.patch('/api/me/layout', { widgets: ['stats', 'top', 'nonsense'] });
  assert.deepEqual(changed.json.widgets, ['stats', 'top']);
});

test('audit purge keeps the newest entries and changelog is served', async () => {
  const purge = await api.post('/api/audit/purge', { keep: 60 });
  assert.equal(purge.status, 200);
  assert.ok(purge.json.after <= 60);

  const changelog = await api.get('/api/changelog');
  assert.equal(changelog.status, 200);
  assert.ok(changelog.json.version.match(/^\d+\.\d+\.\d+$/));
  assert.ok(changelog.json.releases.length >= 1);
});

test('server sends hardened headers and a versioned asset bundle', async () => {
  const page = await api.raw('/');
  assert.equal(page.status, 200);
  const html = page.buffer.toString('utf8');
  assert.ok(html.includes('/assets/js/app.js?v='), 'assets are cache-busted by version');
  assert.ok(!html.includes('__PORTAL_VERSION__'), 'version placeholder is replaced');
  assert.ok(page.headers.get('content-security-policy'));
  assert.ok(page.headers.get('x-content-type-options') === 'nosniff');
  assert.equal(page.headers.get('x-frame-options'), 'SAMEORIGIN');
});

test('new endpoints reject anonymous callers', async () => {
  const anon = client(server.base);
  for (const url of ['/api/system/runtime', '/api/reports/top', '/api/templates', '/api/backups', '/api/security/policy']) {
    const res = await anon.get(url);
    assert.equal(res.status, 401, `${url} must require a session`);
  }
});
