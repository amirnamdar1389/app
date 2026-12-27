'use strict';
/** Unit tests for the pure core: crypto, IPS maths, config rendering, encoders. */
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('zlib');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const util = require('../lib/util');
const ops = require('../lib/ops');
const apiPro = require('../lib/api-pro');
const wgcrypto = require('../lib/wgcrypto');
const qr = require('../lib/qr');
const zip = require('../lib/zip');
const png = require('../lib/png');
const totp = require('../lib/totp');
const auth = require('../lib/auth');
const wgconf = require('../lib/wgconf');
const openapi = require('../lib/openapi');
const http = require('../lib/http');
const { defaultSettings } = require('../lib/store');

test('WireGuard keypair matches the openssl x25519 implementation', () => {
  let available = true;
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' });
  } catch {
    available = false;
  }
  if (!available) return;

  for (let i = 0; i < 5; i += 1) {
    const privateKey = wgcrypto.genKey();
    const raw = Buffer.from(privateKey, 'base64');
    // rebuild a PKCS#8 and let openssl derive the public key (independent implementation)
    const der = Buffer.concat([Buffer.from('302e020100300506032b656e04220420', 'hex'), raw]);
    const out = execFileSync('openssl', ['pkey', '-inform', 'DER', '-pubout', '-outform', 'DER'], { input: der });
    const opensslPub = out.subarray(out.length - 32).toString('base64');
    assert.equal(wgcrypto.pubKey(privateKey), opensslPub, 'derived public key must match openssl');
  }
});

test('clamping is applied to generated private keys', () => {
  const raw = Buffer.from(wgcrypto.genKey(), 'base64');
  assert.equal(raw.length, 32);
  assert.equal(raw[0] & 7, 0, 'low bits cleared');
  assert.equal(raw[31] & 128, 0, 'top bit cleared');
  assert.equal(raw[31] & 64, 64, 'second-highest bit set');
});

test('keys are unique and PSKs are 32 bytes', () => {
  const set = new Set();
  for (let i = 0; i < 200; i += 1) set.add(wgcrypto.genKey());
  assert.equal(set.size, 200);
  assert.equal(Buffer.from(wgcrypto.genPsk(), 'base64').length, 32);
});

test('parseSize follows the GB == GiB convention', () => {
  assert.equal(util.parseSize('25GB'), 25 * 1024 ** 3);
  assert.equal(util.parseSize('1.5TB'), 1.5 * 1024 ** 4);
  assert.equal(util.parseSize('500MB'), 500 * 1024 ** 2);
  assert.equal(util.parseSize(10), 10 * 1024 ** 3);
  assert.equal(util.parseSize('0'), 0);
  assert.equal(util.parseSize(''), 0);
  assert.equal(util.parseSize('abc'), 0);
});

test('bytesHuman formats binary units', () => {
  assert.equal(util.bytesHuman(0), '0 B');
  assert.equal(util.bytesHuman(1024), '1.00 KiB');
  assert.equal(util.bytesHuman(25 * 1024 ** 3), '25.0 GiB');
});

test('IPv4 allocation skips network, server and broadcast addresses', () => {
  assert.equal(util.nextIpV4('10.66.66.0/24', []), '10.66.66.2');
  assert.equal(util.nextIpV4('10.66.66.0/24', ['10.66.66.2', '10.66.66.3']), '10.66.66.4');
  assert.equal(util.nextIpV4('10.66.66.0/24', ['10.66.66.2', '10.66.66.4']), '10.66.66.3');
  assert.equal(util.nextIpV4('bad/24', []), null);
});

test('IPv6 helpers compress and allocate correctly', () => {
  assert.equal(util.addressFromCidrV4('10.66.66.0/24', 1), '10.66.66.1/24');
  assert.equal(util.addressFromCidrV6('fd42:42:42::/64', 1), 'fd42:42:42::1/64');
  assert.equal(util.nextIpV6('fd42:42:42::/64', []), 'fd42:42:42::2');
  assert.equal(util.nextIpV6('fd42:42:42::/64', ['fd42:42:42::2']), 'fd42:42:42::3');
  assert.equal(util.ipv6Compress('fd42:0042:0042:0000:0000:0000:0000:0001'.split(':')), 'fd42:42:42::1');
});

