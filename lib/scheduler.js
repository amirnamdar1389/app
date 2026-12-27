'use strict';
/**
 * Background jobs: traffic sampling, quota/expiry enforcement, rotating backups.
 * Intervals come from panel settings so the operator can tune them live.
 */
const fs = require('fs');
const path = require('path');
const paths = require('./paths');
const svc = require('./peers');
const notify = require('./notify');
const alerts = require('./alerts');
const links = require('./links');
const updater = require('./updater');
const { nowSec } = require('./util');

function createScheduler(store) {
  const timers = [];
  let lastSample = 0;
  let lastBackup = 0;

  async function sample() {
    try {
      await svc.collectStats(store);
      const events = await svc.enforceLimits(store);
      if (events.length) {
        console.log(`[portal] enforcement: ${events.map((e) => `${e.peer.name}:${e.reason}`).join(', ')}`);
      }
      lastSample = nowSec();
    } catch (err) {
      console.error('[portal] sampling failed:', err.message);
    }
  }

  function backup() {
    if (!store.settings.maintenance.autoBackup) return;
    const keep = store.settings.maintenance.backupKeep || 7;
    const stamp = new Date().toISOString().slice(0, 10);
    const file = path.join(paths.BACKUP_DIR, `portal-${stamp}.json`);
    try {
      fs.mkdirSync(paths.BACKUP_DIR, { recursive: true, mode: 0o700 });
      fs.writeFileSync(file, JSON.stringify({ kind: 'portal-backup', exportedAt: new Date().toISOString(), doc: store.doc }, null, 2), { mode: 0o600 });
      const files = fs.readdirSync(paths.BACKUP_DIR)
        .filter((f) => f.startsWith('portal-') && f.endsWith('.json'))
        .sort();
      while (files.length > keep) {
        const victim = files.shift();
        try { fs.unlinkSync(path.join(paths.BACKUP_DIR, victim)); } catch { /* ignore */ }
      }
      lastBackup = nowSec();
    } catch (err) {
      console.error('[portal] backup failed:', err.message);
    }
  }

  /** Maintenance window: settings.maintenance.windowStart/windowEnd ("HH:MM"). */
  function maintenanceWindow() {
    const cfg = store.settings.maintenance;
    const parse = (value) => {
      const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
      return match ? Number(match[1]) * 60 + Number(match[2]) : null;
    };
    if (!cfg.windowStart || !cfg.windowEnd) return;
    const start = parse(cfg.windowStart);
    const end = parse(cfg.windowEnd);
    if (start === null || end === null) return;
    const date = new Date();
    const now = date.getHours() * 60 + date.getMinutes();
    const inside = start <= end ? (now >= start && now < end) : (now >= start || now < end);
    if (inside !== cfg.mode) {
      cfg.mode = inside;
      store.save();
      console.log(`[portal] maintenance window ${inside ? 'started' : 'ended'}`);
    }
  }

  /** Reset every peer's counter on the first day of the month when enabled. */
  function monthlyReset() {
    if (!store.settings.maintenance.monthlyReset) return 0;
    const month = new Date().toISOString().slice(0, 7);
    if (store.doc.meta.lastMonthlyReset === month) return 0;
    for (const peer of store.doc.peers) peer.usedBytes = 0;
    store.doc.meta.lastMonthlyReset = month;
    store.save(true);
    store.event({ type: 'quota.monthly_reset', peers: store.doc.peers.length });
    return store.doc.peers.length;
  }

  async function autoUpdateCheck() {
    if (!(store.settings.updates && store.settings.updates.auto)) return;
    const last = store.doc.meta.lastUpdateCheck || 0;
    if (nowSec() - last < 22 * 3600) return;
    try {
      const result = await updater.check(store);
      if (result.available) {
        store.doc.meta.latestVersion = result.latest;
        store.save();
        store.event({ type: 'update.available', version: result.latest });
        console.log(`[portal] update available: v${result.latest}`);
      }
    } catch (err) {
      console.error('[portal] update check failed:', err.message);
    }
  }

  function tick() {
    try {
      maintenanceWindow();
      monthlyReset();
      const created = alerts.evaluate(store);
      if (created.length) console.log(`[portal] alerts: ${created.map((e) => e.text).join(' | ')}`);
      const pruned = links.prune(store);
      if (pruned) console.log(`[portal] pruned ${pruned} expired link(s)`);
      notify.flushQueue(store);
      autoUpdateCheck();
    } catch (err) {
      console.error('[portal] housekeeping failed:', err.message);
    }
  }

  function start() {
    const sampleMs = Math.max(15, store.settings.maintenance.sampleSeconds || 60) * 1000;
    const sampleTimer = setInterval(sample, sampleMs);
    if (sampleTimer.unref) sampleTimer.unref();
    timers.push(sampleTimer);

    const houseTimer = setInterval(tick, 60 * 1000);
    if (houseTimer.unref) houseTimer.unref();
    timers.push(houseTimer);

    const backupTimer = setInterval(backup, 6 * 60 * 60 * 1000);
    if (backupTimer.unref) backupTimer.unref();
    timers.push(backupTimer);

    // first pass shortly after boot so the dashboard has data
    setTimeout(sample, 3000).unref?.();
    setTimeout(tick, 8000).unref?.();
    setTimeout(() => { if (nowSec() - lastBackup > 3600) backup(); }, 12000).unref?.();
  }

  function stop() {
    while (timers.length) clearInterval(timers.pop());
  }

  return { start, stop, sample, backup, get lastSample() { return lastSample; } };
}

module.exports = { createScheduler };
