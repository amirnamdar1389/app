/* Portal — SPA engine: routing, API client, rendering, modals, toasts, i18n. */
(function (root, doc) {
  'use strict';

  var PC = root.PC;
  var V = root.PortalViews;

  var state = {
    boot: null,
    me: null,
    booted: false,
    loginTwoFactor: false,
    setup: null,
    secretMode: null,
    peersUi: { query: '', status: '', tag: '', sort: 'newest', selected: [] },
    settingsTab: 'general',
    logsTab: 'audit',
    doctor: null,
    logTail: '',
    secure: location.protocol === 'https:'
  };

  var elements = {};
  var currentView = null;
  var currentViewName = '';
  var renderQueued = false;
  var modalState = null;

  /* ---------------------------------------------------------------- helpers */
  function el(tag, attrs, html) {
    var node = doc.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    if (html !== undefined) node.innerHTML = html;
    return node;
  }

  function applyTheme(theme) {
    var value = theme === 'light' ? 'light' : 'dark';
    doc.documentElement.setAttribute('data-theme', value);
    try { localStorage.setItem('portal-theme', value); } catch (err) { /* ignore */ }
    state.theme = value;
  }

  function applyLanguage(lang) {
    PC.setLang(lang === 'en' ? 'en' : 'fa');
    doc.documentElement.setAttribute('lang', PC.lang());
    doc.documentElement.setAttribute('dir', PC.dir());
    try { localStorage.setItem('portal-lang', PC.lang()); } catch (err) { /* ignore */ }
  }

  /* ------------------------------------------------------------------- api */
  function api(path, options) {
    var opts = options || {};
    var init = {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers: { accept: 'application/json' }
    };
    if (opts.body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    return fetch(path, init).then(function (response) {
      return response.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : {}; } catch (err) { data = { ok: false, error: { message: text.slice(0, 200) } }; }
        if (response.status === 401) {
          state.me = null;
          if (!currentView || !currentView.public) {
            renderLogin();
            throw makeError('unauthorized', PC.t('error.unauthorized'), 401);
          }
        }
        if (!response.ok || (data && data.ok === false)) {
          var error = (data && data.error) || {};
          throw makeError(error.code || 'http_' + response.status, error.message || PC.t('error.generic'), response.status, data);
        }
        return data || {};
      });
    }, function (networkError) {
      throw makeError('network', PC.t('error.network') + ' — ' + networkError.message, 0);
    });
  }

  function makeError(code, message, status, data) {
    var error = new Error(message || code);
    error.code = code;
    error.status = status;
    error.data = data || {};
    return error;
  }

  /* ----------------------------------------------------------------- toasts */
  function toast(message, tone) {
    var host = elements.toasts;
    if (!host) return;
    var node = el('div', { class: 'toast ' + (tone || 'info') },
      '<span class="glyph">' + PC.icon(tone === 'error' ? 'alert' : tone === 'warn' ? 'alert' : 'check', 17) + '</span>' +
      '<div class="grow">' + PC.esc(message) + '</div>');
    host.appendChild(node);
    setTimeout(function () {
      node.style.opacity = '0';
      node.style.transform = 'translateY(6px)';
      node.style.transition = 'opacity .25s, transform .25s';
      setTimeout(function () { node.remove(); }, 260);
    }, tone === 'error' ? 6500 : 3800);
  }

  /* ----------------------------------------------------------------- modals */
  function closeModal() {
    if (!modalState) return;
    modalState.backdrop.remove();
    var resolver = modalState.resolve;
    modalState = null;
    if (resolver) resolver(null);
  }

  function modal(options) {
    closeModal();
    var opts = options || {};
    var backdrop = el('div', { class: 'modal-backdrop' });
    var box = el('div', { class: 'modal' + (opts.wide ? ' wide' : opts.narrow ? ' narrow' : '') });
    box.innerHTML =
      '<div class="modal-head"><h3>' + PC.esc(opts.title || '') + '</h3><div style="flex:1"></div>' +
      '<button class="btn small icon-only ghost" data-close aria-label="' + PC.esc(PC.t('common.close')) + '">' + PC.icon('x', 15) + '</button></div>' +
      '<div class="modal-body">' + (opts.body || '') + '</div>' +
      (opts.footer ? '<div class="modal-foot">' + opts.footer + '</div>' : '');
    backdrop.appendChild(box);
    doc.body.appendChild(backdrop);
    modalState = { backdrop: backdrop, box: box, resolve: opts.resolve };
    backdrop.addEventListener('mousedown', function (event) {
      if (event.target === backdrop) closeModal();
    });
    if (opts.onMount) opts.onMount(box, closeModal);
    var focusable = box.querySelector('input,select,textarea,button');
    if (focusable) focusable.focus();
    return box;
  }

  function confirmDialog(options) {
    var opts = options || {};
    return new Promise(function (resolve) {
      modal({
        title: opts.title || PC.t('common.confirm'),
        narrow: true,
        resolve: resolve,
        body: '<p style="color:var(--text-dim);font-size:13px">' + PC.esc(opts.body || '') + '</p>',
        footer: '<button class="btn ghost" data-close>' + PC.esc(PC.t('common.cancel')) + '</button>' +
          '<button class="btn ' + (opts.danger ? 'danger' : 'primary') + '" data-confirm-yes>' +
          PC.esc(opts.confirmLabel || PC.t('common.confirm')) + '</button>'
      });
      var btn = modalState.box.querySelector('[data-confirm-yes]');
      if (btn) {
        btn.addEventListener('click', function () {
          if (modalState) {
            var resolveModal = modalState.resolve;
            modalState.resolve = null;
            modalState.backdrop.remove();
            modalState = null;
            if (resolveModal) resolveModal(null);
          }
          resolve(true);
        });
      }
      var original = modalState ? modalState.resolve : null;
      if (modalState) {
        modalState.resolve = function (value) { if (original) original(value); if (value !== true) resolve(false); };
      }
    });
  }

  function copyText(value) {
    var text = String(value === undefined || value === null ? '' : value);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    try {
      var area = doc.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      doc.body.appendChild(area);
      area.select();
      var ok = doc.execCommand('copy');
      area.remove();
      return ok;
    } catch (err) {
      toast(PC.t('toast.copied_fail'), 'warn');
      return false;
    }
  }

  /* ---------------------------------------------------------------- routing */
  var ROUTES = [
    { pattern: /^#?\/?$/, name: 'dashboard' },
    { pattern: /^#\/dashboard$/, name: 'dashboard' },
    { pattern: /^#\/peers$/, name: 'peers' },
    { pattern: /^#\/peers\/([^/?#]+)$/, name: 'peer', params: 1 },
    { pattern: /^#\/servers$/, name: 'servers' },
    { pattern: /^#\/settings$/, name: 'settings' },
    { pattern: /^#\/api$/, name: 'api' },
    { pattern: /^#\/logs$/, name: 'logs' },
    { pattern: /^#\/system$/, name: 'system' },
    { pattern: /^#\/insights$/, name: 'insights' },
    { pattern: /^#\/sales$/, name: 'sales' },
    { pattern: /^#\/login$/, name: 'login' },
    { pattern: /^#\/setup$/, name: 'setup' }
  ];

  function parseRoute() {
    var hash = location.hash || '#/dashboard';
    for (var i = 0; i < ROUTES.length; i += 1) {
      var match = hash.match(ROUTES[i].pattern);
      if (match) {
        return { name: ROUTES[i].name, params: ROUTES[i].params ? [match[1]] : [] };
      }
    }
    return { name: 'dashboard', params: [] };
  }

  function go(hash) {
    if (location.hash === hash) {
      render();
      return;
    }
    location.hash = hash;
  }

  /* ------------------------------------------------------------------ shell */
  var NAV = [
    { name: 'dashboard', href: '#/dashboard', icon: 'dashboard', label: 'nav.dashboard', group: 'main' },
    { name: 'peers', href: '#/peers', icon: 'users', label: 'nav.peers', group: 'main' },
    { name: 'servers', href: '#/servers', icon: 'server', label: 'nav.servers', group: 'main' },
    { name: 'system', href: '#/system', icon: 'system', label: 'nav.system', group: 'main' },
    { name: 'insights', href: '#/insights', icon: 'activity', label: 'nav.insights', group: 'main' },
    { name: 'sales', href: '#/sales', icon: 'cash', label: 'nav.sales', group: 'main' },
    { name: 'settings', href: '#/settings', icon: 'settings', label: 'nav.settings', group: 'platform' },
    { name: 'api', href: '#/api', icon: 'api', label: 'nav.api', group: 'platform' },
    { name: 'logs', href: '#/logs', icon: 'logs', label: 'nav.logs', group: 'platform' }
  ];

  function shellHtml(routeName) {
    var boot = state.boot || {};
    var owner = (state.me && state.me.owner) || {};
    var dash = state.dash || {};
    var brand = boot.panelName || 'Portal';
    var count = (dash.counts && dash.counts.peers) || 0;

    var navItems = NAV.map(function (item) {
      var badge = item.name === 'peers' && count ? '<span class="nav-badge">' + PC.num(count) + '</span>' : '';
      return '<a class="nav-item' + (routeName === item.name ? ' active' : '') + '" href="' + item.href + '">' +
        PC.icon(item.icon, 18) + '<span>' + PC.esc(PC.t(item.label)) + '</span>' + badge + '</a>';
    }).join('');

    var modeChip = boot.mode === 'simulate'
      ? '<div class="mode-chip sim"><span class="dot"></span><span class="grow">' + PC.esc(PC.t('dash.mode.simulate')) + '</span></div>'
      : '<div class="mode-chip"><span class="dot"></span><span class="grow">' + PC.esc(PC.t('dash.mode.real')) + '</span></div>';

    return '<div class="app">' +
      '<aside class="sidebar" id="sidebar">' +
      '<div class="brand"><div class="brand-logo"></div><div class="brand-text">' +
      '<div class="brand-name">' + PC.esc(brand) + '</div>' +
      '<div class="brand-sub">' + PC.esc(boot.tagline || PC.t('app.tagline')) + '</div></div></div>' +
      '<nav class="nav">' +
      '<div class="nav-group-label">' + PC.esc(PC.t('nav.group.main')) + '</div>' +
      NAV.filter(function (item) { return item.group === 'main'; }).map(function (item) {
        var badge = item.name === 'peers' && count ? '<span class="nav-badge">' + PC.num(count) + '</span>' : '';
        return '<a class="nav-item' + (routeName === item.name || (routeName === 'peer' && item.name === 'peers') ? ' active' : '') +
          '" href="' + item.href + '">' + PC.icon(item.icon, 18) + '<span>' + PC.esc(PC.t(item.label)) + '</span>' + badge + '</a>';
      }).join('') +
      '<div class="nav-group-label">' + PC.esc(PC.t('nav.group.platform')) + '</div>' +
      NAV.filter(function (item) { return item.group === 'platform'; }).map(function (item) {
        return '<a class="nav-item' + (routeName === item.name ? ' active' : '') + '" href="' + item.href + '">' +
          PC.icon(item.icon, 18) + '<span>' + PC.esc(PC.t(item.label)) + '</span></a>';
      }).join('') +
      '</nav>' +
      '<div class="sidebar-footer">' + modeChip +
      '<div class="owner-chip" data-action="openAccount">' +
      '<div class="avatar">' + PC.esc(PC.initials(owner.name || 'P')) + '</div>' +
      '<div class="meta grow"><div class="name">' + PC.esc(owner.name || '') + '</div>' +
      '<div class="role">' + PC.esc(owner.email || PC.t('common.active')) + '</div></div>' +
      '</div>' +
      '<button class="nav-item" data-action="logout">' + PC.icon('logout', 17) + '<span>' + PC.esc(PC.t('nav.logout')) + '</span></button>' +
      '</div></aside>' +
      '<div class="main">' +
      '<header class="topbar">' +
      '<button class="btn icon-only ghost topbar-burger" data-action="toggleSidebar">' + PC.icon('menu', 18) + '</button>' +
      '<div class="topbar-title"><h1 id="page-title">' + PC.esc(PC.t('dash.title')) + '</h1>' +
      '<span id="page-sub"></span></div>' +
      '<div class="topbar-actions" id="topbar-actions"></div>' +
      '<button class="btn icon-only ghost" data-action="toggleLang" title="' + PC.esc(PC.t('common.language')) + '">' +
      '<b style="font-size:11px">' + (PC.lang() === 'fa' ? 'EN' : 'FA') + '</b></button>' +
      '<button class="btn icon-only ghost" data-action="toggleTheme" title="' + PC.esc(PC.t('common.theme')) + '">' +
      PC.icon(doc.documentElement.getAttribute('data-theme') === 'light' ? 'sun' : 'moon', 17) + '</button>' +
      '</header>' +
      '<main class="content" id="content"><div class="loading-overlay"><div class="spinner"></div><span>' +
      PC.esc(PC.t('common.loading')) + '</span></div></main>' +
      '</div></div>' +
      '<div class="toasts" id="toasts"></div>' +
      (navItems ? '' : '');
  }

  function renderAuth(view) {
    doc.body.innerHTML = view.html(state) + '<div class="toasts" id="toasts"></div>';
    elements = {
      toasts: doc.getElementById('toasts'),
      content: doc.body,
      title: null,
      sub: null,
      actions: null
    };
    currentView = view;
  }

  function renderLogin() {
    state.me = null;
    renderAuth(V.login);
    var input = doc.getElementById('pw');
    if (input) input.focus();
  }

  function renderShell(route) {
    doc.body.innerHTML = shellHtml(route.name);
    elements = {
      toasts: doc.getElementById('toasts'),
      content: doc.getElementById('content'),
      title: doc.getElementById('page-title'),
      sub: doc.getElementById('page-sub'),
      actions: doc.getElementById('topbar-actions'),
      sidebar: doc.getElementById('sidebar')
    };
  }

  /* ------------------------------------------------------------------- ctx */
  var ctx = {
    state: state,
    api: api,
    go: go,
    toast: toast,
    modal: modal,
    closeModal: closeModal,
    confirm: confirmDialog,
    copy: copyText,
    applyTheme: applyTheme,
    applyLanguage: applyLanguage,
    reboot: function () { return boot(); },
    setState: function (patch) {
      Object.keys(patch || {}).forEach(function (key) { state[key] = patch[key]; });
      requestRender();
    },
    reload: function () { return loadAndRender(); },
    secure: state.secure
  };

  /* --------------------------------------------------------------- rendering */
  function requestRender() {
    if (renderQueued) return;
    renderQueued = true;
    (root.requestAnimationFrame || setTimeout)(function () {
      renderQueued = false;
      paint();
    });
  }

  function paint() {
    if (!currentView) return;
    // login / first-run wizard are painted outside the shell — repaint the whole
    // auth screen so state changes (wizard steps) actually show up
    if (currentView.standalone) {
      renderAuth(currentView);
      return;
    }
    var route = parseRoute();
    if (!elements.content) return;
    var html;
    try {
      html = currentView.html(state);
    } catch (err) {
      html = errorPane(err);
      if (root.console) console.error('[portal] render error', err);
    }
    elements.content.innerHTML = html;
    if (elements.title) {
      elements.title.textContent = typeof currentView.title === 'function' ? currentView.title(state) : PC.t('dash.title');
    }
    if (elements.sub) {
      elements.sub.textContent = typeof currentView.subtitle === 'function' ? currentView.subtitle(state) : '';
    }
    if (elements.actions) {
      elements.actions.innerHTML = typeof currentView.toolbar === 'function' ? currentView.toolbar(state) : '';
    }
    manageIntervals(route);
  }

  function errorPane(err) {
    return '<div class="card"><div class="empty"><div class="glyph">' + PC.icon('alert', 24) + '</div>' +
      '<h4>' + PC.esc(PC.t('common.error')) + '</h4><p>' + PC.esc(err && err.message ? err.message : String(err)) + '</p>' +
      '<button class="btn ghost mt-8" data-action="reloadView">' + PC.esc(PC.t('common.retry')) + '</button></div></div>';
  }

  /* light auto-refresh on data-heavy pages */
  var intervalId = null;
  function manageIntervals(route) {
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }
    if (route.name === 'dashboard' || route.name === 'peers') {
      intervalId = setInterval(function () {
        if (doc.hidden) return;
        if (modalState) return;
        loadAndRender(true);
      }, 25000);
    }
  }

  function loadAndRender(background) {
    var route = parseRoute();
    var view = V[route.name];
    if (!view) {
      go('#/dashboard');
      return Promise.resolve();
    }
    currentView = view;
    currentViewName = route.name;

    if (view.public) {
      state.loginTwoFactor = state.loginTwoFactor || false;
      renderAuth(view);
      return Promise.resolve();
    }

    if (!state.me) {
      renderLogin();
      return Promise.resolve();
    }

    if (!elements.content || !doc.getElementById('content')) renderShell(route);
    if (!background && elements.content) {
      elements.content.innerHTML = '<div class="loading-overlay"><div class="spinner"></div><span>' +
        PC.esc(PC.t('common.loading')) + '</span></div>';
    }
    if (view.title && elements.title) elements.title.textContent = view.title(state);
    if (view.subtitle && elements.sub) elements.sub.textContent = view.subtitle(state);

    var loader = view.load ? view.load(ctx, route.params[0]) : Promise.resolve();
    return Promise.resolve(loader).then(function () {
      paint();
    }).catch(function (err) {
      if (err && err.code === 'unauthorized') return null;
      if (elements.content) elements.content.innerHTML = errorPane(err);
      if (root.console) console.error('[portal] load error', err);
      return null;
    });
  }

  /* ------------------------------------------------------------ event wiring */
  function serializeForm(form) {
    var data = {};
    var entries = new FormData(form);
    entries.forEach(function (value, key) {
      if (data[key] !== undefined) {
        if (!Array.isArray(data[key])) data[key] = [data[key]];
        data[key].push(value);
      } else {
        data[key] = value;
      }
    });
    Array.prototype.forEach.call(form.querySelectorAll('input[type="checkbox"]'), function (input) {
      data[input.name] = input.checked ? 'on' : 'off';
    });
    return data;
  }

  function runAction(actionName, node, event) {
    var view = currentView;
    var action = view && view.actions ? view.actions[actionName] : null;
    if (!action) {
      if (root.console) console.warn('[portal] unknown action', actionName);
      return;
    }
    var result;
    try {
      result = action(ctx, node, event);
    } catch (err) {
      toast(err.message || PC.t('error.generic'), 'error');
      return;
    }
    if (result && typeof result.then === 'function') {
      result.catch(function (err) {
        if (err && err.code === 'unauthorized') return;
        toast(err && err.message ? err.message : PC.t('error.generic'), 'error');
        if (root.console) console.error('[portal] action error', err);
      });
    }
  }

  function submitForm(form) {
    var name = form.getAttribute('data-form');
    var data = serializeForm(form);
    var view = currentView;
    var action = view && view.actions ? view.actions[name] : null;
    if (!action) {
      if (root.console) console.warn('[portal] unknown form action', name);
      return;
    }
    var event = { target: form, form: form, data: data };
    var result;
    try {
      result = action(ctx, data, event);
    } catch (err) {
      toast(err.message || PC.t('error.validation'), 'error');
      return;
    }
    if (result && typeof result.then === 'function') {
      result.catch(function (err) {
        if (err && err.code === 'unauthorized') return;
        toast(err && err.message ? err.message : PC.t('error.generic'), 'error');
        if (root.console) console.error('[portal] form error', err);
      });
    }
  }

  function handleClick(event) {
    var node = event.target.closest('[data-action],[data-close],[data-confirm-yes],[data-copy],[data-copy-value],[data-submit],[data-switch]');
    if (!node) return;

    if (node.hasAttribute('data-close')) {
      event.preventDefault();
      closeModal();
      return;
    }
    if (node.hasAttribute('data-confirm-yes')) {
      return; // handled by confirm dialog
    }
    if (node.hasAttribute('data-copy') && !node.hasAttribute('data-action')) {
      event.preventDefault();
      copyText(node.getAttribute('data-copy')).then(function (ok) {
        if (ok !== false) toast(PC.t('toast.copied'), 'ok');
      });
      return;
    }
    if (node.hasAttribute('data-switch')) {
      event.preventDefault();
      var on = node.classList.toggle('on');
      var field = node.parentElement.querySelector('input[type="hidden"]');
      if (field) field.value = on ? '1' : '0';
      node.setAttribute('aria-checked', on ? 'true' : 'false');
      return;
    }
    if (node.hasAttribute('data-submit')) {
      event.preventDefault();
      var form = doc.getElementById(node.getAttribute('data-submit'));
      if (form) {
        if (typeof form.reportValidity === 'function' && !form.reportValidity()) return;
        submitForm(form);
      }
      return;
    }
    var actionName = node.getAttribute('data-action');
    if (!actionName) return;
    if (actionName === 'toggleSidebar') {
      var sidebar = doc.getElementById('sidebar');
      if (sidebar) sidebar.classList.toggle('open');
      return;
    }
    if (actionName === 'toggleTheme') {
      applyTheme(doc.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light');
      requestRender();
      return;
    }
    if (actionName === 'toggleLang') {
      applyLanguage(PC.lang() === 'fa' ? 'en' : 'fa');
      renderShell(parseRoute());
      paint();
      return;
    }
    if (actionName === 'reloadView') {
      loadAndRender();
      return;
    }
    if (actionName === 'logout') {
      api('/api/logout', { method: 'POST' }).then(function () {
        state.me = null;
        go('#/login');
        renderLogin();
      }, function () { renderLogin(); });
      return;
    }
    if (actionName === 'openAccount') {
      go('#/settings');
      return;
    }
    event.preventDefault();
    runAction(actionName, node, event);
  }

  function handleSubmit(event) {
    var form = event.target;
    if (!form || form.tagName !== 'FORM') return;
    var name = form.getAttribute('data-form');
    if (!name) return;
    event.preventDefault();
    submitForm(form);
  }

  function handleChange(event) {
    var target = event.target;
    if (!target) return;

    if (target.hasAttribute('data-select')) {
      var id = target.getAttribute('data-select');
      var selected = (state.peersUi.selected || []).slice();
      var index = selected.indexOf(id);
      if (target.checked && index === -1) selected.push(id);
      if (!target.checked && index !== -1) selected.splice(index, 1);
      state.peersUi.selected = selected;
      requestRender();
      return;
    }
    if (target.getAttribute('data-role') === 'select-all') {
      var peers = ((state.peers || {}).peers) || [];
      state.peersUi.selected = target.checked ? peers.map(function (peer) { return peer.id; }) : [];
      requestRender();
      return;
    }
    var role = target.getAttribute('data-role');
    if (role === 'peer-status' || role === 'peer-tag' || role === 'peer-sort') {
      var key = role === 'peer-status' ? 'status' : role === 'peer-tag' ? 'tag' : 'sort';
      state.peersUi[key] = target.value;
      state.peersUi.selected = [];
      loadAndRender();
    }
  }

  var searchTimer = null;
  function handleInput(event) {
    var target = event.target;
    if (!target || target.getAttribute('data-role') !== 'peer-search') return;
    state.peersUi.query = target.value;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      var active = doc.activeElement;
      var cursor = active && active.selectionStart;
      loadAndRender(true).then(function () {
        var input = doc.querySelector('[data-role="peer-search"]');
        if (input) {
          input.focus();
          if (cursor !== null && cursor !== undefined) {
            try { input.setSelectionRange(cursor, cursor); } catch (err) { /* ignore */ }
          }
        }
      });
    }, 320);
  }

  function paletteItems() {
    const items = NAV.map((item) => ({
      label: PC.t(item.label), hint: item.href, icon: item.icon, run: () => go(item.href),
    }));
    items.push(
      { label: PC.t('cmd.new_peer'), hint: 'N', icon: 'plus', run: () => { location.hash = '#/peers'; setTimeout(() => { const btn = doc.querySelector('[data-action="openCreate"]'); if (btn) btn.click(); }, 220); } },
      { label: PC.t('cmd.refresh'), hint: 'R', icon: 'rotate', run: () => loadAndRender(true) },
      { label: PC.t('cmd.theme'), hint: '', icon: 'zap', run: () => { const next = (state.theme === 'dark' ? 'light' : 'dark'); applyTheme(next); try { localStorage.setItem('portal-theme', next); } catch (err) { /* ignore */ } paint(); } },
      { label: PC.t('cmd.lang'), hint: '', icon: 'globe', run: () => { const next = PC.lang() === 'fa' ? 'en' : 'fa'; applyLanguage(next); try { localStorage.setItem('portal-lang', next); } catch (err) { /* ignore */ } paint(); } },
      { label: PC.t('cmd.doctor'), hint: '', icon: 'shield', run: () => go('#/system') },
      { label: PC.t('cmd.logout'), hint: '', icon: 'logout', run: () => api('/api/logout', { method: 'POST' }).then(() => location.reload()) },
    );
    return items;
  }

  function openPalette() {
    if (modalState) closeModal();
    const items = paletteItems();
    let index = 0;
    const wrap = doc.createElement('div');
    wrap.className = 'palette-backdrop';
    wrap.innerHTML = '<div class="palette" role="dialog" aria-label="' + PC.esc(PC.t('cmd.title')) + '">' +
      '<input class="palette-input" placeholder="' + PC.esc(PC.t('cmd.search')) + '" aria-label="search">' +
      '<div class="palette-list"></div></div>';
    doc.body.appendChild(wrap);
    const input = wrap.querySelector('.palette-input');
    const list = wrap.querySelector('.palette-list');
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      const filtered = items.filter((item) => !q || item.label.toLowerCase().includes(q));
      if (!filtered.length) { list.innerHTML = '<div class="palette-empty">' + PC.esc(PC.t('cmd.empty')) + '</div>'; return; }
      index = Math.min(index, filtered.length - 1);
      list.innerHTML = filtered.map((item, i) => '<button class="palette-item' + (i === index ? ' active' : '') + '" data-i="' + i + '">' +
        PC.icon(item.icon, 15) + '<span class="grow">' + PC.esc(item.label) + '</span>' +
        (item.hint ? '<kbd>' + PC.esc(item.hint) + '</kbd>' : '') + '</button>').join('');
      list.querySelectorAll('.palette-item').forEach((button, i) => {
        button.addEventListener('click', () => { closePalette(); filtered[i].run(); });
        button.addEventListener('mouseenter', () => { index = i; draw(); });
      });
    };
    const closePalette = () => {
      doc.removeEventListener('keydown', onKey, true);
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      wrap.__open = false;
    };
    const onKey = (event) => {
      const filtered = items.filter((item) => !input.value.trim() || item.label.toLowerCase().includes(input.value.trim().toLowerCase()));
      if (event.key === 'Escape') { event.preventDefault(); closePalette(); return; }
      if (event.key === 'ArrowDown') { event.preventDefault(); index = Math.min(filtered.length - 1, index + 1); draw(); return; }
      if (event.key === 'ArrowUp') { event.preventDefault(); index = Math.max(0, index - 1); draw(); return; }
      if (event.key === 'Enter') {
        event.preventDefault();
        const choice = filtered[index];
        closePalette();
        if (choice) choice.run();
      }
    };
    wrap.addEventListener('mousedown', (event) => { if (event.target === wrap) closePalette(); });
    input.addEventListener('input', () => { index = 0; draw(); });
    doc.addEventListener('keydown', onKey, true);
    wrap.__open = true;
    draw();
    setTimeout(() => input.focus(), 20);
    return wrap;
  }

  function handleKeydown(event) {
    const meta = event.ctrlKey || event.metaKey;
    if (meta && String(event.key).toLowerCase() === 'k') {
      const open = doc.querySelector('.palette-backdrop');
      event.preventDefault();
      if (open) return;
      if (state.me) openPalette();
      return;
    }
    if (event.key === 'Escape' && modalState) closeModal();
    if (event.key === 'Enter' || event.key === ' ') {
      var target = event.target;
      if (target && target.hasAttribute && target.hasAttribute('data-switch')) {
        event.preventDefault();
        target.click();
      }
    }
  }

  /* ------------------------------------------------------------------- boot */
  var listenersBound = false;
  var listenersBound2 = false;

  function boot() {
    try { state.theme = localStorage.getItem('portal-theme') || 'dark'; } catch (err) { state.theme = 'dark'; }
    applyTheme(state.theme);
    try {
      var savedLang = localStorage.getItem('portal-lang');
      if (savedLang) PC.setLang(savedLang);
    } catch (err) { /* ignore */ }
    doc.documentElement.setAttribute('lang', PC.lang());
    doc.documentElement.setAttribute('dir', PC.dir());

    if (!listenersBound) {
      listenersBound = true;
      doc.addEventListener('click', handleClick, true);
      doc.addEventListener('submit', handleSubmit, true);
      doc.addEventListener('change', handleChange, true);
      doc.addEventListener('input', handleInput, true);
      doc.addEventListener('keydown', handleKeydown);
    }

    var bootChain = api('/api/bootstrap').then(function (data) {
      state.boot = data;
      state.booted = true;
      if (!localStorage.getItem('portal-lang') && data.language) applyLanguage(data.language);
      if (!localStorage.getItem('portal-theme') && data.theme) applyTheme(data.theme);
      if (data.setupRequired) {
        currentView = V.setup;
        currentViewName = 'setup';
        renderAuth(V.setup);
        return null;
      }
      return api('/api/me').then(function (me) {
        state.me = me;
        if (me.settings && me.settings.language) applyLanguage(PC.lang());
        return goDestination();
      }, function () {
        renderLogin();
        return null;
      });
    }).catch(function (err) {
      doc.body.innerHTML = '<div class="auth-main" style="min-height:100vh"><div class="card" style="max-width:460px">' +
        '<div class="empty"><div class="glyph">' + PC.icon('alert', 26) + '</div>' +
        '<h4>' + PC.esc(PC.t('error.network')) + '</h4><p>' + PC.esc(err.message) + '</p>' +
        '<button class="btn primary mt-8" onclick="location.reload()">' + PC.esc(PC.t('common.retry')) + '</button></div></div></div>';
    });

    if (!listenersBound2) {
      listenersBound2 = true;
      root.addEventListener('hashchange', function () {
      if (!state.me && !state.booted) return;
      if (!state.me && state.boot && (!state.boot.setupRequired)) {
        var route = parseRoute();
        if (route.name !== 'login' && route.name !== 'setup') {
          renderLogin();
          return;
        }
      }
        loadAndRender();
        var sidebar = doc.getElementById('sidebar');
        if (sidebar) sidebar.classList.remove('open');
      });
    }
    return bootChain;
  }

  function goDestination() {
    var route = parseRoute();
    if (route.name === 'login' || route.name === 'setup') {
      location.hash = '#/dashboard';
      return loadAndRender();
    }
    renderShell(route);
    return loadAndRender();
  }

  root.PortalApp = { state: state, api: api, boot: boot, go: go, toast: toast, palette: openPalette };

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, document));
