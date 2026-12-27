'use strict';
/**
 * Public, dependency-free pages:
 *
 *   /me/<subToken>   self-service page: usage, quota, expiry, download, QR
 *   /l/<linkToken>   expiring one-time config link (see lib/links.js)
 *
 * Both render a small standalone HTML document (RTL, dark, same palette as the
 * panel) and can also return JSON with ?format=json.
 */
const svc = require('./peers');
const links = require('./links');
const qr = require('./qr');
const { bytesHuman, nowSec, dateHuman, daysLeft, pct } = require('./util');

function escapeHtml(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const CSS = `
:root{--bg:#080b13;--card:#111726;--line:#1e2740;--text:#e6ecf7;--dim:#8a97b1;--accent:#4f8cff;--ok:#22c55e;--warn:#f59e0b;--bad:#ef4444}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(60% 50% at 50% 0%,#13203a 0%,var(--bg) 65%);color:var(--text);
font-family:Vazirmatn,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px}
.card{width:min(520px,100%);background:linear-gradient(180deg,#131a2b,#0e1421);border:1px solid var(--line);border-radius:20px;padding:26px;
box-shadow:0 30px 80px rgba(0,0,0,.5)}
.brand{display:flex;align-items:center;gap:12px;margin-bottom:18px}.brand img{width:40px;height:40px;border-radius:11px}
.brand .n{font-weight:700}.brand .t{font-size:11.5px;color:var(--dim)}
h1{font-size:19px;margin:0 0 4px}.sub{color:var(--dim);font-size:12.5px;margin:0 0 18px}
.row{display:flex;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px dashed var(--line);font-size:13px}
.row:last-child{border-bottom:0}.row .k{color:var(--dim)}.row .v{font-variant-numeric:tabular-nums}
.bar{height:9px;border-radius:6px;background:#1b2338;overflow:hidden;margin:14px 0 6px}
.bar>i{display:block;height:100%;background:linear-gradient(90deg,var(--accent),#7aa7ff)}
.pill{display:inline-block;padding:3px 10px;border-radius:999px;font-size:11.5px;border:1px solid var(--line)}
.pill.ok{color:var(--ok);border-color:rgba(34,197,94,.35);background:rgba(34,197,94,.1)}
.pill.warn{color:var(--warn);border-color:rgba(245,158,11,.35);background:rgba(245,158,11,.1)}
.pill.bad{color:var(--bad);border-color:rgba(239,68,68,.35);background:rgba(239,68,68,.1)}
.actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:20px}
a.btn,button.btn{flex:1;min-width:140px;text-align:center;text-decoration:none;padding:11px 14px;border-radius:12px;font-size:13px;font-weight:600;
border:1px solid var(--line);color:var(--text);background:#16203a;cursor:pointer}
a.btn.primary,button.btn.primary{background:linear-gradient(135deg,#3b74e8,#5b8dff);border-color:transparent}
pre{margin:16px 0 0;padding:14px;border-radius:14px;background:#0a1020;border:1px solid var(--line);font-size:11px;line-height:1.55;
max-height:230px;overflow:auto;direction:ltr;text-align:left;white-space:pre-wrap;word-break:break-all;color:#c9d6ee}
.qr{margin:18px auto 0;background:#fff;padding:10px;border-radius:14px;width:max-content}
.qr img{display:block;width:200px;height:200px}
.foot{margin-top:18px;text-align:center;color:var(--dim);font-size:11px}
@media(prefers-color-scheme:light){:root{--bg:#f4f6fb;--card:#fff;--line:#e3e8f2;--text:#111a2b;--dim:#65728c}body{background:var(--bg)}
.card{background:var(--card);box-shadow:0 20px 50px rgba(15,30,60,.08)}pre{background:#f7f9fd;color:#26324a}}
`;

function shell(title, brand, inner, lang = 'fa') {
  const dir = lang === 'fa' ? 'rtl' : 'ltr';
  return `<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${escapeHtml(title)}</title><style>${CSS}</style></head><body>
<div class="card"><div class="brand"><img src="/assets/img/logo-192.png" alt=""><div>
<div class="n">${escapeHtml(brand)}</div><div class="t">WireGuard</div></div></div>${inner}</div></body></html>`;
}

function statusPill(store, peer) {
  const t = {
    fa: { active: 'فعال', suspended: 'معلق', expired: 'منقضی', off: 'غیرفعال', online: 'آنلاین' },
    en: { active: 'Active', suspended: 'Suspended', expired: 'Expired', off: 'Disabled', online: 'Online' },
  };
  const dict = t[store.settings.language === 'en' ? 'en' : 'fa'];
  if (!peer.enabled) return `<span class="pill bad">${dict.off}</span>`;
  if (peer.suspended) return `<span class="pill warn">${dict.suspended}</span>`;
  if (peer.expiresAt && peer.expiresAt < nowSec()) return `<span class="pill bad">${dict.expired}</span>`;
  if (peer.lastHandshake && nowSec() - peer.lastHandshake < 180) return `<span class="pill ok">${dict.online}</span>`;
  return `<span class="pill ok">${dict.active}</span>`;
}

function peerPage(store, peer, options = {}) {
  const lang = options.lang === 'en' ? 'en' : (store.settings.language === 'en' ? 'en' : 'fa');
  const L = lang === 'en'
    ? { used: 'Used', quota: 'Quota', expires: 'Expires', left: 'Days left', ip: 'Address', cfg: 'Download .conf', sub: 'Subscription', qr: 'Scan in the WireGuard app', unlimited: 'Unlimited', never: 'Never', note: 'This page only shows your own profile.' }
    : { used: 'مصرف', quota: 'حجم کل', expires: 'انقضا', left: 'روز باقی‌مانده', ip: 'آدرس', cfg: 'دانلود فایل کانفیگ', sub: 'لینک اشتراک', qr: 'در اپ WireGuard اسکن کنید', unlimited: 'نامحدود', never: 'بدون انقضا', note: 'این صفحه فقط پروفایل خود شما را نشان می‌دهد.' };
  const usedPct = peer.quotaBytes ? Math.min(100, pct(peer.usedBytes, peer.quotaBytes)) : 0;
  const expires = peer.expiresAt ? `${dateHuman(peer.expiresAt)} · ${daysLeft(peer.expiresAt)} ${L.left}` : L.never;
  const config = svc.clientConfig(store, peer);
  const sub = svc.subscriptionUrl(store, peer);
  const qrData = qr.svg ? null : null; // PNG route is used below
  const inner = `
<h1>${escapeHtml(peer.name)}</h1>
<p class="sub">${statusPill(store, peer)} ${L.note}</p>
<div class="bar"><i style="width:${usedPct}%"></i></div>
<div class="row"><span class="k">${L.used}</span><span class="v">${bytesHuman(peer.usedBytes)}</span></div>
<div class="row"><span class="k">${L.quota}</span><span class="v">${peer.quotaBytes ? bytesHuman(peer.quotaBytes) : L.unlimited}</span></div>
<div class="row"><span class="k">${L.expires}</span><span class="v">${escapeHtml(expires)}</span></div>
<div class="row"><span class="k">${L.ip}</span><span class="v">${escapeHtml(peer.ip)}${peer.ip6 ? ` · ${escapeHtml(peer.ip6)}` : ''}</span></div>
<div class="actions">
  <a class="btn primary" href="/sub/${encodeURIComponent(peer.subToken)}?format=conf">${L.cfg}</a>
  <a class="btn" href="${escapeHtml(sub)}">${L.sub}</a>
</div>
<div class="qr"><img src="/sub/${encodeURIComponent(peer.subToken)}?format=qr" alt="QR" width="200" height="200"></div>
<p class="foot">${L.qr}</p>
<pre>${escapeHtml(config)}</pre>`;
  return shell(`${peer.name} · Portal`, store.settings.branding.panelName || 'Portal', inner, lang);
}

function handleMe(ctx, store, token) {
  const peer = store.doc.peers.find((item) => item.subToken === token);
  const wantsJson = (ctx.query.get('format') || '').toLowerCase() === 'json'
    || String(ctx.req.headers.accept || '').includes('application/json');
  if (!peer) {
    if (wantsJson) return ctx.json({ ok: false, error: 'not_found' }, 404);
    return ctx.html(shell('404', 'Portal', '<h1>404</h1><p class="sub">link not found</p>'), 404);
  }
  const pub = svc.publicPeer(store, peer);
  if (wantsJson) {
    return ctx.json({
      ok: true,
      peer: {
        name: pub.name, ip: pub.ip, ip6: pub.ip6, online: pub.online,
        enabled: pub.enabled, suspended: pub.suspended,
        used: pub.usedBytes, usedHuman: pub.usedHuman,
        quota: pub.quotaBytes, quotaHuman: pub.quotaHuman,
        expiresAt: peer.expiresAt,
        daysLeft: peer.expiresAt ? daysLeft(peer.expiresAt) : null,
        subscriptionUrl: svc.subscriptionUrl(store, peer),
      },
    });
  }
  const lang = ctx.query.get('lang') === 'en' ? 'en' : (ctx.query.get('lang') === 'fa' ? 'fa' : null);
  ctx.html(peerPage(store, peer, { lang: lang || undefined }));
  return true;
}

function handleLink(ctx, store, token) {
  const found = links.find(store, token);
  if (!found.link) {
    const message = found.reason === 'expired'
      ? 'این لینک منقضی شده است. از مدیر پنل لینک جدید بخواهید.'
      : found.reason === 'used'
        ? 'این لینک قبلاً استفاده شده است.'
        : 'لینک نامعتبر است.';
    return ctx.html(shell('Portal', 'Portal', `<h1>لینک غیرفعال</h1><p class="sub">${escapeHtml(message)}</p>`), found.reason === 'unknown' ? 404 : 410);
  }
  const peer = store.doc.peers.find((item) => item.id === found.link.peerId);
  if (!peer) {
    return ctx.html(shell('Portal', 'Portal', '<h1>پروفایل حذف شده است</h1>'), 410);
  }
  links.consume(store, found.link);
  return handleMe(ctx, store, peer.subToken);
}

module.exports = { handleMe, handleLink, peerPage, shell, escapeHtml };
