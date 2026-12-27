'use strict';
/**
 * v1.5 feature pack — extra admin endpoints.
 *
 *   exports, bulk import, duplicate/transfer, config history, expiring links,
 *   maintenance mode, encrypted backups, API-key rotation, alert events,
 *   DNS preset editor, printable QR sheet, server dry-run/preview.
 */
const crypto = require('crypto');
const svc = require('./peers');
const links = require('./links');
const csv = require('./csv');
const alerts = require('./alerts');
const paths = require('./paths');
const qr = require('./qr');
const wg = require('./wg');
const { ok, fail, send, hash: sha256 } = require('./http');
const { nowSec, bytesHuman, toInt, token } = require('./util');

function csvCell(value) {
  return csv.escapeCell(value);
}

function peerRows(store) {
  const header = ['name', 'email', 'ip', 'ip6', 'server', 'tags', 'used', 'quota', 'expires', 'status', 'subscription'];
  const rows = [header];
  for (const peer of store.doc.peers) {
    const pub = svc.publicPeer(store, peer);
    rows.push([
      peer.name,
      peer.email || '',
      peer.ip,
      peer.ip6 || '',
      (store.server(peer.serverId) || {}).iface || '',
      (peer.tags || []).join('|'),
      bytesHuman(peer.usedBytes || 0),
      peer.quotaBytes ? bytesHuman(peer.quotaBytes) : 'unlimited',
      peer.expiresAt ? new Date(peer.expiresAt * 1000).toISOString().slice(0, 10) : '',
      pub.suspended ? 'suspended' : (pub.enabled ? 'active' : 'disabled'),
      svc.subscriptionUrl(store, peer),
    ]);
  }
  return rows;
}

