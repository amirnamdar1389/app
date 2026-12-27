'use strict';
/**
 * Portal — persistent store.
 * Single JSON document, atomic writes (tmp + rename), debounced flush.
 * No native modules: works on any server, any Node >= 20.
 */
const fs = require('fs');
const path = require('path');
const paths = require('./paths');
const { nowSec } = require('./util');

const SCHEMA_VERSION = 5;

/** Public DNS presets shipped with the panel. */
const DNS_PRESETS = {
  cloudflare: {
    label: 'Cloudflare',
    v4: ['1.1.1.1', '1.0.0.1'],
    v6: ['2606:4700:4700::1111', '2606:4700:4700::1001'],
    note: 'Fast, privacy-first resolver (1.1.1.1).',
  },
  google: {
    label: 'Google',
    v4: ['8.8.8.8', '8.8.4.4'],
    v6: ['2001:4860:4860::8888', '2001:4860:4860::8844'],
    note: 'Google Public DNS.',
  },
  samsung: {
    label: 'Samsung (KR)',
    v4: ['168.126.63.1', '168.126.63.2'],
    v6: [],
    note: 'Korean resolver pair bundled by Samsung devices / KT (kns.kornet.net).',
  },
  amazon: {
    label: 'Amazon (Route 53)',
    v4: ['205.251.192.53', '205.251.194.53'],
    v6: ['2620:119:35::53', '2620:119:53::53'],
    note: 'Amazon-owned resolver range (205.251.192.0/19).',
  },
  quad9: {
    label: 'Quad9',
    v4: ['9.9.9.9', '149.112.112.112'],
    v6: ['2620:fe::fe', '2620:fe::9'],
    note: 'Malware blocking resolver.',
  },
  adguard: {
    label: 'AdGuard',
    v4: ['94.140.14.14', '94.140.15.15'],
    v6: ['2a10:50c0::ad1:ff', '2a10:50c0::ad2:ff'],
    note: 'Ads & trackers filtered.',
  },
  opendns: {
    label: 'OpenDNS',
    v4: ['208.67.222.222', '208.67.220.220'],
    v6: ['2620:119:35::35', '2620:119:53::53'],
    note: 'Cisco OpenDNS.',
  },
  custom: {
    label: 'Custom',
    v4: [],
    v6: [],
    note: 'Set your own DNS servers.',
  },
};

function defaultSettings() {
  return {
    domain: 'app.zirra.ir',
    publicHost: 'app.zirra.ir',
    panelPort: 443,
    panelTls: true,
    language: 'fa',
    theme: 'dark',
    wgDefaults: {
      listenPort: 51820,
      // host written into `Endpoint = <host>:<port>`; empty = use publicHost.
      // Keep this DNS-only (no Cloudflare proxy): WireGuard is UDP and cannot be proxied.
      endpointHost: '',
      mtu: 1420,
      keepalive: 21,
      dnsPreset: 'cloudflare',
      dnsCustom: [],
      customPresets: {},        // operator-defined DNS presets { key: { label, v4, v6, note } }
      allowedIps: '0.0.0.0/0, ::/0',
      ipv6: true,
      extraPorts: [],
    },
    subscription: { enabled: true, path: 'sub', title: 'Portal', baseUrl: '' },
    api: { enabled: true },
    notifications: {
      webhookUrl: '',
      telegramToken: '',
      telegramChatId: '',
      events: { peerCreated: false, peerDisabled: true, quotaExceeded: true, expiringSoon: true },
    },
    security: {
      sessionHours: 12, maxFailed: 8, lockMinutes: 15, twoFactor: false,
      allowedCidrs: [],         // panel IP allowlist (empty = everyone)
      notifications: true,      // e-mail/webhook on new login
      // v3.7 hardening
      passwordMin: 10,          // minimum password length
      requireStrong: true,      // require mixed character classes
      requireClasses: 2,        // how many of lower/upper/digit/symbol
      idleMinutes: 0,           // 0 = no idle timeout
      totpRequired: false,      // force TOTP before handing out a session
      trustedProxies: [],       // addresses allowed to set X-Forwarded-For
      csp: true,                // send a Content-Security-Policy header
      hsts: true,               // send Strict-Transport-Security on HTTPS
    },
    alerts: { quotaPct: 90, diskPct: 90, offlineMinutes: 0, enabled: true },
    updates: { channel: 'stable', auto: false },
    maintenance: {
      autoBackup: true, backupKeep: 7, sampleSeconds: 60, enforceSeconds: 60,
      monthlyReset: false,      // reset every peer's counter on the 1st
      windowStart: '',          // "02:00"
      windowEnd: '',            // "04:00"
      mode: false,              // maintenance mode: panel read-only for everyone but owner
      notice: '',
    },
    branding: { panelName: 'Portal', tagline: 'WireGuard Control Plane', logo: '/assets/img/logo.png' },
  };
}

