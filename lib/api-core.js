'use strict';
/**
 * Core API: bootstrap, first-run setup, auth, owner profile, dashboard, peers.
 */
const auth = require('./auth');
const ops = require('./ops');
const notify = require('./notify');
const totp = require('./totp');
const metrics = require('./metrics');
const wg = require('./wg');
const paths = require('./paths');
const svc = require('./peers');
const { DNS_PRESETS } = require('./store');
const { ok, fail } = require('./http');
const { nowSec, parseSize, bytesHuman, daysLeft, addressFromCidrV4, addressFromCidrV6 } = require('./util');
const { ALLOWED_IPS_PRESETS } = require('./wgconf');

const GUEST_NAME = 'Owner';

function register(router, store) {
  /* ------------------------------- bootstrap -------------------------------- */
  router.get('/api/health', async (ctx) => {
    const payload = {
      status: 'healthy',
      version: paths.version,
      setupRequired: !store.owner,
      mode: wg.state.mode || 'unknown',
      time: nowSec(),
      peers: store.doc.peers.length,
      uptime: Math.round(process.uptime()),
      // v3.7: enough context to diagnose a panel from one curl
      initialised: Boolean(store.owner),
      owner: store.owner ? store.owner.name : null,
      schema: store.doc.schema || 0,
      dataDir: undefined,
      templates: (store.doc.templates || []).length,
      channels: (store.doc.notifyChannels || []).length,
      dataWritable: (() => {
        try {
          require('fs').accessSync(paths.DATA_DIR, require('fs').constants.W_OK);
          return true;
        } catch {
          return false;
        }
      })(),
    };
    if (ctx.query.get('deep') === '1' || ctx.query.get('deep') === 'true') {
      const report = await require('./doctor').run(store);
      payload.status = report.summary.fail ? 'degraded' : 'healthy';
      payload.summary = report.summary;
      payload.failed = report.checks.filter((c) => c.status === 'fail').map((c) => c.id);
      payload.warnings = report.checks.filter((c) => c.status === 'warn').map((c) => c.id);
      try {
        payload.databaseBytes = require('fs').statSync(paths.DB_FILE).size;
      } catch { payload.databaseBytes = 0; }
    }
    return ok(ctx.res, payload);
  }, { auth: 'public' });

  router.get('/api/bootstrap', async (ctx) => {
    const info = await wg.detect();
    ok(ctx.res, {
      setupRequired: !store.owner,
      version: paths.version,
      panelName: store.settings.branding.panelName,
      tagline: store.settings.branding.tagline,
      language: store.settings.language,
      theme: store.settings.theme,
      mode: info.mode,
      dnsPresets: Object.fromEntries(Object.entries(DNS_PRESETS).map(([k, v]) => [k, { ...v }])),
      allowedIpsPresets: ALLOWED_IPS_PRESETS,
      domain: store.settings.domain,
      publicHost: store.settings.publicHost,
    });
  }, { auth: 'public' });

  router.post('/api/setup', async (ctx) => {
    if (store.owner) return fail(ctx.res, 409, 'already_setup', 'this panel has already been initialised');
    const body = await ctx.body();
    const name = String(body.name || GUEST_NAME).trim().slice(0, 60);
    const email = String(body.email || '').trim().slice(0, 120);
    const password = String(body.password || '');
    const policyCheck = ops.checkPassword(store, password);
    if (!policyCheck.ok) return fail(ctx.res, 422, policyCheck.code || 'weak_password', policyCheck.message);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return fail(ctx.res, 422, 'invalid_email', 'the e-mail address is not valid');
    }

    const settings = store.settings;
    const domain = String(body.domain || settings.domain || 'app.zirra.ir').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    settings.domain = domain;
    settings.publicHost = String(body.publicHost || domain).trim();
    settings.wgDefaults.endpointHost = String(body.endpointHost || '').trim()
      .replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    settings.panelPort = Number(body.panelPort) || settings.panelPort;
    settings.language = body.language === 'en' ? 'en' : 'fa';
    if (body.dnsPreset && DNS_PRESETS[body.dnsPreset]) settings.wgDefaults.dnsPreset = body.dnsPreset;
    if (body.allowedIps) settings.wgDefaults.allowedIps = String(body.allowedIps);
    settings.wgDefaults.ipv6 = body.ipv6 === undefined ? true : Boolean(body.ipv6);
    settings.subscription.baseUrl = `https://${settings.publicHost}`;

    store.doc.owner = {
      name,
      email,
      password: auth.hashPassword(password),
      totp: { enabled: false, secret: '' },
      createdAt: nowSec(),
      lastLogin: nowSec(),
      lastLoginIp: ctx.ip,
    };

    const listenPort = Number(body.listenPort) || settings.wgDefaults.listenPort || 51820;
    const subnetV4 = String(body.subnetV4 || '10.66.66.0/24');
    const subnetV6 = String(body.subnetV6 || 'fd42:42:42::/64');
    settings.wgDefaults.listenPort = listenPort;

    const server = svc.createServer(store, {
      name: String(body.serverName || 'Main server'),
      iface: String(body.iface || 'wg0'),
      listenPort,
      subnetV4,
      subnetV6,
      addressV4: addressFromCidrV4(subnetV4, 1),
      addressV6: addressFromCidrV6(subnetV6, 1),
      mtu: Number(body.mtu) || 1420,
      extraPorts: Array.isArray(body.extraPorts) ? body.extraPorts.map(Number).filter(Boolean) : [],
      outIface: body.outIface || 'eth0',
    });
    const applied = await svc.applyServer(store, server.id);

    store.doc.meta.setupDone = true;
    store.doc.meta.setupAt = nowSec();
    store.save(true);
    store.audit({ action: 'panel.setup', actor: name, detail: `${domain} · ${server.iface}:${listenPort}`, ip: ctx.ip });

    const session = auth.createSession(store, { ip: ctx.ip, ua: ctx.req.headers['user-agent'], hours: settings.security.sessionHours });
    ok(ctx.res, {
      owner: publicOwner(store),
      session: { exp: session.exp },
      server: { ...server, privateKey: undefined },
      applied,
    }, 201, {
      'set-cookie': auth.serializeCookie(auth.COOKIE, session.token, {
        secure: ctx.secure, maxAge: settings.security.sessionHours * 3600,
      }),
    });
  }, { auth: 'public' });

  /* --------------------------------- login ---------------------------------- */
  router.post('/api/login', async (ctx) => {
    if (!store.owner) return fail(ctx.res, 409, 'setup_required', 'panel is not initialised yet');
    const limit = auth.rateLimit(`login:${ctx.ip}`, 20, 300);
    if (!limit.ok) return fail(ctx.res, 429, 'rate_limited', 'too many login attempts, try again later');
    const lock = auth.lockStatus(`ip:${ctx.ip}`);
    if (lock.locked) return fail(ctx.res, 423, 'locked', `too many failed attempts, retry in ${lock.remaining}s`);
    if (ops.isLocked(store, 'ip', ctx.ip)) {
      const entry = ops.locks(store).find((l) => l.kind === 'ip' && l.value === ctx.ip && l.active);
      return fail(ctx.res, 423, 'locked', `this address is locked — retry in ${entry ? entry.remaining : 900}s`);
    }

    const body = await ctx.body();
    const password = String(body.password || '');
    if (!auth.verifyPassword(password, store.owner.password)) {
      auth.noteFailure(`ip:${ctx.ip}`, store.settings.security.maxFailed, store.settings.security.lockMinutes);
      ops.noteFailure(store, 'ip', ctx.ip, store.settings.security.maxFailed, store.settings.security.lockMinutes);
      store.audit({ action: 'login.failed', actor: 'unknown', ip: ctx.ip });
      if (notify && store.settings.notifications.webhookUrl) notify.notify(store, 'loginFailed', { ip: ctx.ip }).catch(() => {});
      return fail(ctx.res, 401, 'invalid_credentials', 'password is incorrect');
    }
    const twoFactor = store.owner.totp && store.owner.totp.enabled;
    let usedRecovery = false;
    if (twoFactor && !totp.verify(store.owner.totp.secret, body.code)) {
      const codes = store.owner.recoveryCodes || [];
      const digest = require('crypto').createHash('sha256').update(String(body.code || '').trim().toUpperCase()).digest('hex');
      const index = codes.findIndex((entry) => entry.hash === digest && !entry.usedAt);
      if (index === -1) {
        return fail(ctx.res, 401, 'totp_required', 'two-factor code required or invalid', { twoFactor: true });
      }
      codes[index].usedAt = nowSec();
      usedRecovery = true;
      store.audit({ action: 'login.recovery', actor: store.owner.name, ip: ctx.ip, detail: `${codes.filter((c) => !c.usedAt).length} codes left` });
    }
    auth.clearFailures(`ip:${ctx.ip}`);
    store.owner.lastLogin = nowSec();
    store.owner.lastLoginIp = ctx.ip;
    const session = auth.createSession(store, {
      ip: ctx.ip, ua: ctx.req.headers['user-agent'], hours: store.settings.security.sessionHours,
    });
    store.audit({ action: 'login.success', actor: store.owner.name, ip: ctx.ip });
    ok(ctx.res, { owner: publicOwner(store), session: { exp: session.exp }, usedRecovery }, 200, {
      'set-cookie': auth.serializeCookie(auth.COOKIE, session.token, {
        secure: ctx.secure, maxAge: store.settings.security.sessionHours * 3600,
      }),
    });
  }, { auth: 'public' });

  router.post('/api/logout', (ctx) => {
    if (ctx.auth && ctx.auth.type === 'session') auth.destroySession(store, ctx.auth.session.sid);
    ok(ctx.res, { loggedOut: true }, 200, {
      'set-cookie': auth.serializeCookie(auth.COOKIE, '', { maxAge: 0, secure: ctx.secure }),
    });
  }, { auth: 'public' });

  router.get('/api/me', (ctx) => ok(ctx.res, {
    owner: publicOwner(store),
    authType: ctx.auth ? ctx.auth.type : null,
    settings: publicSettings(store),
    setupDone: store.doc.meta.setupDone,
  }));

  router.patch('/api/me', async (ctx) => {
    const body = await ctx.body();
    if (body.name !== undefined) store.owner.name = String(body.name).trim().slice(0, 60);
    if (body.email !== undefined) store.owner.email = String(body.email).trim().slice(0, 120);
    store.save();
    store.audit({ action: 'owner.profile', actor: store.owner.name, ip: ctx.ip });
    ok(ctx.res, { owner: publicOwner(store) });
  });

  router.post('/api/me/password', async (ctx) => {
    const body = await ctx.body();
    if (!auth.verifyPassword(String(body.current || ''), store.owner.password)) {
      return fail(ctx.res, 403, 'invalid_credentials', 'current password is incorrect');
    }
    const next = String(body.next || '');
    const check = ops.checkPassword(store, next);
    if (!check.ok) return fail(ctx.res, 422, check.code || 'weak_password', check.message);
    store.owner.password = auth.hashPassword(next);
    auth.destroyAllSessions(store, ctx.auth.session.sid);
    store.save(true);
    store.audit({ action: 'owner.password', actor: store.owner.name, ip: ctx.ip });
    ok(ctx.res, { changed: true });
  });

  /* ---------------------------------- 2FA ----------------------------------- */
  router.get('/api/me/totp', (ctx) => ok(ctx.res, {
    enabled: Boolean(store.owner.totp && store.owner.totp.enabled),
  }));

  router.post('/api/me/totp/setup', (ctx) => {
    const secret = totp.generateSecret();
    store.owner.totp = { ...(store.owner.totp || {}), pending: secret, enabled: Boolean(store.owner.totp && store.owner.totp.enabled) };
    store.save();
    ok(ctx.res, {
      secret,
      otpauth: totp.otpauthUrl({ secret, label: store.owner.email || store.owner.name, issuer: 'Portal' }),
    });
  });

  router.post('/api/me/totp/enable', async (ctx) => {
    const body = await ctx.body();
    const pending = store.owner.totp && store.owner.totp.pending;
    if (!pending) return fail(ctx.res, 400, 'no_pending_secret', 'start the setup again');
    if (!totp.verify(pending, body.code)) return fail(ctx.res, 422, 'invalid_code', 'the code is not valid');
    store.owner.totp = { enabled: true, secret: pending, enabledAt: nowSec() };
    store.settings.security.twoFactor = true;
    store.save(true);
    store.audit({ action: 'owner.totp.enable', actor: store.owner.name, ip: ctx.ip });
    ok(ctx.res, { enabled: true });
  });

  router.get('/api/me/totp/qr.png', (ctx) => {
    const secret = (store.owner.totp && (store.owner.totp.pending || store.owner.totp.secret)) || '';
    if (!secret) return fail(ctx.res, 404, 'no_secret', 'start the setup again');
    const url = totp.otpauthUrl({
      secret,
      label: store.owner.email || store.owner.name || 'owner',
      issuer: store.settings.branding.panelName || 'Portal',
    });
    const png = require('./qr').png(url, { scale: Math.min(12, Number(ctx.query.get('size')) || 6) });
    require('./http').send(ctx.res, 200, png, { 'content-type': 'image/png', 'cache-control': 'no-store' });
  });

  router.post('/api/me/totp/disable', async (ctx) => {
    if (store.settings.security.totpRequired) {
      return fail(ctx.res, 409, 'totp_required', 'two-factor authentication is enforced by policy — disable it in settings → security first');
    }
    const body = await ctx.body();
    if (store.owner.totp && store.owner.totp.enabled && !totp.verify(store.owner.totp.secret, body.code)) {
      return fail(ctx.res, 422, 'invalid_code', 'the code is not valid');
    }
    store.owner.totp = { enabled: false, secret: '' };
    store.settings.security.twoFactor = false;
    store.save(true);
    store.audit({ action: 'owner.totp.disable', actor: store.owner.name, ip: ctx.ip });
    ok(ctx.res, { enabled: false });
  });

  /* -------------------------------- sessions -------------------------------- */
  router.get('/api/me/recovery', (ctx) => ok(ctx.res, {
    remaining: ((store.owner && store.owner.recoveryCodes) || []).filter((c) => !c.usedAt).length,
    total: ((store.owner && store.owner.recoveryCodes) || []).length,
  }));

  router.post('/api/me/recovery', async (ctx) => {
    if (!store.owner) return fail(ctx.res, 409, 'setup_required', 'panel is not initialised yet');
    if (!store.owner.totp || !store.owner.totp.enabled) {
      return fail(ctx.res, 409, 'totp_disabled', 'enable two-factor authentication first');
    }
    const body = await ctx.body();
    if (!auth.verifyPassword(String(body.password || ''), store.owner.password)) {
      return fail(ctx.res, 401, 'invalid_credentials', 'password is incorrect');
    }
    const codes = Array.from({ length: 10 }, () => require('crypto').randomBytes(5).toString('hex').toUpperCase().match(/.{1,5}/g).join('-'));
    store.owner.recoveryCodes = codes.map((code) => ({
      hash: require('crypto').createHash('sha256').update(code).digest('hex'),
      createdAt: nowSec(),
      usedAt: null,
    }));
    store.save(true);
    store.audit({ action: 'totp.recovery_codes', actor: store.owner.name, detail: '10 codes issued', ip: ctx.ip });
    ok(ctx.res, { codes }, 201);
  });

  router.get('/api/sessions', (ctx) => {
    const list = store.doc.sessions.map((s) => ({
      ...s,
      device: deviceLabel(s.ua),
      current: ctx.auth && ctx.auth.type === 'session' ? s.sid === ctx.auth.session.sid : false,
      expiresIn: Math.max(0, (s.exp || 0) - nowSec()),
    }));
    ok(ctx.res, { sessions: list });
  });

  router.delete('/api/sessions/:sid', (ctx) => {
    auth.destroySession(store, ctx.params.sid);
    ok(ctx.res, { revoked: true });
  });

  router.post('/api/sessions/revoke-all', (ctx) => {
    const keep = ctx.auth && ctx.auth.type === 'session' ? ctx.auth.session.sid : null;
    auth.destroyAllSessions(store, keep);
    ok(ctx.res, { revoked: true });
  });

  /* -------------------------------- dashboard ------------------------------- */
  router.get('/api/dashboard', async (ctx) => {
    const info = await wg.detect();
    const [host] = await Promise.all([metrics.snapshot()]);
    const peers = store.doc.peers;
    const servers = [];
    for (const server of store.doc.servers) {
      const status = await wg.ifaceInfo(server);
      const serverPeers = store.peersOf(server.id);
      servers.push({
        id: server.id,
        name: server.name,
        iface: server.iface,
        listenPort: server.listenPort,
        up: status.up,
        exists: status.exists,
        mode: status.mode,
        addressV4: server.addressV4,
        addressV6: server.addressV6,
        publicKey: server.publicKey,
        endpoint: `${endpointHost(store)}:${server.listenPort}`,
        peers: serverPeers.length,
        online: serverPeers.filter((p) => p.online && !p.suspended && p.enabled).length,
        traffic: serverPeers.reduce((sum, p) => sum + (p.usedBytes || 0), 0),
        extraPorts: server.extraPorts || [],
      });
    }
    const active = peers.filter((p) => p.enabled && !p.suspended);
    const suspended = peers.filter((p) => p.suspended);
    const expiring = svc.expiringSoon(store, 7);

    const series = [];
    const main = store.doc.servers[0];
    if (main) {
      const data = store.doc.traffic[`iface:${main.id}`] || [];
      let prev = null;
      for (const [t, rx, tx] of data.slice(-120)) {
        const delta = prev ? Math.max(0, (rx + tx) - prev) : 0;
        series.push({ t, bytes: delta });
        prev = rx + tx;
      }
    }

    ok(ctx.res, {
      mode: info.mode,
      wgVersion: info.version,
      kernelModule: info.kernelModule,
      version: paths.version,
      metrics: host,
      servers,
      counts: {
        peers: peers.length,
        active: active.length,
        online: active.filter((p) => p.online).length,
        suspended: suspended.length,
        expiring: expiring.length,
        servers: store.doc.servers.length,
      },
      traffic: {
        total: peers.reduce((sum, p) => sum + (p.usedBytes || 0), 0),
        totalHuman: bytesHuman(peers.reduce((sum, p) => sum + (p.usedBytes || 0), 0)),
        series,
      },
      topPeers: [...peers]
        .sort((a, b) => (b.usedBytes || 0) - (a.usedBytes || 0))
        .slice(0, 5)
        .map((p) => ({ id: p.id, name: p.name, used: p.usedBytes || 0, usedHuman: bytesHuman(p.usedBytes || 0), quota: p.quotaBytes || 0 })),
      expiring: expiring.slice(0, 6).map(({ peer, days }) => ({ id: peer.id, name: peer.name, days, expiresAt: peer.expiresAt })),
      events: store.doc.events.slice(0, 12),
      update: {
        installed: paths.version,
        latest: store.doc.meta.latestVersion,
        available: Boolean(store.doc.meta.latestVersion && store.doc.meta.latestVersion !== paths.version),
        checkedAt: store.doc.meta.lastUpdateCheck,
      },
      subscription: {
        enabled: store.settings.subscription.enabled,
        baseUrl: store.settings.subscription.baseUrl || `https://${store.settings.publicHost}`,
        path: store.settings.subscription.path,
      },
    });
  });

  /* ---------------------------------- peers --------------------------------- */
  router.get('/api/peers', (ctx) => {
    const q = String(ctx.query.get('q') || '').trim().toLowerCase();
    const tag = String(ctx.query.get('tag') || '').trim();
    const status = String(ctx.query.get('status') || '').trim();
    const serverId = String(ctx.query.get('serverId') || '').trim();
    const sort = String(ctx.query.get('sort') || 'newest');
    let list = store.doc.peers.map((p) => svc.publicPeer(store, p));
    if (q) {
      list = list.filter((p) => [p.name, p.email, p.ip, p.notes, p.publicKey, ...(p.tags || [])]
        .filter(Boolean).join(' ').toLowerCase().includes(q));
    }
    if (tag) list = list.filter((p) => (p.tags || []).includes(tag));
    if (serverId) list = list.filter((p) => p.serverId === serverId);
    if (status === 'active') list = list.filter((p) => p.enabled && !p.suspended);
    if (status === 'online') list = list.filter((p) => p.online);
    if (status === 'suspended') list = list.filter((p) => p.suspended);
    if (status === 'disabled') list = list.filter((p) => !p.enabled);
    if (status === 'expiring') {
      const ids = new Set(svc.expiringSoon(store, 7).map((e) => e.peer.id));
      list = list.filter((p) => ids.has(p.id));
    }
    const sorters = {
      newest: (a, b) => b.createdAt - a.createdAt,
      oldest: (a, b) => a.createdAt - b.createdAt,
      name: (a, b) => a.name.localeCompare(b.name),
      usage: (a, b) => b.usedBytes - a.usedBytes,
      handshake: (a, b) => (b.lastHandshake || 0) - (a.lastHandshake || 0),
    };
    list.sort(sorters[sort] || sorters.newest);
    const tags = [...new Set(store.doc.peers.flatMap((p) => p.tags || []))].sort();
    ok(ctx.res, {
      peers: list,
      tags,
      servers: store.doc.servers.map((s) => ({ id: s.id, name: s.name, iface: s.iface, listenPort: s.listenPort })),
    });
  });

  router.post('/api/peers', async (ctx) => {
    const body = await ctx.body();
    if (!body.name || !String(body.name).trim()) {
      return fail(ctx.res, 422, 'missing_name', 'peer name is required');
    }
    const { peer, applied } = await svc.createPeer(store, body, { actor: store.owner.name, ip: ctx.ip });
    ok(ctx.res, {
      peer: svc.publicPeer(store, peer),
      config: svc.clientConfig(store, peer),
      subscriptionUrl: svc.subscriptionUrl(store, peer),
      applied,
    }, 201);
  });

  router.get('/api/peers/:id', (ctx) => {
    const peer = store.peer(ctx.params.id);
    if (!peer) return fail(ctx.res, 404, 'not_found', 'peer not found');
    const series = (store.doc.traffic[peer.id] || []).map(([t, rx, tx]) => ({ t, rx, tx }));
    ok(ctx.res, {
      peer: svc.publicPeer(store, peer),
      config: svc.clientConfig(store, peer),
      subscriptionUrl: svc.subscriptionUrl(store, peer),
      series,
      server: (() => {
        const s = store.server(peer.serverId);
        return s ? { id: s.id, name: s.name, iface: s.iface, listenPort: s.listenPort, publicKey: s.publicKey } : null;
      })(),
      limits: {
        daysLeft: daysLeft(peer.expiresAt),
        usedPct: peer.quotaBytes ? Math.min(100, Math.round(((peer.usedBytes || 0) / peer.quotaBytes) * 100)) : 0,
      },
    });
  });

  router.patch('/api/peers/:id', async (ctx) => {
    const body = await ctx.body();
    const { peer, applied } = await svc.updatePeer(store, ctx.params.id, body, { actor: store.owner.name, ip: ctx.ip });
    ok(ctx.res, { peer: svc.publicPeer(store, peer), applied });
  });

  router.delete('/api/peers/:id', async (ctx) => {
    const { applied } = await svc.deletePeer(store, ctx.params.id, { actor: store.owner.name, ip: ctx.ip });
    ok(ctx.res, { deleted: true, applied });
  });

  for (const [action, state] of [['enable', 'enabled'], ['disable', 'disabled'], ['suspend', 'suspended']]) {
    router.post(`/api/peers/:id/${action}`, async (ctx) => {
      const { peer, applied } = await svc.setPeerState(store, ctx.params.id, state, {
        actor: store.owner.name, ip: ctx.ip, reason: 'manual',
      });
      ok(ctx.res, { peer: svc.publicPeer(store, peer), applied });
    });
  }

  router.post('/api/peers/:id/rotate', async (ctx) => {
    const { peer, applied } = await svc.rotateKeys(store, ctx.params.id, { actor: store.owner.name, ip: ctx.ip });
    ok(ctx.res, {
      peer: svc.publicPeer(store, peer),
      config: svc.clientConfig(store, peer),
      applied,
    });
  });

  router.post('/api/peers/:id/reset-traffic', async (ctx) => {
    const { peer } = await svc.resetTraffic(store, ctx.params.id, { actor: store.owner.name, ip: ctx.ip });
    ok(ctx.res, { peer: svc.publicPeer(store, peer) });
  });

  router.post('/api/peers/:id/renew', async (ctx) => {
    const body = await ctx.body();
    const { peer, applied } = await svc.renewPeer(store, ctx.params.id, {
      days: body.days, quota: body.quota, reset: Boolean(body.reset),
    }, { actor: store.owner.name, ip: ctx.ip });
    ok(ctx.res, { peer: svc.publicPeer(store, peer), applied });
  });

  router.post('/api/peers/:id/regenerate-sub', (ctx) => {
    const peer = store.peer(ctx.params.id);
    if (!peer) return fail(ctx.res, 404, 'not_found', 'peer not found');
    peer.subToken = require('./util').token(20);
    store.save(true);
    store.audit({ action: 'peer.subRegenerate', actor: store.owner.name, target: peer.id, ip: ctx.ip });
    ok(ctx.res, { peer: svc.publicPeer(store, peer), subscriptionUrl: svc.subscriptionUrl(store, peer) });
  });

  router.get('/api/peers/:id/traffic', (ctx) => {
    const peer = store.peer(ctx.params.id);
    if (!peer) return fail(ctx.res, 404, 'not_found', 'peer not found');
    ok(ctx.res, {
      series: (store.doc.traffic[peer.id] || []).map(([t, rx, tx]) => ({ t, rx, tx })),
    });
  });

  router.post('/api/peers/bulk', async (ctx) => {
    const body = await ctx.body();
    const ids = Array.isArray(body.ids) ? body.ids.filter(Boolean) : [];
    const action = String(body.action || '');
    if (!ids.length) return fail(ctx.res, 422, 'no_targets', 'select at least one peer');
    const results = [];
    for (const peerId of ids) {
      try {
        if (action === 'enable') await svc.setPeerState(store, peerId, 'enabled', { actor: store.owner.name, ip: ctx.ip });
        else if (action === 'disable') await svc.setPeerState(store, peerId, 'disabled', { actor: store.owner.name, ip: ctx.ip });
        else if (action === 'delete') await svc.deletePeer(store, peerId, { actor: store.owner.name, ip: ctx.ip });
        else if (action === 'renew') await svc.renewPeer(store, peerId, { days: body.days || 30, reset: true }, { actor: store.owner.name, ip: ctx.ip });
        else if (action === 'reset-traffic') await svc.resetTraffic(store, peerId, { actor: store.owner.name, ip: ctx.ip });
        else if (action === 'rotate') await svc.rotateKeys(store, peerId, { actor: store.owner.name, ip: ctx.ip });
        else return fail(ctx.res, 422, 'unknown_action', `unknown bulk action: ${action}`);
        results.push({ id: peerId, ok: true });
      } catch (err) {
        results.push({ id: peerId, ok: false, error: err.message });
      }
    }
    ok(ctx.res, { action, results });
  });
}

