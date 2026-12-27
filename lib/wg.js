'use strict';
/**
 * WireGuard driver.
 *  - `real`     : drives the kernel/userspace WireGuard via wg + wg-quick
 *  - `simulate` : deterministic virtual interfaces, so the panel can be demoed
 *                 or developed on any machine (no root, no kernel module).
 *
 * The driver never guesses: it probes the host once and reports its mode.
 */
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const paths = require('./paths');
const { renderServerConf } = require('./wgconf');

const run = promisify(execFile);

const state = {
  mode: null,          // 'real' | 'simulate'
  version: null,
  kernelModule: false,
  checkedAt: 0,
  reason: '',
  sim: new Map(),      // iface -> { peers: Map(pub -> {rx, tx, handshake}) }
};

async function sh(cmd, args, opts = {}) {
  const { stdout, stderr } = await run(cmd, args, {
    timeout: opts.timeout || 15000,
    maxBuffer: 4 * 1024 * 1024,
    ...opts,
  });
  return { stdout: stdout.trim(), stderr: stderr.trim() };
}

async function has(cmd) {
  try {
    await run('sh', ['-c', `command -v ${cmd}`]);
    return true;
  } catch {
    return false;
  }
}

async function detect(force = false) {
  if (!force && state.mode && Date.now() - state.checkedAt < 30000) return state;
  state.checkedAt = Date.now();
  const forced = String(process.env.PORTAL_SIMULATE || '').toLowerCase();
  if (forced === '1' || forced === 'true') {
    state.mode = 'simulate';
    state.version = null;
    state.reason = 'PORTAL_SIMULATE=1';
    return state;
  }
  const wgPresent = await has('wg');
  const quickPresent = await has('wg-quick');
  if (!wgPresent) {
    state.mode = 'simulate';
    state.reason = 'wg binary not found on this host';
    return state;
  }
  try {
    const { stdout } = await sh('wg', ['--version']);
    state.version = stdout.replace(/^wireguard-tools\s*/i, '').trim() || stdout;
  } catch {
    state.version = null;
  }
  try {
    const { stdout } = await sh('sh', ['-c', 'lsmod 2>/dev/null | grep -c "^wireguard" || echo 0']);
    state.kernelModule = Number(stdout) > 0;
  } catch {
    state.kernelModule = false;
  }
  state.mode = 'real';
  state.reason = quickPresent ? '' : 'wg-quick missing — live interface bring-up may fail';
  return state;
}

function wgConfPath(iface) {
  return path.join(paths.WG_DIR, `${iface}.conf`);
}

function ensureSim(iface) {
  if (!state.sim.has(iface)) state.sim.set(iface, { peers: new Map() });
  return state.sim.get(iface);
}

function simTicker(peer) {
  // deterministic-ish pseudo traffic; realistic for a demo instance
  const seed = Buffer.from(peer.publicKey || peer.id).toString('hex').slice(0, 8);
  const base = Number.parseInt(seed, 16) % 1000;
  const t = Math.floor(Date.now() / 60000);
  const offline = (base + t) % 7 === 0;
  return { online: !offline, jitter: (base % 97) + (t % 13) };
}

/**
 * Write the interface config file and apply it to the running interface.
 */
async function syncServer(server, peers, settings) {
  const info = await detect();
  const conf = renderServerConf(server, peers, settings, { version: paths.version });

  if (info.mode === 'real') {
    const file = wgConfPath(server.iface);
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      fs.writeFileSync(file, conf, { mode: 0o600 });
    } catch (err) {
      return { ok: false, error: `cannot write ${file}: ${err.message}`, mode: info.mode };
    }
    const up = await ipLinkExists(server.iface);
    if (!up) {
      try {
        await sh('wg-quick', ['up', server.iface], { timeout: 30000 });
        return { ok: true, action: 'up', mode: info.mode };
      } catch (err) {
        return { ok: false, error: (err.stderr || err.message || '').trim(), mode: info.mode };
      }
    }
    // live re-sync: never drops established tunnels
    try {
      const stripped = await stripConf(server.iface, conf);
      const tmp = path.join(os.tmpdir(), `portal-${server.iface}-${process.pid}.conf`);
      fs.writeFileSync(tmp, stripped, { mode: 0o600 });
      await sh('wg', ['syncconf', server.iface, tmp], { timeout: 20000 });
      fs.unlinkSync(tmp);
      return { ok: true, action: 'syncconf', mode: info.mode };
    } catch (err) {
      return { ok: false, error: (err.stderr || err.message || '').trim(), mode: info.mode };
    }
  }

  // simulate
  const sim = ensureSim(server.iface);
  sim.listenPort = server.listenPort;
  sim.conf = conf;
  sim.addressV4 = server.addressV4;
  const live = new Set(peers.filter((p) => p.enabled && !p.suspended).map((p) => p.publicKey));
  for (const key of [...sim.peers.keys()]) if (!live.has(key)) sim.peers.delete(key);
  return { ok: true, action: 'simulated', mode: 'simulate' };
}