function register(router, store) {
  const actor = () => (store.owner ? store.owner.name : 'owner');

  /* --------------------------------- exports -------------------------------- */
  router.get('/api/export/peers.csv', (ctx) => {
    const body = csv.stringify(peerRows(store));
    send(ctx.res, 200, body, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="portal-peers-${new Date().toISOString().slice(0, 10)}.csv"`,
      'cache-control': 'no-store',
    });
  });

  router.get('/api/export/audit.csv', (ctx) => {
    const rows = [['at', 'iso', 'actor', 'action', 'target', 'detail', 'ip']];
    for (const entry of store.doc.audit.slice(-5000)) {
      rows.push([
        entry.at || '',
        entry.at ? new Date(entry.at * 1000).toISOString() : '',
        entry.actor || '', entry.action || '', entry.target || '',
        entry.detail || '', entry.ip || '',
      ]);
    }
    send(ctx.res, 200, csv.stringify(rows), {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="portal-audit.csv"',
      'cache-control': 'no-store',
    });
  });

  /* --------------------------------- import --------------------------------- */
  router.post('/api/peers/import', async (ctx) => {
    const body = await ctx.body();
    const raw = String(body.csv || body.text || '');
    if (!raw.trim()) return fail(ctx.res, 422, 'validation_error', 'nothing to import');
    const records = /[,;\t]/.test(raw.split('\n')[0]) && !/^name\b/i.test(raw)
      ? csv.parse(raw).filter((row) => row.length > 1).map((row) => ({
        name: row[0], email: row[1], quota: row[2], days: row[3], dnsPreset: row[4], tags: row[5],
      }))
      : (/^name\b/i.test(raw.trim())
        ? csv.parseObjects(raw)
        : raw.split('\n').map((line) => ({ name: line.trim() })).filter((row) => row.name));

    const created = [];
    const skipped = [];
    for (const record of records.slice(0, 500)) {
      const name = String(record.name || '').trim();
      if (!name) { skipped.push({ reason: 'empty name' }); continue; }
      if (store.doc.peers.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
        skipped.push({ name, reason: 'duplicate name' });
        continue;
      }
      const days = Number(String(record.days || '').replace(/[^0-9.]/g, '')) || 0;
      try {
        const result = await svc.createPeer(store, {
          name, email: record.email, quota: record.quota || 0,
          days: days || 0, dnsPreset: record.dnsPreset,
          tags: String(record.tags || '').split(/[|,;]/).map((t) => t.trim()).filter(Boolean),
          serverId: body.serverId,
        }, { actor: actor(), ip: ctx.ip });
        created.push({ id: result.peer.id, name: result.peer.name, ip: result.peer.ip });
      } catch (err) {
        skipped.push({ name, reason: err.message });
      }
    }
    store.audit({ action: 'peer.import', actor: actor(), detail: `${created.length} created`, ip: ctx.ip });
    ok(ctx.res, { created, skipped, requested: records.length }, created.length ? 201 : 200);
  });

  /* ------------------------------ peer utilities ---------------------------- */
  router.post('/api/peers/:id/duplicate', async (ctx) => {
    const body = await ctx.body();
    const source = store.peer(ctx.params.id);
    if (!source) return fail(ctx.res, 404, 'not_found', 'peer not found');
    const { peer } = await svc.createPeer(store, {
      name: body.name || `${source.name} (copy)`,
      email: source.email,
      notes: source.notes,
      tags: source.tags,
      dnsPreset: source.dnsPreset,
      allowedIps: source.allowedIps,
      mtu: source.mtu,
      keepalive: source.keepalive,
      quota: source.quotaBytes,
      days: 0,
      serverId: source.serverId,
    }, { actor: actor(), ip: ctx.ip });
    store.audit({ action: 'peer.duplicate', actor: actor(), target: peer.id, detail: source.name, ip: ctx.ip });
    ok(ctx.res, { peer: svc.publicPeer(store, peer), config: svc.clientConfig(store, peer) }, 201);
  });

  router.post('/api/peers/:id/transfer', async (ctx) => {
    const body = await ctx.body();
    const peer = store.peer(ctx.params.id);
    if (!peer) return fail(ctx.res, 404, 'not_found', 'peer not found');
    const target = store.server(body.serverId);
    if (!target) return fail(ctx.res, 404, 'not_found', 'interface not found');
    if (target.id === peer.serverId) return fail(ctx.res, 409, 'noop', 'peer already lives on this interface');
    const previous = store.server(peer.serverId);
    const allocated = svc.allocateAddresses(store, target);
    peer.serverId = target.id;
    peer.ip = allocated.ip;
    peer.ip6 = store.settings.wgDefaults.ipv6 ? allocated.ip6 : null;
    const clash = store.peersOf(target.id).filter((p) => p.id !== peer.id).some((p) => p.ip6 && p.ip6 === peer.ip6);
    if (clash) peer.ip6 = svc.allocateAddresses(store, target).ip6;
    peer.configVersion = (peer.configVersion || 1) + 1;
    peer.configUpdatedAt = nowSec();
    store.save(true);
    if (previous) await svc.applyServer(store, previous.id);
    const applied = await svc.applyServer(store, target.id);
    store.audit({ action: 'peer.transfer', actor: actor(), target: peer.id, detail: `${previous ? previous.iface : '?'} → ${target.iface}`, ip: ctx.ip });
    ok(ctx.res, { peer: svc.publicPeer(store, peer), config: svc.clientConfig(store, peer), applied });
  });

  router.post('/api/peers/:id/pause', async (ctx) => {
    const body = await ctx.body();
    const peer = store.peer(ctx.params.id);
    if (!peer) return fail(ctx.res, 404, 'not_found', 'peer not found');
    const minutes = toInt(body.minutes, 0);
    peer.pausedUntil = minutes > 0 ? nowSec() + minutes * 60 : null;
    if (minutes > 0) { peer.enabled = false; peer.suspendReason = 'paused'; }
    else { peer.enabled = true; peer.suspendReason = null; }
    store.save(true);
    const applied = await svc.applyServer(store, peer.serverId);
    store.audit({ action: 'peer.pause', actor: actor(), target: peer.id, detail: minutes ? `${minutes} min` : 'resumed', ip: ctx.ip });
    ok(ctx.res, { peer: svc.publicPeer(store, peer), applied });
  });

  router.post('/api/peers/:id/limits', async (ctx) => {
    const body = await ctx.body();
    const peer = store.peer(ctx.params.id);
    if (!peer) return fail(ctx.res, 404, 'not_found', 'peer not found');
    if (body.dailyQuota !== undefined) {
      peer.dailyQuotaBytes = require('./util').parseSize(body.dailyQuota);
      peer.dailyUsedBytes = 0;
      peer.dayKey = new Date().toISOString().slice(0, 10);
    }
    if (body.quota !== undefined) peer.quotaBytes = require('./util').parseSize(body.quota);
    store.save(true);
    store.audit({ action: 'peer.limits', actor: actor(), target: peer.id, detail: 'quotas updated', ip: ctx.ip });
    ok(ctx.res, { peer: svc.publicPeer(store, peer) });
  });

  router.get('/api/peers/:id/history', (ctx) => {
    const peer = store.peer(ctx.params.id);
    if (!peer) return fail(ctx.res, 404, 'not_found', 'peer not found');
    const history = (store.doc.configHistory || {})[peer.id] || [];
    ok(ctx.res, {
      versions: history.map((entry, index) => ({
        index, at: entry.at, version: entry.version,
        hash: crypto.createHash('sha256').update(entry.config).digest('hex').slice(0, 12),
      })),
    });
  });

  router.get('/api/peers/:id/history/:index', (ctx) => {
    const peer = store.peer(ctx.params.id);
    if (!peer) return fail(ctx.res, 404, 'not_found', 'peer not found');
    const history = (store.doc.configHistory || {})[peer.id] || [];
    const entry = history[Number(ctx.params.index)];
    if (!entry) return fail(ctx.res, 404, 'not_found', 'version not found');
    ok(ctx.res, { at: entry.at, config: entry.config });
  });

  /* ----------------------------- expiring links ----------------------------- */
  router.post('/api/peers/:id/link', async (ctx) => {
    const body = await ctx.body();
    const peer = store.peer(ctx.params.id);
    if (!peer) return fail(ctx.res, 404, 'not_found', 'peer not found');
    const created = links.create(store, peer, {
      ttlMinutes: body.ttlMinutes, maxUses: body.maxUses, actor: actor(),
    });
    const base = store.settings.subscription.baseUrl || `https://${store.settings.publicHost}`;
    store.audit({ action: 'peer.link', actor: actor(), target: peer.id, detail: `ttl ${Math.round((created.expiresAt - nowSec()) / 60)}m`, ip: ctx.ip });
    ok(ctx.res, {
      token: created.token,
      url: `${String(base).replace(/\/+$/, '')}/l/${created.token}`,
      expiresAt: created.expiresAt,
      maxUses: created.link.maxUses,
    }, 201);
  });

  router.get('/api/links', (ctx) => ok(ctx.res, { links: links.list(store) }));

  router.delete('/api/links/:id', (ctx) => {
    const removed = links.revoke(store, ctx.params.id);
    if (!removed) return fail(ctx.res, 404, 'not_found', 'link not found');
    ok(ctx.res, { revoked: true });
  });

  /* ------------------------------- API keys --------------------------------- */
  router.post('/api/apikeys/:id/rotate', async (ctx) => {
    const body = await ctx.body().catch(() => ({}));
    const entry = store.doc.apiKeys.find((k) => k.id === ctx.params.id);
    if (!entry) return fail(ctx.res, 404, 'not_found', 'api key not found');
    const plain = `pk_${token(32)}`;
    entry.hash = sha256(plain);
    entry.prefix = plain.slice(0, 10);
    entry.createdAt = nowSec();
    entry.lastUsed = null;
    entry.rotatedAt = nowSec();
    if (body.expiresAt !== undefined) entry.expiresAt = body.expiresAt ? Number(body.expiresAt) : null;
    store.save(true);
    store.audit({ action: 'apikey.rotate', actor: actor(), target: entry.id, detail: entry.name, ip: ctx.ip });
    ok(ctx.res, { token: plain, key: { id: entry.id, name: entry.name, prefix: entry.prefix } });
  });

  /* ------------------------------ alert events ------------------------------ */
  router.get('/api/alerts', (ctx) => ok(ctx.res, {
    open: alerts.open(store),
    recent: (store.doc.events || []).slice(-60).reverse(),
    rules: store.settings.alerts,
  }));

  router.post('/api/alerts/close', async (ctx) => {
    const body = await ctx.body();
    let closed = 0;
    for (const event of store.doc.events || []) {
      if (event.closedAt) continue;
      if (body.id && event.id !== body.id) continue;
      if (body.all !== true && !body.id) continue;
      event.closedAt = nowSec();
      closed += 1;
    }
    if (closed) store.save(true);
    ok(ctx.res, { closed });
  });

  router.post('/api/alerts/evaluate', (ctx) => {
    const created = alerts.evaluate(store);
    ok(ctx.res, { created: created.length, open: alerts.open(store).length });
  });

  /* ------------------------------- maintenance ------------------------------ */
  router.post('/api/system/maintenance', async (ctx) => {
    const body = await ctx.body();
    const maintenance = store.settings.maintenance;
    if (body.enabled !== undefined) maintenance.mode = Boolean(body.enabled);
    if (body.notice !== undefined) maintenance.notice = String(body.notice).slice(0, 300);
    store.save(true);
    store.audit({ action: 'system.maintenance', actor: actor(), detail: maintenance.mode ? 'enabled' : 'disabled', ip: ctx.ip });
    ok(ctx.res, { maintenance: { mode: maintenance.mode, notice: maintenance.notice } });
  });

  /* --------------------------- encrypted backups ---------------------------- */
  router.post('/api/system/backup/encrypted', async (ctx) => {
    const body = await ctx.body();
    const passphrase = String(body.passphrase || '');
    if (passphrase.length < 8) return fail(ctx.res, 422, 'weak_passphrase', 'use at least 8 characters');
    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const key = crypto.scryptSync(passphrase, salt, 32);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = Buffer.from(JSON.stringify({
      kind: 'portal-backup', version: require('../package.json').version,
      exportedAt: new Date().toISOString(), doc: store.doc,
    }));
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const payload = Buffer.concat([Buffer.from('PRTL1'), salt, iv, cipher.getAuthTag(), ciphertext]);
    send(ctx.res, 200, payload, {
      'content-type': 'application/octet-stream',
      'content-disposition': `attachment; filename="portal-${new Date().toISOString().slice(0, 10)}.portalenc"`,
      'cache-control': 'no-store',
    });
  });

  /* ---------------------------- printable QR sheet -------------------------- */
  router.get('/api/export/sheet.html', (ctx) => {
    const ids = String(ctx.query.get('ids') || '').split(',').map((s) => s.trim()).filter(Boolean);
    const peers = ids.length ? store.doc.peers.filter((p) => ids.includes(p.id)) : store.doc.peers;
    const cards = peers.map((peer) => {
      const svg = qr.svg(svc.clientConfig(store, peer), { scale: 4, border: 2 });
      return `<article class="card"><header><strong>${esc(peer.name)}</strong>
        <span>${esc(peer.ip || '')}</span></header>${svg}
        <footer>${esc(svc.subscriptionUrl(store, peer))}</footer></article>`;
    }).join('');
    const html = `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8">
<title>Portal — QR sheet</title><style>
@page{size:A4;margin:12mm}
body{font-family:Vazirmatn,system-ui,sans-serif;background:#fff;color:#111;margin:0;padding:12mm}
h1{font-size:18px;margin:0 0 4mm}p{color:#666;font-size:11px;margin:0 0 6mm}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6mm}
.card{border:1px dashed #bbb;border-radius:8px;padding:4mm;break-inside:avoid;text-align:center}
.card header{display:flex;justify-content:space-between;font-size:11px;margin-bottom:3mm}
.card svg{width:100%;height:auto}
.card footer{font-size:7.5px;color:#666;word-break:break-all;margin-top:2mm}
@media print{.card{border-color:#999}}
</style></head><body><h1>${esc(store.settings.branding.panelName)} — ${peers.length} profiles</h1>
<p>${esc(store.settings.publicHost)} · ${new Date().toISOString().slice(0, 10)}</p>
<div class="grid">${cards || '<p>no peers</p>'}</div></body></html>`;
    send(ctx.res, 200, html, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  });

  /* ------------------------- server preview / dry-run ----------------------- */
  router.get('/api/servers/:id/preview', (ctx) => {
    const server = store.server(ctx.params.id);
    if (!server) return fail(ctx.res, 404, 'not_found', 'interface not found');
    const next = svc.renderServerConf(server, store.peersOf(server.id), store.settings, { version: require('../package.json').version });
    let current = '';
    try {
      current = require('fs').readFileSync(require('path').join(paths.WG_DIR, `${server.iface}.conf`), 'utf8');
    } catch { current = ''; }
    const a = current.split('\n');
    const b = next.split('\n');
    const diff = [];
    const max = Math.max(a.length, b.length);
    for (let i = 0; i < max; i += 1) {
      if ((a[i] || '') === (b[i] || '')) continue;
      if (a[i]) diff.push(`- ${a[i]}`);
      if (b[i]) diff.push(`+ ${b[i]}`);
    }
    ok(ctx.res, { iface: server.iface, changed: current !== next, diff: diff.slice(0, 400), next });
  });

  router.post('/api/servers/:id/apply', async (ctx) => {
    const body = await ctx.body().catch(() => ({}));
    const server = store.server(ctx.params.id);
    if (!server) return fail(ctx.res, 404, 'not_found', 'interface not found');
    if (body.dryRun) {
      const result = await wg.dryRun(server, store.peersOf(server.id), store.settings);
      return ok(ctx.res, { dryRun: true, ...result });
    }
    const applied = await svc.applyServer(store, server.id);
    ok(ctx.res, { dryRun: false, applied });
  });

  /* --------------------------- custom DNS presets --------------------------- */
  router.post('/api/settings/dns/presets', async (ctx) => {
    const body = await ctx.body();
    const key = String(body.key || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
    if (!key) return fail(ctx.res, 422, 'validation_error', 'key is required');
    if (['cloudflare', 'google', 'samsung', 'amazon', 'quad9', 'adguard', 'opendns', 'custom'].includes(key)) {
      return fail(ctx.res, 409, 'in_use', 'that preset key is built in');
    }
    const v4 = (Array.isArray(body.v4) ? body.v4 : String(body.v4 || '').split(',')).map((s) => String(s).trim()).filter(Boolean);
    const v6 = (Array.isArray(body.v6) ? body.v6 : String(body.v6 || '').split(',')).map((s) => String(s).trim()).filter(Boolean);
    if (!v4.length && !v6.length) return fail(ctx.res, 422, 'validation_error', 'at least one DNS server is required');
    store.settings.wgDefaults.customPresets[key] = {
      label: String(body.label || key).slice(0, 40), v4, v6, note: 'custom preset',
    };
    store.save(true);
    store.audit({ action: 'dns.preset', actor: actor(), detail: key, ip: ctx.ip });
    ok(ctx.res, { presets: store.settings.wgDefaults.customPresets }, 201);
  });

  router.delete('/api/settings/dns/presets/:key', (ctx) => {
    const presets = store.settings.wgDefaults.customPresets || {};
    if (!presets[ctx.params.key]) return fail(ctx.res, 404, 'not_found', 'preset not found');
    delete presets[ctx.params.key];
    store.save(true);
    ok(ctx.res, { deleted: true, presets });
  });

  /* ------------------------------ metrics token ----------------------------- */
  router.post('/api/system/metrics-token', (ctx) => {
    const plain = token(28);
    store.settings.api.metricsToken = plain;
    store.save(true);
    store.audit({ action: 'system.metrics_token', actor: actor(), detail: 'rotated', ip: ctx.ip });
    ok(ctx.res, { token: plain, url: `${store.settings.subscription.baseUrl || `https://${store.settings.publicHost}`}/metrics` });
  });

  router.delete('/api/system/metrics-token', (ctx) => {
    store.settings.api.metricsToken = '';
    store.save(true);
    ok(ctx.res, { disabled: true });
  });
}

function esc(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

module.exports = { register, peerRows, csvCell };
