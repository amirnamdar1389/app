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

  function start() {
    const sampleMs = Math.max(15, store.settings.maintenance.sampleSeconds || 60) * 1000;
    const sampleTimer = setInterval(sample, sampleMs);
    if (sampleTimer.unref) sampleTimer.unref();
    timers.push(sampleTimer);

    const backupTimer = setInterval(backup, 6 * 60 * 60 * 1000);
    if (backupTimer.unref) backupTimer.unref();
    timers.push(backupTimer);

    // first pass shortly after boot so the dashboard has data
    setTimeout(sample, 3000).unref?.();
    setTimeout(() => { if (nowSec() - lastBackup > 3600) backup(); }, 12000).unref?.();
  }

  function stop() {
    while (timers.length) clearInterval(timers.pop());
  }

  return { start, stop, sample, backup, get lastSample() { return lastSample; } };
}

module.exports = { createScheduler };
