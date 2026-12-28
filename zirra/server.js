'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  PERSIAN_FONTS,
  PAYMENT_GATEWAYS,
  SITE_TEMPLATES,
  FEATURE_CATEGORIES,
  DEFAULT_NAMESERVERS,
  FEATURE_MODULES,
  ALL_FEATURES
} = require('./data/catalog');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const BASE_DOMAIN = (process.env.BASE_DOMAIN || 'zirra.ir').toLowerCase();
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

// ---------------- Security helpers ----------------
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function genId(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function sanitizeSlug(raw) {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ---------------- Persistence ----------------
function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    const adminUser = process.env.ADMIN_USER || 'Amir';
    const adminPass = process.env.ADMIN_PASS || '@Amir1389';
    const initial = {
      settings: {
        brandName: 'زیرا',
        domain: BASE_DOMAIN,
        cloudflareSsl: true,
        serverIp: process.env.SERVER_IP || 'YOUR_VPS_IP',
        nameservers: DEFAULT_NAMESERVERS,
        allowRegistration: true
      },
      plans: [
        {
          id: 'plan_free',
          name: 'شروع رایگان',
          price: 0,
          period: 'ماهانه',
          maxSites: 2,
          customDomain: false,
          shaparak: false,
          installment: false,
          features: ['ساب‌دامنه رایگان zirra.ir', 'دسترسی به ۱۰۰ فونت ایرانی', '۴ قالب پایه سایت‌ساز']
        },
        {
          id: 'plan_pro',
          name: 'حرفه‌ای',
          price: 290000,
          period: 'ماهانه',
          maxSites: 10,
          customDomain: true,
          shaparak: true,
          installment: false,
          features: ['اتصال دامنه اختصاصی', '۴ NS اختصاصی زیرا', 'درگاه‌های شاپرک مستقیم', 'سئو پیشرفته']
        },
        {
          id: 'plan_enterprise',
          name: 'فروشگاهی و سازمانی',
          price: 690000,
          period: 'ماهانه',
          maxSites: 50,
          customDomain: true,
          shaparak: true,
          installment: true,
          features: ['تمام درگاه‌های شاپرک و اقساطی', '۵۰ سایت و ساب‌دامنه', 'پشتیبانی VIP ۲۴ ساعته', 'API اختصاصی']
        }
      ],
      users: [
        {
          id: 'usr_admin',
          username: adminUser,
          email: 'admin@zirra.ir',
          fullName: 'مدیریت زیرا',
          role: 'admin',
          planId: 'plan_enterprise',
          status: 'active',
          passwordHash: hashPassword(adminPass),
          createdAt: new Date().toISOString()
        }
      ],
      sessions: [],
      sites: [
        {
          id: 'site_demo',
          ownerId: 'usr_admin',
          name: 'فروشگاه نمونه زیرا',
          slug: 'demo',
          customDomain: '',
          templateId: 'store',
          status: 'published',
          theme: {
            primary: '#8B5CF6',
            secondary: '#3B82F6',
            accent: '#10B981',
            background: '#FFFFFF',
            fontId: 'vazirmatn'
          },
          seo: {
            title: 'فروشگاه نمونه زیرا | ساخته شده با سایت‌ساز زیرا',
            description: 'نمونه فروشگاه اینترنتی با پرداخت شاپرک و اقساطی'
          },
          sections: JSON.parse(JSON.stringify(SITE_TEMPLATES[0].defaultSections)),
          gateways: {
            zarinpal: { enabled: true, merchantId: '' },
            snapppay: { enabled: true, clientId: '' }
          },
          dns: {
            nameservers: [...DEFAULT_NAMESERVERS],
            records: [
              { id: 'rec_1', type: 'A', name: '@', value: process.env.SERVER_IP || '185.0.0.1', ttl: 3600 },
              { id: 'rec_2', type: 'CNAME', name: 'www', value: 'demo.zirra.ir', ttl: 3600 },
              { id: 'rec_3', type: 'TXT', name: '@', value: 'v=spf1 ~all', ttl: 3600 }
            ]
          },
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }
      ]
    };
    saveDb(initial);
  }
}

let dbCache = null;
function loadDb() {
  if (dbCache) return dbCache;
  ensureDb();
  dbCache = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  return dbCache;
}

function saveDb(data) {
  dbCache = data;
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
}

