'use strict';
/**
 * Peer + server service layer: allocation, config rendering, live apply,
 * traffic accounting, quota/expiry enforcement, subscriptions.
 */
const { id, token, nowSec, nextIpV4, nextIpV6, parseSize, clamp, bytesHuman } = require('./util');
const wgcrypto = require('./wgcrypto');
const wg = require('./wg');
const wgeasy = require('./wgeasy');
const { renderServerConf, renderClientConf, resolveDns } = require('./wgconf');
const { notify } = require('./notify');
const paths = require('./paths');

/* --------------------------------- servers --------------------------------- */
function createServer(store, input = {}) {
  const settings = store.settings;
  const seq = store.doc.servers.length + 1;
  const privateKey = wgcrypto.genKey();
  const server = {
    id: id('srv'),
    name: input.name || `Interface ${seq}`,
    iface: input.iface || `wg${seq === 1 ? 0 : seq - 1}`,
    listenPort: Number(input.listenPort) || (settings.wgDefaults.listenPort + (seq - 1)),
    addressV4: input.addressV4 || '10.66.66.1/24',
    addressV6: input.addressV6 || 'fd42:42:42::1/64',
    subnetV4: input.subnetV4 || '10.66.66.0/24',
    subnetV6: input.subnetV6 || 'fd42:42:42::/64',
    privateKey,
    publicKey: wgcrypto.pubKey(privateKey),
    mtu: Number(input.mtu) || settings.wgDefaults.mtu || 1420,
    dns: input.dns || [],
    extraPorts: Array.isArray(input.extraPorts) ? input.extraPorts : [],
    outIface: input.outIface || 'eth0',
    enabled: input.enabled !== false,
    // v4.0: 'local' drives wg/wg-quick on this host, 'wgeasy' drives a remote
    // wg-easy instance through its HTTP API (works where the kernel module
    // is unavailable — containers, restricted VPS, Docker on another host)
    backend: input.backend === 'wgeasy' ? 'wgeasy' : 'local',
    wgeasy: input.backend === 'wgeasy' ? {
      url: String((input.wgeasy || {}).url || '').replace(/\/+$/, ''),
      token: String((input.wgeasy || {}).token || ''),
      password: String((input.wgeasy || {}).password || ''),
      insecure: (input.wgeasy || {}).insecure !== false,
    } : null,
    createdAt: nowSec(),
  };
  store.doc.servers.push(server);
  store.save(true);
  return server;
}

async function applyServer(store, serverId) {
  const server = store.server(serverId);
  if (!server) return { ok: false, error: 'server not found' };
  if (server.backend === 'wgeasy') {
    // the remote instance owns the interface; we only verify it is reachable
    try {
      const report = await wgeasy.probe(server.wgeasy);
      server.status = { up: true, exists: true, mode: 'wgeasy', clients: report.clients };
      server.lastSyncAt = nowSec();
      store.save();
      return { ok: true, action: 'wgeasy', mode: 'wgeasy', clients: report.clients };
    } catch (err) {
      server.status = { up: false, exists: false, mode: 'wgeasy', error: err.message };
      store.save();
      return { ok: false, error: err.message, mode: 'wgeasy' };
    }
  }
  const peers = store.peersOf(server.id);
  return wg.syncServer(server, peers, store.settings);
}