function defaultDoc() {
  const t = nowSec();
  return {
    schema: SCHEMA_VERSION,
    meta: {
      installId: null,
      createdAt: t,
      installedVersion: paths.version,
      setupDone: false,
      setupAt: null,
      lastUpdateCheck: null,
      latestVersion: null,
    },
    owner: null,
    settings: defaultSettings(),
    servers: [],
    peers: [],
    apiKeys: [],
    plans: [],
    orders: [],
    customers: [],
    coupons: [],
    sessions: [],
    audit: [],
    events: [],
    traffic: {},
    links: [],                  // expiring one-time config links
    configHistory: {},          // peerId -> last N rendered configs
    templates: [],              // reusable peer presets (v3.7)
    reservations: [],           // IPs kept out of the allocator (v3.7)
    notifyChannels: [],         // webhook/telegram/discord/slack (v3.7)
    savedViews: [],             // saved peer filters (v3.7)
    security: { locks: [] },    // persistent brute-force registry (v3.7)
    counters: { peerSeq: 0 },
  };
}

/** Deep-merge persisted doc into defaults so upgrades never crash on new fields. */
function withDefaults(doc) {
  const base = defaultDoc();
  const out = { ...base, ...doc };
  out.meta = { ...base.meta, ...(doc.meta || {}) };
  out.settings = deepMerge(base.settings, doc.settings || {});
  out.counters = { ...base.counters, ...(doc.counters || {}) };
  for (const key of ['servers', 'peers', 'apiKeys', 'sessions', 'audit', 'events', 'links',
    'templates', 'reservations', 'notifyChannels', 'savedViews']) {
    if (!Array.isArray(out[key])) out[key] = [];
  }
  if (!out.security || typeof out.security !== 'object') out.security = { locks: [] };
  if (!Array.isArray(out.security.locks)) out.security.locks = [];
  if (typeof out.traffic !== 'object' || !out.traffic) out.traffic = {};
  if (typeof out.configHistory !== 'object' || !out.configHistory) out.configHistory = {};
  return out;
}

function deepMerge(base, override) {
  if (Array.isArray(base)) return Array.isArray(override) ? override : base;
  if (base && typeof base === 'object') {
    const out = { ...base };
    for (const [key, value] of Object.entries(override || {})) {
      out[key] = key in base ? deepMerge(base[key], value) : value;
    }
    return out;
  }
  return override === undefined ? base : override;
}

class Store {
  constructor(file = paths.DB_FILE) {
    this.file = file;
    this.timer = null;
    this.load();
  }

  load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      this.doc = withDefaults(JSON.parse(raw));
    } catch {
      this.doc = defaultDoc();
      this.save(true);
    }
    this.migrate();
    return this.doc;
  }

  migrate() {
    const doc = this.doc;
    if (!doc.meta.installId) {
      doc.meta.installId = require('crypto').randomBytes(8).toString('hex');
    }
    // v5 (Portal 4.0): sales storefront, serviceable certificate settings
    for (const key of ['plans', 'orders', 'customers', 'coupons']) {
      if (!Array.isArray(doc[key])) doc[key] = [];
    }
    if (!doc.salesSettings || typeof doc.salesSettings !== 'object') doc.salesSettings = {};
    if (!doc.settings.certbot || typeof doc.settings.certbot !== 'object') doc.settings.certbot = {};
    if ((doc.schema || 0) < SCHEMA_VERSION) doc.schema = SCHEMA_VERSION;
    // ensure every server has a private key
    for (const server of doc.servers) {
      if (!server.privateKey) {
        try {
          const { genKey, pubKey } = require('./wgcrypto');
          server.privateKey = genKey();
          server.publicKey = pubKey(server.privateKey);
        } catch { /* ignore */ }
      }
    }
  }

  save(immediate = false) {
    const flush = () => {
      this.timer = null;
      const tmp = `${this.file}.${process.pid}.tmp`;
      const payload = JSON.stringify(this.doc, null, 2);
      try {
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        fs.writeFileSync(tmp, payload, { mode: 0o600 });
        fs.renameSync(tmp, this.file);
      } catch (err) {
        // last-resort: keep the panel alive, log loudly
        console.error('[portal] store write failed:', err.message);
      }
    };
    if (immediate) {
      if (this.timer) clearTimeout(this.timer);
      flush();
      return;
    }
    if (this.timer) return;
    this.timer = setTimeout(flush, 250);
    if (this.timer.unref) this.timer.unref();
  }

  /* --------------------------- convenience accessors --------------------------- */
  get data() { return this.doc; }
  get settings() { return this.doc.settings; }
  get owner() { return this.doc.owner; }

  server(id) {
    return this.doc.servers.find((s) => s.id === id || s.iface === id) || null;
  }

  peer(id) {
    return this.doc.peers.find((p) => p.id === id || p.publicKey === id) || null;
  }

  peersOf(serverId) {
    return this.doc.peers.filter((p) => p.serverId === serverId);
  }

  audit(entry) {
    const { nowSec: now } = require('./util');
    this.doc.audit.unshift({ ts: now(), ...entry });
    if (this.doc.audit.length > 500) this.doc.audit.length = 500;
    this.save();
  }

  event(entry) {
    this.doc.events.unshift({ ts: nowSec(), ...entry });
    if (this.doc.events.length > 300) this.doc.events.length = 300;
    this.save();
  }

  nextPeerSeq() {
    this.doc.counters.peerSeq = (this.doc.counters.peerSeq || 0) + 1;
    return this.doc.counters.peerSeq;
  }
}

let instance = null;
function store() {
  if (!instance) instance = new Store();
  return instance;
}

module.exports = { store, Store, DNS_PRESETS, defaultSettings, SCHEMA_VERSION, deepMerge };