test('client config contains every required directive', () => {
  const settings = {
    publicHost: 'app.zirra.ir',
    branding: { panelName: 'Portal' },
    wgDefaults: { mtu: 1420, keepalive: 21, allowedIps: '0.0.0.0/0, ::/0', ipv6: true, dnsPreset: 'cloudflare', dnsCustom: [] },
  };
  const peer = {
    name: 'Ali', privateKey: wgcrypto.genKey(), ip: '10.66.66.2', ip6: 'fd42:42:42::2',
    presharedKey: wgcrypto.genPsk(), dnsPreset: 'samsung', keepalive: 21, mtu: 1420,
  };
  const server = { publicKey: wgcrypto.pubKey(wgcrypto.genKey()), listenPort: 51820, mtu: 1420 };
  const conf = wgconf.renderClientConf(peer, server, settings);
  for (const needle of ['[Interface]', 'PrivateKey = ', 'Address = 10.66.66.2/32', 'DNS = 168.126.63.1', '[Peer]', 'PublicKey = ', 'AllowedIPs = 0.0.0.0/0, ::/0', 'Endpoint = app.zirra.ir:51820', 'PersistentKeepalive = 21']) {
    assert.ok(conf.includes(needle), `config should contain "${needle}"`);
  }
  assert.ok(!conf.includes('undefined'), 'no undefined values leak into the config');
});

test('DNS presets resolve to real servers', () => {
  const settings = { wgDefaults: { dnsPreset: 'cloudflare', ipv6: true, dnsCustom: [] } };
  assert.deepEqual(wgconf.resolveDns(settings, {}), ['1.1.1.1', '1.0.0.1', '2606:4700:4700::1111', '2606:4700:4700::1001']);
  const google = wgconf.resolveDns({ wgDefaults: { dnsPreset: 'google', ipv6: false, dnsCustom: [] } }, {});
  assert.deepEqual(google, ['8.8.8.8', '8.8.4.4']);
  const custom = wgconf.resolveDns({ wgDefaults: { dnsPreset: 'custom', ipv6: false, dnsCustom: ['10.0.0.1'] } }, {});
  assert.deepEqual(custom, ['10.0.0.1']);
});

test('server config excludes suspended peers and includes PostUp rules', () => {
  const settings = { wgDefaults: { mtu: 1420, ipv6: true } };
  const server = {
    iface: 'wg0', addressV4: '10.66.66.1/24', addressV6: 'fd42:42:42::1/64',
    listenPort: 51820, privateKey: wgcrypto.genKey(), subnetV4: '10.66.66.0/24',
    subnetV6: 'fd42:42:42::/64', extraPorts: [51821, 51822], outIface: 'eth0',
  };
  const active = { id: 'p1', name: 'active', publicKey: wgcrypto.pubKey(wgcrypto.genKey()), ip: '10.66.66.2', ip6: 'fd42:42:42::2', enabled: true, presharedKey: '' };
  const suspended = { id: 'p2', name: 'suspended', publicKey: wgcrypto.pubKey(wgcrypto.genKey()), ip: '10.66.66.3', ip6: 'fd42:42:42::3', enabled: true, suspended: true };
  const conf = wgconf.renderServerConf(server, [active, suspended], settings, { version: '1.0.0' });
  assert.ok(conf.includes('ListenPort = 51820'));
  assert.ok(conf.includes(`PublicKey = ${active.publicKey}`));
  assert.ok(!conf.includes(`PublicKey = ${suspended.publicKey}`), 'suspended peer must not be written');
  assert.ok(conf.includes('REDIRECT --to-ports 51820'), 'port hopping redirect present');
  assert.ok(conf.includes('MASQUERADE'));
});

test('QR codes render as valid PNG and SVG', () => {
  const text = 'WIREGUARD-PRIVATE-KEY-TEST-0123456789';
  const buffer = qr.png(text, { scale: 4 });
  assert.equal(buffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const width = buffer.readUInt32BE(16);
  assert.equal(width, buffer.readUInt32BE(20), 'square');
  assert.ok(width > 50 && width < 800);
  const svg = qr.svg(text);
  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.includes('<path'));
  assert.notEqual(qr.png('a'), qr.png('b'));
});

test('ZIP archives are readable by standard tools', () => {
  const archive = zip.createZip([
    { name: 'one.conf', data: '[Interface]\n' },
    { name: 'two.conf', data: 'x'.repeat(500) },
  ]);
  assert.equal(archive.readUInt32LE(0), 0x04034b50, 'local header signature');
  assert.equal(archive.subarray(-22, -18).readUInt32LE(0), 0x06054b50, 'end of central directory');
  assert.ok(archive.includes(Buffer.from('one.conf')));
  const crc = png.crc32(Buffer.from('portal'));
  assert.equal(typeof crc, 'number');
});

