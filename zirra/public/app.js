'use strict';

const state = {
  view: 'home', // home | dashboard | builder | admin
  bootstrap: null,
  user: null,
  sites: [],
  activeSite: null,
  builderTab: 'content', // content | theme | gateways | dns | seo
  adminData: null,
  adminTab: 'stats', // stats | users | sites | plans | settings
  fontFilter: '',
  gatewayFilter: 'all'
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toast(msg, type = 'ok') {
  const root = document.getElementById('toastRoot');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'خطا در ارتباط با سرور');
  return data;
}

async function init() {
  try {
    state.bootstrap = await api('/api/public/bootstrap');
  } catch (e) {
    toast(e.message, 'err');
  }
  try {
    const me = await api('/api/auth/me');
    state.user = me.user;
  } catch {
    state.user = null;
  }
  renderNav();
  render();
}

function setView(view) {
  state.view = view;
  renderNav();
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderNav() {
  const actions = document.getElementById('navActions');
  if (state.user) {
    actions.innerHTML = `
      <button class="btn btn-soft btn-sm" onclick="openDashboard()">پنل من (${esc(state.user.username)})</button>
      ${state.user.role === 'admin' ? `<button class="btn btn-green btn-sm" onclick="openAdmin()">پنل مدیریت زیرا</button>` : ''}
      <button class="btn btn-outline btn-sm" onclick="logout()">خروج</button>
    `;
  } else {
    actions.innerHTML = `
      <button class="btn btn-outline btn-sm" onclick="openAuthModal('login')">ورود</button>
      <button class="btn btn-primary btn-sm" onclick="openAuthModal('register')">شروع رایگان</button>
    `;
  }
}

document.getElementById('navLogo').addEventListener('click', () => setView('home'));
document.querySelectorAll('.nav-link').forEach((btn) => {
  btn.addEventListener('click', () => {
    const v = btn.dataset.view || 'home';
    const scrollId = btn.dataset.scroll;
    setView(v);
    if (scrollId) {
      setTimeout(() => {
        const el = document.getElementById(scrollId);
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    }
  });
});

// ---------------- Auth ----------------
function openAuthModal(mode = 'login') {
  const root = document.getElementById('modalRoot');
  const isLogin = mode === 'login';
  root.innerHTML = `
    <div class="modal-backdrop" onclick="if(event.target===this) closeModal()">
      <div class="modal">
        <h3>${isLogin ? 'ورود به سایت‌ساز زیرا' : 'ثبت‌نام رایگان در زیرا'}</h3>
        <p class="modal-sub">${isLogin ? 'با ایمیل یا نام کاربری وارد شوید' : 'در کمتر از ۱ دقیقه سایت خود را روی ساب‌دامنه zirra.ir بسازید'}</p>
        <form onsubmit="submitAuth(event, '${mode}')">
          ${!isLogin ? `
            <div class="form-group">
              <label>نام و نام خانوادگی</label>
              <input class="input" name="fullName" placeholder="مثلاً علی رضایی" required />
            </div>` : ''}
          <div class="form-group">
            <label>${isLogin ? 'ایمیل یا نام کاربری' : 'ایمیل'}</label>
            <input class="input" name="identifier" type="${isLogin ? 'text' : 'email'}" placeholder="${isLogin ? 'example@mail.com یا Amir' : 'example@mail.com'}" required />
          </div>
          <div class="form-group">
            <label>رمز عبور</label>
            <input class="input" name="password" type="password" placeholder="حداقل ۶ کاراکتر" required />
          </div>
          <button class="btn btn-primary" style="width:100%" type="submit">${isLogin ? 'ورود به حساب' : 'ایجاد حساب و ساخت سایت'}</button>
        </form>
        <div style="text-align:center;margin-top:14px;font-size:13px">
          ${isLogin
            ? `حساب ندارید؟ <a href="#" onclick="openAuthModal('register');return false;">ثبت‌نام کنید</a>`
            : `قبلاً ثبت‌نام کرده‌اید؟ <a href="#" onclick="openAuthModal('login');return false;">وارد شوید</a>`}
        </div>
      </div>
    </div>
  `;
}

function closeModal() {
  document.getElementById('modalRoot').innerHTML = '';
}

async function submitAuth(e, mode) {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    if (mode === 'login') {
      const data = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: fd.get('identifier'), password: fd.get('password') })
      });
      state.user = data.user;
      toast('خوش آمدید ' + state.user.fullName);
    } else {
      const data = await api('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName: fd.get('fullName'),
          email: fd.get('identifier'),
          password: fd.get('password')
        })
      });
      state.user = data.user;
      toast('حساب شما با موفقیت ساخته شد!');
    }
    closeModal();
    renderNav();
    openDashboard();
  } catch (err) {
    toast(err.message, 'err');
  }
}

