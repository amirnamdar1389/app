'use strict';
/**
 * Subscription endpoint + artifact rendering (.conf / QR / ZIP).
 * A subscription link is per peer: https://<host>/sub/<token>
 * Formats: text (default) · base64 · json · zip · qr · conf
 */
const svc = require('./peers');
const qr = require('./qr');
const { createZip } = require('./zip');
const { send, fail } = require('./http');
const { nowSec, bytesHuman } = require('./util');

function subscriptionHeaders(store, peer) {
  const used = peer.usedBytes || 0;
  const total = peer.quotaBytes || 0;
  const expire = peer.expiresAt || 0;
  return {
    'profile-title': `base64:${Buffer.from(`Portal · ${peer.name}`).toString('base64')}`,
    'profile-update-interval': '24',
    'subscription-userinfo': `upload=0; download=${used}; total=${total}; expire=${expire}`,
    'support-url': `https://${store.settings.publicHost}`,
  };
}

function blockedReason(store, peer) {
  if (!peer) return 'not_found';
  if (!peer.enabled) return 'disabled';
  if (peer.suspended) return peer.suspendReason || 'suspended';
  if (peer.expiresAt && nowSec() > peer.expiresAt) return 'expired';
  if (peer.quotaBytes > 0 && (peer.usedBytes || 0) >= peer.quotaBytes) return 'quota';
  return null;
}

function handleSubscription(ctx, store, token) {
  const peer = store.doc.peers.find((p) => p.subToken === token);
  if (!peer) return fail(ctx.res, 404, 'not_found', 'subscription not found');
  const format = (ctx.query.get('format') || 'text').toLowerCase();
  const blocked = blockedReason(store, peer);
  const config = svc.clientConfig(store, peer);

  if (format === 'json') {
    const meta = svc.publicPeer(store, peer);
    return send(ctx.res, blocked ? 403 : 200, JSON.stringify({
      ok: !blocked,
      blocked,
      profile: { name: peer.name, ip: peer.ip, used: peer.usedBytes || 0, quota: peer.quotaBytes || 0, expiresAt: peer.expiresAt },
      config,
      subscriptionUrl: svc.subscriptionUrl(store, peer),
      meta,
    }, null, 2), {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...subscriptionHeaders(store, peer),
    });
  }

  if (format === 'qr' || format === 'png') {
    if (blocked) return fail(ctx.res, 403, 'blocked', `this profile is ${blocked}`);
    const png = qr.png(config, { scale: Number(ctx.query.get('scale')) || 8 });
    return send(ctx.res, 200, png, { 'content-type': 'image/png', 'cache-control': 'no-store' });
  }

  if (blocked) {
    const messages = {
      disabled: 'This profile has been disabled by the administrator.',
      suspended: 'This profile is suspended.',
      expired: 'This profile has expired. Please renew it.',
      quota: `Traffic quota reached (${bytesHuman(peer.usedBytes)} of ${bytesHuman(peer.quotaBytes)}).`,
    };
    return send(ctx.res, 403, `# ${messages[blocked] || 'Profile unavailable.'}\n`, {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
    });
  }

  if (format === 'base64') {
    return send(ctx.res, 200, Buffer.from(config).toString('base64'), {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      ...subscriptionHeaders(store, peer),
    });
  }

  if (format === 'zip') {
    const zip = createZip([
      { name: `${safeName(peer.name)}.conf`, data: config },
      { name: `${safeName(peer.name)}-qr.png`, data: qr.png(config, { scale: 10 }) },
      { name: 'README.txt', data: readme(store, peer) },
    ]);
    return send(ctx.res, 200, zip, {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${safeName(peer.name)}.zip"`,
      'cache-control': 'no-store',
    });
  }

  const filename = format === 'conf' ? `attachment; filename="${safeName(peer.name)}.conf"` : null;
  return send(ctx.res, 200, config, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    ...(filename ? { 'content-disposition': filename } : {}),
    ...subscriptionHeaders(store, peer),
  });
}

function safeName(name) {
  return String(name || 'peer').replace(/[^\w\u0600-\u06FF.-]+/g, '_').slice(0, 48) || 'peer';
}

function readme(store, peer) {
  return [
    `Portal — ${store.settings.branding.panelName}`,
    `Profile: ${peer.name}`,
    `Server: ${store.settings.publicHost}`,
    `Expires: ${peer.expiresAt ? new Date(peer.expiresAt * 1000).toISOString() : 'never'}`,
    `Quota: ${peer.quotaBytes ? bytesHuman(peer.quotaBytes) : 'unlimited'}`,
    '',
    '1. Install the official WireGuard client for your platform.',
    '2. Import the .conf file (or scan the QR code) from this archive.',
    '3. Activate the tunnel.',
    '',
    `Support: https://${store.settings.publicHost}`,
  ].join('\n');
}

module.exports = { handleSubscription, safeName, subscriptionHeaders, blockedReason };
