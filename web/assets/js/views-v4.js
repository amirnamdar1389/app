/* Portal 4.0 — «فروش و زیرساخت»: فروش‌بات، کارت‌به‌کارت، wg-easy، گواهی، توکن‌های تخصصی. */
(function (root) {
  'use strict';

  var V = root.PortalViews = root.PortalViews || {};
  var PC = root.PC;
  var esc = PC.esc;
  var t = PC.t;

  function tabButton(state, key, labelKey) {
    var active = (state.salesTab || 'overview') === key;
    return '<button class="btn small ' + (active ? 'primary' : 'ghost') + '" data-action="salesTab" data-tab="' + key + '">' +
      esc(t(labelKey)) + '</button>';
  }

  function statCard(icon, value, label, sub) {
    return '<div class="stat"><div class="glyph">' + PC.icon(icon, 20) + '</div><div class="grow">' +
      '<div class="value">' + esc(value) + '</div><div class="label">' + esc(label) + '</div>' +
      (sub ? '<div class="label mono-sm">' + esc(sub) + '</div>' : '') + '</div></div>';
  }

  function money(value) {
    return Number(value || 0).toLocaleString('fa-IR');
  }

  function pill(text, tone) {
    return '<span class="pill ' + (tone || 'muted') + '">' + esc(text) + '</span>';
  }

  function field(label, name, value, opts) {
    opts = opts || {};
    return '<label class="field"><span>' + esc(label) + '</span>' +
      '<input type="' + (opts.type || 'text') + '" name="' + esc(name) + '" value="' + esc(value === undefined || value === null ? '' : value) + '"' +
      (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : '') +
      (opts.required ? ' required' : '') + (opts.step ? ' step="' + opts.step + '"' : '') +
      (opts.min !== undefined ? ' min="' + opts.min + '"' : '') + '></label>';
  }

  function select(label, name, value, options) {
    var rows = options.map(function (option) {
      return '<option value="' + esc(option.value) + '"' + (String(option.value) === String(value) ? ' selected' : '') + '>' + esc(option.label) + '</option>';
    }).join('');
    return '<label class="field"><span>' + esc(label) + '</span><select name="' + esc(name) + '">' + rows + '</select></label>';
  }

  function empty(text) {
    return '<div class="empty-state"><div class="muted">' + esc(text) + '</div></div>';
  }

  /* ------------------------------------------------------------- overview */
  function overviewHtml(state) {
    var data = state.sales || {};
    var stats = data.stats || {};
    var cert = state.certbot || {};
    var servers = ((state.servers || {}).servers) || [];
    var remote = servers.filter(function (server) { return (server.backend || 'local') === 'wgeasy'; });
    var tokens = ((state.tokens || {}).tokens) || [];
    var pending = (data.orders || []).filter(function (order) { return order.status === 'pending'; });

    var pendingRows = pending.slice(0, 5).map(function (order) {
      return '<div class="list-item"><div class="grow"><div class="title">' + esc(order.id) + '</div>' +
        '<div class="sub mono-sm">' + esc((order.planSnapshot || {}).name || order.kind) + ' · ' + esc(money(order.amount)) + ' ' + esc(order.currency || '') + '</div></div>' +
        '<button class="btn small primary" data-action="approveOrder" data-id="' + esc(order.id) + '">' + esc(t('sales.approve')) + '</button>' +
        '<button class="btn small ghost" data-action="rejectOrder" data-id="' + esc(order.id) + '">' + esc(t('sales.reject')) + '</button></div>';
    }).join('') || empty(t('sales.no_pending'));

    var serverRows = servers.map(function (server) {
      var backend = server.backend || 'local';
      return '<div class="list-item">' + pill(backend === 'wgeasy' ? 'wg-easy' : 'local', backend === 'wgeasy' ? 'ok' : 'muted') +
        '<div class="grow"><div class="title">' + esc(server.name) + '</div>' +
        '<div class="sub mono-sm">' + esc((server.status && server.status.up) ? t('sales.up') : t('sales.down')) + ' · ' + esc(server.peers) + ' ' + esc(t('nav.peers')) + '</div></div>' +
        (backend === 'wgeasy' ? '<button class="btn small ghost" data-action="importWgEasy" data-id="' + esc(server.id) + '">' + esc(t('sales.import')) + '</button>' : '') +
        '</div>';
    }).join('') || empty(t('sales.no_servers'));

    return '<div class="stack">' +
      '<div class="cards">' +
      statCard('cash', money(stats.revenueTotal) + ' ' + (stats.currency || ''), t('sales.revenue_total')) +
      statCard('chart', money(stats.revenueToday), t('sales.revenue_today')) +
      statCard('users', money(stats.customers), t('sales.customers')) +
      statCard('pending', money(stats.pending), t('sales.pending_count')) +
      '</div>' +
      '<div class="grid-2">' +
      '<section class="card"><div class="card-head"><h3>' + esc(t('sales.bot_status')) + '</h3></div>' +
      '<div class="card-body stack">' +
      '<div class="list-item">' + pill(data.settings && data.settings.hasToken ? t('sales.token_set') : t('sales.token_missing'), data.settings && data.settings.hasToken ? 'ok' : 'warn') +
      '<div class="grow"><div class="title">' + esc((data.settings || {}).botName || '—') + '</div>' +
      '<div class="sub mono-sm">' + esc((data.settings || {}).webhookUrl || t('sales.webhook_unset')) + '</div></div></div>' +
      (data.settings && data.settings.lastError ? '<div class="callout danger mono-sm">' + esc(data.settings.lastError) + '</div>' : '') +
      '<div class="row wrap"><button class="btn small primary" data-action="salesTab" data-tab="bot">' + esc(t('sales.configure_bot')) + '</button>' +
      '<button class="btn small ghost" data-action="salesTab" data-tab="orders">' + esc(t('sales.orders')) + '</button></div>' +
      '</div></section>' +
      '<section class="card"><div class="card-head"><h3>' + esc(t('sales.cert_title')) + '</h3></div><div class="card-body stack">' +
      '<div class="list-item">' + pill(cert.domain || 'app.zirra.ir', 'ok') + '<div class="grow"><div class="title">' + esc(cert.issuer || t('sales.cert_none')) + '</div>' +
      '<div class="sub mono-sm">' + esc(cert.expiresAt || '—') + '</div></div></div>' +
      '<div class="row wrap"><button class="btn small primary" data-action="salesTab" data-tab="cert">' + esc(t('sales.cert_manage')) + '</button></div>' +
      '</div></section>' +
      '</div>' +
      '<div class="grid-2">' +
      '<section class="card"><div class="card-head"><h3>' + esc(t('sales.pending_receipts')) + '</h3></div><div class="card-body stack">' + pendingRows + '</div></section>' +
      '<section class="card"><div class="card-head"><h3>' + esc(t('sales.servers')) + '</h3>' +
      '<button class="btn small ghost" data-action="salesTab" data-tab="servers">' + esc(t('sales.backends')) + '</button></div>' +
      '<div class="card-body stack">' + serverRows + '</div></section>' +
      '</div>' +
      '<div class="muted mono-sm">' + esc(t('sales.tokens_active')) + ': ' + esc(tokens.filter(function (token) { return !token.revoked; }).length) +
      ' · ' + esc(t('sales.remote_servers')) + ': ' + esc(remote.length) + '</div>' +
      '</div>';
  }

  /* --------------------------------------------------------------- orders */
  function ordersHtml(state) {
    var orders = ((state.sales || {}).orders) || [];
    var statusTone = { approved: 'ok', pending: 'warn', rejected: 'danger', awaiting_payment: 'muted', cancelled: 'muted' };
    var rows = orders.map(function (order) {
      return '<tr><td class="mono-sm">' + esc(order.id) + '</td>' +
        '<td>' + esc((order.planSnapshot || {}).name || order.kind) + '</td>' +
        '<td>' + esc(order.customer || order.userId) + '</td>' +
        '<td class="mono-sm">' + esc(money(order.amount)) + '</td>' +
        '<td>' + pill(order.status, statusTone[order.status] || 'muted') + '</td>' +
        '<td>' + (order.status === 'pending'
          ? '<button class="btn small primary" data-action="approveOrder" data-id="' + esc(order.id) + '">' + esc(t('sales.approve')) + '</button>' +
            '<button class="btn small ghost" data-action="rejectOrder" data-id="' + esc(order.id) + '">' + esc(t('sales.reject')) + '</button>'
          : '—') + '</td></tr>';
    }).join('');
    return '<section class="card"><div class="card-head"><h3>' + esc(t('sales.orders')) + '</h3></div>' +
      '<div class="card-body">' + (rows
        ? '<table class="table"><thead><tr><th>' + esc(t('sales.order_id')) + '</th><th>' + esc(t('sales.plan')) + '</th><th>' + esc(t('sales.customer')) +
          '</th><th>' + esc(t('sales.amount')) + '</th><th>' + esc(t('sales.status')) + '</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>'
        : empty(t('sales.no_orders'))) + '</div></section>';
  }

  /* ---------------------------------------------------------------- plans */
  function plansHtml(state) {
    var plans = ((state.sales || {}).plans) || [];
    var rows = plans.map(function (plan) {
      return '<tr><td>' + esc(plan.name) + '</td><td class="mono-sm">' + esc(plan.days) + '</td>' +
        '<td class="mono-sm">' + esc(Math.round((plan.quotaBytes || 0) / 1073741824)) + ' GB</td>' +
        '<td class="mono-sm">' + esc(money(plan.price)) + '</td>' +
        '<td>' + pill(plan.active === false ? t('sales.inactive') : t('sales.active'), plan.active === false ? 'muted' : 'ok') + '</td>' +
        '<td><button class="btn small ghost" data-action="togglePlan" data-id="' + esc(plan.id) + '" data-active="' + (plan.active === false ? '1' : '0') + '">' +
        esc(plan.active === false ? t('sales.activate') : t('sales.deactivate')) + '</button>' +
        '<button class="btn small ghost" data-action="deletePlan" data-id="' + esc(plan.id) + '">' + esc(t('common.delete')) + '</button></td></tr>';
    }).join('');

    return '<div class="grid-2">' +
      '<section class="card"><div class="card-head"><h3>' + esc(t('sales.plans')) + '</h3></div><div class="card-body">' +
      (rows ? '<table class="table"><thead><tr><th>' + esc(t('sales.plan')) + '</th><th>' + esc(t('sales.days')) + '</th><th>' + esc(t('sales.quota')) +
        '</th><th>' + esc(t('sales.price')) + '</th><th>' + esc(t('sales.status')) + '</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>'
        : empty(t('sales.no_plans'))) + '</div></section>' +
      '<section class="card"><div class="card-head"><h3>' + esc(t('sales.new_plan')) + '</h3></div><div class="card-body">' +
      '<form data-form="createPlan" class="stack">' +
      field(t('sales.plan_name'), 'name', '', { required: true, placeholder: t('sales.plan_name_hint') }) +
      field(t('sales.days'), 'days', 30, { type: 'number', min: 1 }) +
      field(t('sales.quota'), 'quotaGb', 50, { type: 'number', min: 0 }) +
      field(t('sales.price'), 'price', 100000, { type: 'number', min: 0 }) +
      field(t('sales.devices'), 'devices', 1, { type: 'number', min: 1 }) +
      '<button class="btn primary" type="submit">' + esc(t('sales.create_plan')) + '</button>' +
      '</form></div></section></div>';
  }

  /* ------------------------------------------------------------ customers */
  function customersHtml(state) {
    var customers = ((state.sales || {}).customers) || [];
    var rows = customers.map(function (row) {
      return '<tr><td>' + esc(row.firstName || '—') + '</td><td class="mono-sm">' + esc(row.username ? '@' + row.username : row.id) + '</td>' +
        '<td class="mono-sm">' + esc(money(row.balance)) + '</td><td class="mono-sm">' + esc((row.peerIds || []).length) + '</td>' +
        '<td class="mono-sm">' + esc(money(row.spent)) + '</td>' +
        '<td>' + pill(row.blocked ? t('sales.blocked') : t('sales.active'), row.blocked ? 'danger' : 'ok') + '</td>' +
        '<td><button class="btn small ghost" data-action="toggleCustomer" data-id="' + esc(row.id) + '" data-blocked="' + (row.blocked ? '0' : '1') + '">' +
        esc(row.blocked ? t('sales.unblock') : t('sales.block')) + '</button></td></tr>';
    }).join('');
    return '<section class="card"><div class="card-head"><h3>' + esc(t('sales.customers')) + '</h3></div><div class="card-body">' +
      (rows ? '<table class="table"><thead><tr><th>' + esc(t('sales.name')) + '</th><th>' + esc(t('sales.customer')) + '</th><th>' + esc(t('sales.balance')) +
        '</th><th>' + esc(t('sales.service_count')) + '</th><th>' + esc(t('sales.spent')) + '</th><th>' + esc(t('sales.status')) + '</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>'
        : empty(t('sales.no_customers'))) + '</div></section>';
  }

  /* ------------------------------------------------------------------ bot */
  function botHtml(state) {
    var settings = (state.sales || {}).settings || {};
    var botSecret = settings.botSecret || '';
    var admins = (settings.admins || []).join(', ');
    return '<div class="grid-2">' +
      '<section class="card"><div class="card-head"><h3>' + esc(t('sales.bot_settings')) + '</h3></div><div class="card-body">' +
      '<form data-form="saveBot" class="stack">' +
      field(t('sales.bot_name'), 'botName', settings.botName, { placeholder: 'zirra_sales_bot' }) +
      field(t('sales.bot_token'), 'botToken', '', { placeholder: settings.hasToken ? '••••••••' : '123456:ABC-DEF…' }) +
      '<div class="muted mono-sm">' + esc(t('sales.bot_token_hint')) + '</div>' +
      field(t('sales.card_number'), 'cardNumber', settings.cardNumber, { placeholder: '6037-9911-…' }) +
      field(t('sales.card_holder'), 'cardHolder', settings.cardHolder) +
      field(t('sales.admins'), 'admins', admins, { placeholder: '123456789, 987654321' }) +
      field(t('sales.support_username'), 'supportUsername', settings.supportUsername, { placeholder: 'zirra_support' }) +
      field(t('sales.currency'), 'currency', settings.currency || 'تومان') +
      '<label class="check"><input type="checkbox" name="enabled"' + (settings.enabled ? ' checked' : '') + '> ' + esc(t('sales.bot_enabled')) + '</label>' +
      '<label class="check"><input type="checkbox" name="trialEnabled"' + (settings.trialEnabled ? ' checked' : '') + '> ' + esc(t('sales.trial_enabled')) + '</label>' +
      '<div class="row" style="gap:10px">' + field(t('sales.trial_days'), 'trialDays', settings.trialDays || 3, { type: 'number', min: 1 }) +
      field(t('sales.trial_quota'), 'trialQuotaGb', Math.round((settings.trialQuotaBytes || 0) / 1073741824), { type: 'number', min: 1 }) + '</div>' +
      '<button class="btn primary" type="submit">' + esc(t('common.save')) + '</button>' +
      '</form></div></section>' +
      '<div class="stack">' +
      '<section class="card"><div class="card-head"><h3>' + esc(t('sales.bot_connection')) + '</h3></div><div class="card-body stack">' +
      '<div class="list-item">' + pill(settings.hasToken ? t('sales.token_set') : t('sales.token_missing'), settings.hasToken ? 'ok' : 'warn') +
      '<div class="grow"><div class="title mono-sm">' + esc(settings.webhookUrl || t('sales.webhook_unset')) + '</div></div></div>' +
      '<div class="muted mono-sm">' + esc(t('sales.webhook_path')) + ': <code>/tg/' + esc(botSecret) + '</code></div>' +
      '<div class="row wrap">' +
      '<button class="btn small primary" data-action="testBot">' + esc(t('sales.test_bot')) + '</button>' +
      '<button class="btn small" data-action="registerWebhook">' + esc(t('sales.register_webhook')) + '</button>' +
      '<button class="btn small ghost" data-action="rotateWebhook">' + esc(t('sales.rotate_secret')) + '</button>' +
      '</div></div></section>' +
      '<section class="card"><div class="card-head"><h3>' + esc(t('sales.coupons')) + '</h3></div><div class="card-body stack">' +
      '<form data-form="createCoupon" class="row wrap" style="align-items:flex-end;gap:8px">' +
      field(t('sales.coupon_code'), 'code', '', { required: true, placeholder: 'NOWRUZ' }) +
      field(t('sales.coupon_percent'), 'percent', 20, { type: 'number', min: 1 }) +
      field(t('sales.coupon_max'), 'maxUses', 0, { type: 'number', min: 0 }) +
      '<button class="btn small primary" type="submit">' + esc(t('common.create')) + '</button></form>' +
      ((((state.sales || {}).coupons) || []).map(function (coupon) {
        return '<div class="list-item">' + pill(coupon.code, 'ok') + '<div class="grow"><div class="sub mono-sm">' +
          esc(coupon.percent) + '٪ · ' + esc(coupon.uses) + '/' + esc(coupon.maxUses || '∞') + '</div></div></div>';
      }).join('') || empty(t('sales.no_coupons'))) +
      '</div></section></div></div>';
  }

  /* --------------------------------------------------------------- certbot */
  function certHtml(state) {
    var cert = state.certbot || {};
    var checks = ((state.certPreflight || {}).checks) || [];
    var warnings = ((state.certPreflight || {}).warnings) || [];
    var detected = cert.detected || {};
    var domains = (cert.certificate && cert.certificate.domains) || [];
    var checkRows = checks.map(function (check) {
      return '<div class="list-item">' + pill(check.ok ? t('sales.pass') : t('sales.warn'), check.ok ? 'ok' : 'warn') +
        '<div class="grow"><div class="title">' + esc(check.name) + '</div><div class="sub mono-sm">' + esc(check.message) + '</div></div></div>';
    }).join('');

    return '<div class="stack">' +
      (warnings.length ? '<div class="callout warn"><strong>' + esc(t('sales.cert_warnings')) + '</strong><ul>' +
        warnings.map(function (warning) { return '<li>' + esc(warning) + '</li>'; }).join('') + '</ul></div>' : '') +
      '<div class="grid-2">' +
      '<section class="card"><div class="card-head"><h3>' + esc(t('sales.cert_settings')) + '</h3></div><div class="card-body">' +
      '<form data-form="saveCert" class="stack">' +
      field(t('sales.domain'), 'domain', cert.domain || 'app.zirra.ir', { required: true }) +
      '<div class="muted mono-sm">' + esc(t('sales.domain_hint')) + '</div>' +
      field(t('sales.email'), 'email', cert.email, { type: 'email', placeholder: 'admin@zirra.ir' }) +
      select(t('sales.challenge'), 'method', cert.method || 'http', [
        { value: 'http', label: t('sales.method_http') },
        { value: 'dns', label: t('sales.method_dns') },
        { value: 'selfsigned', label: t('sales.method_self') },
      ]) +
      field(t('sales.dns_provider'), 'dnsProvider', cert.dnsProvider, { placeholder: 'cloudflare' }) +
      field(t('sales.credentials_file'), 'credentialsFile', cert.credentialsFile, { placeholder: '/etc/letsencrypt/cloudflare.ini' }) +
      field(t('sales.webroot'), 'webroot', cert.webroot, { placeholder: '/var/www/html' }) +
      '<label class="check"><input type="checkbox" name="staging"' + (cert.staging ? ' checked' : '') + '> ' + esc(t('sales.staging')) + '</label>' +
      '<button class="btn primary" type="submit">' + esc(t('common.save')) + '</button>' +
      '</form></div></section>' +
      '<div class="stack">' +
      '<section class="card"><div class="card-head"><h3>' + esc(t('sales.cert_state')) + '</h3></div><div class="card-body stack">' +
      '<div class="list-item">' + pill(cert.domain || 'app.zirra.ir', 'ok') + '<div class="grow"><div class="title">' + esc(cert.issuer || t('sales.cert_none')) + '</div>' +
      '<div class="sub mono-sm">' + esc(t('sales.expires')) + ': ' + esc(cert.expiresAt || '—') + '</div></div></div>' +
      (domains.length ? '<div class="muted mono-sm">' + esc(t('sales.cert_domains')) + ': ' + esc(domains.join(', ')) + '</div>' : '') +
      '<div class="muted mono-sm">' + esc(t('sales.certbot_version')) + ': ' + esc(detected.version || (detected.certbot ? '—' : t('sales.not_installed'))) + '</div>' +
      '<div class="row wrap">' +
      '<button class="btn small" data-action="certPreflight">' + esc(t('sales.preflight')) + '</button>' +
      '<button class="btn small primary" data-action="certIssue">' + esc(t('sales.issue')) + '</button>' +
      '<button class="btn small ghost" data-action="certRenew">' + esc(t('sales.renew')) + '</button>' +
      '</div></div></section>' +
      '<section class="card"><div class="card-head"><h3>' + esc(t('sales.preflight')) + '</h3></div><div class="card-body stack">' +
      (checkRows || empty(t('sales.preflight_hint'))) + '</div></section>' +
      '</div></div></div>';
  }

  /* --------------------------------------------------------------- servers */
  function serversTabHtml(state) {
    var servers = ((state.servers || {}).servers) || [];
    var rows = servers.map(function (server) {
      var backend = server.backend || 'local';
      return '<tr><td>' + esc(server.name) + '</td><td>' + pill(backend, backend === 'wgeasy' ? 'ok' : 'muted') + '</td>' +
        '<td class="mono-sm">' + esc(backend === 'wgeasy' ? (server.wgeasy || {}).url : server.endpoint) + '</td>' +
        '<td class="mono-sm">' + esc(server.peers) + '</td>' +
        '<td>' + pill((server.status && server.status.up) ? t('sales.up') : t('sales.down'), (server.status && server.status.up) ? 'ok' : 'danger') + '</td>' +
        '<td>' + (backend === 'wgeasy' ? '<button class="btn small ghost" data-action="importWgEasy" data-id="' + esc(server.id) + '">' + esc(t('sales.import')) + '</button>' : '') + '</td></tr>';
    }).join('');

    return '<div class="stack">' +
      '<section class="card"><div class="card-head"><h3>' + esc(t('sales.server_backends')) + '</h3></div><div class="card-body">' +
      (rows ? '<table class="table"><thead><tr><th>' + esc(t('sales.name')) + '</th><th>' + esc(t('sales.backend')) + '</th><th>' + esc(t('sales.endpoint')) +
        '</th><th>' + esc(t('nav.peers')) + '</th><th>' + esc(t('sales.status')) + '</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>'
        : empty(t('sales.no_servers'))) + '</div></section>' +
      '<section class="card"><div class="card-head"><h3>' + esc(t('sales.connect_wgeasy')) + '</h3></div><div class="card-body">' +
      '<form data-form="connectWgEasy" class="stack">' +
      field(t('sales.server_name'), 'name', '', { required: true, placeholder: 'Remote-EU' }) +
      field(t('sales.wgeasy_url'), 'url', '', { required: true, placeholder: 'https://wg.example.com' }) +
      field(t('sales.wgeasy_token'), 'token', '', { placeholder: t('sales.wgeasy_token_hint') }) +
      field(t('sales.wgeasy_password'), 'password', '', { type: 'password' }) +
      '<div class="row" style="gap:10px">' + field(t('sales.iface'), 'iface', 'wg-remote') + field(t('sales.listen_port'), 'listenPort', 51821, { type: 'number', min: 1 }) + '</div>' +
      '<label class="check"><input type="checkbox" name="insecure" checked> ' + esc(t('sales.wgeasy_insecure')) + '</label>' +
      '<div class="row wrap">' +
      '<button class="btn ghost" type="button" data-action="testWgEasy">' + esc(t('sales.test_connection')) + '</button>' +
      '<button class="btn primary" type="submit">' + esc(t('sales.add_remote')) + '</button>' +
      '</div>' +
      (((state.wgEasyTest || {}).clients !== undefined)
        ? '<div class="callout ok mono-sm">' + esc(t('sales.connected')) + ' · ' + esc(state.wgEasyTest.clients) + ' ' + esc(t('nav.peers')) + ' · ' + esc(state.wgEasyTest.latencyMs) + ' ms</div>'
        : '') +
      '</form></div></section></div>';
  }

  /* ---------------------------------------------------------------- tokens */
  function tokensHtml(state) {
    var data = state.tokens || {};
    var scopes = data.scopes || {};
    var tokens = data.tokens || [];
    var rows = tokens.map(function (token) {
      return '<tr><td>' + esc(token.name) + '</td><td class="mono-sm">' + esc(token.prefix) + '…</td>' +
        '<td class="mono-sm">' + esc((token.scopes || []).join(', ')) + '</td>' +
        '<td class="mono-sm">' + esc(token.lastUsed ? new Date(token.lastUsed * 1000).toLocaleDateString('fa-IR') : '—') + '</td>' +
        '<td>' + pill(token.revoked ? t('sales.revoked') : t('sales.active'), token.revoked ? 'danger' : 'ok') + '</td>' +
        '<td>' + (token.revoked ? '—' : '<button class="btn small ghost" data-action="revokeToken" data-id="' + esc(token.id) + '">' + esc(t('sales.revoke')) + '</button>') + '</td></tr>';
    }).join('');

    var boxes = Object.keys(scopes).map(function (scope) {
      return '<label class="check"><input type="checkbox" name="scope" value="' + esc(scope) + '"> ' +
        '<span class="mono-sm">' + esc(scope) + '</span> <span class="muted">' + esc(scopes[scope]) + '</span></label>';
    }).join('');

    return '<div class="stack">' +
      (state.newToken ? '<div class="callout ok"><strong>' + esc(t('sales.token_once')) + '</strong><div class="mono-sm" style="margin-top:8px;word-break:break-all">' +
        esc(state.newToken) + '</div></div>' : '') +
      '<section class="card"><div class="card-head"><h3>' + esc(t('sales.tokens')) + '</h3></div><div class="card-body">' +
      (rows ? '<table class="table"><thead><tr><th>' + esc(t('sales.name')) + '</th><th>' + esc(t('sales.token')) + '</th><th>' + esc(t('sales.scopes')) +
        '</th><th>' + esc(t('sales.last_used')) + '</th><th>' + esc(t('sales.status')) + '</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>'
        : empty(t('sales.no_tokens'))) + '</div></section>' +
      '<section class="card"><div class="card-head"><h3>' + esc(t('sales.new_token')) + '</h3></div><div class="card-body">' +
      '<form data-form="createToken" class="stack">' +
      field(t('sales.name'), 'name', '', { required: true, placeholder: 'billing-bot' }) +
      field(t('sales.expires_days'), 'expiresInDays', 0, { type: 'number', min: 0 }) +
      '<div class="stack" style="gap:6px">' + boxes + '</div>' +
      '<div class="muted mono-sm">' + esc(t('sales.token_hint')) + '</div>' +
      '<button class="btn primary" type="submit">' + esc(t('sales.create_token')) + '</button>' +
      '</form></div></section></div>';
  }

  V.sales = {
    title: function () { return t('sales.title'); },
    subtitle: function () { return t('sales.subtitle'); },
    load: function (ctx) {
      var tab = ctx.state.salesTab || 'overview';
      var jobs = [
        ctx.api('/api/sales/overview').then(function (data) { ctx.state.sales = data; }),
        ctx.api('/api/servers').then(function (data) { ctx.state.servers = data; }),
      ];
      if (tab === 'overview' || tab === 'cert') jobs.push(ctx.api('/api/certbot').then(function (data) { ctx.state.certbot = data; }));
      if (tab === 'tokens' || tab === 'overview') jobs.push(ctx.api('/api/tokens').then(function (data) { ctx.state.tokens = data; }));
      return Promise.all(jobs).then(function () { ctx.setState({}); });
    },
    html: function (state) {
      var tab = state.salesTab || 'overview';
      var body = tab === 'orders' ? ordersHtml(state)
        : tab === 'plans' ? plansHtml(state)
          : tab === 'customers' ? customersHtml(state)
            : tab === 'bot' ? botHtml(state)
              : tab === 'cert' ? certHtml(state)
                : tab === 'servers' ? serversTabHtml(state)
                  : tab === 'tokens' ? tokensHtml(state)
                    : overviewHtml(state);

      return '<div class="stack">' +
        '<div class="row wrap">' +
        tabButton(state, 'overview', 'sales.tab.overview') +
        tabButton(state, 'orders', 'sales.tab.orders') +
        tabButton(state, 'plans', 'sales.tab.plans') +
        tabButton(state, 'customers', 'sales.tab.customers') +
        tabButton(state, 'bot', 'sales.tab.bot') +
        tabButton(state, 'cert', 'sales.tab.cert') +
        tabButton(state, 'servers', 'sales.tab.servers') +
        tabButton(state, 'tokens', 'sales.tab.tokens') +
        '</div>' + body + '</div>';
    },
    actions: {
      salesTab: function (ctx, node) {
        ctx.state.salesTab = node.getAttribute('data-tab');
        return ctx.reload();
      },
      approveOrder: function (ctx, node) {
        return ctx.api('/api/sales/orders/' + encodeURIComponent(node.getAttribute('data-id')) + '/approve', { method: 'POST', body: {} })
          .then(function (res) {
            ctx.toast(res.ok ? t('sales.approved') : (res.error || t('error.generic')), res.ok ? 'ok' : 'error');
            return ctx.reload();
          });
      },
      rejectOrder: function (ctx, node) {
        var reason = root.prompt ? root.prompt(t('sales.reject_reason'), '') : '';
        if (reason === null) return Promise.resolve();
        return ctx.api('/api/sales/orders/' + encodeURIComponent(node.getAttribute('data-id')) + '/reject', { method: 'POST', body: { reason: reason || '' } })
          .then(function () { ctx.toast(t('sales.rejected'), 'ok'); return ctx.reload(); });
      },
      createPlan: function (ctx, form) {
        return ctx.api('/api/sales/plans', {
          method: 'POST',
          body: {
            name: form.name,
            days: Number(form.days) || 30,
            quotaGb: Number(form.quotaGb) || 0,
            price: Number(form.price) || 0,
            devices: Number(form.devices) || 1,
          },
        }).then(function () { ctx.toast(t('sales.plan_created'), 'ok'); return ctx.reload(); });
      },
      togglePlan: function (ctx, node) {
        var active = node.getAttribute('data-active') === '1';
        return ctx.api('/api/sales/plans/' + encodeURIComponent(node.getAttribute('data-id')), {
          method: 'PATCH', body: { active: active },
        }).then(function () { return ctx.reload(); });
      },
      deletePlan: function (ctx, node) {
        return ctx.api('/api/sales/plans/' + encodeURIComponent(node.getAttribute('data-id')), { method: 'DELETE' })
          .then(function () { return ctx.reload(); });
      },
      toggleCustomer: function (ctx, node) {
        return ctx.api('/api/sales/customers/' + encodeURIComponent(node.getAttribute('data-id')) + '/block', {
          method: 'POST', body: { blocked: node.getAttribute('data-blocked') === '1' },
        }).then(function () { return ctx.reload(); });
      },
      saveBot: function (ctx, form) {
        var body = {
          botName: form.botName,
          cardNumber: String(form.cardNumber || '').replace(/\s|-/g, ''),
          cardHolder: form.cardHolder,
          supportUsername: String(form.supportUsername || '').replace(/^@/, ''),
          currency: form.currency,
          enabled: form.enabled === 'on' || form.enabled === '1' || form.enabled === true,
          trialEnabled: form.trialEnabled === 'on' || form.trialEnabled === '1' || form.trialEnabled === true,
          trialDays: Number(form.trialDays) || 3,
          trialQuotaBytes: Math.round((Number(form.trialQuotaGb) || 1) * 1073741824),
          admins: String(form.admins || '').split(/[,\s]+/).filter(Boolean),
        };
        if (form.botToken) body.botToken = String(form.botToken).trim();
        return ctx.api('/api/sales/settings', { method: 'PATCH', body: body })
          .then(function (res) {
            ctx.toast(res.ok ? t('common.saved') : (res.error || t('error.generic')), res.ok ? 'ok' : 'error');
            return ctx.reload();
          });
      },
      testBot: function (ctx) {
        return ctx.api('/api/sales/bot/test', { method: 'POST', body: {} })
          .then(function (res) {
            ctx.toast(res.ok ? (t('sales.bot_ok') + ' · @' + ((res.bot || {}).username || '')) : (res.error || t('error.generic')), res.ok ? 'ok' : 'error');
          });
      },
      registerWebhook: function (ctx) {
        return ctx.api('/api/sales/bot/webhook', { method: 'POST', body: {} })
          .then(function (res) {
            ctx.toast(res.ok ? t('sales.webhook_set') : (res.error || t('error.generic')), res.ok ? 'ok' : 'error');
            return ctx.reload();
          });
      },
      rotateWebhook: function (ctx) {
        return ctx.api('/api/sales/settings', { method: 'PATCH', body: { rotateSecret: true } })
          .then(function () { ctx.toast(t('sales.secret_rotated'), 'ok'); return ctx.reload(); });
      },
      createCoupon: function (ctx, form) {
        return ctx.api('/api/sales/coupons', {
          method: 'POST',
          body: { code: form.code, percent: Number(form.percent) || 10, maxUses: Number(form.maxUses) || 0 },
        }).then(function (res) {
          ctx.toast(res.ok ? t('sales.coupon_created') : (res.error || t('error.generic')), res.ok ? 'ok' : 'error');
          return ctx.reload();
        });
      },
      saveCert: function (ctx, form) {
        return ctx.api('/api/certbot', {
          method: 'PATCH',
          body: {
            domain: String(form.domain || '').trim(),
            email: form.email,
            method: form.method,
            dnsProvider: form.dnsProvider,
            credentialsFile: form.credentialsFile,
            webroot: form.webroot,
            staging: form.staging === 'on',
          },
        }).then(function () { ctx.toast(t('common.saved'), 'ok'); return ctx.reload(); });
      },
      certPreflight: function (ctx) {
        return ctx.api('/api/certbot/preflight').then(function (data) {
          ctx.state.certPreflight = data;
          ctx.setState({});
          ctx.toast(data.blocked ? t('sales.preflight_blocked') : t('sales.preflight_ok'), data.blocked ? 'error' : 'ok');
        });
      },
      certIssue: function (ctx) {
        return ctx.api('/api/certbot/issue', { method: 'POST', body: {} })
          .then(function (res) {
            ctx.toast(res.ok ? t('sales.cert_issued') : (res.error || t('error.generic')), res.ok ? 'ok' : 'error');
            return ctx.reload();
          });
      },
      certRenew: function (ctx) {
        return ctx.api('/api/certbot/renew', { method: 'POST', body: {} })
          .then(function (res) {
            ctx.toast(res.ok ? t('sales.cert_renewed') : (res.error || t('error.generic')), res.ok ? 'ok' : 'error');
            return ctx.reload();
          });
      },
      testWgEasy: function (ctx, node) {
        var form = node.closest ? node.closest('form') : null;
        var values = {};
        if (form) {
          new root.FormData(form).forEach(function (value, key) { values[key] = value; });
        }
        return ctx.api('/api/servers/test-wgeasy', {
          method: 'POST',
          body: { wgeasy: { url: values.url, token: values.token, password: values.password, insecure: true } },
        }).then(function (res) {
          if (res.ok) {
            ctx.state.wgEasyTest = res;
            ctx.setState({});
            ctx.toast(t('sales.connected'), 'ok');
          } else {
            ctx.toast(res.error || t('error.generic'), 'error');
          }
        });
      },
      connectWgEasy: function (ctx, form) {
        return ctx.api('/api/servers', {
          method: 'POST',
          body: {
            name: form.name,
            backend: 'wgeasy',
            iface: form.iface || 'wg-remote',
            listenPort: Number(form.listenPort) || 51821,
            wgeasy: { url: String(form.url || '').trim(), token: form.token, password: form.password, insecure: true },
          },
        }).then(function (res) {
          ctx.toast(res.ok ? t('sales.remote_added') : (res.error || t('error.generic')), res.ok ? 'ok' : 'error');
          return ctx.reload();
        });
      },
      importWgEasy: function (ctx, node) {
        return ctx.api('/api/servers/' + encodeURIComponent(node.getAttribute('data-id')) + '/wgeasy/import', { method: 'POST', body: {} })
          .then(function (res) {
            ctx.toast(res.ok ? (t('sales.imported') + ': ' + res.created.length) : (res.error || t('error.generic')), res.ok ? 'ok' : 'error');
            return ctx.reload();
          });
      },
      createToken: function (ctx, form, event) {
        var scopes = [];
        if (event && event.form) {
          Array.prototype.forEach.call(event.form.querySelectorAll('input[name="scope"]'), function (input) {
            if (input.checked) scopes.push(input.value);
          });
        }
        return ctx.api('/api/tokens', {
          method: 'POST',
          body: { name: form.name, scopes: scopes, expiresInDays: Number(form.expiresInDays) || 0 },
        }).then(function (res) {
          if (res.ok) {
            ctx.state.newToken = res.token;
            ctx.setState({});
            ctx.toast(t('sales.token_created'), 'ok');
            return ctx.reload();
          }
          ctx.toast(res.error || t('error.generic'), 'error');
          return null;
        });
      },
      revokeToken: function (ctx, node) {
        return ctx.api('/api/tokens/' + encodeURIComponent(node.getAttribute('data-id')), { method: 'DELETE' })
          .then(function () { ctx.toast(t('sales.revoked'), 'ok'); return ctx.reload(); });
      },
    },
  };
}(typeof globalThis !== 'undefined' ? globalThis : this));