function publicOwner(store) {
  const owner = store.owner;
  if (!owner) return null;
  return {
    name: owner.name,
    email: owner.email,
    createdAt: owner.createdAt,
    lastLogin: owner.lastLogin,
    lastLoginIp: owner.lastLoginIp,
    twoFactor: Boolean(owner.totp && owner.totp.enabled),
  };
}

function publicSettings(store) {
  const s = store.settings;
  return {
    domain: s.domain,
    publicHost: s.publicHost,
    panelPort: s.panelPort,
    panelTls: s.panelTls,
    language: s.language,
    theme: s.theme,
    wgDefaults: s.wgDefaults,
    subscription: s.subscription,
    api: s.api,
    notifications: s.notifications,
    security: s.security,
    maintenance: s.maintenance,
    branding: s.branding,
    setupDone: store.doc.meta.setupDone,
    version: paths.version,
    installId: store.doc.meta.installId,
  };
}

function deviceLabel(ua) {
  const text = String(ua || '');
  if (!text) return 'unknown device';
  const browser = /Edg\//.test(text) ? 'Edge'
    : /OPR\//.test(text) ? 'Opera'
      : /Chrome\//.test(text) ? 'Chrome'
        : /Firefox\//.test(text) ? 'Firefox'
          : /Safari\//.test(text) ? 'Safari'
            : /curl|wget|python|node/i.test(text) ? 'CLI' : 'browser';
  const os = /Windows/.test(text) ? 'Windows'
    : /Android/.test(text) ? 'Android'
      : /iPhone|iPad|iOS/.test(text) ? 'iOS'
        : /Mac OS X|Macintosh/.test(text) ? 'macOS'
          : /Linux/.test(text) ? 'Linux' : 'other';
  return `${browser} · ${os}`;
}

function endpointHost(store) {
  const wg = store.settings.wgDefaults || {};
  return wg.endpointHost || store.settings.publicHost || store.settings.domain;
}

module.exports = { register, publicOwner, publicSettings, parseSize };