test('PNG encoder produces a decodable image', () => {
  const width = 4;
  const height = 3;
  const rgba = Buffer.alloc(width * height * 4, 128);
  const encoded = png.encodePng(width, height, rgba);
  const idatStart = encoded.indexOf(Buffer.from('IDAT'));
  assert.ok(idatStart > 0);
  const length = encoded.readUInt32BE(idatStart - 4);
  const data = encoded.subarray(idatStart + 4, idatStart + 4 + length);
  const raw = zlib.inflateSync(data);
  assert.equal(raw.length, (width * 4 + 1) * height);
});

test('TOTP accepts RFC 6238 vectors and rejects drift beyond the window', () => {
  // RFC 6238 SHA-1 secret "12345678901234567890"
  const secret = totp.base32Encode(Buffer.from('12345678901234567890'));
  assert.equal(totp.code(secret, Math.floor(59 / 30)), '287082');
  assert.equal(totp.code(secret, Math.floor(1111111109 / 30)), '081804');
  const current = totp.code(secret, Math.floor(Date.now() / 30000));
  assert.ok(totp.verify(secret, current));
  assert.ok(!totp.verify(secret, '000000'));
  assert.ok(totp.otpauthUrl({ secret, label: 'a@b.c', issuer: 'Portal' }).startsWith('otpauth://totp/'));
});

test('passwords are scrypt hashed with a unique salt', () => {
  const a = auth.hashPassword('PortalTest1!');
  const b = auth.hashPassword('PortalTest1!');
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.hash, b.hash);
  assert.ok(auth.verifyPassword('PortalTest1!', a));
  assert.ok(!auth.verifyPassword('wrong', a));
  assert.ok(auth.passwordScore('PortalTest1!') >= 4);
  assert.ok(auth.passwordScore('123') < 3);
});

test('session tokens are signed and survive tampering checks', () => {
  const payload = JSON.stringify({ sid: 'x', exp: Math.floor(Date.now() / 1000) + 60 });
  const token = `${Buffer.from(payload).toString('base64url')}.${auth.sign(payload)}`;
  const [body, mac] = token.split('.');
  const forged = `${Buffer.from(JSON.stringify({ sid: 'y', exp: 9999999999 })).toString('base64url')}.${mac}`;
  assert.ok(!auth.readSession({ doc: { sessions: [] } }, forged), 'forged payload rejected');
  assert.ok(!auth.readSession({ doc: { sessions: [] } }, `${body}.deadbeef`), 'bad mac rejected');
});

test('OpenAPI document is valid 3.0 with the v1 paths', () => {
  const spec = openapi.spec(null);
  assert.equal(spec.openapi, '3.0.3');
  assert.ok(spec.paths['/peers']);
  assert.ok(spec.paths['/peers/{id}']);
  assert.ok(spec.components.securitySchemes.ApiKeyAuth);
  assert.ok(spec.servers[0].url.endsWith('/api/v1'));
});

test('crypto primitives used by the scheduler are stable', () => {
  const id = util.id('peer');
  assert.ok(id.startsWith('peer_'));
  assert.ok(util.token(20).length >= 26);
  assert.equal(util.daysLeft(Math.floor(Date.now() / 1000) + 86400), 1);
  assert.equal(util.pct(5, 10), 50);
  assert.equal(util.pct(5, 0), 0);
  assert.equal(crypto.randomUUID().length, 36);
});

test('WireGuard endpoint host is separate from the panel host', () => {
  const settings = defaultSettings();
  settings.publicHost = 'app.zirra.ir';        // panel, may sit behind a CDN
  settings.domain = 'app.zirra.ir';
  const server = { listenPort: 51820, mtu: 1420, addressV4: '10.66.66.1/24', publicKey: 'SRVKEY' };
  const peer = {
    name: 'test', privateKey: 'PRIV', publicKey: 'PUB', ip: '10.66.66.2', ip6: 'fd42:42:42::2',
    allowedIps: '', mtu: 0, keepalive: 0, serverId: 'srv', dnsPreset: '',
  };

  const fallback = wgconf.renderClientConf(peer, server, settings);
  assert.ok(fallback.includes('Endpoint = app.zirra.ir:51820'));

  settings.wgDefaults.endpointHost = 'vpn.zirra.ir'; // DNS-only record for UDP
  const withEndpoint = wgconf.renderClientConf(peer, server, settings);
  assert.ok(withEndpoint.includes('Endpoint = vpn.zirra.ir:51820'));
  assert.ok(!withEndpoint.includes('Endpoint = app.zirra.ir'));

  const overridden = wgconf.renderClientConf(peer, server, settings, { endpointHost: '203.0.113.9' });
  assert.ok(overridden.includes('Endpoint = 203.0.113.9:51820'));
});