/** Strip wg-quick-only directives so wg(8) accepts the file. */
async function stripConf(iface, fallbackConf) {
  try {
    const { stdout } = await sh('sh', ['-c', `wg-quick strip ${iface}`], { timeout: 15000 });
    if (stdout) return `${stdout}\n`;
  } catch { /* fall through */ }
  const keep = [];
  for (const line of String(fallbackConf).split('\n')) {
    if (/^(Address|DNS|MTU|Table|PreUp|PostUp|PreDown|PostDown|SaveConfig)\s*=/.test(line)) continue;
    if (/^#/.test(line)) continue;
    keep.push(line);
  }
  return `${keep.join('\n')}\n`;
}

async function ipLinkExists(iface) {
  try {
    await sh('ip', ['link', 'show', iface]);
    return true;
  } catch {
    return false;
  }
}

async function downServer(server) {
  const info = await detect();
  if (info.mode === 'simulate') {
    state.sim.delete(server.iface);
    return { ok: true, mode: info.mode };
  }
  try {
    await sh('wg-quick', ['down', server.iface], { timeout: 30000 });
    return { ok: true, mode: info.mode };
  } catch (err) {
    return { ok: false, error: (err.stderr || err.message || '').trim(), mode: info.mode };
  }
}

/** Parse `wg show <iface> dump` into a peer map. */
async function dump(server) {
  const info = await detect();
  if (info.mode === 'simulate') {
    const sim = ensureSim(server.iface);
    const out = new Map();
    for (const peer of server._peers || []) {
      if (!(peer.enabled && !peer.suspended)) continue;
      const { online, jitter } = simTicker(peer);
      const prev = sim.peers.get(peer.publicKey) || { rx: rnd(peer) % 4_000_000, tx: rnd(peer) % 900_000, handshake: 0 };
      if (online) {
        prev.rx += 1200 + jitter * 37;
        prev.tx += 400 + jitter * 11;
        prev.handshake = Math.floor(Date.now() / 1000) - (jitter % 120);
      }
      sim.peers.set(peer.publicKey, prev);
      out.set(peer.publicKey, {
        endpoint: online ? `192.0.2.${1 + (jitter % 250)}:${40000 + (jitter % 20000)}` : '(none)',
        allowedIps: `${peer.ip}/32`,
        handshake: prev.handshake,
        rx: prev.rx,
        tx: prev.tx,
        keepalive: peer.keepalive || 'off',
      });
    }
    return out;
  }

  try {
    const { stdout } = await sh('wg', ['show', server.iface, 'dump'], { timeout: 10000 });
    const out = new Map();
    const lines = stdout.split('\n').filter(Boolean);
    // first line: private-key public-key listen-port fwmark
    for (const line of lines.slice(1)) {
      const [pub, psk, endpoint, allowedIps, handshake, rx, tx, keepalive] = line.split('\t');
      if (!pub) continue;
      out.set(pub, {
        psk: psk && psk !== '(none)' ? psk : '',
        endpoint: endpoint || '(none)',
        allowedIps: allowedIps || '',
        handshake: Number(handshake) || 0,
        rx: Number(rx) || 0,
        tx: Number(tx) || 0,
        keepalive: keepalive || 'off',
      });
    }
    return out;
  } catch {
    return new Map();
  }
}

function rnd(peer) {
  return Number.parseInt(Buffer.from(peer.publicKey || peer.id || 'x').toString('hex').slice(0, 6), 16) || 4242;
}

/** Interface level facts (listen port, link state). */
async function ifaceInfo(server) {
  const info = await detect();
  if (info.mode === 'simulate') {
    const sim = state.sim.get(server.iface);
    return {
      exists: Boolean(sim),
      up: Boolean(sim),
      listenPort: server.listenPort,
      mode: 'simulate',
    };
  }
  const exists = await ipLinkExists(server.iface);
  let up = false;
  if (exists) {
    try {
      const { stdout } = await sh('ip', ['-o', 'link', 'show', server.iface]);
      up = /,UP/.test(stdout) || /state UP/.test(stdout);
    } catch { /* ignore */ }
  }
  return { exists, up, listenPort: server.listenPort, mode: 'real' };
}

/** Restart/refresh the systemd unit backing an interface. */
async function restartInterface(server) {
  const info = await detect();
  if (info.mode === 'simulate') return { ok: true, mode: 'simulate' };
  try {
    await sh('systemctl', ['restart', `wg-quick@${server.iface}`], { timeout: 30000 });
    return { ok: true, mode: 'real' };
  } catch (err) {
    return { ok: false, error: (err.stderr || err.message || '').trim(), mode: 'real' };
  }
}

/** Render + validate a config without touching the running interface. */
async function dryRun(server, peers, settings) {
  const { renderServerConf } = require('./wgconf');
  const conf = renderServerConf(server, peers, settings, { version: paths.version });
  const problems = [];
  if (!server.listenPort || server.listenPort < 1 || server.listenPort > 65535) problems.push('listenPort out of range');
  if (!peers.length) problems.push('interface has no peers');
  const duplicateIps = new Set();
  const seen = new Set();
  for (const peer of peers) {
    if (!peer.publicKey || peer.publicKey.length !== 44) problems.push(`peer ${peer.name}: invalid public key`);
    if (seen.has(peer.ip)) duplicateIps.add(peer.ip);
    seen.add(peer.ip);
  }
  for (const ip of duplicateIps) problems.push(`duplicate address ${ip}`);
  if (conf.includes('Endpoint = ') && !conf.match(/Endpoint = [^\s:]+:\d+/)) problems.push('malformed peer endpoint');
  return { ok: problems.length === 0, problems, bytes: Buffer.byteLength(conf), peers: peers.length, mode: (await detect()).mode };
}

module.exports = {
  detect, syncServer, downServer, dump, ifaceInfo, restartInterface, dryRun,
  wgConfPath, state, sh, has,
};