/** Push a peer to a wg-easy server and cache the config it hands back. */
async function pushToWgEasy(store, peer, server, { rotate = false } = {}) {
  if (!server || server.backend !== 'wgeasy') return { ok: true, skipped: true };
  try {
    if (peer.remoteId && rotate) {
      try { await wgeasy.deleteClient(server.wgeasy, peer.remoteId); } catch { /* already gone */ }
      peer.remoteId = '';
    }
    if (!peer.remoteId) {
      const client = await wgeasy.createClient(server.wgeasy, peer.name);
      peer.remoteId = client.id;
      if (client.publicKey) peer.publicKey = client.publicKey;
      if (client.address) peer.ip = String(client.address).split(',')[0].split('/')[0];
    }
    if (peer.enabled === false || peer.suspended) {
      await wgeasy.setEnabled(server.wgeasy, peer.remoteId, false).catch(() => {});
    }
    const conf = await wgeasy.clientConfig(server.wgeasy, peer.remoteId);
    if (conf && conf.includes('[Interface]')) {
      peer.remoteConfig = conf;
      const address = /Address\s*=\s*([^,\n]+)/.exec(conf);
      if (address) peer.ip = address[1].trim().split('/')[0];
      const priv = /PrivateKey\s*=\s*(\S+)/.exec(conf);
      if (priv) peer.privateKey = priv[1];
    }
    peer.configVersion = (peer.configVersion || 0) + 1;
    peer.configUpdatedAt = nowSec();
    store.save(true);
    return { ok: true, remoteId: peer.remoteId };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/* ---------------------------------- peers ---------------------------------- */
function allocateAddresses(store, server) {
  const peers = store.peersOf(server.id);
  const usedV4 = peers.map((p) => p.ip);
  const usedV6 = peers.map((p) => p.ip6);
  return {
    ip: nextIpV4(server.subnetV4, usedV4),
    ip6: store.settings.wgDefaults.ipv6 ? nextIpV6(server.subnetV6, usedV6) : null,
  };
}

function buildPeer(store, input = {}, server) {
  const settings = store.settings;
  const { ip, ip6 } = allocateAddresses(store, server);
  const privateKey = wgcrypto.genKey();
  const customIp = input.ip && !store.peersOf(server.id).some((p) => p.ip === input.ip) ? input.ip : ip;

  const peer = {
    id: id('peer'),
    serverId: server.id,
    name: String(input.name || '').trim() || `peer-${store.nextPeerSeq()}`,
    email: String(input.email || '').trim(),
    notes: String(input.notes || '').slice(0, 500),
    tags: Array.isArray(input.tags) ? input.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8) : [],
    ip: customIp,
    ip6: settings.wgDefaults.ipv6 ? (input.ip6 || ip6) : null,
    privateKey,
    publicKey: wgcrypto.pubKey(privateKey),
    presharedKey: input.presharedKey === false ? '' : wgcrypto.genPsk(),
    dnsPreset: input.dnsPreset || settings.wgDefaults.dnsPreset,
    dns: Array.isArray(input.dns) ? input.dns : [],
    allowedIps: input.allowedIps || settings.wgDefaults.allowedIps,
    mtu: Number(input.mtu) || settings.wgDefaults.mtu || 1420,
    keepalive: input.keepalive === undefined ? settings.wgDefaults.keepalive : Number(input.keepalive),
    quotaBytes: parseSize(input.quota ?? input.quotaBytes ?? 0),
    dailyQuotaBytes: parseSize(input.dailyQuota ?? 0),
    dailyUsedBytes: 0,
    dayKey: new Date().toISOString().slice(0, 10),
    pausedUntil: null,
    usedBytes: 0,
    rxRaw: 0,
    txRaw: 0,
    resetAt: nowSec(),
    createdAt: nowSec(),
    expiresAt: input.expiresAt ? Number(input.expiresAt) : (input.days ? nowSec() + Number(input.days) * 86400 : null),
    enabled: true,
    suspended: false,
    suspendReason: null,
    lastHandshake: 0,
    endpoint: '',
    subToken: token(20),
    configVersion: 1,
    configUpdatedAt: nowSec(),
  };
  store.doc.peers.push(peer);
  store.save(true);
  return peer;
}

async function createPeer(store, input, opts = {}) {
  const server = store.server(input.serverId) || store.doc.servers[0];
  if (!server) throw new Error('no WireGuard interface configured yet');
  const peer = buildPeer(store, input, server);
  if (input.remoteId) peer.remoteId = String(input.remoteId); // imported from wg-easy
  if (input.publicKey) peer.publicKey = String(input.publicKey);
  const remote = opts.skipRemote ? { ok: true, skipped: true } : await pushToWgEasy(store, peer, server);
  if (!remote.ok) {
    // never leave a half-created peer behind
    store.doc.peers = store.doc.peers.filter((p) => p.id !== peer.id);
    store.save(true);
    throw Object.assign(new Error(`wg-easy: ${remote.error}`), { statusCode: 502, code: 'wgeasy_failed' });
  }
  const applied = await applyServer(store, server.id);
  store.audit({ action: 'peer.create', actor: opts.actor || 'system', target: peer.id, detail: peer.name, ip: opts.ip });
  if (store.settings.notifications.events.peerCreated) {
    notify(store, 'peerCreated', { name: peer.name, ip: peer.ip });
  }
  return { peer, applied };
}

async function updatePeer(store, peerId, patch = {}, opts = {}) {
  const peer = store.peer(peerId);
  if (!peer) throw new Error('peer not found');
  const fields = [
    'name', 'email', 'notes', 'tags', 'dnsPreset', 'dns', 'allowedIps', 'mtu', 'keepalive',
    'enabled', 'expiresAt', 'presharedKey', 'ip', 'ip6',
  ];
  let configChanged = false;
  for (const key of fields) {
    if (patch[key] === undefined) continue;
    peer[key] = patch[key];
    if (['presharedKey', 'ip', 'ip6', 'enabled'].includes(key)) configChanged = true;
  }
  if (patch.quota !== undefined || patch.quotaBytes !== undefined) {
    peer.quotaBytes = parseSize(patch.quota ?? patch.quotaBytes);
  }
  if (patch.expiresAt !== undefined) peer.expiresAt = patch.expiresAt ? Number(patch.expiresAt) : null;
  if (patch.days !== undefined && patch.days !== null) {
    peer.expiresAt = patch.days ? nowSec() + Number(patch.days) * 86400 : null;
  }
  if (patch.enabled === true && peer.suspended) {
    peer.suspended = false;
    peer.suspendReason = null;
    configChanged = true;
  }
  if (configChanged) {
    peer.configVersion += 1;
    peer.configUpdatedAt = nowSec();
  }
  store.save(true);
  const owner = store.server(peer.serverId);
  if (owner && owner.backend === 'wgeasy' && peer.remoteId && patch.enabled !== undefined) {
    await wgeasy.setEnabled(owner.wgeasy, peer.remoteId, patch.enabled !== false && !peer.suspended)
      .catch((err) => store.event({ type: 'wgeasy.error', peer: peer.id, error: err.message }));
    peer.configVersion += 1;
    peer.configUpdatedAt = nowSec();
    store.save(true);
  }
  const applied = await applyServer(store, peer.serverId);
  store.audit({
    action: 'peer.update', actor: opts.actor || 'system', target: peer.id,
    detail: Object.keys(patch).join(','), ip: opts.ip,
  });
  return { peer, applied };
}

async function deletePeer(store, peerId, opts = {}) {
  const peer = store.peer(peerId);
  if (!peer) throw new Error('peer not found');
  const server = store.server(peer.serverId);
  if (server && server.backend === 'wgeasy' && peer.remoteId) {
    try { await wgeasy.deleteClient(server.wgeasy, peer.remoteId); } catch { /* instance may be gone */ }
  }
  store.doc.peers = store.doc.peers.filter((p) => p.id !== peer.id);
  delete store.doc.traffic[peer.id];
  store.save(true);
  const applied = await applyServer(store, peer.serverId);
  store.audit({ action: 'peer.delete', actor: opts.actor || 'system', target: peer.id, detail: peer.name, ip: opts.ip });
  return { applied };
}

async function setPeerState(store, peerId, state, opts = {}) {
  const peer = store.peer(peerId);
  if (!peer) throw new Error('peer not found');
  if (state === 'enabled') {
    peer.enabled = true;
    peer.suspended = false;
    peer.suspendReason = null;
  } else if (state === 'disabled') {
    peer.enabled = false;
  } else if (state === 'suspended') {
    peer.suspended = true;
    peer.suspendReason = opts.reason || 'manual';
  }
  peer.configVersion += 1;
  peer.configUpdatedAt = nowSec();
  store.save(true);
  const serverForState = store.server(peer.serverId);
  if (serverForState && serverForState.backend === 'wgeasy' && peer.remoteId) {
    await wgeasy.setEnabled(serverForState.wgeasy, peer.remoteId, state === 'enabled' && !peer.suspended)
      .catch((err) => store.event({ type: 'wgeasy.error', peer: peer.id, error: err.message }));
  }
  const applied = await applyServer(store, peer.serverId);
  store.audit({ action: `peer.${state}`, actor: opts.actor || 'system', target: peer.id, detail: opts.reason || '', ip: opts.ip });
  return { peer, applied };
}

async function rotateKeys(store, peerId, opts = {}) {
  const peer = store.peer(peerId);
  if (!peer) throw new Error('peer not found');
  peer.privateKey = wgcrypto.genKey();
  peer.publicKey = wgcrypto.pubKey(peer.privateKey);
  if (opts.preshared !== false) peer.presharedKey = wgcrypto.genPsk();
  peer.configVersion += 1;
  peer.configUpdatedAt = nowSec();
  store.save(true);
  const serverOfPeer = store.server(peer.serverId);
  if (serverOfPeer && serverOfPeer.backend === 'wgeasy') {
    const pushed = await pushToWgEasy(store, peer, serverOfPeer, { rotate: true });
    if (!pushed.ok) throw Object.assign(new Error(`wg-easy: ${pushed.error}`), { statusCode: 502, code: 'wgeasy_failed' });
  }
  const applied = await applyServer(store, peer.serverId);
  store.audit({ action: 'peer.rotate', actor: opts.actor || 'system', target: peer.id, ip: opts.ip });
  return { peer, applied };
}

async function resetTraffic(store, peerId, opts = {}) {
  const peer = store.peer(peerId);
  if (!peer) throw new Error('peer not found');
  peer.usedBytes = 0;
  peer.rxRaw = 0;
  peer.txRaw = 0;
  peer.resetAt = nowSec();
  store.save(true);
  store.audit({ action: 'peer.resetTraffic', actor: opts.actor || 'system', target: peer.id, ip: opts.ip });
  return { peer };
}

async function renewPeer(store, peerId, { days, quota, reset = false }, opts = {}) {
  const peer = store.peer(peerId);
  if (!peer) throw new Error('peer not found');
  if (days) {
    const base = peer.expiresAt && peer.expiresAt > nowSec() ? peer.expiresAt : nowSec();
    peer.expiresAt = base + Number(days) * 86400;
  }
  if (quota !== undefined) peer.quotaBytes = parseSize(quota);
  if (reset) {
    peer.usedBytes = 0;
    peer.rxRaw = 0;
    peer.txRaw = 0;
    peer.resetAt = nowSec();
  }
  if (peer.suspended && peer.suspendReason !== 'manual') {
    peer.suspended = false;
    peer.suspendReason = null;
  }
  peer.configVersion += 1;
  peer.configUpdatedAt = nowSec();
  store.save(true);
  const applied = await applyServer(store, peer.serverId);
  store.audit({ action: 'peer.renew', actor: opts.actor || 'system', target: peer.id, detail: `+${days || 0}d`, ip: opts.ip });
  return { peer, applied };
}

/* ------------------------------ subscriptions ------------------------------ */
/** Average daily usage and the day the quota runs out (null = never). */
function projectUsage(store, peer) {
  if (!peer.quotaBytes) return { dailyBytes: 0, daysLeftQuota: null, exhaustedAt: null };
  const series = (store.doc.traffic || {})[peer.id] || [];
  let dailyBytes = 0;
  if (series.length >= 2) {
    const first = series[0];
    const last = series[series.length - 1];
    const seconds = Math.max(1, last[0] - first[0]);
    const deltaBytes = Math.max(0, (last[1] + last[2]) - (first[1] + first[2]));
    dailyBytes = Math.round((deltaBytes / seconds) * 86400);
  }
  if (!dailyBytes) {
    const ageDays = Math.max(1, (nowSec() - (peer.createdAt || nowSec())) / 86400);
    dailyBytes = Math.round((peer.usedBytes || 0) / ageDays);
  }
  const remaining = Math.max(0, peer.quotaBytes - (peer.usedBytes || 0));
  const daysLeftQuota = dailyBytes > 0 ? Math.floor(remaining / dailyBytes) : null;
  return {
    dailyBytes,
    dailyHuman: bytesHuman(dailyBytes),
    daysLeftQuota,
    exhaustedAt: daysLeftQuota === null ? null : nowSec() + daysLeftQuota * 86400,
  };
}

function publicPeer(store, peer) {
  const server = store.server(peer.serverId);
  const dns = resolveDns(store.settings, peer);
  const online = peer.lastHandshake && nowSec() - peer.lastHandshake < 180;
  return {
    id: peer.id,
    name: peer.name,
    email: peer.email,
    notes: peer.notes,
    tags: peer.tags,
    ip: peer.ip,
    ip6: peer.ip6,
    serverId: peer.serverId,
    server: server ? server.name : '',
    enabled: peer.enabled,
    suspended: peer.suspended,
    suspendReason: peer.suspendReason,
    online: Boolean(online && peer.enabled && !peer.suspended),
    createdAt: peer.createdAt,
    expiresAt: peer.expiresAt,
    quotaBytes: peer.quotaBytes,
    usedBytes: peer.usedBytes,
    usedHuman: bytesHuman(peer.usedBytes),
    quotaHuman: peer.quotaBytes ? bytesHuman(peer.quotaBytes) : 'unlimited',
    lastHandshake: peer.lastHandshake,
    endpoint: peer.endpoint,
    dns,
    dnsPreset: peer.dnsPreset,
    allowedIps: peer.allowedIps,
    mtu: peer.mtu,
    keepalive: peer.keepalive,
    configVersion: peer.configVersion,
    pausedUntil: peer.pausedUntil || null,
    dailyQuotaBytes: peer.dailyQuotaBytes || 0,
    dailyUsedBytes: peer.dailyUsedBytes || 0,
    dailyQuotaHuman: peer.dailyQuotaBytes ? bytesHuman(peer.dailyQuotaBytes) : 'unlimited',
    dailyUsedHuman: bytesHuman(peer.dailyUsedBytes || 0),
    projection: projectUsage(store, peer),
    subToken: peer.subToken,
    publicKey: peer.publicKey,
    hasPsk: Boolean(peer.presharedKey),
  };
}

function clientConfig(store, peer, opts = {}) {
  if (peer.remoteConfig && !opts.render) return peer.remoteConfig;
  const server = store.server(peer.serverId);
  if (!server) throw new Error('interface missing for peer');
  const config = renderClientConf(peer, server, store.settings, opts);
  recordConfig(store, peer, config);
  return config;
}

/** Keep the last 10 rendered configs per peer so an operator can diff/roll back. */
function recordConfig(store, peer, config) {
  const digest = require('crypto').createHash('sha256').update(config).digest('hex');
  store.doc.configHistory = store.doc.configHistory || {};
  const list = store.doc.configHistory[peer.id] || [];
  if (list.length && list[list.length - 1].hash === digest) return;
  list.push({ at: nowSec(), version: peer.configVersion || 1, hash: digest, config });
  while (list.length > 10) list.shift();
  store.doc.configHistory[peer.id] = list;
  store.save();
}

function subscriptionUrl(store, peer) {
  const settings = store.settings;
  const base = (settings.subscription.baseUrl || '').replace(/\/+$/, '')
    || `https://${settings.publicHost || settings.domain}`;
  return `${base}/${settings.subscription.path || 'sub'}/${peer.subToken}`;
}

/* ----------------------------- stats accounting ---------------------------- */
function ensureTraffic(store, key) {
  if (!Array.isArray(store.doc.traffic[key])) store.doc.traffic[key] = [];
  return store.doc.traffic[key];
}

async function collectStats(store) {
  const result = { servers: [], peers: 0 };
  for (const server of store.doc.servers) {
    if (server.backend === 'wgeasy') {
      const collected = await collectWgEasyStats(store, server);
      result.servers.push(collected);
      result.peers += collected.peers;
      continue;
    }
    server._peers = store.peersOf(server.id);
    const dump = await wg.dump(server);
    const info = await wg.ifaceInfo(server);
    let ifaceRx = 0;
    let ifaceTx = 0;

    for (const peer of server._peers) {
      const row = dump.get(peer.publicKey);
      if (!row) {
        peer.online = false;
        continue;
      }
      const rxDelta = row.rx >= (peer.rxRaw || 0) ? row.rx - (peer.rxRaw || 0) : row.rx;
      const txDelta = row.tx >= (peer.txRaw || 0) ? row.tx - (peer.txRaw || 0) : row.tx;
      const delta = Math.max(0, rxDelta) + Math.max(0, txDelta);
      peer.usedBytes = (peer.usedBytes || 0) + delta;
      const dayKey = new Date().toISOString().slice(0, 10);
      if (peer.dayKey !== dayKey) { peer.dayKey = dayKey; peer.dailyUsedBytes = 0; }
      peer.dailyUsedBytes = (peer.dailyUsedBytes || 0) + delta;
      peer.rxRaw = row.rx;
      peer.txRaw = row.tx;
      peer.lastHandshake = row.handshake || peer.lastHandshake || 0;
      peer.endpoint = row.endpoint || peer.endpoint || '';
      peer.online = Boolean(peer.lastHandshake && nowSec() - peer.lastHandshake < 180);
      ifaceRx += peer.usedBytes;
      ifaceTx += row.tx;
      result.peers += 1;

      const series = ensureTraffic(store, peer.id);
      series.push([nowSec(), row.rx, row.tx]);
      while (series.length > 288) series.shift();
    }

    const ifaceSeries = ensureTraffic(store, `iface:${server.id}`);
    ifaceSeries.push([nowSec(), ifaceRx, ifaceTx]);
    while (ifaceSeries.length > 288) ifaceSeries.shift();

    result.servers.push({
      id: server.id,
      iface: server.iface,
      listenPort: server.listenPort,
      up: info.up,
      exists: info.exists,
      peers: server._peers.length,
      mode: info.mode,
    });
  }
  store.save();
  return result;
}

/** Traffic + handshake accounting for a remote wg-easy instance. */
async function collectWgEasyStats(store, server) {
  const peersOfServer = store.peersOf(server.id);
  let clients = [];
  try {
    clients = await wgeasy.listClients(server.wgeasy);
    server.status = { up: true, exists: true, mode: 'wgeasy', clients: clients.length };
    server.lastSyncAt = nowSec();
  } catch (err) {
    server.status = { up: false, exists: false, mode: 'wgeasy', error: err.message };
    store.save();
    return { id: server.id, iface: server.iface, listenPort: server.listenPort, up: false, exists: false, peers: peersOfServer.length, mode: 'wgeasy', error: err.message };
  }
  const byId = new Map(clients.map((client) => [client.id, client]));
  const byKey = new Map(clients.map((client) => [client.publicKey, client]));
  for (const peer of peersOfServer) {
    const client = (peer.remoteId && byId.get(peer.remoteId)) || (peer.publicKey && byKey.get(peer.publicKey));
    if (!client) {
      peer.online = false;
      continue;
    }
    if (client.id && peer.remoteId !== client.id) peer.remoteId = client.id;
    if (client.publicKey) peer.publicKey = client.publicKey;
    const total = (client.transferRx || 0) + (client.transferTx || 0);
    const known = Number(peer.wgeasyTotal || 0);
    const delta = total >= known ? total - known : total;
    peer.wgeasyTotal = total;
    if (delta > 0) {
      peer.usedBytes = (peer.usedBytes || 0) + delta;
      const dayKey = new Date().toISOString().slice(0, 10);
      if (peer.dayKey !== dayKey) { peer.dayKey = dayKey; peer.dailyUsedBytes = 0; }
      peer.dailyUsedBytes = (peer.dailyUsedBytes || 0) + delta;
    }
    const handshake = client.latestHandshakeAt ? Math.floor(new Date(client.latestHandshakeAt).getTime() / 1000) : 0;
    peer.lastHandshake = handshake || peer.lastHandshake || 0;
    peer.online = Boolean(handshake && nowSec() - handshake < 180);
    peer.endpoint = client.address || peer.endpoint || '';
    if (client.enabled === false && peer.enabled && !peer.suspended) {
      peer.enabled = false;
      peer.suspendReason = 'disabled in wg-easy';
    }
    const series = ensureTraffic(store, peer.id);
    series.push([nowSec(), client.transferRx || 0, client.transferTx || 0]);
    while (series.length > 288) series.shift();
  }
  store.save();
  return {
    id: server.id, iface: server.iface, listenPort: server.listenPort,
    up: true, exists: true, peers: peersOfServer.length, mode: 'wgeasy', clients: clients.length,
  };
}

/** Enforce quota + expiry; called by the scheduler and after stats collection. */
async function enforceLimits(store) {
  const events = [];
  const settings = store.settings;
  // scheduled pause elapsed → bring the peer back
  for (const peer of store.doc.peers) {
    if (peer.pausedUntil && peer.pausedUntil <= nowSec()) {
      peer.pausedUntil = null;
      peer.enabled = true;
      peer.suspendReason = null;
      peer.configVersion += 1;
      peer.configUpdatedAt = nowSec();
      events.push({ peer, reason: 'resumed' });
      store.event({ type: 'peer.resumed', peer: peer.id, name: peer.name });
      store.audit({ action: 'peer.resumed', actor: 'scheduler', target: peer.id, detail: 'scheduled pause ended' });
    }
  }
  for (const peer of store.doc.peers) {
    if (!peer.enabled || peer.suspended) continue;
    let reason = null;
    if (peer.expiresAt && nowSec() > peer.expiresAt) reason = 'expired';
    else if (peer.quotaBytes > 0 && peer.usedBytes >= peer.quotaBytes) reason = 'quota';
    else if (peer.dailyQuotaBytes > 0 && (peer.dailyUsedBytes || 0) >= peer.dailyQuotaBytes) reason = 'daily';
    if (!reason) continue;
    peer.suspended = true;
    peer.suspendReason = reason;
    peer.configVersion += 1;
    peer.configUpdatedAt = nowSec();
    events.push({ peer, reason });
    store.event({ type: 'peer.suspended', peer: peer.id, name: peer.name, reason });
    if (reason === 'quota' && settings.notifications.events.quotaExceeded) {
      notify(store, 'quotaExceeded', {
        name: peer.name, used: bytesHuman(peer.usedBytes), quota: bytesHuman(peer.quotaBytes),
      });
    }
    if (reason === 'daily' && settings.notifications.events.quotaExceeded) {
      notify(store, 'quotaExceeded', { name: peer.name, used: bytesHuman(peer.dailyUsedBytes), quota: bytesHuman(peer.dailyQuotaBytes) });
    }
    if (reason === 'expired' && settings.notifications.events.expiringSoon) {
      notify(store, 'expired', { name: peer.name });
    }
    store.audit({ action: 'peer.suspended', actor: 'scheduler', target: peer.id, detail: reason });
  }
  if (events.length) {
    store.save(true);
    for (const serverId of new Set(events.map((e) => e.peer.serverId))) {
      await applyServer(store, serverId);
    }
  }
  return events;
}

/** Warn about peers expiring within N days (once per peer per day). */
function expiringSoon(store, days = 3) {
  const out = [];
  for (const peer of store.doc.peers) {
    if (!peer.expiresAt || peer.suspended || !peer.enabled) continue;
    const left = Math.ceil((peer.expiresAt - nowSec()) / 86400);
    if (left >= 0 && left <= days) out.push({ peer, days: left });
  }
  return out;
}

module.exports = {
  pushToWgEasy, collectWgEasyStats,
  createServer, applyServer, buildPeer, createPeer, updatePeer, deletePeer,
  setPeerState, rotateKeys, resetTraffic, renewPeer,
  publicPeer, clientConfig, subscriptionUrl, collectStats, enforceLimits, expiringSoon, projectUsage, recordConfig,
  allocateAddresses, wg, paths, renderServerConf,
};
