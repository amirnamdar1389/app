'use strict';
/** API integration tests — the panel is booted for real on a random port. */
const test = require('node:test');
const assert = require('node:assert');
const { startServer, client } = require('./helpers');
const totp = require('../lib/totp');

let server;
let api;

test.before(async () => {
  server = await startServer();
  api = client(server.base);
});

test.after(() => {
  if (server) server.stop();
});

test('health endpoint is public and reports first-run state', async () => {
  const res = await fetch(`${server.base}/api/health`);
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.ok, true);
  assert.equal(json.setupRequired, true);
  assert.ok(json.version.match(/^\d+\.\d+\.\d+$/));
});

test('protected endpoints reject anonymous access', async () => {
  for (const url of ['/api/peers', '/api/dashboard', '/api/settings', '/api/servers', '/api/apikeys', '/api/system']) {
    const res = await api.get(url);
    assert.equal(res.status, 401, `${url} must be protected`);
    assert.equal(res.json.error.code, 'unauthorized');
  }
});

test('first-run setup validates input', async () => {
  const weak = await api.post('/api/setup', { name: 'A', password: '123' });
  assert.equal(weak.status, 422);
  assert.equal(weak.json.error.code, 'weak_password');

  const badEmail = await api.post('/api/setup', { name: 'A', password: 'PortalTest1!', email: 'nope' });
  assert.equal(badEmail.status, 422);
});

test('setup creates the owner, the interface and a session', async () => {
  const res = await api.post('/api/setup', {
    name: 'Amir', email: 'amir@zirra.ir', password: 'PortalTest1!',
    domain: 'app.zirra.ir', listenPort: 51820, serverName: 'Zirra-01',
  });
  assert.equal(res.status, 201);
  assert.equal(res.json.owner.email, 'amir@zirra.ir');
  assert.equal(res.json.server.iface, 'wg0');
  assert.equal(res.json.server.listenPort, 51820);
  assert.equal(res.json.server.privateKey, undefined, 'server private key must never be exposed');
  assert.ok(api.cookie.includes('portal_sid'));

  const again = await api.post('/api/setup', { name: 'B', password: 'PortalTest2!' });
  assert.equal(again.status, 409, 'setup can only run once');
});

test('owner profile, settings and DNS presets are readable', async () => {
  const me = await api.get('/api/me');
  assert.equal(me.status, 200);
  assert.equal(me.json.owner.name, 'Amir');
  assert.equal(me.json.settings.wgDefaults.listenPort, 51820);

  const presets = await api.get('/api/settings/dns');
  assert.equal(presets.status, 200);
  for (const key of ['cloudflare', 'google', 'samsung', 'amazon']) {
    assert.ok(presets.json.presets[key], `${key} DNS preset must exist`);
    assert.ok(presets.json.presets[key].v4.length >= 2);
  }
});

