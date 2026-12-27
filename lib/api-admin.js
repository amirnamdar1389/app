'use strict';
/** Admin API: interfaces, settings, API keys, artifacts, system + maintenance. */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const auth = require('./auth');
const metrics = require('./metrics');
const updater = require('./updater');
const wg = require('./wg');
const paths = require('./paths');
const svc = require('./peers');
const qr = require('./qr');
const { createZip } = require('./zip');
const { DNS_PRESETS } = require('./store');
const { ok, fail, send, hash: sha256 } = require('./http');
const { nowSec, bytesHuman, dateHuman, toInt } = require('./util');
const { plainText } = require('./doctor');
const notifyLib = require('./notify');

function register(router, store) {
  /* -------------------------------- interfaces ------------------------------ */
  router.get('/api/servers', async (ctx) => {
    const list = [];
    for (const server of store.doc.servers) {
      const status = server.backend === 'wgeasy'
        ? { up: Boolean(server.status && server.status.up), exists: true, mode: 'wgeasy', error: (server.status || {}).error || '' }
        : await wg.ifaceInfo(server);
      const peers = store.peersOf(server.id);
      list.push({
        id: server.id,
        name: server.name,
        iface: server.iface,
        listenPort: server.listenPort,
        extraPorts: server.extraPorts || [],
        addressV4: server.addressV4,
        addressV6: server.addressV6,
        subnetV4: server.subnetV4,
        subnetV6: server.subnetV6,
        publicKey: server.publicKey,
        mtu: server.mtu,
        outIface: server.outIface,
        enabled: server.enabled,
        createdAt: server.createdAt,
        backend: server.backend || 'local',
        wgeasy: server.backend === 'wgeasy' ? {
          url: (server.wgeasy || {}).url || '',
          hasToken: Boolean((server.wgeasy || {}).token),
          hasPassword: Boolean((server.wgeasy || {}).password),
          clients: ((server.status || {}).clients) || 0,
          lastSyncAt: server.lastSyncAt || null,
        } : null,
        endpoint: server.backend === 'wgeasy'
          ? `${(server.wgeasy || {}).url || ''}`.replace(/^https?:\/\//, '')
          : `${endpointHost(store)}:${server.listenPort}`,
        status,
        peers: peers.length,
        activePeers: peers.filter((p) => p.enabled && !p.suspended).length,
        traffic: peers.reduce((sum, p) => sum + (p.usedBytes || 0), 0),
        trafficHuman: bytesHuman(peers.reduce((sum, p) => sum + (p.usedBytes || 0), 0)),
      });
    }
    ok(ctx.res, { servers: list, mode: wg.state.mode });
  });

  router.post('/api/servers', async (ctx) => {
    const body = await ctx.body();
    // a remote wg-easy backend is verified first: no half-configured server
    if (body.backend === 'wgeasy') {
      const wgeasy = require('./wgeasy');
      try {
        const report = await wgeasy.probe(body.wgeasy || {});
        body.wgeasy = { ...(body.wgeasy || {}), probe: report };
      } catch (err) {
        return fail(ctx.res, 422, 'wgeasy_unreachable', err.message);
      }
    }
    const server = svc.createServer(store, body);
    const applied = await svc.applyServer(store, server.id);
    store.audit({ action: 'server.create', actor: store.owner.name, target: server.id, detail: `${server.iface} (${server.backend})`, ip: ctx.ip });
    ok(ctx.res, { server: sanitiseServer(server), applied }, 201);
  });

  /** Never leak wg-easy credentials to the browser. */
  function sanitiseServer(server) {
    return {
      ...server,
      privateKey: undefined,
      wgeasy: server.wgeasy ? {
        url: server.wgeasy.url,
        hasToken: Boolean(server.wgeasy.token),
        hasPassword: Boolean(server.wgeasy.password),
        insecure: server.wgeasy.insecure !== false,
      } : null,
    };
  }

  // test a wg-easy instance without creating anything
  router.post('/api/servers/test-wgeasy', async (ctx) => {
    const body = await ctx.body();
    const wgeasy = require('./wgeasy');
    try {
      const report = await wgeasy.probe(body.wgeasy || body || {});
      return ok(ctx.res, report);
    } catch (err) {
      return fail(ctx.res, 502, 'wgeasy_unreachable', err.message);
    }
  });

  // import the clients that already live in wg-easy
  router.post('/api/servers/:id/wgeasy/import', async (ctx) => {
    const server = store.server(ctx.params.id);
    if (!server || server.backend !== 'wgeasy') return fail(ctx.res, 404, 'not_found', 'this is not a wg-easy server');
    const wgeasy = require('./wgeasy');
    let clients = [];
    try {
      clients = await wgeasy.listClients(server.wgeasy);
    } catch (err) {
      return fail(ctx.res, 502, 'wgeasy_unreachable', err.message);
    }
    const created = [];
    const skipped = [];
    for (const client of clients) {
      if (store.doc.peers.some((p) => p.remoteId === client.id || (client.publicKey && p.publicKey === client.publicKey))) {
        skipped.push(client.name || client.id);
        continue;
      }
      // the client already exists remotely: adopt it instead of creating a twin
      const { peer } = await svc.createPeer(store, {
        name: client.name || `wgeasy-${client.id.slice(0, 6)}`,
        serverId: server.id,
        ip: client.address ? client.address.split('/')[0] : undefined,
        enabled: client.enabled,
        remoteId: client.id,
        publicKey: client.publicKey,
      }, { skipRemote: true, actor: store.owner.name, ip: ctx.ip });
      try {
        const conf = await wgeasy.clientConfig(server.wgeasy, client.id);
        if (conf && conf.includes('[Interface]')) peer.remoteConfig = conf;
      } catch { /* config export may be disabled for imported clients */ }
      store.save(true);
      created.push({ id: peer.id, name: peer.name });
    }
    store.audit({ action: 'server.wgeasy.import', actor: store.owner.name, target: server.id, detail: `${created.length} imported`, ip: ctx.ip });
    return ok(ctx.res, { created, skipped, total: clients.length });
  });

  router.patch('/api/servers/:id', async (ctx) => {
    const server = store.server(ctx.params.id);
    if (!server) return fail(ctx.res, 404, 'not_found', 'interface not found');
    const body = await ctx.body();
    for (const key of ['name', 'mtu', 'outIface', 'enabled']) {
      if (body[key] !== undefined) server[key] = body[key];
    }
    if (body.listenPort !== undefined) server.listenPort = toInt(body.listenPort, server.listenPort);
    if (body.extraPorts !== undefined) {
      server.extraPorts = (Array.isArray(body.extraPorts) ? body.extraPorts : []).map(Number).filter((p) => p > 0 && p < 65536);
    }
    if (body.subnetV4) server.subnetV4 = String(body.subnetV4);
    if (body.subnetV6) server.subnetV6 = String(body.subnetV6);
    if (body.addressV4) server.addressV4 = String(body.addressV4);
    if (body.addressV6) server.addressV6 = String(body.addressV6);
    if (body.wgeasy && server.backend === 'wgeasy') {
      // credentials can be rotated without recreating the server
      const current = server.wgeasy || {};
      server.wgeasy = {
        url: String(body.wgeasy.url !== undefined ? body.wgeasy.url : current.url).replace(/\/+$/, ''),
        token: body.wgeasy.token !== undefined ? String(body.wgeasy.token) : current.token,
        password: body.wgeasy.password !== undefined ? String(body.wgeasy.password) : current.password,
        insecure: body.wgeasy.insecure !== undefined ? Boolean(body.wgeasy.insecure) : current.insecure,
      };
      try {
        const report = await require('./wgeasy').probe(server.wgeasy);
        server.status = { up: true, exists: true, mode: 'wgeasy', clients: report.clients };
      } catch (err) {
        return fail(ctx.res, 502, 'wgeasy_unreachable', err.message);
      }
    }
    store.save(true);
    const applied = await svc.applyServer(store, server.id);
    store.audit({ action: 'server.update', actor: store.owner.name, target: server.id, detail: Object.keys(body).join(','), ip: ctx.ip });
    ok(ctx.res, { server: sanitiseServer(server), applied });
  });

  router.delete('/api/servers/:id', async (ctx) => {
    const server = store.server(ctx.params.id);
    if (!server) return fail(ctx.res, 404, 'not_found', 'interface not found');
    const peers = store.peersOf(server.id);
    if (peers.length && !ctx.query.get('force')) {
      return fail(ctx.res, 409, 'in_use', `this interface still has ${peers.length} peer(s)`);
    }
    // a remote wg-easy instance owns its interface — never tear it down from here
    if (server.backend !== 'wgeasy') await wg.downServer(server);
    store.doc.peers = store.doc.peers.filter((p) => p.serverId !== server.id);
    store.doc.servers = store.doc.servers.filter((s) => s.id !== server.id);
    store.save(true);
    store.audit({ action: 'server.delete', actor: store.owner.name, target: server.id, ip: ctx.ip });
    ok(ctx.res, { deleted: true });
  });

  router.post('/api/servers/:id/apply', async (ctx) => {
    const applied = await svc.applyServer(store, ctx.params.id);
    ok(ctx.res, { applied });
  });

  router.post('/api/servers/:id/restart', async (ctx) => {
    const server = store.server(ctx.params.id);
    if (!server) return fail(ctx.res, 404, 'not_found', 'interface not found');
    const applied = await svc.applyServer(store, server.id);
    const restarted = server.backend === 'wgeasy'
      ? { ok: true, mode: 'wgeasy', note: 'the remote instance owns the interface' }
      : await wg.restartInterface(server);
    store.audit({ action: 'server.restart', actor: store.owner.name, target: server.id, ip: ctx.ip });
    ok(ctx.res, { applied, restarted });
  });

  router.get('/api/servers/:id/conf', (ctx) => {
    const server = store.server(ctx.params.id);
    if (!server) return fail(ctx.res, 404, 'not_found', 'interface not found');
    const conf = require('./wgconf').renderServerConf(server, store.peersOf(server.id), store.settings, { version: paths.version });
    send(ctx.res, 200, conf, {
      'content-type': 'text/plain; charset=utf-8',
      'content-disposition': `attachment; filename="${server.iface}.conf"`,
      'cache-control': 'no-store',
    });
  });

  /* -------------------------------- artifacts ------------------------------- */
  function peerOr404(ctx) {
    const peer = store.peer(ctx.params.id);
    if (!peer) {
      fail(ctx.res, 404, 'not_found', 'peer not found');
      return null;
    }
    return peer;
  }

  router.get('/api/peers/:id/config', (ctx) => {
    const peer = peerOr404(ctx);
    if (!peer) return;
    const conf = svc.clientConfig(store, peer);
    send(ctx.res, 200, conf, {
      'content-type': 'text/plain; charset=utf-8',
      'content-disposition': `attachment; filename="${require('./sub').safeName(peer.name)}.conf"`,
      'cache-control': 'no-store',
    });
  });

  router.get('/api/peers/:id/qr.png', (ctx) => {
    const peer = peerOr404(ctx);
    if (!peer) return;
    const png = qr.png(svc.clientConfig(store, peer), { scale: Math.min(16, toInt(ctx.query.get('scale'), 8) || 8) });
    send(ctx.res, 200, png, { 'content-type': 'image/png', 'cache-control': 'no-store' });
  });

  router.get('/api/peers/:id/qr.svg', (ctx) => {
    const peer = peerOr404(ctx);
    if (!peer) return;
    send(ctx.res, 200, qr.svg(svc.clientConfig(store, peer)), {
      'content-type': 'image/svg+xml', 'cache-control': 'no-store',
    });
  });

  router.get('/api/export/zip', (ctx) => {
    const ids = String(ctx.query.get('ids') || '').split(',').map((s) => s.trim()).filter(Boolean);
    const peers = ids.length ? ids.map((id) => store.peer(id)).filter(Boolean) : store.doc.peers;
    if (!peers.length) return fail(ctx.res, 404, 'empty', 'no peers to export');
    const files = [];
    for (const peer of peers) {
      const conf = svc.clientConfig(store, peer);
      const name = require('./sub').safeName(peer.name);
      files.push({ name: `${name}.conf`, data: conf });
      files.push({ name: `${name}-qr.png`, data: qr.png(conf, { scale: 10 }) });
    }
    files.push({
      name: 'portal-export.json',
      data: JSON.stringify({
        exportedAt: new Date().toISOString(),
        host: store.settings.publicHost,
        peers: peers.map((p) => ({ id: p.id, name: p.name, ip: p.ip, ip6: p.ip6, expiresAt: p.expiresAt, quotaBytes: p.quotaBytes })),
      }, null, 2),
    });
    const zip = createZip(files);
    send(ctx.res, 200, zip, {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="portal-configs-${Date.now()}.zip"`,
      'cache-control': 'no-store',
    });
  });

  /* --------------------------------- settings ------------------------------- */
  router.get('/api/settings', (ctx) => {
    ok(ctx.res, require('./api-core').publicSettings(store));
  });

  router.get('/api/settings/dns', (ctx) => ok(ctx.res, {
    presets: DNS_PRESETS,
    current: store.settings.wgDefaults.dnsPreset,
  }));

  router.patch('/api/settings', async (ctx) => {
    const body = await ctx.body();
    const s = store.settings;
    const stringFields = ['domain', 'publicHost', 'language', 'theme'];
    for (const key of stringFields) {
      if (body[key] !== undefined) s[key] = String(body[key]).trim();
    }
    if (body.panelPort !== undefined) s.panelPort = toInt(body.panelPort, s.panelPort);
    if (body.panelTls !== undefined) s.panelTls = Boolean(body.panelTls);

    if (body.wgDefaults && typeof body.wgDefaults === 'object') {
      const w = body.wgDefaults;
      if (w.listenPort !== undefined) s.wgDefaults.listenPort = toInt(w.listenPort, s.wgDefaults.listenPort);
      if (w.mtu !== undefined) s.wgDefaults.mtu = toInt(w.mtu, s.wgDefaults.mtu);
      if (w.keepalive !== undefined) s.wgDefaults.keepalive = toInt(w.keepalive, 21);
      if (w.endpointHost !== undefined) {
        const host = String(w.endpointHost).trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
        s.wgDefaults.endpointHost = host.slice(0, 253);
      }
      if (w.dnsPreset !== undefined && (DNS_PRESETS[w.dnsPreset] || w.dnsPreset === 'custom')) s.wgDefaults.dnsPreset = w.dnsPreset;
      if (Array.isArray(w.dnsCustom)) s.wgDefaults.dnsCustom = w.dnsCustom.map(String).slice(0, 6);
      if (w.allowedIps !== undefined) s.wgDefaults.allowedIps = String(w.allowedIps);
      if (w.ipv6 !== undefined) s.wgDefaults.ipv6 = Boolean(w.ipv6);
      if (Array.isArray(w.extraPorts)) s.wgDefaults.extraPorts = w.extraPorts.map(Number).filter((p) => p > 0 && p < 65536);
    }
    if (body.subscription && typeof body.subscription === 'object') {
      const sub = body.subscription;
      if (sub.enabled !== undefined) s.subscription.enabled = Boolean(sub.enabled);
      if (sub.path !== undefined) s.subscription.path = String(sub.path).replace(/^\/+|\/+$/g, '') || 'sub';
      if (sub.baseUrl !== undefined) s.subscription.baseUrl = String(sub.baseUrl).replace(/\/+$/, '');
      if (sub.title !== undefined) s.subscription.title = String(sub.title).slice(0, 40);
    }
    if (body.api && typeof body.api === 'object' && body.api.enabled !== undefined) {
      s.api.enabled = Boolean(body.api.enabled);
    }
    if (body.notifications && typeof body.notifications === 'object') {
      const n = body.notifications;
      for (const key of ['webhookUrl', 'telegramToken', 'telegramChatId']) {
        if (n[key] !== undefined) s.notifications[key] = String(n[key]).trim();
      }
      if (n.events && typeof n.events === 'object') {
        s.notifications.events = { ...s.notifications.events, ...n.events };
      }
    }
    if (body.security && typeof body.security === 'object') {
      const sec = body.security;
      if (sec.sessionHours !== undefined) s.security.sessionHours = Math.max(1, Math.min(720, toInt(sec.sessionHours, 12)));
      if (sec.maxFailed !== undefined) s.security.maxFailed = Math.max(3, toInt(sec.maxFailed, 8));
      if (sec.lockMinutes !== undefined) s.security.lockMinutes = Math.max(1, toInt(sec.lockMinutes, 15));
      if (sec.notifications !== undefined) s.security.notifications = Boolean(sec.notifications);
      if (sec.allowedCidrs !== undefined) {
        const list = Array.isArray(sec.allowedCidrs) ? sec.allowedCidrs : String(sec.allowedCidrs).split(/[,\s]+/);
        s.security.allowedCidrs = list.map((entry) => String(entry).trim()).filter(Boolean).slice(0, 50);
      }
    }
    if (body.alerts && typeof body.alerts === 'object') {
      const a = body.alerts;
      if (a.enabled !== undefined) s.alerts.enabled = Boolean(a.enabled);
      if (a.quotaPct !== undefined) s.alerts.quotaPct = Math.max(0, Math.min(100, toInt(a.quotaPct, 90)));
      if (a.diskPct !== undefined) s.alerts.diskPct = Math.max(0, Math.min(100, toInt(a.diskPct, 90)));
      if (a.offlineMinutes !== undefined) s.alerts.offlineMinutes = Math.max(0, Math.min(1440, toInt(a.offlineMinutes, 0)));
    }
    if (body.updates && typeof body.updates === 'object') {
      if (body.updates.channel !== undefined) {
        s.updates.channel = ['stable', 'beta'].includes(String(body.updates.channel)) ? String(body.updates.channel) : 'stable';
      }
      if (body.updates.auto !== undefined) s.updates.auto = Boolean(body.updates.auto);
    }
    if (body.maintenance && typeof body.maintenance === 'object') {
      const m = body.maintenance;
      if (m.autoBackup !== undefined) s.maintenance.autoBackup = Boolean(m.autoBackup);
      if (m.backupKeep !== undefined) s.maintenance.backupKeep = Math.max(1, Math.min(60, toInt(m.backupKeep, 7)));
      if (m.sampleSeconds !== undefined) s.maintenance.sampleSeconds = Math.max(15, toInt(m.sampleSeconds, 60));
      if (m.enforceSeconds !== undefined) s.maintenance.enforceSeconds = Math.max(15, toInt(m.enforceSeconds, 60));
      if (m.mode !== undefined) s.maintenance.mode = Boolean(m.mode);
      if (m.notice !== undefined) s.maintenance.notice = String(m.notice).slice(0, 300);
      if (m.monthlyReset !== undefined) s.maintenance.monthlyReset = Boolean(m.monthlyReset);
      if (m.windowStart !== undefined) s.maintenance.windowStart = String(m.windowStart).slice(0, 5);
      if (m.windowEnd !== undefined) s.maintenance.windowEnd = String(m.windowEnd).slice(0, 5);
    }
    if (body.branding && typeof body.branding === 'object') {
      if (body.branding.panelName !== undefined) s.branding.panelName = String(body.branding.panelName).slice(0, 40);
      if (body.branding.tagline !== undefined) s.branding.tagline = String(body.branding.tagline).slice(0, 80);
    }
    s.subscription.baseUrl = s.subscription.baseUrl || `https://${s.publicHost}`;
    store.save(true);
    for (const server of store.doc.servers) await svc.applyServer(store, server.id);
    store.audit({ action: 'settings.update', actor: store.owner.name, detail: Object.keys(body).join(','), ip: ctx.ip });
    ok(ctx.res, require('./api-core').publicSettings(store));
  });

  /* --------------------------------- api keys -------------------------------- */
  router.get('/api/apikeys', (ctx) => ok(ctx.res, {
    keys: store.doc.apiKeys.map((k) => ({
      id: k.id, name: k.name, prefix: k.prefix, scopes: k.scopes,
      createdAt: k.createdAt, lastUsed: k.lastUsed, expiresAt: k.expiresAt, revoked: k.revoked,
    })),
    apiEnabled: store.settings.api.enabled,
    baseUrl: `https://${store.settings.publicHost}/api/v1`,
  }));

  router.post('/api/apikeys', async (ctx) => {
    const body = await ctx.body();
    const name = String(body.name || '').trim() || 'api key';
    const scopes = Array.isArray(body.scopes) && body.scopes.length ? body.scopes.filter((x) => ['read', 'write'].includes(x)) : ['read'];
    const raw = `pk_${crypto.randomBytes(24).toString('base64url')}`;
    const key = {
      id: require('./util').id('key'),
      name: name.slice(0, 60),
      prefix: raw.slice(0, 12),
      hash: sha256(raw),
      scopes,
      createdAt: nowSec(),
      lastUsed: 0,
      expiresAt: body.expiresInDays ? nowSec() + Number(body.expiresInDays) * 86400 : null,
      revoked: false,
    };
    store.doc.apiKeys.push(key);
    store.save(true);
    store.audit({ action: 'apikey.create', actor: store.owner.name, target: key.id, detail: name, ip: ctx.ip });
    ok(ctx.res, { key: { ...key, hash: undefined }, token: raw }, 201);
  });

  router.delete('/api/apikeys/:id', (ctx) => {
    const key = store.doc.apiKeys.find((k) => k.id === ctx.params.id);
    if (!key) return fail(ctx.res, 404, 'not_found', 'key not found');
    store.doc.apiKeys = store.doc.apiKeys.filter((k) => k.id !== key.id);
    store.save(true);
    store.audit({ action: 'apikey.revoke', actor: store.owner.name, target: key.id, ip: ctx.ip });
    ok(ctx.res, { revoked: true });
  });

  /* ----------------------------------- logs ---------------------------------- */
  router.get('/api/audit', (ctx) => {
    const limit = Math.min(300, toInt(ctx.query.get('limit'), 100) || 100);
    const action = String(ctx.query.get('action') || '').trim().toLowerCase();
    const actor = String(ctx.query.get('actor') || '').trim().toLowerCase();
    const from = toInt(ctx.query.get('from'), 0);
    const to = toInt(ctx.query.get('to'), 0);
    let rows = store.doc.audit;
    // v3.7: server-side filtering so big logs stay usable
    if (action) rows = rows.filter((row) => String(row.action || '').toLowerCase().includes(action));
    if (actor) rows = rows.filter((row) => String(row.actor || '').toLowerCase().includes(actor));
    if (from) rows = rows.filter((row) => (row.at || row.ts || 0) >= from);
    if (to) rows = rows.filter((row) => (row.at || row.ts || 0) <= to);
    ok(ctx.res, {
      audit: rows.slice(0, limit),
      events: store.doc.events.slice(0, limit),
      filters: { action, actor, from, to, limit },
      total: rows.length,
    });
  });

  /* ---------------------------------- system --------------------------------- */
  router.get('/api/system', async (ctx) => {
    const info = await wg.detect(true);
    const host = await metrics.snapshot();
    const wgVersion = await metrics.wireguardVersion();
    ok(ctx.res, {
      version: paths.version,
      node: process.version,
      mode: info.mode,
      reason: info.reason,
      kernelModule: info.kernelModule,
      wgVersion,
      host,
      paths: {
        home: paths.HOME,
        data: paths.DATA_DIR,
        logs: paths.LOG_DIR,
        wgConfigDir: paths.WG_DIR,
      },
      stats: {
        peers: store.doc.peers.length,
        servers: store.doc.servers.length,
        sessions: store.doc.sessions.length,
        apiKeys: store.doc.apiKeys.length,
        auditEntries: store.doc.audit.length,
      },
      environment: {
        uid: typeof process.getuid === 'function' ? process.getuid() : null,
        root: paths.IS_ROOT,
        platform: `${os.type()} ${os.release()}`,
        uptime: Math.round(process.uptime()),
      },
      update: {
        installed: paths.version,
        latest: store.doc.meta.latestVersion,
        available: store.doc.meta.latestVersion ? updater.compareVersions(store.doc.meta.latestVersion, paths.version) > 0 : false,
        checkedAt: store.doc.meta.lastUpdateCheck,
        selfUpdateEnabled: String(process.env.PORTAL_ALLOW_SELF_UPDATE || '') === '1',
      },
    });
  });

  router.post('/api/system/update/check', async (ctx) => {
    const result = await updater.check(store);
    ok(ctx.res, { update: result });
  });

  router.post('/api/system/update', async (ctx) => {
    const result = await updater.selfUpdate();
    store.audit({ action: 'system.update', actor: store.owner.name, detail: result.ok ? 'ok' : result.code || 'failed', ip: ctx.ip });
    if (!result.ok) return fail(ctx.res, 409, result.code || 'update_failed', result.message || result.output || 'update failed');
    ok(ctx.res, { update: result });
  });

  router.get('/api/system/doctor', async (ctx) => {
    const report = await require('./doctor').run(store);
    ok(ctx.res, { report, text: plainText(report) });
  });

  router.get('/api/system/logs', (ctx) => {
    const lines = Math.min(1000, toInt(ctx.query.get('lines'), 200) || 200);
    const file = path.join(paths.LOG_DIR, 'portal.log');
    let content = '';
    try {
      const stat = fs.statSync(file);
      const fd = fs.openSync(file, 'r');
      const size = Math.min(stat.size, 400 * 1024);
      const buf = Buffer.alloc(size);
      fs.readSync(fd, buf, 0, size, Math.max(0, stat.size - size));
      fs.closeSync(fd);
      content = buf.toString('utf8').split('\n').slice(-lines).join('\n');
    } catch {
      content = '(no log file yet — the panel writes to stdout / journald when run as a service)';
    }
    ok(ctx.res, { log: content, file });
  });

  router.post('/api/system/test-notification', async (ctx) => {
    const results = await notifyLib.notify(store, 'peerCreated', {
      name: 'Portal test peer', ip: '10.66.66.99',
    });
    ok(ctx.res, { results, configured: Boolean(store.settings.notifications.webhookUrl || (store.settings.notifications.telegramToken && store.settings.notifications.telegramChatId)) });
  });

  router.post('/api/system/refresh', async (ctx) => {
    const stats = await svc.collectStats(store);
    const enforced = await svc.enforceLimits(store);
    ok(ctx.res, { stats, enforced: enforced.length });
  });

  /* ---------------------------- backup / restore ----------------------------- */
  router.get('/api/system/backup', (ctx) => {
    const payload = {
      kind: 'portal-backup',
      version: paths.version,
      exportedAt: new Date().toISOString(),
      doc: store.doc,
    };
    store.audit({ action: 'system.backup', actor: store.owner.name, ip: ctx.ip });
    send(ctx.res, 200, JSON.stringify(payload, null, 2), {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="portal-backup-${new Date().toISOString().slice(0, 10)}.json"`,
      'cache-control': 'no-store',
    });
  });

  router.post('/api/system/restore', async (ctx) => {
    const body = await ctx.body();
    const incoming = body.doc || body;
    if (!incoming || typeof incoming !== 'object' || !Array.isArray(incoming.peers)) {
      return fail(ctx.res, 422, 'invalid_backup', 'this file does not look like a Portal backup');
    }
    const keepSessions = store.doc.sessions;
    store.doc = {
      ...store.doc,
      owner: incoming.owner || store.doc.owner,
      settings: { ...store.doc.settings, ...(incoming.settings || {}) },
      servers: Array.isArray(incoming.servers) ? incoming.servers : store.doc.servers,
      peers: incoming.peers,
      apiKeys: Array.isArray(incoming.apiKeys) ? incoming.apiKeys : store.doc.apiKeys,
      sessions: keepSessions,
      traffic: incoming.traffic || {},
      counters: incoming.counters || store.doc.counters,
      schema: store.doc.schema,
    };
    store.migrate();
    store.save(true);
    for (const server of store.doc.servers) await svc.applyServer(store, server.id);
    store.audit({ action: 'system.restore', actor: store.owner.name, detail: `${incoming.peers.length} peers`, ip: ctx.ip });
    ok(ctx.res, { restored: true, peers: store.doc.peers.length, servers: store.doc.servers.length });
  });

  /* -------------------------------- utilities ------------------------------- */
  router.get('/api/util/format', (ctx) => ok(ctx.res, {
    bytes: bytesHuman(Number(ctx.query.get('bytes')) || 0),
    now: dateHuman(nowSec()),
  }));
}

function endpointHost(store) {
  const wg = store.settings.wgDefaults || {};
  return wg.endpointHost || store.settings.publicHost || store.settings.domain;
}

module.exports = { register };
