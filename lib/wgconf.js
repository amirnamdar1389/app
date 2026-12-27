'use strict';
/**
 * WireGuard configuration rendering (server side + client side).
 * Everything the panel writes is deterministic so `wg syncconf` only applies diffs.
 */
const { DNS_PRESETS } = require('./store');

function resolveDns(settings, peer) {
  if (peer && Array.isArray(peer.dns) && peer.dns.length) return peer.dns;
  const presetKey = (peer && peer.dnsPreset) || settings.wgDefaults.dnsPreset || 'cloudflare';
  const preset = DNS_PRESETS[presetKey] || DNS_PRESETS.cloudflare;
  const list = [...preset.v4];
  const wantV6 = settings.wgDefaults.ipv6 && (peer ? peer.ipv6 !== false : true);
  if (wantV6) list.push(...preset.v6);
  if (presetKey === 'custom') list.push(...(settings.wgDefaults.dnsCustom || []));
  return list.length ? list : ['1.1.1.1'];
}

function dnsString(list) {
  return list.join(', ');
}

function peerAllowedIpsOnServer(peer, settings) {
  const parts = [`${peer.ip}/32`];
  if (peer.ip6 && settings.wgDefaults.ipv6) parts.push(`${peer.ip6}/128`);
  return parts.join(', ');
}

function renderServerConf(server, peers, settings, opts = {}) {
  const version = opts.version || '0';
  const lines = [];
  const now = new Date().toISOString();
  const enabledPeers = peers.filter((p) => p.enabled && !p.suspended);

  lines.push(`# Portal WireGuard panel — interface ${server.iface}`);
  lines.push(`# generated ${now} (portal v${version}) — managed automatically, manual edits are overwritten`);
  lines.push('[Interface]');
  const addrs = [server.addressV4];
  if (settings.wgDefaults.ipv6 && server.addressV6) addrs.push(server.addressV6);
  lines.push(`Address = ${addrs.join(', ')}`);
  lines.push(`ListenPort = ${server.listenPort}`);
  lines.push(`PrivateKey = ${server.privateKey}`);
  const mtu = server.mtu || settings.wgDefaults.mtu || 1420;
  lines.push(`MTU = ${mtu}`);
  lines.push('SaveConfig = false');

  const out = server.outIface || 'eth0';
  const subnets = [server.subnetV4];
  if (settings.wgDefaults.ipv6 && server.subnetV6) subnets.push(server.subnetV6);

  lines.push(`PostUp = ip link set dev %i mtu ${mtu}`);
  lines.push(`PostUp = iptables -t raw -I PREROUTING -i %i -j NOTRACK || true`);
  lines.push(`PostUp = iptables -I INPUT -p udp --dport ${server.listenPort} -j ACCEPT || true`);
  for (const port of server.extraPorts || []) {
    lines.push(`PostUp = iptables -t nat -I PREROUTING -p udp --dport ${port} -j REDIRECT --to-ports ${server.listenPort} || true`);
  }
  lines.push(`PostUp = sysctl -w net.ipv4.conf.%i.forwarding=1 net.ipv4.conf.all.src_valid_mark=1 >/dev/null || true`);
  for (const subnet of subnets) {
    const fam = subnet.includes(':') ? 'ip6tables' : 'iptables';
    lines.push(`PostUp = ${fam} -I FORWARD -i %i -j ACCEPT || true`);
    lines.push(`PostUp = ${fam} -I FORWARD -o %i -j ACCEPT || true`);
    lines.push(`PostUp = ${fam} -t nat -A POSTROUTING -s ${subnet} -o ${out} -j MASQUERADE || true`);
  }
  lines.push('PostDown = iptables -t raw -D PREROUTING -i %i -j NOTRACK || true');
  lines.push(`PostDown = iptables -D INPUT -p udp --dport ${server.listenPort} -j ACCEPT || true`);
  for (const port of server.extraPorts || []) {
    lines.push(`PostDown = iptables -t nat -D PREROUTING -p udp --dport ${port} -j REDIRECT --to-ports ${server.listenPort} || true`);
  }
  for (const subnet of subnets) {
    const fam = subnet.includes(':') ? 'ip6tables' : 'iptables';
    lines.push(`PostDown = ${fam} -D FORWARD -i %i -j ACCEPT || true`);
    lines.push(`PostDown = ${fam} -D FORWARD -o %i -j ACCEPT || true`);
    lines.push(`PostDown = ${fam} -t nat -D POSTROUTING -s ${subnet} -o ${out} -j MASQUERADE || true`);
  }

  for (const peer of enabledPeers) {
    lines.push('');
    lines.push(`# portal-peer ${peer.id} | ${String(peer.name || '').replace(/[\r\n]/g, ' ')}`);
    lines.push('[Peer]');
    lines.push(`PublicKey = ${peer.publicKey}`);
    if (peer.presharedKey) lines.push(`PresharedKey = ${peer.presharedKey}`);
    lines.push(`AllowedIPs = ${peerAllowedIpsOnServer(peer, settings)}`);
  }
  lines.push('');
  return lines.join('\n');
}

function renderClientConf(peer, server, settings, opts = {}) {
  const endpointHost = opts.endpointHost
    || (settings.wgDefaults && settings.wgDefaults.endpointHost)
    || settings.publicHost
    || settings.domain
    || 'localhost';
  const dns = resolveDns(settings, peer);
  const mtu = peer.mtu || server.mtu || settings.wgDefaults.mtu || 1420;
  const allowed = peer.allowedIps || settings.wgDefaults.allowedIps || '0.0.0.0/0, ::/0';
  const keepalive = peer.keepalive ?? settings.wgDefaults.keepalive ?? 21;
  const addr = settings.wgDefaults.ipv6 && peer.ip6 ? `${peer.ip}/32, ${peer.ip6}/128` : `${peer.ip}/32`;

  const lines = [
    `# ${settings.branding.panelName} · ${peer.name}`,
    '# if this profile is disabled, the tunnel will not carry traffic',
    '[Interface]',
    `PrivateKey = ${peer.privateKey}`,
    `Address = ${addr}`,
    `DNS = ${dnsString(dns)}`,
    `MTU = ${mtu}`,
    '',
    '[Peer]',
    `PublicKey = ${server.publicKey}`,
  ];
  if (peer.presharedKey) lines.push(`PresharedKey = ${peer.presharedKey}`);
  lines.push(`AllowedIPs = ${allowed}`);
  lines.push(`Endpoint = ${endpointHost}:${server.listenPort}`);
  if (Number(keepalive) > 0) lines.push(`PersistentKeepalive = ${keepalive}`);
  lines.push('');
  return lines.join('\n');
}

/** AllowedIPs presets offered in the UI. */
const ALLOWED_IPS_PRESETS = {
  full: { label: 'Full tunnel (all traffic)', value: '0.0.0.0/0, ::/0' },
  ipv4: { label: 'Full tunnel · IPv4 only', value: '0.0.0.0/0' },
  lan: { label: 'Split · private ranges only', value: '10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16' },
  iran: { label: 'Split · domestic + private', value: '10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 2.144.0.0/12' },
};

module.exports = {
  renderServerConf, renderClientConf, resolveDns, dnsString,
  peerAllowedIpsOnServer, ALLOWED_IPS_PRESETS,
};
