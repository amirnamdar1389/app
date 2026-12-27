'use strict';
const crypto = require('crypto');

const GB = 1024 ** 3;
const MB = 1024 ** 2;

function id(prefix = '') {
  const raw = crypto.randomBytes(12).toString('base64url');
  return prefix ? `${prefix}_${raw}` : raw;
}

function token(bytes = 24) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function toInt(value, fallback = 0) {
  const n = Number.parseInt(String(value ?? '').replace(/[^\d-]/g, ''), 10);
  return Number.isFinite(n) ? n : fallback;
}

function toBool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  return ['1', 'true', 'yes', 'on', 'enabled'].includes(String(value).toLowerCase());
}

function bytesHuman(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const v = n / 1024 ** i;
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(v >= 10 ? 1 : 2)} ${units[i]}`;
}

function pct(used, total) {
  if (!total || total <= 0) return 0;
  return clamp(Math.round((used / total) * 100), 0, 100);
}

function parseSize(input) {
  // "10" => GB (panel default), "500MB", "1.5TB", "0" => unlimited
  if (input === undefined || input === null || input === '') return 0;
  if (typeof input === 'number') return Math.max(0, Math.round(input * GB));
  const str = String(input).trim().toLowerCase().replace(/\s+/g, '');
  const m = str.match(/^([\d.]+)\s*(b|kb|kib|mb|mib|gb|gib|tb|tib)?$/);
  if (!m) return 0;
  const value = Number.parseFloat(m[1]);
  if (!Number.isFinite(value) || value <= 0) return 0;
  const unit = (m[2] || 'gb').toLowerCase();
  // VPN convention: 1 GB == 1 GiB (2^30 bytes)
  const mult = {
    b: 1, kb: 1024, kib: 1024,
    mb: MB, mib: MB,
    gb: GB, gib: GB,
    tb: 1024 ** 4, tib: 1024 ** 4,
  }[unit] || GB;
  return Math.round(value * mult);
}

function dateHuman(ts) {
  if (!ts) return '—';
  return new Date(ts * 1000).toISOString().replace('T', ' ').slice(0, 19) + 'Z';
}

function daysLeft(ts) {
  if (!ts) return null;
  return Math.ceil((ts - nowSec()) / 86400);
}

/* ------------------------------- IPv4/IPv6 -------------------------------- */
function ipToInt(ip) {
  const parts = String(ip).split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null;
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

function intToIp(int) {
  return [(int >>> 24) & 255, (int >>> 16) & 255, (int >>> 8) & 255, int & 255].join('.');
}

function parseCidr(cidr) {
  const [ip, bitsRaw] = String(cidr || '').split('/');
  const bits = Number(bitsRaw ?? 24);
  const value = ipToInt(ip);
  if (value === null || !Number.isFinite(bits)) return null;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return { ip, bits, value, mask, base: (value & mask) >>> 0 };
}

/** Allocate the lowest free host address of an IPv4 CIDR (skips .0/.1/.255). */
function nextIpV4(cidr, usedList) {
  const net = parseCidr(cidr);
  if (!net) return null;
  const size = 2 ** (32 - net.bits);
  if (size < 4) return null;
  const used = new Set(usedList.filter(Boolean).map((ip) => ipToInt(ip)).filter((v) => v !== null));
  for (let i = 2; i < size - 1; i += 1) {
    const candidate = (net.base + i) >>> 0;
    if (!used.has(candidate)) return intToIp(candidate);
  }
  return null;
}

function expandV6(ip) {
  const [head, tailRaw] = String(ip).split('::');
  const headParts = head ? head.split(':').filter(Boolean) : [];
  const tailParts = tailRaw !== undefined ? (tailRaw ? tailRaw.split(':').filter(Boolean) : []) : null;
  if (tailParts === null) {
    const parts = String(ip).split(':');
    return parts.length === 8 ? parts : null;
  }
  const missing = 8 - headParts.length - tailParts.length;
  if (missing < 0) return null;
  return [...headParts, ...Array(missing).fill('0'), ...tailParts];
}

function ipv6Compress(groups) {
  const parts = groups.map((g) => g.replace(/^0+(?=.)/, '') || '0');
  let bestStart = -1;
  let bestLen = 0;
  let start = -1;
  for (let i = 0; i <= parts.length; i += 1) {
    if (i < parts.length && parts[i] === '0') {
      if (start === -1) start = i;
    } else if (start !== -1) {
      const len = i - start;
      if (len > bestLen) { bestLen = len; bestStart = start; }
      start = -1;
    }
  }
  if (bestLen < 2) return parts.join(':');
  return `${parts.slice(0, bestStart).join(':')}::${parts.slice(bestStart + bestLen).join(':')}`;
}

/** 10.66.66.0/24 -> 10.66.66.1/24 */
function addressFromCidrV4(cidr, hostId = 1) {
  const net = parseCidr(cidr);
  if (!net) return cidr;
  return `${intToIp((net.base + hostId) >>> 0)}/${net.bits}`;
}

/** fd42:42:42::/64 -> fd42:42:42::1/64 */
function addressFromCidrV6(cidr, hostId = 1) {
  try {
    const [base, bitsRaw] = String(cidr).split('/');
    const bits = Number(bitsRaw || 64);
    const parts = expandV6(base);
    if (!parts) return cidr;
    const host = parts.slice(0);
    host[7] = (Number.parseInt(parts[7], 16) + hostId).toString(16);
    return `${ipv6Compress(host)}/${bits}`;
  } catch {
    return cidr;
  }
}

function nextIpV6(cidr, usedList) {
  try {
    const [base, bitsRaw] = String(cidr || '').split('/');
    const bits = Number(bitsRaw ?? 64);
    const parts = expandV6(base);
    if (!parts) return null;
    const used = new Set(usedList.filter(Boolean));
    for (let i = 2; i < 4096; i += 1) {
      const candidate = [...parts];
      candidate[7] = (Number.parseInt(parts[7], 16) + i).toString(16);
      if (Number.parseInt(candidate[7], 16) > 0xffff) break;
      const ip = ipv6Compress(candidate);
      if (!used.has(ip)) return ip;
    }
  } catch { /* ignore */ }
  return null;
}

/* ---------------------------- proxy / CDN awareness ------------------------- */

// Cloudflare's published edge ranges (https://www.cloudflare.com/ips/).
const CF_V4 = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22',
  '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20',
  '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
  '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
];
const CF_V6_HEADS = ['2400:cb00', '2606:4700', '2803:f800', '2405:b500', '2405:8100', '2a06:98c0', '2c0f:f248'];

function normaliseIp(ip) {
  const value = String(ip || '').trim();
  return value.startsWith('::ffff:') ? value.slice(7) : value;
}

function isCloudflareIp(ip) {
  const value = normaliseIp(ip);
  const asInt = ipToInt(value);
  if (asInt !== null) {
    return CF_V4.some((cidr) => {
      const parsed = parseCidr(cidr);
      if (!parsed) return false;
      const mask = parsed.bits === 0 ? 0 : (0xffffffff << (32 - parsed.bits)) >>> 0;
      return ((asInt & mask) >>> 0) === parsed.base;
    });
  }
  const lower = value.toLowerCase();
  if (!lower.includes(':')) return false;
  // every Cloudflare IPv6 block is /32 or narrower — its first two hextets identify it
  const head = lower.split(':').slice(0, 2).join(':');
  return CF_V6_HEADS.includes(head);
}

function isLoopbackIp(ip) {
  const value = normaliseIp(ip);
  return value === '::1' || value === '127.0.0.1' || value.startsWith('127.');
}

function isPrivateIp(ip) {
  const value = normaliseIp(ip);
  if (isLoopbackIp(value)) return true;
  const asInt = ipToInt(value);
  if (asInt !== null) {
    if (asInt === 0) return true;
    if ((asInt & 0xff000000) >>> 0 === 0x0a000000) return true;                      // 10/8
    if ((asInt & 0xfff00000) >>> 0 === 0xac100000) return true;                      // 172.16/12
    if ((asInt & 0xffff0000) >>> 0 === 0xc0a80000) return true;                      // 192.168/16
    if ((asInt & 0xffc00000) >>> 0 === 0x64400000) return true;                      // 100.64/10 (CGNAT)
    if ((asInt & 0xffff0000) >>> 0 === 0xa9fe0000) return true;                      // 169.254/16
    return false;
  }
  const lower = value.toLowerCase();
  if (lower === '::1') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true;                  // fc00::/7
  if (lower.startsWith('fe80:')) return true;                                         // link local
  return false;
}

module.exports = {
  GB, MB, id, token, nowSec, clamp, toInt, toBool,
  bytesHuman, pct, parseSize, dateHuman, daysLeft,
  ipToInt, intToIp, parseCidr, nextIpV4, nextIpV6, expandV6, ipv6Compress,
  addressFromCidrV4, addressFromCidrV6,
  normaliseIp, isCloudflareIp, isLoopbackIp, isPrivateIp,
};
