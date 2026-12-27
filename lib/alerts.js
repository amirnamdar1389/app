'use strict';
/**
 * Alert rules: evaluated by the scheduler every sampling tick.
 *
 *   quotaPct       — warn when a peer crossed N% of its quota (once per peer)
 *   diskPct        — warn when the data volume is fuller than N%
 *   offlineMinutes — warn when an enabled peer has no handshake for N minutes
 *
 * Everything is de-duplicated through store.doc.events so a rule fires once per
 * condition (and again only after the condition clears and returns).
 */
const metrics = require('./metrics');
const { notify } = require('./notify');
const { nowSec, bytesHuman } = require('./util');

function alreadyOpen(store, key) {
  return (store.doc.events || []).some((event) => event.key === key && !event.closedAt);
}

function push(store, key, level, text, data = {}) {
  const event = { id: `ev_${nowSec()}_${(store.doc.events || []).length}`, key, level, text, data, at: nowSec(), closedAt: null };
  store.doc.events.push(event);
  if (store.doc.events.length > 300) store.doc.events.splice(0, store.doc.events.length - 300);
  notify(store, data.kind || 'alert', { name: data.name || key, text });
  if (typeof store.event === 'function') store.event({ type: 'alert', key, level });
  return event;
}

function evaluate(store) {
  const rules = store.settings.alerts || {};
  const created = [];
  if (rules.enabled === false) return created;

  const quotaPct = Number(rules.quotaPct) || 0;
  if (quotaPct > 0) {
    for (const peer of store.doc.peers) {
      if (!peer.quotaBytes) continue;
      const key = `quota:${peer.id}`;
      const pct = (peer.usedBytes / peer.quotaBytes) * 100;
      if (pct >= quotaPct && !alreadyOpen(store, key)) {
        created.push(push(store, key, 'warn',
          `${peer.name} reached ${Math.round(pct)}% of ${bytesHuman(peer.quotaBytes)}`, { name: peer.name, pct, kind: 'quota' }));
      } else if (pct < quotaPct && alreadyOpen(store, key)) {
        for (const event of store.doc.events) if (event.key === key && !event.closedAt) event.closedAt = nowSec();
      }
    }
  }

  const diskPct = Number(rules.diskPct) || 0;
  if (diskPct > 0) {
    try {
      const disk = metrics.disk('/');
      if (disk && disk.total) {
        const used = ((disk.total - disk.free) / disk.total) * 100;
        const key = 'disk';
        if (used >= diskPct && !alreadyOpen(store, key)) {
          created.push(push(store, key, 'warn', `disk is ${Math.round(used)}% full`, { pct: used, kind: 'disk' }));
        } else if (used < diskPct && alreadyOpen(store, key)) {
          for (const event of store.doc.events) if (event.key === key && !event.closedAt) event.closedAt = nowSec();
        }
      }
    } catch { /* ignore */ }
  }

  const offlineMinutes = Number(rules.offlineMinutes) || 0;
  if (offlineMinutes > 0) {
    const cutoff = nowSec() - offlineMinutes * 60;
    for (const peer of store.doc.peers) {
      if (!peer.enabled || peer.suspended) continue;
      if (!peer.lastHandshake) continue; // never connected: not an incident
      const key = `offline:${peer.id}`;
      if (peer.lastHandshake < cutoff && !alreadyOpen(store, key)) {
        created.push(push(store, key, 'warn', `${peer.name} has no handshake for ${offlineMinutes} min`, { name: peer.name, kind: 'offline' }));
      } else if (peer.lastHandshake >= cutoff && alreadyOpen(store, key)) {
        for (const event of store.doc.events) if (event.key === key && !event.closedAt) event.closedAt = nowSec();
      }
    }
  }

  if (created.length) store.save(true);
  return created;
}

function open(store) {
  return (store.doc.events || []).filter((event) => !event.closedAt).slice(-50);
}

module.exports = { evaluate, open };