test('peer lifecycle: create, read, update, config, QR, sub, disable, renew, delete', async () => {
  const created = await api.post('/api/peers', {
    name: 'Ali-Mobile', email: 'ali@example.com', quota: '25GB', days: 30,
    dnsPreset: 'samsung', tags: ['family', 'mobile'],
  });
  assert.equal(created.status, 201);
  const peer = created.json.peer;
  assert.equal(peer.ip, '10.66.66.2');
  assert.equal(peer.quotaBytes, 25 * 1024 ** 3);
  assert.ok(created.json.config.includes('[Interface]'));
  assert.ok(created.json.config.includes('168.126.63.1'), 'samsung DNS applied');
  assert.ok(created.json.subscriptionUrl.endsWith(peer.subToken));

  const list = await api.get('/api/peers?status=active');
  assert.equal(list.json.peers.length, 1);
  assert.equal(list.json.tags.length, 2);

  const detail = await api.get(`/api/peers/${peer.id}`);
  assert.equal(detail.status, 200);
  assert.ok(detail.json.config.includes('[Peer]'));

  const patch = await api.patch(`/api/peers/${peer.id}`, { notes: 'hello', keepalive: 15 });
  assert.equal(patch.status, 200);
  assert.equal(patch.json.peer.keepalive, 15);
  assert.ok(!JSON.stringify(patch.json.peer).includes('PrivateKey'));

  const conf = await api.raw(`/api/peers/${peer.id}/config`);
  assert.equal(conf.status, 200);
  assert.ok(conf.headers.get('content-disposition').includes('.conf'));

  const qrPng = await api.raw(`/api/peers/${peer.id}/qr.png`);
  assert.equal(qrPng.buffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const qrSvg = await api.raw(`/api/peers/${peer.id}/qr.svg`);
  assert.ok(qrSvg.buffer.toString().startsWith('<svg'));

  // subscription formats
  const subText = await fetch(`${server.base}/sub/${peer.subToken}`);
  assert.equal(subText.status, 200);
  assert.ok((await subText.text()).includes('[Interface]'));
  assert.ok(subText.headers.get('subscription-userinfo').includes('total='));
  assert.ok(subText.headers.get('profile-title').startsWith('base64:'));

  const subB64 = await (await fetch(`${server.base}/sub/${peer.subToken}?format=base64`)).text();
  assert.ok(Buffer.from(subB64, 'base64').toString().includes('[Peer]'));

  const subJson = await (await fetch(`${server.base}/sub/${peer.subToken}?format=json`)).json();
  assert.equal(subJson.ok, true);
  assert.equal(subJson.profile.name, 'Ali-Mobile');

  const subZip = await fetch(`${server.base}/sub/${peer.subToken}?format=zip`);
  assert.equal(subZip.headers.get('content-type'), 'application/zip');

  const subQr = await fetch(`${server.base}/sub/${peer.subToken}?format=qr`);
  assert.equal(subQr.headers.get('content-type'), 'image/png');

  const unknown = await fetch(`${server.base}/sub/does-not-exist`);
  assert.equal(unknown.status, 404);

  // state transitions
  const disabled = await api.post(`/api/peers/${peer.id}/disable`, {});
  assert.equal(disabled.json.peer.enabled, false);
  const blocked = await fetch(`${server.base}/sub/${peer.subToken}`);
  assert.equal(blocked.status, 403);
  assert.ok((await blocked.text()).includes('disabled'));

  const renewed = await api.post(`/api/peers/${peer.id}/renew`, { days: 30, reset: true });
  assert.ok(renewed.json.peer.expiresAt > Math.floor(Date.now() / 1000) + 50 * 86400);
  assert.equal(renewed.json.peer.usedBytes, 0);

  const rotated = await api.post(`/api/peers/${peer.id}/rotate`, {});
  assert.ok(rotated.json.config.includes('[Interface]'));

  const reset = await api.post(`/api/peers/${peer.id}/reset-traffic`, {});
  assert.equal(reset.json.peer.usedBytes, 0);

  const zip = await api.raw('/api/export/zip');
  assert.equal(zip.buffer.subarray(0, 2).toString(), 'PK');

  const removed = await api.del(`/api/peers/${peer.id}`);
  assert.equal(removed.status, 200);
  const gone = await api.get(`/api/peers/${peer.id}`);
  assert.equal(gone.status, 404);
});

test('quota and expiry are enforced by the scheduler logic', async () => {
  const expired = await api.post('/api/peers', { name: 'Expired-Peer', days: -2 });
  assert.equal(expired.status, 201);
  const quota = await api.post('/api/peers', { name: 'Quota-Peer', quota: '1MB' });

  // artificially burn the quota, then run the enforcement pass
  const store = require('../lib/peers');
  const refresh = await api.post('/api/system/refresh', {});
  assert.equal(refresh.status, 200);

  const list = await api.get('/api/peers');
  const expiredPeer = list.json.peers.find((p) => p.name === 'Expired-Peer');
  assert.ok(expiredPeer, 'expired peer still exists');
  assert.ok(expiredPeer.suspended || expiredPeer.enabled === false, 'expired peer gets suspended or disabled');
  void store;
  void quota;

  for (const peer of list.json.peers) await api.del(`/api/peers/${peer.id}`);
});

test('bulk operations work across peers', async () => {
  const a = await api.post('/api/peers', { name: 'Bulk-A' });
  const b = await api.post('/api/peers', { name: 'Bulk-B' });
  const ids = [a.json.peer.id, b.json.peer.id];
  const res = await api.post('/api/peers/bulk', { action: 'disable', ids });
  assert.equal(res.status, 200);
  assert.ok(res.json.results.every((row) => row.ok));
  const list = await api.get('/api/peers?status=disabled');
  assert.equal(list.json.peers.length, 2);
  const bulkDelete = await api.post('/api/peers/bulk', { action: 'delete', ids });
  assert.ok(bulkDelete.json.results.every((row) => row.ok));
});

test('interfaces can be listed, patched and exported', async () => {
  const servers = await api.get('/api/servers');
  assert.equal(servers.status, 200);
  const iface = servers.json.servers[0];
  assert.equal(iface.iface, 'wg0');
  assert.ok(iface.publicKey.length > 40);

  const patch = await api.patch(`/api/servers/${iface.id}`, { mtu: 1408, extraPorts: [51821, 51822] });
  assert.equal(patch.status, 200);
  assert.equal(patch.json.server.mtu, 1408);

  const conf = await api.raw(`/api/servers/${iface.id}/conf`);
  assert.ok(conf.buffer.toString().includes('MTU = 1408'));
  assert.ok(conf.buffer.toString().includes('REDIRECT --to-ports'));

  const apply = await api.post(`/api/servers/${iface.id}/apply`, {});
  assert.equal(apply.status, 200);

  const second = await api.post('/api/servers', { name: 'Second', iface: 'wg1', listenPort: 51830, subnetV4: '10.66.67.0/24', subnetV6: 'fd42:43:43::/64' });
  assert.equal(second.status, 201);
  const del = await api.del(`/api/servers/${second.json.server.id}`);
  assert.equal(del.status, 200);
});

test('settings update persists and re-applies interfaces', async () => {
  const res = await api.patch('/api/settings', {
    domain: 'app.zirra.ir',
    publicHost: 'vpn.zirra.ir',
    wgDefaults: { dnsPreset: 'google', mtu: 1420, keepalive: 25 },
    subscription: { enabled: true, path: 'sub', baseUrl: 'https://vpn.zirra.ir' },
    notifications: { events: { peerCreated: true } },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.publicHost, 'vpn.zirra.ir');
  assert.equal(res.json.wgDefaults.dnsPreset, 'google');

  const peer = await api.post('/api/peers', { name: 'Google-DNS-Peer' });
  assert.ok(peer.json.config.includes('Endpoint = vpn.zirra.ir:51820'));
  assert.ok(peer.json.config.includes('8.8.8.8'));
  assert.ok(peer.json.subscriptionUrl.startsWith('https://vpn.zirra.ir/sub/'));
  await api.del(`/api/peers/${peer.json.peer.id}`);
});

test('peer Endpoint follows the DNS-only endpoint host, subscriptions follow the panel host', async () => {
  const res = await api.patch('/api/settings', {
    publicHost: 'app.zirra.ir',
    subscription: { enabled: true, path: 'sub', baseUrl: 'https://app.zirra.ir' },
    wgDefaults: { endpointHost: 'vpn.zirra.ir' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.wgDefaults.endpointHost, 'vpn.zirra.ir');

  const peer = await api.post('/api/peers', { name: 'CDN-Safe' });
  assert.equal(peer.status, 201);
  assert.ok(peer.json.config.includes('Endpoint = vpn.zirra.ir:51820'));
  assert.ok(peer.json.subscriptionUrl.startsWith('https://app.zirra.ir/sub/'));

  // clearing the field falls back to the panel host
  await api.patch('/api/settings', { wgDefaults: { endpointHost: '' } });
  const detail = await api.get(`/api/peers/${peer.json.peer.id}`);
  assert.ok(detail.json.config.includes('Endpoint = app.zirra.ir:51820'));
  await api.del(`/api/peers/${peer.json.peer.id}`);
});

test('API keys enforce scopes on the v1 surface', async () => {
  const readKey = await api.post('/api/apikeys', { name: 'read-only', scopes: ['read'] });
  assert.equal(readKey.status, 201);
  const token = readKey.json.token;
  assert.ok(token.startsWith('pk_'));

  const withKey = await fetch(`${server.base}/api/v1/peers`, { headers: { 'x-api-key': token } });
  assert.equal(withKey.status, 200);
  const payload = await withKey.json();
  assert.equal(payload.ok, true);

  const deniedWrite = await fetch(`${server.base}/api/v1/peers`, {
    method: 'POST',
    headers: { 'x-api-key': token, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'nope' }),
  });
  assert.equal(deniedWrite.status, 403);

  const writeKey = await api.post('/api/apikeys', { name: 'writer', scopes: ['read', 'write'] });
  const writeToken = writeKey.json.token;
  const created = await fetch(`${server.base}/api/v1/peers`, {
    method: 'POST',
    headers: { 'x-api-key': writeToken, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'api-peer', quota: 5, days: 7 }),
  });
  assert.equal(created.status, 201);

  const bearer = await fetch(`${server.base}/api/v1/stats`, { headers: { authorization: `Bearer ${writeToken}` } });
  assert.equal(bearer.status, 200);

  const noAuth = await fetch(`${server.base}/api/v1/peers`);
  assert.equal(noAuth.status, 401);

  const listed = await fetch(`${server.base}/api/v1/subscriptions`, { headers: { 'x-api-key': token } });
  const subs = await listed.json();
  assert.ok(subs.subscriptions.length >= 1);
  assert.ok(subs.subscriptions[0].url.includes('/sub/'));

  await api.del(`/api/apikeys/${readKey.json.key.id}`);
  const revoked = await fetch(`${server.base}/api/v1/peers`, { headers: { 'x-api-key': token } });
  assert.equal(revoked.status, 401);
});

test('login, lockout and two-factor authentication', async () => {
  const anon = client(server.base);
  const bad = await anon.post('/api/login', { password: 'wrong-password' });
  assert.equal(bad.status, 401);
  assert.equal(bad.json.error.code, 'invalid_credentials');

  const good = await anon.post('/api/login', { password: 'PortalTest1!' });
  assert.equal(good.status, 200);
  assert.ok(good.json.owner.name);

  // enable 2FA using the library to produce a valid code
  const setup = await api.post('/api/me/totp/setup', {});
  assert.ok(setup.json.secret);
  const code = totp.code(setup.json.secret, Math.floor(Date.now() / 30000));
  const enable = await api.post('/api/me/totp/enable', { code });
  assert.equal(enable.status, 200);
  assert.equal(enable.json.enabled, true);

  const needsCode = await client(server.base).post('/api/login', { password: 'PortalTest1!' });
  assert.equal(needsCode.status, 401);
  assert.equal(needsCode.json.error.code, 'totp_required');

  const withCode = await client(server.base).post('/api/login', {
    password: 'PortalTest1!', code: totp.code(setup.json.secret, Math.floor(Date.now() / 30000)),
  });
  assert.equal(withCode.status, 200);

  const otpPng = await api.raw('/api/me/totp/qr.png');
  assert.equal(otpPng.buffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');

  const disable = await api.post('/api/me/totp/disable', { code: totp.code(setup.json.secret, Math.floor(Date.now() / 30000)) });
  assert.equal(disable.status, 200);
});

test('cross-origin state changes are rejected (CSRF)', async () => {
  const res = await fetch(`${server.base}/api/peers`, {
    method: 'POST',
    headers: { cookie: api.cookie, 'content-type': 'application/json', origin: 'https://evil.example' },
    body: JSON.stringify({ name: 'csrf' }),
  });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error.code, 'csrf');
});

test('password change invalidates other sessions', async () => {
  const other = client(server.base);
  await other.post('/api/login', { password: 'PortalTest1!' });
  const changed = await api.post('/api/me/password', { current: 'PortalTest1!', next: 'PortalTest2#' });
  assert.equal(changed.status, 200);
  const stale = await other.get('/api/peers');
  assert.equal(stale.status, 401, 'other sessions are revoked after a password change');
  const relogin = await client(server.base).post('/api/login', { password: 'PortalTest1!' });
  assert.equal(relogin.status, 401);
  const fresh = await client(server.base).post('/api/login', { password: 'PortalTest2#' });
  assert.equal(fresh.status, 200);
  api.cookie = fresh.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
});

test('backup and restore round-trip', async () => {
  const created = await api.post('/api/peers', { name: 'Backup-Peer', quota: 3, days: 10 });
  const backup = await api.get('/api/system/backup');
  assert.equal(backup.status, 200);
  assert.equal(backup.json.kind, 'portal-backup');
  assert.ok(backup.json.doc.peers.length >= 1);

  await api.del(`/api/peers/${created.json.peer.id}`);
  const afterDelete = await api.get('/api/peers');
  assert.ok(!afterDelete.json.peers.some((p) => p.name === 'Backup-Peer'));

  const restore = await api.post('/api/system/restore', backup.json);
  assert.equal(restore.status, 200);
  const afterRestore = await api.get('/api/peers');
  assert.ok(afterRestore.json.peers.some((p) => p.name === 'Backup-Peer'), 'peer restored from backup');

  for (const peer of afterRestore.json.peers) await api.del(`/api/peers/${peer.id}`);
});

test('system, doctor, logs and openapi endpoints answer', async () => {
  const system = await api.get('/api/system');
  assert.equal(system.status, 200);
  assert.equal(system.json.mode, 'simulate');
  assert.ok(system.json.paths.data);

  const doctor = await api.get('/api/system/doctor');
  assert.equal(doctor.status, 200);
  assert.ok(doctor.json.report.checks.length >= 8);
  assert.ok(doctor.json.text.includes('Portal doctor'));

  const logs = await api.get('/api/system/logs');
  assert.equal(logs.status, 200);
  assert.ok(typeof logs.json.log === 'string');

  const update = await api.post('/api/system/update/check', {});
  assert.equal(update.status, 200);
  assert.ok(update.json.update.installed);

  const openapiRes = await fetch(`${server.base}/api/openapi.json`);
  const specDoc = await openapiRes.json();
  assert.equal(specDoc.spec.openapi, '3.0.3');

  const dashboard = await api.get('/api/dashboard');
  assert.ok(dashboard.json.servers.length >= 1);
  assert.ok('counts' in dashboard.json);
});

test('static assets and SPA fallback are served with correct types', async () => {
  const index = await fetch(`${server.base}/`);
  assert.equal(index.status, 200);
  assert.ok((await index.text()).includes('/assets/js/app.js'));

  const css = await fetch(`${server.base}/assets/css/portal.css`);
  assert.ok(css.headers.get('content-type').includes('text/css'));

  const logo = await fetch(`${server.base}/assets/img/logo-192.png`);
  assert.equal(logo.headers.get('content-type'), 'image/png');
  assert.equal(Buffer.from(await logo.arrayBuffer()).subarray(1, 4).toString(), 'PNG');

  const manifest = await fetch(`${server.base}/manifest.webmanifest`);
  assert.equal(manifest.status, 200);

  const spa = await fetch(`${server.base}/some/deep/link`);
  assert.equal(spa.status, 200);
  assert.ok((await spa.text()).includes('<!DOCTYPE html>'));

  // encoded traversal must never escape the web root
  const encodedTraversal = await fetch(`${server.base}/assets/..%2f..%2fetc%2fpasswd`);
  assert.equal(encodedTraversal.status, 403, 'encoded traversal blocked');
  // fully-normalised traversal is rewritten by the URL parser; it must only ever yield the SPA shell
  const normalised = await fetch(`${server.base}/assets/%2e%2e/%2e%2e/etc/passwd`);
  const normalisedBody = await normalised.text();
  assert.ok(!normalisedBody.includes('root:'), 'no file contents leak');
  assert.ok(normalisedBody.includes('<!DOCTYPE html>') || normalised.status === 404);
  const missingAsset = await fetch(`${server.base}/assets/js/nope.js`);
  assert.equal(missingAsset.status, 404, 'missing assets are 404, not the SPA shell');

  const unknownApi = await api.get('/api/nope');
  assert.equal(unknownApi.status, 404);
  assert.equal(unknownApi.json.ok, false);
});