async function logout() {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  state.user = null;
  state.sites = [];
  state.activeSite = null;
  toast('با موفقیت خارج شدید');
  setView('home');
}

// ---------------- Render Router ----------------
function render() {
  const app = document.getElementById('app');
  if (state.view === 'home') return renderHome(app);
  if (state.view === 'dashboard') return renderDashboard(app);
  if (state.view === 'builder') return renderBuilder(app);
  if (state.view === 'admin') return renderAdmin(app);
}

// ---------------- Landing Page ----------------
function renderHome(app) {
  const b = state.bootstrap;
  if (!b) {
    app.innerHTML = `<div class="container" style="padding:80px 0;text-align:center">در حال بارگذاری سایت‌ساز زیرا...</div>`;
    return;
  }
  const filteredFonts = b.fonts.filter((f) =>
    !state.fontFilter || f.name.toLowerCase().includes(state.fontFilter.toLowerCase()) || f.category.includes(state.fontFilter)
  );
  const filteredGateways = b.gateways.filter((g) =>
    state.gatewayFilter === 'all' || g.type === state.gatewayFilter
  );

  app.innerHTML = `
    <section class="hero">
      <div class="container">
        <div class="hero-badge">🚀 نسخه حرفه‌ای زیرا • دامنه ${esc(b.settings.domain)} • گواهی SSL مستقیم با Certbot</div>
        <h1>با سایت‌ساز هوشمند <span>زیرا</span><br/>سایت اختصاصی خود را در چند دقیقه بسازید</h1>
        <p>فروشگاه اینترنتی، سایت آموزشی، شرکتی، پنل کاربری و وبلاگ با ساب‌دامنه رایگان <strong>name.${esc(b.settings.domain)}</strong>، ۴ نیم‌سرور اختصاصی، ۱۰۰ فونت ایرانی و تمام درگاه‌های شاپرک و اقساطی.</p>
        <div class="hero-cta">
          <button class="btn btn-primary" onclick="${state.user ? 'openDashboard()' : "openAuthModal('register')"}">ساخت رایگان سایت</button>
          <a class="btn btn-outline" href="/s/demo" target="_blank">مشاهده دمو زنده</a>
          <button class="btn btn-soft" onclick="openAuthModal('login')">ورود به پنل مدیریت</button>
        </div>
        <div class="hero-stats">
          <div class="stat-pill"><strong>۱۰۰۰+</strong><span>قابلیت اختصاصی سایت‌ساز</span></div>
          <div class="stat-pill"><strong>${b.fontCount}</strong><span>فونت ایرانی و فارسی</span></div>
          <div class="stat-pill"><strong>${b.gatewayCount}</strong><span>درگاه شاپرک و اقساطی</span></div>
          <div class="stat-pill"><strong>۴ NS</strong><span>نیم‌سرور اختصاصی</span></div>
        </div>
      </div>
    </section>

    <section class="section" id="features">
      <div class="container">
        <div class="section-header">
          <h2>قابلیت‌های تخصصی سایت‌ساز زیرا</h2>
          <p>معماری یکپارچه، سبک و آماده اجرا روی سرور اختصاصی و VPS</p>
        </div>
        <div class="grid grid-2">
          ${b.features.map((f) => `
            <div class="card ${esc(f.color)}">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <h3>${esc(f.title)}</h3>
                <span class="badge badge-${esc(f.color)}">${f.count}+ قابلیت</span>
              </div>
              <ul class="list-clean">${f.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>
            </div>
          `).join('')}
        </div>
      </div>
    </section>

    <section class="section tinted" id="templates">
      <div class="container">
        <div class="section-header">
          <h2>قالب‌های آماده برای هر نوع کسب‌وکار</h2>
          <p>فروشگاهی، آموزشی، شرکتی، پنل ابری و وبلاگ تخصصی</p>
        </div>
        <div class="grid grid-3">
          ${b.templates.map((t) => `
            <div class="card">
              <span class="badge badge-purple">${esc(t.category)}</span>
              <h3 style="margin:10px 0 6px">${esc(t.name)}</h3>
              <p style="font-size:14px;color:var(--muted);margin-bottom:14px">${esc(t.description)}</p>
              <button class="btn btn-soft btn-sm" onclick="${state.user ? `openCreateSiteModal('${t.id}')` : "openAuthModal('register')"}">استفاده از این قالب</button>
            </div>
          `).join('')}
        </div>
      </div>
    </section>

    <section class="section" id="gateways">
      <div class="container">
        <div class="section-header">
          <h2>پشتیبانی از تمام درگاه‌های شاپرک و پرداخت اقساطی</h2>
          <p>اتصال مستقیم به PSPها، پرداخت‌یارها و سرویس‌های خرید اقساطی ایرانی</p>
        </div>
        <div class="tabs" style="justify-content:center">
          <button class="tab-btn ${state.gatewayFilter === 'all' ? 'active' : ''}" onclick="state.gatewayFilter='all';render()">همه (${b.gateways.length})</button>
          <button class="tab-btn ${state.gatewayFilter === 'shaparak' ? 'active' : ''}" onclick="state.gatewayFilter='shaparak';render()">درگاه‌های شاپرک</button>
          <button class="tab-btn ${state.gatewayFilter === 'installment' ? 'active' : ''}" onclick="state.gatewayFilter='installment';render()">پرداخت اقساطی</button>
        </div>
        <div class="grid grid-4">
          ${filteredGateways.map((g) => `
            <div class="card" style="padding:16px">
              <span class="badge ${g.type === 'shaparak' ? 'badge-blue' : 'badge-green'}">${esc(g.badge)}</span>
              <h4 style="margin-top:8px;font-size:14px">${esc(g.name)}</h4>
            </div>
          `).join('')}
        </div>
      </div>
    </section>

    <section class="section tinted" id="fonts">
      <div class="container">
        <div class="section-header">
          <h2>بانک ${b.fontCount} فونت ایرانی و فارسی</h2>
          <p>تغییر لحظه‌ای فونت تمام بخش‌های سایت در ویرایشگر زنده</p>
        </div>
        <div style="max-width:420px;margin:0 auto 18px">
          <input class="input" placeholder="جستجو در فونت‌ها (مثلاً وزیر، ایران‌سنس، نستعلیق...)" value="${esc(state.fontFilter)}" oninput="state.fontFilter=this.value;render()" />
        </div>
        <div class="fonts-scroll">
          ${filteredFonts.map((f) => `
            <div class="font-chip">
              <span>${esc(f.name)}</span>
              <small>${esc(f.category)}</small>
            </div>
          `).join('')}
        </div>
      </div>
    </section>

    <section class="section" id="nameservers">
      <div class="container">
        <div class="section-header">
          <h2>۴ نیم‌سرور (NS) اختصاصی سایت‌ساز زیرا</h2>
          <p>برای اتصال دامنه اختصاصی خود، کافی است این ۴ نیم‌سرور را در پنل ثبت دامنه وارد کنید</p>
        </div>
        <div class="ns-grid">
          ${b.settings.nameservers.map((ns, idx) => `
            <div class="ns-box">
              <span>${esc(ns)}</span>
              <button class="btn btn-soft btn-sm" onclick="navigator.clipboard.writeText('${esc(ns)}');toast('کپی شد: ${esc(ns)}')">NS${idx + 1}</button>
            </div>
          `).join('')}
        </div>
      </div>
    </section>

    <section class="section tinted" id="pricing">
      <div class="container">
        <div class="section-header">
          <h2>پلن‌های اشتراک زیرا</h2>
          <p>قابل مدیریت کامل از طریق پنل ادمین</p>
        </div>
        <div class="grid grid-3">
          ${b.plans.map((p, i) => `
            <div class="card ${i === 0 ? 'blue' : i === 1 ? 'purple' : 'green'}">
              <h3>${esc(p.name)}</h3>
              <div style="font-size:26px;font-weight:900;color:var(--purple-600);margin:10px 0">
                ${p.price === 0 ? 'رایگان' : Number(p.price).toLocaleString('fa-IR') + ' تومان'}
                <small style="font-size:12px;color:var(--muted)">/ ${esc(p.period)}</small>
              </div>
              <p style="font-size:13px;color:var(--muted)">حداکثر ${p.maxSites} سایت فعال</p>
              <ul class="list-clean">${(p.features || []).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
              <button class="btn btn-primary" style="width:100%;margin-top:16px" onclick="${state.user ? 'openDashboard()' : "openAuthModal('register')"}">انتخاب پلن</button>
            </div>
          `).join('')}
        </div>
      </div>
    </section>
  `;
}

// ---------------- Dashboard ----------------
async function openDashboard() {
  if (!state.user) return openAuthModal('login');
  try {
    const data = await api('/api/sites');
    state.sites = data.sites;
    setView('dashboard');
  } catch (e) {
    toast(e.message, 'err');
  }
}

function openCreateSiteModal(defaultTemplate = 'store') {
  const b = state.bootstrap;
  document.getElementById('modalRoot').innerHTML = `
    <div class="modal-backdrop" onclick="if(event.target===this) closeModal()">
      <div class="modal">
        <h3>ساخت سایت جدید</h3>
        <p class="modal-sub">ساب‌دامنه اختصاصی شما به صورت خودکار روی ${esc(b.settings.domain)} ایجاد می‌شود</p>
        <form onsubmit="createSite(event)">
          <div class="form-group">
            <label>نام سایت</label>
            <input class="input" name="name" placeholder="مثلاً فروشگاه آراد" required />
          </div>
          <div class="form-group">
            <label>ساب‌دامنه انگلیسی (.${esc(b.settings.domain)})</label>
            <input class="input" name="slug" dir="ltr" placeholder="arad-shop" required />
          </div>
          <div class="form-group">
            <label>نوع / قالب سایت</label>
            <select name="templateId" class="input">
              ${b.templates.map((t) => `<option value="${t.id}" ${t.id === defaultTemplate ? 'selected' : ''}>${esc(t.name)} (${esc(t.category)})</option>`).join('')}
            </select>
          </div>
          <button class="btn btn-primary" style="width:100%" type="submit">ایجاد سایت و ورود به ویرایشگر</button>
        </form>
      </div>
    </div>
  `;
}

async function createSite(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    const data = await api('/api/sites', {
      method: 'POST',
      body: JSON.stringify({
        name: fd.get('name'),
        slug: fd.get('slug'),
        templateId: fd.get('templateId')
      })
    });
    closeModal();
    state.sites.push(data.site);
    toast('سایت جدید ساخته شد!');
    openBuilder(data.site.id);
  } catch (err) {
    toast(err.message, 'err');
  }
}

function renderDashboard(app) {
  const domain = state.bootstrap?.settings?.domain || 'zirra.ir';
  app.innerHTML = `
    <div class="container app-shell">
      <div class="page-head">
        <div>
          <h2>داشبورد سایت‌های من</h2>
          <p style="color:var(--muted);font-size:14px">سلام ${esc(state.user.fullName)} — سایت‌های خود را بسازید، ویرایش کنید و به دامنه و درگاه متصل نمایید</p>
        </div>
        <button class="btn btn-primary" onclick="openCreateSiteModal()">+ ساخت سایت جدید</button>
      </div>

      ${state.sites.length === 0
        ? `<div class="card" style="text-align:center;padding:60px 20px"><h3>هنوز سایتی نساخته‌اید</h3><p style="color:var(--muted);margin:10px 0 18px">اولین سایت خود را با ساب‌دامنه رایگان ${esc(domain)} ایجاد کنید</p><button class="btn btn-primary" onclick="openCreateSiteModal()">شروع ساخت سایت</button></div>`
        : `<div class="grid grid-3">
            ${state.sites.map((s) => `
              <div class="card purple">
                <div style="display:flex;justify-content:space-between;align-items:center">
                  <h3>${esc(s.name)}</h3>
                  <span class="badge ${s.status === 'published' ? 'badge-green' : 'badge-purple'}">${s.status === 'published' ? 'منتشر شده' : 'پیش‌نویس'}</span>
                </div>
                <p style="direction:ltr;text-align:right;font-family:monospace;color:var(--blue-600);margin:8px 0">${esc(s.slug)}.${esc(domain)}</p>
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
                  <button class="btn btn-primary btn-sm" onclick="openBuilder('${s.id}')">ویرایشگر و تنظیمات</button>
                  <a class="btn btn-outline btn-sm" href="/s/${esc(s.slug)}" target="_blank">مشاهده زنده</a>
                  <button class="btn btn-danger btn-sm" onclick="deleteSite('${s.id}')">حذف</button>
                </div>
              </div>
            `).join('')}
          </div>`}
    </div>
  `;
}

async function deleteSite(id) {
  if (!confirm('آیا از حذف این سایت مطمئن هستید؟')) return;
  try {
    await api(`/api/sites/${id}`, { method: 'DELETE' });
    state.sites = state.sites.filter((s) => s.id !== id);
    toast('سایت حذف شد');
    render();
  } catch (e) {
    toast(e.message, 'err');
  }
}

// ---------------- Builder ----------------
async function openBuilder(siteId) {
  try {
    const data = await api(`/api/sites/${siteId}`);
    state.activeSite = data.site;
    state.builderTab = 'content';
    setView('builder');
  } catch (e) {
    toast(e.message, 'err');
  }
}

async function saveActiveSite() {
  const s = state.activeSite;
  try {
    const data = await api(`/api/sites/${s.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        name: s.name,
        customDomain: s.customDomain,
        status: s.status,
        theme: s.theme,
        seo: s.seo,
        sections: s.sections,
        gateways: s.gateways
      })
    });
    state.activeSite = data.site;
    toast('تغییرات سایت با موفقیت ذخیره شد');
    render();
  } catch (e) {
    toast(e.message, 'err');
  }
}

function addSection(type) {
  const id = 'sec_' + Math.random().toString(36).slice(2, 8);
  if (type === 'text') state.activeSite.sections.push({ id, type: 'text', title: 'عنوان بخش متنی', content: 'متن دلخواه خود را اینجا بنویسید.' });
  if (type === 'features') state.activeSite.sections.push({ id, type: 'features', title: 'ویژگی‌های برتر', items: ['مزیت اول', 'مزیت دوم', 'مزیت سوم'] });
  if (type === 'products') state.activeSite.sections.push({ id, type: 'products', title: 'محصولات جدید', items: [{ name: 'محصول جدید', price: '۵۰۰,۰۰۰ تومان', desc: 'توضیحات کوتاه' }] });
  render();
}

function renderBuilder(app) {
  const s = state.activeSite;
  if (!s) return openDashboard();
  const domain = state.bootstrap?.settings?.domain || 'zirra.ir';
  const fonts = state.bootstrap?.fonts || [];
  const gateways = state.bootstrap?.gateways || [];

  let tabContent = '';
  if (state.builderTab === 'content') {
    tabContent = `
      <div class="form-group">
        <label>نام سایت</label>
        <input class="input" value="${esc(s.name)}" oninput="state.activeSite.name=this.value" />
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px">
        <button class="btn btn-soft btn-sm" onclick="addSection('text')">+ متن</button>
        <button class="btn btn-soft btn-sm" onclick="addSection('features')">+ ویژگی‌ها</button>
        <button class="btn btn-soft btn-sm" onclick="addSection('products')">+ محصولات</button>
      </div>
      ${(s.sections || []).map((sec, idx) => `
        <div class="card" style="padding:12px;margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
            <span class="badge badge-purple">${esc(sec.type)}</span>
            <button class="btn btn-danger btn-sm" onclick="state.activeSite.sections.splice(${idx},1);render()">حذف</button>
          </div>
          <input class="input" style="margin-bottom:6px" value="${esc(sec.title || '')}" oninput="state.activeSite.sections[${idx}].title=this.value" placeholder="عنوان" />
          ${sec.subtitle !== undefined ? `<input class="input" value="${esc(sec.subtitle || '')}" oninput="state.activeSite.sections[${idx}].subtitle=this.value" placeholder="زیرعنوان" />` : ''}
          ${sec.content !== undefined ? `<textarea class="input" rows="2" oninput="state.activeSite.sections[${idx}].content=this.value">${esc(sec.content || '')}</textarea>` : ''}
        </div>
      `).join('')}
    `;
  } else if (state.builderTab === 'theme') {
    tabContent = `
      <div class="form-group">
        <label>انتخاب فونت از ۱۰۰ فونت ایرانی</label>
        <select class="input" onchange="state.activeSite.theme.fontId=this.value">
          ${fonts.map((f) => `<option value="${f.id}" ${s.theme.fontId === f.id ? 'selected' : ''}>${esc(f.name)} — ${esc(f.category)}</option>`).join('')}
        </select>
      </div>
      <div class="row">
        <div class="form-group"><label>رنگ اصلی</label><input type="color" class="input" value="${esc(s.theme.primary)}" onchange="state.activeSite.theme.primary=this.value" /></div>
        <div class="form-group"><label>رنگ دوم</label><input type="color" class="input" value="${esc(s.theme.secondary)}" onchange="state.activeSite.theme.secondary=this.value" /></div>
      </div>
      <div class="row">
        <div class="form-group"><label>رنگ تاکیدی</label><input type="color" class="input" value="${esc(s.theme.accent)}" onchange="state.activeSite.theme.accent=this.value" /></div>
        <div class="form-group"><label>پس‌زمینه</label><input type="color" class="input" value="${esc(s.theme.background)}" onchange="state.activeSite.theme.background=this.value" /></div>
      </div>
    `;
  } else if (state.builderTab === 'gateways') {
    tabContent = `
      <p style="font-size:12px;color:var(--muted);margin-bottom:10px">درگاه‌های شاپرک و اقساطی مورد نظر را برای این سایت فعال کنید:</p>
      <div style="max-height:440px;overflow-y:auto">
        ${gateways.map((g) => {
          const cur = (s.gateways && s.gateways[g.id]) || { enabled: false, merchantId: '' };
          return `
            <div class="card" style="padding:10px;margin-bottom:8px">
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-weight:700;font-size:13px">
                <input type="checkbox" ${cur.enabled ? 'checked' : ''} onchange="toggleGateway('${g.id}', this.checked)" />
                ${esc(g.name)}
                <span class="badge ${g.type === 'shaparak' ? 'badge-blue' : 'badge-green'}" style="margin-right:auto">${esc(g.badge)}</span>
              </label>
              ${cur.enabled ? `<input class="input" style="margin-top:8px;font-size:12px" dir="ltr" placeholder="Merchant / Terminal ID / API Key" value="${esc(cur.merchantId || '')}" oninput="setGatewayKey('${g.id}', this.value)" />` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;
  } else if (state.builderTab === 'dns') {
    tabContent = `
      <div class="form-group">
        <label>دامنه اختصاصی (اختیاری)</label>
        <input class="input" dir="ltr" placeholder="example.ir" value="${esc(s.customDomain || '')}" oninput="state.activeSite.customDomain=this.value" />
      </div>
      <label style="font-size:13px;font-weight:700">۴ نیم‌سرور اختصاصی (NS)</label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:8px 0 14px">
        ${(s.dns?.nameservers || []).map((ns) => `<div style="background:var(--blue-50);padding:6px 8px;border-radius:8px;font-size:12px;direction:ltr;text-align:center;font-family:monospace">${esc(ns)}</div>`).join('')}
      </div>
      <form onsubmit="addDnsRecord(event)" style="margin-bottom:12px">
        <div class="row" style="margin-bottom:6px">
          <select name="type" class="input"><option>A</option><option>AAAA</option><option>CNAME</option><option>TXT</option><option>MX</option><option>NS</option></select>
          <input name="name" class="input" dir="ltr" placeholder="@ یا www" value="@" />
        </div>
        <div class="row">
          <input name="value" class="input" dir="ltr" placeholder="مقدار رکورد (IP یا دامنه)" required />
          <button class="btn btn-green btn-sm" type="submit">افزودن</button>
        </div>
      </form>
      <div style="max-height:240px;overflow-y:auto">
        ${(s.dns?.records || []).map((r) => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 8px;border-bottom:1px solid var(--border);font-size:12px;direction:ltr">
            <span><strong>${esc(r.type)}</strong> ${esc(r.name)} → ${esc(r.value)}</span>
            <button class="btn btn-danger btn-sm" onclick="deleteDnsRecord('${r.id}')">×</button>
          </div>
        `).join('')}
      </div>
    `;
  } else if (state.builderTab === 'seo') {
    tabContent = `
      <div class="form-group">
        <label>عنوان سئو (Title)</label>
        <input class="input" value="${esc(s.seo?.title || '')}" oninput="state.activeSite.seo.title=this.value" />
      </div>
      <div class="form-group">
        <label>توضیحات متا (Description)</label>
        <textarea class="input" rows="3" oninput="state.activeSite.seo.description=this.value">${esc(s.seo?.description || '')}</textarea>
      </div>
      <div class="form-group">
        <label>وضعیت انتشار</label>
        <select class="input" onchange="state.activeSite.status=this.value">
          <option value="published" ${s.status === 'published' ? 'selected' : ''}>منتشر شده</option>
          <option value="draft" ${s.status === 'draft' ? 'selected' : ''}>پیش‌نویس</option>
        </select>
      </div>
    `;
  }

  app.innerHTML = `
    <div class="container app-shell">
      <div class="page-head">
        <div>
          <button class="btn btn-outline btn-sm" onclick="openDashboard()">← بازگشت به داشبورد</button>
          <h2 style="margin-top:8px">${esc(s.name)} <small style="color:var(--blue-600);font-family:monospace">(${esc(s.slug)}.${esc(domain)})</small></h2>
        </div>
        <div style="display:flex;gap:8px">
          <a class="btn btn-outline" href="/s/${esc(s.slug)}" target="_blank">مشاهده زنده ↗</a>
          <button class="btn btn-primary" onclick="saveActiveSite()">ذخیره تغییرات</button>
        </div>
      </div>

      <div class="builder-layout">
        <div class="card">
          <div class="tabs" style="gap:4px">
            <button class="tab-btn ${state.builderTab === 'content' ? 'active' : ''}" onclick="state.builderTab='content';render()">محتوا</button>
            <button class="tab-btn ${state.builderTab === 'theme' ? 'active' : ''}" onclick="state.builderTab='theme';render()">فونت و رنگ</button>
            <button class="tab-btn ${state.builderTab === 'gateways' ? 'active' : ''}" onclick="state.builderTab='gateways';render()">درگاه‌ها</button>
            <button class="tab-btn ${state.builderTab === 'dns' ? 'active' : ''}" onclick="state.builderTab='dns';render()">NS / DNS</button>
            <button class="tab-btn ${state.builderTab === 'seo' ? 'active' : ''}" onclick="state.builderTab='seo';render()">سئو</button>
          </div>
          ${tabContent}
        </div>
        <div class="preview-frame">
          <div class="preview-bar">
            <span>پیش‌نمایش زنده</span>
            <span style="direction:ltr;font-family:monospace">${esc(s.slug)}.${esc(domain)}</span>
          </div>
          <iframe src="/s/${esc(s.slug)}?t=${Date.now()}" style="width:100%;height:620px;border:none"></iframe>
        </div>
      </div>
    </div>
  `;
}

function toggleGateway(id, enabled) {
  if (!state.activeSite.gateways) state.activeSite.gateways = {};
  state.activeSite.gateways[id] = { ...(state.activeSite.gateways[id] || {}), enabled };
  render();
}
function setGatewayKey(id, val) {
  if (!state.activeSite.gateways) state.activeSite.gateways = {};
  state.activeSite.gateways[id] = { ...(state.activeSite.gateways[id] || {}), enabled: true, merchantId: val };
}

async function addDnsRecord(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    const data = await api(`/api/sites/${state.activeSite.id}/dns`, {
      method: 'POST',
      body: JSON.stringify({ type: fd.get('type'), name: fd.get('name'), value: fd.get('value') })
    });
    state.activeSite.dns = data.dns;
    toast('رکورد DNS ثبت شد');
    render();
  } catch (err) {
    toast(err.message, 'err');
  }
}

async function deleteDnsRecord(recId) {
  try {
    const data = await api(`/api/sites/${state.activeSite.id}/dns/${recId}`, { method: 'DELETE' });
    state.activeSite.dns = data.dns;
    toast('رکورد DNS حذف شد');
    render();
  } catch (err) {
    toast(err.message, 'err');
  }
}

// ---------------- Admin Panel ----------------
async function openAdmin() {
  if (!state.user || state.user.role !== 'admin') return toast('فقط مدیر سیستم دسترسی دارد', 'err');
  try {
    state.adminData = await api('/api/admin/overview');
    setView('admin');
  } catch (e) {
    toast(e.message, 'err');
  }
}

function renderAdmin(app) {
  const d = state.adminData;
  if (!d) return;
  let body = '';

  if (state.adminTab === 'stats') {
    body = `
      <div class="grid grid-4">
        <div class="card purple"><h3>${d.stats.totalUsers}</h3><p style="color:var(--muted)">کل کاربران</p></div>
        <div class="card blue"><h3>${d.stats.totalSites}</h3><p style="color:var(--muted)">کل سایت‌ها</p></div>
        <div class="card green"><h3>${d.stats.publishedSites}</h3><p style="color:var(--muted)">سایت‌های منتشر شده</p></div>
        <div class="card purple"><h3>${d.stats.totalDnsRecords}</h3><p style="color:var(--muted)">رکوردهای DNS</p></div>
        <div class="card blue"><h3>${d.stats.totalFonts}</h3><p style="color:var(--muted)">فونت ایرانی فعال</p></div>
        <div class="card green"><h3>${d.stats.totalGateways}</h3><p style="color:var(--muted)">درگاه شاپرک و اقساطی</p></div>
      </div>
    `;
  } else if (state.adminTab === 'users') {
    body = `
      <div class="card table-wrap">
        <table>
          <thead><tr><th>نام کاربری</th><th>ایمیل</th><th>نقش</th><th>پلن</th><th>وضعیت</th><th>عملیات</th></tr></thead>
          <tbody>
            ${d.users.map((u) => `
              <tr>
                <td><strong>${esc(u.username)}</strong></td>
                <td dir="ltr">${esc(u.email)}</td>
                <td>${esc(u.role)}</td>
                <td>${esc(u.planId)}</td>
                <td><span class="badge ${u.status === 'active' ? 'badge-green' : 'badge-purple'}">${u.status === 'active' ? 'فعال' : 'مسدود'}</span></td>
                <td>
                  ${u.role !== 'admin' ? `<button class="btn btn-outline btn-sm" onclick="toggleUserStatus('${u.id}', '${u.status === 'active' ? 'suspended' : 'active'}')">${u.status === 'active' ? 'مسدودسازی' : 'فعالسازی'}</button>` : 'مدیر کل'}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  } else if (state.adminTab === 'sites') {
    body = `
      <div class="card table-wrap">
        <table>
          <thead><tr><th>نام سایت</th><th>ساب‌دامنه</th><th>دامنه اختصاصی</th><th>وضعیت</th><th>مشاهده</th></tr></thead>
          <tbody>
            ${d.sites.map((s) => `
              <tr>
                <td>${esc(s.name)}</td>
                <td dir="ltr">${esc(s.slug)}.${esc(d.settings.domain)}</td>
                <td dir="ltr">${esc(s.customDomain || '-')}</td>
                <td>${esc(s.status)}</td>
                <td><a class="btn btn-soft btn-sm" href="/s/${esc(s.slug)}" target="_blank">باز کردن</a></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  } else if (state.adminTab === 'plans') {
    body = `
      <div class="card" style="margin-bottom:18px">
        <h3 style="margin-bottom:10px">افزودن پلن اشتراک جدید</h3>
        <form onsubmit="createPlan(event)" class="row">
          <input class="input" name="name" placeholder="نام پلن" required />
          <input class="input" name="price" type="number" placeholder="قیمت (تومان)" required />
          <input class="input" name="maxSites" type="number" placeholder="سقف سایت" value="10" required />
          <button class="btn btn-primary btn-sm" type="submit">ایجاد پلن</button>
        </form>
      </div>
      <div class="grid grid-3">
        ${d.plans.map((p) => `
          <div class="card">
            <h3>${esc(p.name)}</h3>
            <p>${p.price === 0 ? 'رایگان' : Number(p.price).toLocaleString('fa-IR') + ' تومان'}</p>
            <p style="font-size:12px;color:var(--muted)">سقف سایت: ${p.maxSites}</p>
            <button class="btn btn-danger btn-sm" style="margin-top:10px" onclick="deletePlan('${p.id}')">حذف پلن</button>
          </div>
        `).join('')}
      </div>
    `;
  } else if (state.adminTab === 'settings') {
    body = `
      <div class="card">
        <form onsubmit="saveAdminSettings(event)">
          <div class="row">
            <div class="form-group"><label>نام برند</label><input class="input" name="brandName" value="${esc(d.settings.brandName)}" /></div>
            <div class="form-group"><label>دامنه اصلی</label><input class="input" dir="ltr" name="domain" value="${esc(d.settings.domain)}" /></div>
          </div>
          <div class="form-group"><label>IP سرور VPS (برای رکورد A)</label><input class="input" dir="ltr" name="serverIp" value="${esc(d.settings.serverIp || '')}" /></div>
          <div class="form-group">
            <label>۴ نیم‌سرور اختصاصی (با کاما جدا کنید)</label>
            <input class="input" dir="ltr" name="nameservers" value="${esc((d.settings.nameservers || []).join(', '))}" />
          </div>
          <label style="display:flex;gap:8px;align-items:center;margin-bottom:14px">
            <input type="checkbox" name="cloudflareSsl" ${d.settings.cloudflareSsl ? 'checked' : ''} />
            فعال‌سازی حالت سازگار با SSL کلودفلر
          </label>
          <button class="btn btn-primary" type="submit">ذخیره تنظیمات کل</button>
        </form>
      </div>
    `;
  }

  app.innerHTML = `
    <div class="container app-shell">
      <div class="page-head">
        <div>
          <h2>پنل مدیریت زیرا (Admin)</h2>
          <p style="color:var(--muted);font-size:14px">مدیریت کاربران، سایت‌ها، اشتراک‌ها و ۴ NS اختصاصی</p>
        </div>
        <button class="btn btn-outline" onclick="openDashboard()">بازگشت به پنل کاربری</button>
      </div>
      <div class="tabs">
        <button class="tab-btn ${state.adminTab === 'stats' ? 'active' : ''}" onclick="state.adminTab='stats';render()">آمار کلی</button>
        <button class="tab-btn ${state.adminTab === 'users' ? 'active' : ''}" onclick="state.adminTab='users';render()">مدیریت کاربران</button>
        <button class="tab-btn ${state.adminTab === 'sites' ? 'active' : ''}" onclick="state.adminTab='sites';render()">مدیریت سایت‌ها</button>
        <button class="tab-btn ${state.adminTab === 'plans' ? 'active' : ''}" onclick="state.adminTab='plans';render()">اشتراک‌ها</button>
        <button class="tab-btn ${state.adminTab === 'settings' ? 'active' : ''}" onclick="state.adminTab='settings';render()">تنظیمات و NS</button>
      </div>
      ${body}
    </div>
  `;
}

async function toggleUserStatus(userId, status) {
  await api(`/api/admin/users/${userId}`, { method: 'PATCH', body: JSON.stringify({ status }) });
  toast('وضعیت کاربر بروزرسانی شد');
  openAdmin();
}

async function createPlan(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  await api('/api/admin/plans', {
    method: 'POST',
    body: JSON.stringify({ name: fd.get('name'), price: Number(fd.get('price')), maxSites: Number(fd.get('maxSites')) })
  });
  toast('پلن جدید اضافه شد');
  openAdmin();
}

async function deletePlan(id) {
  await api(`/api/admin/plans/${id}`, { method: 'DELETE' });
  toast('پلن حذف شد');
  openAdmin();
}

async function saveAdminSettings(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const ns = String(fd.get('nameservers') || '').split(',').map((s) => s.trim()).filter(Boolean);
  await api('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({
      brandName: fd.get('brandName'),
      domain: fd.get('domain'),
      serverIp: fd.get('serverIp'),
      cloudflareSsl: fd.get('cloudflareSsl') === 'on',
      nameservers: ns.length === 4 ? ns : undefined
    })
  });
  toast('تنظیمات ذخیره شد');
  state.bootstrap = await api('/api/public/bootstrap');
  openAdmin();
}

init();