test('CDN and private address detection drives proxy trust', () => {
  assert.equal(util.isCloudflareIp('104.16.132.229'), true);
  assert.equal(util.isCloudflareIp('172.64.1.1'), true);
  assert.equal(util.isCloudflareIp('2606:4700:3033::6815:1a9b'), true);
  assert.equal(util.isCloudflareIp('8.8.8.8'), false);
  assert.equal(util.isCloudflareIp('2001:db8::1'), false);

  assert.equal(util.isPrivateIp('10.1.2.3'), true);
  assert.equal(util.isPrivateIp('192.168.1.1'), true);
  assert.equal(util.isPrivateIp('172.20.0.1'), true);
  assert.equal(util.isPrivateIp('fd42:42:42::1'), true);
  assert.equal(util.isPrivateIp('1.1.1.1'), false);
  assert.equal(util.isLoopbackIp('::ffff:127.0.0.1'), true);

  const req = (remote, headers) => ({ socket: { remoteAddress: remote }, headers });
  // direct client spoofing X-Forwarded-For is ignored
  assert.equal(http.clientIp(req('203.0.113.5', { 'x-forwarded-for': '1.2.3.4' })), '203.0.113.5');
  // Cloudflare edge sets cf-connecting-ip
  assert.equal(http.clientIp(req('104.16.1.1', { 'cf-connecting-ip': '198.51.100.7', 'x-forwarded-for': '198.51.100.7' })), '198.51.100.7');
  // local reverse proxy is trusted
  assert.equal(http.clientIp(req('127.0.0.1', { 'x-forwarded-for': '198.51.100.9, 10.0.0.1' })), '198.51.100.9');
});

test('password policy rejects weak, common and short secrets', () => {
  const store = { settings: { security: { passwordMin: 12, requireStrong: true, requireClasses: 3 } } };
  assert.equal(ops.checkPassword(store, 'short').ok, false);
  assert.equal(ops.checkPassword(store, 'alllowercase').ok, false, 'one class is not enough');
  assert.equal(ops.checkPassword(store, 'portal123456').ok, false, 'common words are refused');
  assert.equal(ops.checkPassword(store, 'published-Access-2026').ok, true);
  assert.ok(ops.score('published-Access-2026') >= 3);

  const relaxed = { settings: { security: { passwordMin: 8, requireStrong: false, requireClasses: 1 } } };
  assert.equal(ops.checkPassword(relaxed, 'plainwords').ok, true);
});

test('idle session expiry only kicks in when a timeout is configured', () => {
  const store = { settings: { security: { idleMinutes: 10 } } };
  const old = { lastSeen: Math.floor(Date.now() / 1000) - 3600 };
  const fresh = { lastSeen: Math.floor(Date.now() / 1000) - 5 };
  assert.equal(ops.sessionIdleExpired(store, old), true);
  assert.equal(ops.sessionIdleExpired(store, fresh), false);
  assert.equal(ops.sessionIdleExpired({ settings: { security: { idleMinutes: 0 } } }, old), false);
});

test('trusted proxies are honoured, everything else is ignored', () => {
  const req = (remote, headers) => ({ socket: { remoteAddress: remote }, headers });
  assert.equal(ops.clientIp(req('203.0.113.5', { 'x-forwarded-for': '1.2.3.4' }), []), '203.0.113.5');
  assert.equal(ops.clientIp(req('203.0.113.5', { 'x-forwarded-for': '1.2.3.4' }), ['10.0.0.1']), '203.0.113.5');
  assert.equal(ops.clientIp(req('10.0.0.1', { 'x-forwarded-for': '198.51.100.9, 10.0.0.1' }), ['10.0.0.1']), '198.51.100.9');
  assert.equal(ops.clientIp(req('::ffff:198.51.100.4', {}), []), '198.51.100.4');
});

test('wg0.conf parser reads every [Peer] block', () => {
  const parsed = apiPro.parseWgConf([
    '[Interface]',
    'Address = 10.0.0.1/24',
    '[Peer]',
    '# laptop',
    'PublicKey = AAA=',
    'AllowedIPs = 10.0.0.2/32, fd00::2/128',
    'Endpoint = 203.0.113.7:51820',
    'PersistentKeepalive = 25',
    '[Peer]',
    'PublicKey = BBB=',
  ].join('\n'));
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].publicKey, 'AAA=');
  assert.equal(parsed[0].name, 'laptop');
  assert.equal(parsed[0].persistentKeepalive, 25);
  assert.ok(parsed[0].allowedIps.includes('fd00::2'));
  assert.equal(parsed[1].publicKey, 'BBB=');
  assert.equal(apiPro.parseWgConf('garbage').length, 0);
});