// ---------------- HTTP helpers ----------------
function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie || '';
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  });
  return out;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        reject(new Error('حجم درخواست بیش از حد مجاز است'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('فرمت JSON نامعتبر است'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function getSessionUser(req) {
  const db = loadDb();
  const cookies = parseCookies(req);
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : cookies.zirra_session;
  if (!token) return null;
  const session = db.sessions.find((s) => s.token === token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) return null;
  const user = db.users.find((u) => u.id === session.userId);
  return user || null;
}

function safeUser(u) {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    fullName: u.fullName,
    role: u.role,
    planId: u.planId,
    status: u.status,
    createdAt: u.createdAt
  };
}

// ---------------- Live Site Renderer ----------------
function renderPublishedSite(site) {
  const font = PERSIAN_FONTS.find((f) => f.id === (site.theme && site.theme.fontId)) || PERSIAN_FONTS[0];
  const primary = (site.theme && site.theme.primary) || '#8B5CF6';
  const secondary = (site.theme && site.theme.secondary) || '#3B82F6';
  const accent = (site.theme && site.theme.accent) || '#10B981';
  const bg = (site.theme && site.theme.background) || '#FFFFFF';

  const enabledGateways = PAYMENT_GATEWAYS.filter(
    (g) => site.gateways && site.gateways[g.id] && site.gateways[g.id].enabled
  );

  const sectionsHtml = (site.sections || [])
    .map((sec) => {
      if (sec.type === 'hero') {
        return `
        <section class="hero">
          <div class="container">
            <span class="badge">${escapeHtml(site.name)} • ${escapeHtml(site.slug)}.${BASE_DOMAIN}</span>
            <h1>${escapeHtml(sec.title || site.name)}</h1>
            <p>${escapeHtml(sec.subtitle || '')}</p>
            ${sec.cta ? `<a href="#content" class="btn-primary">${escapeHtml(sec.cta)}</a>` : ''}
          </div>
        </section>`;
      }
      if (sec.type === 'features') {
        const items = (sec.items || [])
          .map((item) => `<div class="card"><h3>✓ ${escapeHtml(item)}</h3></div>`)
          .join('');
        return `
        <section id="content" class="section">
          <div class="container">
            <h2 class="section-title">${escapeHtml(sec.title || 'ویژگی‌ها')}</h2>
            <div class="grid">${items}</div>
          </div>
        </section>`;
      }
      if (sec.type === 'products' || sec.type === 'pricing') {
        const items = (sec.items || [])
          .map(
            (p) => `
          <div class="card product-card">
            <h3>${escapeHtml(p.name || p.title || 'مورد')}</h3>
            <div class="price">${escapeHtml(p.price || '')}</div>
            <p>${escapeHtml(p.desc || '')}</p>
            <button class="btn-accent" onclick="alert('درگاه پرداخت شاپرک / اقساطی برای این آیتم فعال است.')">خرید / سفارش</button>
          </div>`
          )
          .join('');
        return `
        <section class="section alt">
          <div class="container">
            <h2 class="section-title">${escapeHtml(sec.title || 'محصولات')}</h2>
            <div class="grid">${items}</div>
          </div>
        </section>`;
      }
      if (sec.type === 'faq') {
        const items = (sec.items || [])
          .map(
            (f) => `
          <div class="card faq-card">
            <h3>${escapeHtml(f.q || '')}</h3>
            <p>${escapeHtml(f.a || '')}</p>
          </div>`
          )
          .join('');
        return `
        <section class="section">
          <div class="container">
            <h2 class="section-title">${escapeHtml(sec.title || 'سوالات متداول')}</h2>
            <div class="stack">${items}</div>
          </div>
        </section>`;
      }
      if (sec.type === 'text') {
        return `
        <section class="section">
          <div class="container">
            <h2 class="section-title">${escapeHtml(sec.title || '')}</h2>
            <p class="lead">${escapeHtml(sec.content || '')}</p>
          </div>
        </section>`;
      }
      if (sec.type === 'footer') {
        const gwBadges = enabledGateways.length
          ? `<div class="gw-badges">${enabledGateways
              .map((g) => `<span class="gw-badge">${escapeHtml(g.name)}</span>`)
              .join('')}</div>`
          : '';
        return `
        <footer class="footer">
          <div class="container">
            ${gwBadges}
            <p>${escapeHtml(sec.title || 'ساخته شده با سایت‌ساز زیرا')}</p>
          </div>
        </footer>`;
      }
      return '';
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml((site.seo && site.seo.title) || site.name)}</title>
  <meta name="description" content="${escapeHtml((site.seo && site.seo.description) || '')}" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@300;400;600;800&family=Lalezar&family=Noto+Kufi+Arabic:wght@400;700&display=swap" rel="stylesheet" />
  <style>
    :root {
      --primary: ${primary};
      --secondary: ${secondary};
      --accent: ${accent};
      --bg: ${bg};
      --text: #0f172a;
      --muted: #475569;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: ${font.family};
      background: var(--bg);
      color: var(--text);
      line-height: 1.75;
    }
    .container { max-width: 1120px; margin: 0 auto; padding: 0 20px; }
    .hero {
      background: linear-gradient(135deg, ${primary}18, ${secondary}18, ${accent}15);
      padding: 88px 0 72px;
      text-align: center;
      border-bottom: 1px solid #e2e8f0;
    }
    .badge {
      display: inline-block;
      background: #ffffff;
      color: var(--primary);
      border: 1px solid ${primary}44;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 600;
      margin-bottom: 18px;
    }
    .hero h1 { font-size: clamp(28px, 4.5vw, 48px); font-weight: 800; margin-bottom: 14px; color: #0f172a; }
    .hero p { font-size: 18px; color: var(--muted); max-width: 680px; margin: 0 auto 28px; }
    .btn-primary, .btn-accent {
      display: inline-block;
      border: none;
      cursor: pointer;
      padding: 12px 26px;
      border-radius: 12px;
      color: #fff;
      font-family: inherit;
      font-weight: 700;
      text-decoration: none;
      transition: transform 0.15s ease, opacity 0.15s ease;
    }
    .btn-primary { background: linear-gradient(135deg, var(--primary), var(--secondary)); }
    .btn-accent { background: var(--accent); width: 100%; margin-top: 12px; }
    .btn-primary:hover, .btn-accent:hover { transform: translateY(-2px); opacity: 0.94; }
    .section { padding: 64px 0; }
    .section.alt { background: #f8fafc; }
    .section-title { font-size: 28px; font-weight: 800; text-align: center; margin-bottom: 32px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 20px; }
    .stack { display: flex; flex-direction: column; gap: 14px; max-width: 760px; margin: 0 auto; }
    .card {
      background: #fff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 22px;
      box-shadow: 0 6px 20px rgba(15, 23, 42, 0.04);
    }
    .price { color: var(--primary); font-size: 20px; font-weight: 800; margin: 8px 0; }
    .lead { max-width: 760px; margin: 0 auto; text-align: center; color: var(--muted); font-size: 17px; }
    .footer {
      background: #0f172a;
      color: #e2e8f0;
      padding: 36px 0;
      text-align: center;
      margin-top: 40px;
    }
    .gw-badges { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; margin-bottom: 14px; }
    .gw-badge {
      background: rgba(255,255,255,0.1);
      padding: 4px 12px;
      border-radius: 999px;
      font-size: 12px;
    }
    .topbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 14px 20px;
      background: #fff;
      border-bottom: 1px solid #e2e8f0;
      position: sticky;
      top: 0;
      z-index: 10;
    }
    .topbar strong { color: var(--primary); font-size: 18px; }
    .topbar a { color: var(--muted); text-decoration: none; font-size: 14px; }
  </style>
</head>
<body>
  <header class="topbar">
    <strong>${escapeHtml(site.name)}</strong>
    <a href="/">بازگشت به زیرا (Zirra.ir)</a>
  </header>
  ${sectionsHtml}
</body>
</html>`;
}

// ---------------- Request Router ----------------
async function handleRequest(req, res) {
  const hostHeader = String(req.headers.host || '').split(':')[0].toLowerCase();
  const parsedUrl = new URL(req.url, `http://${hostHeader || 'localhost'}`);
  const pathname = parsedUrl.pathname;
  const method = req.method || 'GET';

  // CORS for API clients
  if (pathname.startsWith('/api/')) {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    if (method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }
  }

  // Subdomain routing: <slug>.zirra.ir
  if (
    hostHeader.endsWith('.' + BASE_DOMAIN) &&
    !hostHeader.startsWith('www.') &&
    !hostHeader.startsWith('ns') &&
    !pathname.startsWith('/api/')
  ) {
    const slug = hostHeader.slice(0, -(BASE_DOMAIN.length + 1));
    const db = loadDb();
    const site = db.sites.find((s) => s.slug === slug);
    if (site) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(renderPublishedSite(site));
    }
  }

  // Preview route: /s/<slug>
  if (pathname.startsWith('/s/') && method === 'GET') {
    const slug = sanitizeSlug(pathname.slice(3));
    const db = loadDb();
    const site = db.sites.find((s) => s.slug === slug);
    if (!site) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<html dir="rtl" lang="fa"><body style="font-family:sans-serif;text-align:center;padding:80px"><h1>سایت پیدا نشد</h1><p>ساب‌دامنه مورد نظر در زیرا ثبت نشده است.</p><a href="/">بازگشت به صفحه اصلی</a></body></html>');
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(renderPublishedSite(site));
  }

  // ---------------- Public APIs ----------------
  if (pathname === '/api/health' && method === 'GET') {
    return sendJson(res, 200, { ok: true, service: 'zirra', domain: BASE_DOMAIN, timestamp: new Date().toISOString() });
  }

  if (pathname === '/api/public/bootstrap' && method === 'GET') {
    const db = loadDb();
    return sendJson(res, 200, {
      settings: {
        brandName: db.settings.brandName,
        domain: db.settings.domain,
        cloudflareSsl: db.settings.cloudflareSsl,
        nameservers: db.settings.nameservers
      },
      templates: SITE_TEMPLATES,
      features: FEATURE_CATEGORIES,
      plans: db.plans,
      fontCount: PERSIAN_FONTS.length,
      gatewayCount: PAYMENT_GATEWAYS.length,
      fonts: PERSIAN_FONTS,
      gateways: PAYMENT_GATEWAYS
    });
  }

  if (pathname === '/api/public/fonts' && method === 'GET') {
    return sendJson(res, 200, { count: PERSIAN_FONTS.length, fonts: PERSIAN_FONTS });
  }

  if (pathname === '/api/public/gateways' && method === 'GET') {
    return sendJson(res, 200, { count: PAYMENT_GATEWAYS.length, gateways: PAYMENT_GATEWAYS });
  }

  if (pathname === '/api/public/features' && method === 'GET') {
    const q = (parsedUrl.searchParams.get('q') || '').trim().toLowerCase();
    const mod = (parsedUrl.searchParams.get('module') || '').trim();
    const limit = Math.min(Number(parsedUrl.searchParams.get('limit') || 60), 1000);
    const filtered = ALL_FEATURES.filter((f) => {
      if (mod && mod !== 'all' && f.module !== mod) return false;
      if (q && !f.name.toLowerCase().includes(q) && !f.moduleTitle.toLowerCase().includes(q)) return false;
      return true;
    });
    return sendJson(res, 200, {
      total: ALL_FEATURES.length,
      matched: filtered.length,
      modules: FEATURE_MODULES,
      features: filtered.slice(0, limit)
    });
  }

  // ---------------- Auth APIs ----------------
  if (pathname === '/api/auth/register' && method === 'POST') {
    const db = loadDb();
    if (!db.settings.allowRegistration) {
      return sendJson(res, 403, { error: 'ثبت‌نام موقتاً غیرفعال است' });
    }
    let body;
    try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const fullName = String(body.fullName || '').trim() || email.split('@')[0];
    const username = String(body.username || email.split('@')[0]).trim();

    if (!email || !email.includes('@')) return sendJson(res, 400, { error: 'ایمیل معتبر وارد کنید' });
    if (password.length < 6) return sendJson(res, 400, { error: 'رمز عبور باید حداقل ۶ کاراکتر باشد' });
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      return sendJson(res, 409, { error: 'این ایمیل قبلاً ثبت شده است' });
    }

    const user = {
      id: genId('usr'),
      username,
      email,
      fullName,
      role: 'user',
      planId: 'plan_free',
      status: 'active',
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString()
    };
    const token = crypto.randomBytes(24).toString('hex');
    db.users.push(user);
    db.sessions.push({ token, userId: user.id, expiresAt: Date.now() + 7 * 24 * 3600 * 1000 });
    saveDb(db);

    return sendJson(
      res,
      201,
      { user: safeUser(user), token },
      { 'Set-Cookie': `zirra_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800` }
    );
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const db = loadDb();
    let body;
    try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    const identifier = String(body.email || body.username || body.identifier || '').trim().toLowerCase();
    const password = String(body.password || '');
    const user = db.users.find(
      (u) => u.email.toLowerCase() === identifier || u.username.toLowerCase() === identifier
    );
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return sendJson(res, 401, { error: 'نام کاربری/ایمیل یا رمز عبور اشتباه است' });
    }
    if (user.status !== 'active') {
      return sendJson(res, 403, { error: 'حساب کاربری شما مسدود است' });
    }
    const token = crypto.randomBytes(24).toString('hex');
    db.sessions.push({ token, userId: user.id, expiresAt: Date.now() + 7 * 24 * 3600 * 1000 });
    saveDb(db);

    return sendJson(
      res,
      200,
      { user: safeUser(user), token },
      { 'Set-Cookie': `zirra_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800` }
    );
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const db = loadDb();
    const cookies = parseCookies(req);
    const token = cookies.zirra_session;
    if (token) {
      db.sessions = db.sessions.filter((s) => s.token !== token);
      saveDb(db);
    }
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'zirra_session=; HttpOnly; Path=/; Max-Age=0' });
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    const user = getSessionUser(req);
    if (!user) return sendJson(res, 401, { error: 'نیاز به ورود به حساب کاربری' });
    return sendJson(res, 200, { user: safeUser(user) });
  }

  // ---------------- Sites APIs ----------------
  if (pathname === '/api/sites' && method === 'GET') {
    const user = getSessionUser(req);
    if (!user) return sendJson(res, 401, { error: 'ابتدا وارد شوید' });
    const db = loadDb();
    const sites = user.role === 'admin'
      ? db.sites
      : db.sites.filter((s) => s.ownerId === user.id);
    return sendJson(res, 200, { sites });
  }

  if (pathname === '/api/sites' && method === 'POST') {
    const user = getSessionUser(req);
    if (!user) return sendJson(res, 401, { error: 'ابتدا وارد شوید' });
    const db = loadDb();
    let body;
    try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    const name = String(body.name || '').trim();
    const slug = sanitizeSlug(body.slug);
    const templateId = String(body.templateId || 'store');
    if (!name) return sendJson(res, 400, { error: 'نام سایت الزامی است' });
    if (!slug || slug.length < 3) return sendJson(res, 400, { error: 'ساب‌دامنه باید حداقل ۳ حرف انگلیسی/عدد باشد' });
    if (['www', 'admin', 'api', 'ns1', 'ns2', 'ns3', 'ns4', 'mail'].includes(slug)) {
      return sendJson(res, 400, { error: 'این ساب‌دامنه رزرو شده است' });
    }
    if (db.sites.some((s) => s.slug === slug)) {
      return sendJson(res, 409, { error: 'این ساب‌دامنه قبلاً انتخاب شده است' });
    }

    const plan = db.plans.find((p) => p.id === user.planId) || db.plans[0];
    const ownedCount = db.sites.filter((s) => s.ownerId === user.id).length;
    if (user.role !== 'admin' && plan && ownedCount >= plan.maxSites) {
      return sendJson(res, 403, { error: `سقف ساخت سایت در پلن «${plan.name}» تکمیل شده است` });
    }

    const template = SITE_TEMPLATES.find((t) => t.id === templateId) || SITE_TEMPLATES[0];
    const site = {
      id: genId('site'),
      ownerId: user.id,
      name,
      slug,
      customDomain: sanitizeSlug(body.customDomain) ? String(body.customDomain).trim().toLowerCase() : '',
      templateId: template.id,
      status: 'published',
      theme: {
        primary: template.color || '#8B5CF6',
        secondary: '#3B82F6',
        accent: '#10B981',
        background: '#FFFFFF',
        fontId: body.fontId || 'vazirmatn'
      },
      seo: { title: `${name} | ${slug}.${BASE_DOMAIN}`, description: template.description },
      sections: JSON.parse(JSON.stringify(template.defaultSections)),
      gateways: {},
      dns: {
        nameservers: [...db.settings.nameservers],
        records: [
          { id: genId('rec'), type: 'A', name: '@', value: db.settings.serverIp || '185.0.0.1', ttl: 3600 },
          { id: genId('rec'), type: 'CNAME', name: 'www', value: `${slug}.${BASE_DOMAIN}`, ttl: 3600 }
        ]
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    db.sites.push(site);
    saveDb(db);
    return sendJson(res, 201, { site });
  }

  const siteMatch = pathname.match(/^\/api\/sites\/([^/]+)$/);
  if (siteMatch) {
    const user = getSessionUser(req);
    if (!user) return sendJson(res, 401, { error: 'ابتدا وارد شوید' });
    const db = loadDb();
    const site = db.sites.find((s) => s.id === siteMatch[1]);
    if (!site) return sendJson(res, 404, { error: 'سایت پیدا نشد' });
    if (user.role !== 'admin' && site.ownerId !== user.id) {
      return sendJson(res, 403, { error: 'دسترسی غیرمجاز' });
    }

    if (method === 'GET') return sendJson(res, 200, { site });

    if (method === 'PUT' || method === 'PATCH') {
      let body;
      try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
      if (body.name !== undefined) site.name = String(body.name).trim() || site.name;
      if (body.customDomain !== undefined) site.customDomain = String(body.customDomain).trim().toLowerCase();
      if (body.status !== undefined) site.status = body.status === 'draft' ? 'draft' : 'published';
      if (body.theme && typeof body.theme === 'object') site.theme = { ...site.theme, ...body.theme };
      if (body.seo && typeof body.seo === 'object') site.seo = { ...site.seo, ...body.seo };
      if (Array.isArray(body.sections)) site.sections = body.sections;
      if (body.gateways && typeof body.gateways === 'object') site.gateways = body.gateways;
      site.updatedAt = new Date().toISOString();
      saveDb(db);
      return sendJson(res, 200, { site });
    }

    if (method === 'DELETE') {
      db.sites = db.sites.filter((s) => s.id !== site.id);
      saveDb(db);
      return sendJson(res, 200, { ok: true });
    }
  }

  const dnsMatch = pathname.match(/^\/api\/sites\/([^/]+)\/dns$/);
  if (dnsMatch) {
    const user = getSessionUser(req);
    if (!user) return sendJson(res, 401, { error: 'ابتدا وارد شوید' });
    const db = loadDb();
    const site = db.sites.find((s) => s.id === dnsMatch[1]);
    if (!site) return sendJson(res, 404, { error: 'سایت پیدا نشد' });
    if (user.role !== 'admin' && site.ownerId !== user.id) return sendJson(res, 403, { error: 'دسترسی غیرمجاز' });

    if (method === 'POST') {
      let body;
      try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
      const allowedTypes = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'];
      const type = String(body.type || 'A').toUpperCase();
      if (!allowedTypes.includes(type)) return sendJson(res, 400, { error: 'نوع رکورد DNS نامعتبر است' });
      const rec = {
        id: genId('rec'),
        type,
        name: String(body.name || '@').trim(),
        value: String(body.value || '').trim(),
        ttl: Number(body.ttl || 3600)
      };
      if (!rec.value) return sendJson(res, 400, { error: 'مقدار رکورد الزامی است' });
      site.dns.records.push(rec);
      site.updatedAt = new Date().toISOString();
      saveDb(db);
      return sendJson(res, 201, { record: rec, dns: site.dns });
    }

    if (method === 'PUT') {
      let body;
      try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
      if (Array.isArray(body.nameservers) && body.nameservers.length === 4) {
        site.dns.nameservers = body.nameservers.map((n) => String(n).trim().toLowerCase());
      }
      if (body.customDomain !== undefined) {
        site.customDomain = String(body.customDomain).trim().toLowerCase();
      }
      site.updatedAt = new Date().toISOString();
      saveDb(db);
      return sendJson(res, 200, { dns: site.dns, customDomain: site.customDomain });
    }
  }

  const dnsDelMatch = pathname.match(/^\/api\/sites\/([^/]+)\/dns\/([^/]+)$/);
  if (dnsDelMatch && method === 'DELETE') {
    const user = getSessionUser(req);
    if (!user) return sendJson(res, 401, { error: 'ابتدا وارد شوید' });
    const db = loadDb();
    const site = db.sites.find((s) => s.id === dnsDelMatch[1]);
    if (!site) return sendJson(res, 404, { error: 'سایت پیدا نشد' });
    if (user.role !== 'admin' && site.ownerId !== user.id) return sendJson(res, 403, { error: 'دسترسی غیرمجاز' });
    site.dns.records = site.dns.records.filter((r) => r.id !== dnsDelMatch[2]);
    saveDb(db);
    return sendJson(res, 200, { dns: site.dns });
  }

  // ---------------- Admin APIs ----------------
  if (pathname.startsWith('/api/admin/')) {
    const user = getSessionUser(req);
    if (!user || user.role !== 'admin') {
      return sendJson(res, 403, { error: 'دسترسی فقط برای مدیر سیستم (Admin) مجاز است' });
    }
    const db = loadDb();

    if (pathname === '/api/admin/overview' && method === 'GET') {
      return sendJson(res, 200, {
        stats: {
          totalUsers: db.users.length,
          totalSites: db.sites.length,
          publishedSites: db.sites.filter((s) => s.status === 'published').length,
          totalPlans: db.plans.length,
          totalFonts: PERSIAN_FONTS.length,
          totalGateways: PAYMENT_GATEWAYS.length,
          totalDnsRecords: db.sites.reduce((acc, s) => acc + (s.dns?.records?.length || 0), 0)
        },
        users: db.users.map(safeUser),
        sites: db.sites,
        plans: db.plans,
        settings: db.settings
      });
    }

    if (pathname === '/api/admin/plans' && method === 'POST') {
      let body;
      try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
      const plan = {
        id: genId('plan'),
        name: String(body.name || 'پلن جدید').trim(),
        price: Number(body.price || 0),
        period: String(body.period || 'ماهانه'),
        maxSites: Number(body.maxSites || 5),
        customDomain: Boolean(body.customDomain),
        shaparak: Boolean(body.shaparak),
        installment: Boolean(body.installment),
        features: Array.isArray(body.features) ? body.features : []
      };
      db.plans.push(plan);
      saveDb(db);
      return sendJson(res, 201, { plan, plans: db.plans });
    }

    const planDelMatch = pathname.match(/^\/api\/admin\/plans\/([^/]+)$/);
    if (planDelMatch && method === 'DELETE') {
      db.plans = db.plans.filter((p) => p.id !== planDelMatch[1]);
      saveDb(db);
      return sendJson(res, 200, { plans: db.plans });
    }

    const userPatchMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (userPatchMatch && method === 'PATCH') {
      let body;
      try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
      const target = db.users.find((u) => u.id === userPatchMatch[1]);
      if (!target) return sendJson(res, 404, { error: 'کاربر یافت نشد' });
      if (body.planId) target.planId = body.planId;
      if (body.status === 'active' || body.status === 'suspended') target.status = body.status;
      saveDb(db);
      return sendJson(res, 200, { user: safeUser(target) });
    }

    if (pathname === '/api/admin/settings' && method === 'PUT') {
      let body;
      try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
      db.settings = {
        ...db.settings,
        brandName: body.brandName ? String(body.brandName) : db.settings.brandName,
        domain: body.domain ? String(body.domain).toLowerCase() : db.settings.domain,
        serverIp: body.serverIp !== undefined ? String(body.serverIp) : db.settings.serverIp,
        cloudflareSsl: body.cloudflareSsl !== undefined ? Boolean(body.cloudflareSsl) : db.settings.cloudflareSsl,
        allowRegistration: body.allowRegistration !== undefined ? Boolean(body.allowRegistration) : db.settings.allowRegistration,
        nameservers: Array.isArray(body.nameservers) && body.nameservers.length === 4
          ? body.nameservers.map((n) => String(n).trim().toLowerCase())
          : db.settings.nameservers
      };
      saveDb(db);
      return sendJson(res, 200, { settings: db.settings });
    }
  }

  // ---------------- Static files ----------------
  let filePath = pathname === '/' ? '/index.html' : pathname;
  filePath = path.normalize(filePath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, filePath);
  if (fullPath.startsWith(PUBLIC_DIR) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
    const ext = path.extname(fullPath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    return fs.createReadStream(fullPath).pipe(res);
  }

  // SPA fallback
  const indexHtml = path.join(PUBLIC_DIR, 'index.html');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(indexHtml).pipe(res);
}

ensureDb();
const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((err) => {
    console.error('Server error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'خطای داخلی سرور' });
    }
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Zirra (زیرا) Website Builder running at http://${HOST}:${PORT} (domain: ${BASE_DOMAIN})`);
});
