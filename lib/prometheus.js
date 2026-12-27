'use strict';
/**
 * Prometheus exposition format (text/plain; version=0.0.4).
 * Exposed at /metrics (optionally protected by settings.api.metricsToken).
 */
const os = require('os');
const { nowSec } = require('./util');

function esc(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ');
}

function render(store, startedAt) {
  const lines = [];
  const add = (name, help, type, samples) => {
    lines.push(`# HELP ${name} ${help}`);
    lines.push(`# TYPE ${name} ${type}`);
    for (const sample of samples) {
      const labels = sample.labels
        ? `{${Object.entries(sample.labels).map(([k, v]) => `${k}="${esc(v)}"`).join(',')}}`
        : '';
      lines.push(`${name}${labels} ${sample.value}`);
    }
  };

  const peers = store.doc.peers;
  const active = peers.filter((p) => p.enabled && !p.suspended);
  const online = peers.filter((p) => p.online && p.enabled && !p.suspended);
  const users = new Set(peers.map((p) => p.name));

  add('portal_up', 'Panel is serving requests', 'gauge', [{ value: 1 }]);
  add('portal_uptime_seconds', 'Seconds since the panel started', 'gauge', [{ value: nowSec() - startedAt }]);
  add('portal_info', 'Build information', 'gauge', [{ labels: { version: require('../package.json').version, mode: store.doc.meta.mode || 'real' }, value: 1 }]);
  add('portal_peers_total', 'Peers by state', 'gauge', [
    { labels: { state: 'total' }, value: peers.length },
    { labels: { state: 'active' }, value: active.length },
    { labels: { state: 'online' }, value: online.length },
    { labels: { state: 'suspended' }, value: peers.filter((p) => p.suspended).length },
    { labels: { state: 'disabled' }, value: peers.filter((p) => !p.enabled).length },
    { labels: { state: 'expiring_7d' }, value: peers.filter((p) => p.expiresAt && p.expiresAt - nowSec() < 7 * 86400).length },
  ]);
  add('portal_interface_up', 'WireGuard interface state', 'gauge',
    store.doc.servers.map((s) => ({ labels: { iface: s.iface }, value: s.up ? 1 : 0 })));
  add('portal_peer_used_bytes', 'Traffic used per peer', 'gauge',
    peers.slice(0, 500).map((p) => ({ labels: { peer: p.name, iface: (store.server(p.serverId) || {}).iface || '' }, value: p.usedBytes || 0 })));
  add('portal_peer_quota_bytes', 'Quota per peer (0 = unlimited)', 'gauge',
    peers.slice(0, 500).map((p) => ({ labels: { peer: p.name }, value: p.quotaBytes || 0 })));
  add('portal_peer_online', 'Peer online (handshake < 180s)', 'gauge',
    peers.slice(0, 500).map((p) => ({ labels: { peer: p.name }, value: p.online ? 1 : 0 })));
  add('portal_traffic_bytes_total', 'Cumulative traffic', 'counter', [{
    value: peers.reduce((sum, p) => sum + (p.usedBytes || 0), 0),
  }]);
  add('portal_events_open', 'Open alert events', 'gauge',
    [{ value: (store.doc.events || []).filter((e) => !e.closedAt).length }]);
  add('portal_host_load1', 'Host load average (1m)', 'gauge', [{ value: os.loadavg()[0] }]);
  add('portal_host_memory_bytes', 'Host memory', 'gauge', [
    { labels: { kind: 'total' }, value: os.totalmem() },
    { labels: { kind: 'free' }, value: os.freemem() },
  ]);
  add('portal_unique_users', 'Distinct peer names (approximate user count)', 'gauge', [{ value: users.size }]);

  /* ------------------------------ v3.7 telemetry ----------------------------- */
  const ops = require('./ops');
  const runtime = ops.runtime();
  add('portal_build_info', 'Running version and node runtime', 'gauge',
    [{ labels: { version: require('../package.json').version, node: process.version, pid: String(process.pid) }, value: 1 }]);
  add('portal_process_rss_bytes', 'Resident memory of the panel process', 'gauge', [{ value: runtime.memory.rss }]);
  add('portal_process_heap_bytes', 'V8 heap used by the panel process', 'gauge', [{ value: runtime.memory.heapUsed }]);
  add('portal_event_loop_lag_ms', 'Event-loop lag (worst sample)', 'gauge', [{ value: runtime.eventLoop.maxMs }]);
  add('portal_http_requests_total', 'HTTP requests served since boot', 'counter', [{ value: runtime.requests.count }]);
  add('portal_http_slow_requests_total', 'API requests slower than 400 ms', 'counter', [{ value: runtime.requests.slow }]);
  add('portal_login_locks_active', 'Accounts/addresses currently locked out', 'gauge', [{ value: ops.locks(store).filter((l) => l.active).length }]);
  add('portal_templates_total', 'Reusable peer templates', 'gauge', [{ value: (store.doc.templates || []).length }]);
  add('portal_reservations_total', 'Reserved IP addresses', 'gauge', [{ value: (store.doc.reservations || []).length }]);
  add('portal_notify_channels_total', 'Configured notification channels', 'gauge', [{ value: (store.doc.notifyChannels || []).length }]);
  add('portal_peer_quota_used_ratio', 'Quota usage per peer (0..1)', 'gauge',
    peers.filter((p) => p.quotaBytes > 0).slice(0, 500)
      .map((p) => ({ labels: { peer: p.name }, value: Math.min(1, (p.usedBytes || 0) / p.quotaBytes) })));
  return `${lines.join('\n')}\n`;
}

module.exports = { render };
