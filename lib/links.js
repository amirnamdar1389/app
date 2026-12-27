'use strict';
/**
 * Expiring / one-time configuration links.
 *
 * A link stores only a hash of its token, lives in the panel database and can
 * carry a usage budget so it can be handed to a user once (e.g. by a reseller).
 * Public URL: /l/<token>  (rendered by lib/selfservice.js).
 */
const crypto = require('crypto');
const { nowSec, id } = require('./util');

const MAX_AGE = 60 * 60 * 24 * 365;

function hash(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function create(store, peer, options = {}) {
  const minutes = Math.min(MAX_AGE, Math.max(1, Number(options.ttlMinutes) || 60 * 24));
  const maxUses = Math.min(1000, Math.max(0, Number(options.maxUses) || 0));
  const token = crypto.randomBytes(24).toString('base64url');
  const link = {
    id: id('link'),
    peerId: peer.id,
    peerName: peer.name,
    tokenHash: hash(token),
    createdAt: nowSec(),
    expiresAt: nowSec() + minutes * 60,
    maxUses,
    uses: 0,
    createdBy: options.actor || 'owner',
  };
  store.doc.links = (store.doc.links || []).filter((item) => item.expiresAt > nowSec()).slice(-200);
  store.doc.links.push(link);
  store.save(true);
  return { link, token, expiresAt: link.expiresAt };
}

function find(store, token) {
  const digest = hash(token);
  const now = nowSec();
  for (const link of store.doc.links || []) {
    if (link.tokenHash !== digest) continue;
    if (link.expiresAt <= now) return { link, reason: 'expired' };
    if (link.maxUses && link.uses >= link.maxUses) return { link, reason: 'used' };
    return { link, reason: null };
  }
  return { link: null, reason: 'unknown' };
}

function consume(store, link) {
  link.uses = (link.uses || 0) + 1;
  link.lastUsedAt = nowSec();
  store.save(true);
  return link;
}

function prune(store) {
  const now = nowSec();
  const before = (store.doc.links || []).length;
  store.doc.links = (store.doc.links || []).filter((link) => link.expiresAt > now);
  const removed = before - store.doc.links.length;
  if (removed) store.save(true);
  return removed;
}

function list(store) {
  const now = nowSec();
  return (store.doc.links || [])
    .filter((link) => link.expiresAt > now)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((link) => ({
      id: link.id,
      peerId: link.peerId,
      peerName: link.peerName,
      createdAt: link.createdAt,
      expiresAt: link.expiresAt,
      maxUses: link.maxUses,
      uses: link.uses || 0,
      lastUsedAt: link.lastUsedAt || null,
    }));
}

function revoke(store, linkId) {
  const before = (store.doc.links || []).length;
  store.doc.links = (store.doc.links || []).filter((link) => link.id !== linkId);
  const removed = before !== store.doc.links.length;
  if (removed) store.save(true);
  return removed;
}

module.exports = { create, find, consume, prune, list, revoke, hash, MAX_AGE };
