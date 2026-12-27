/* Portal — v3.7 Insights: runtime, traffic reports, security, backups, templates, channels. */
(function (root) {
  'use strict';

  var V = root.PortalViews = root.PortalViews || {};
  var PC = root.PC;
  var esc = PC.esc;
  var t = PC.t;

  function tabButton(state, key, labelKey) {
    var active = (state.insightsTab || 'overview') === key;
    return '<button class="btn small ' + (active ? 'primary' : 'ghost') + '" data-action="insightsTab" data-tab="' + key + '">' +
      esc(t(labelKey)) + '</button>';
  }

  function statCard(icon, value, label, sub) {
    return '<div class="stat"><div class="glyph">' + PC.icon(icon, 20) + '</div><div class="grow">' +
      '<div class="value">' + esc(value) + '</div><div class="label">' + esc(label) + '</div>' +
      (sub ? '<div class="label mono-sm">' + esc(sub) + '</div>' : '') + '</div></div>';
  }

  function bar(share, tone) {
    var width = Math.max(0, Math.min(100, Number(share) || 0));
    return '<div class="bar" style="height:6px;border-radius:99px;background:var(--line)">' +
      '<div style="width:' + width + '%;height:100%;border-radius:99px;background:' +
      (tone === 'warn' ? 'var(--warn)' : tone === 'danger' ? 'var(--danger)' : 'var(--accent)') + '"></div></div>';
  }

  function switchControl(name, on, label) {
    return '<label class="check" style="justify-content:space-between;width:100%;gap:14px">' +
      '<span>' + esc(label) + '</span>' +
      '<span class="switch' + (on ? ' on' : '') + '" role="switch" aria-checked="' + (on ? 'true' : 'false') +
      '" data-switch="' + esc(name) + '" tabindex="0"></span>' +
      '<input type="hidden" name="' + esc(name) + '" value="' + (on ? '1' : '0') + '">' +
      '</label>';
  }

  function pill(status) {
    var tone = status === 'pass' ? 'ok' : status === 'warn' ? 'warn' : 'danger';
    return '<span class="pill ' + tone + '">' + esc(t('ins.' + status)) + '</span>';
  }

  /* -------------------------------------------------------------- overview */
  function overviewHtml(state) {
    var runtime = state.runtime || {};
    var memory = runtime.memory || {};
    var requests = runtime.requests || {};
    var selfcheck = state.selfcheck || {};
    var digest = state.digest || {};
    var errors = ((state.errors || {}).errors) || [];
    var summary = selfcheck.summary || {};

    var checks = (selfcheck.checks || []).map(function (check) {
      return '<div class="list-item">' + pill(check.status) +
        '<div class="grow"><div class="title">' + esc(check.label) + '</div>' +
        '<div class="sub mono-sm">' + esc(check.detail) + '</div></div>' +
        (check.fix ? '<span class="pill muted mono-sm">' + esc(check.fix) + '</span>' : '') + '</div>';
    }).join('');

    var errorRows = errors.length
      ? errors.slice(0, 6).map(function (entry) {
        return '<div class="list-item"><span class="pill danger mono-sm">' + esc(entry.method) + '</span>' +
          '<div class="grow"><div class="title mono-sm">' + esc(entry.path || entry.message) + '</div>' +
          '<div class="sub mono-sm">' + esc(entry.message) + '</div></div></div>';
      }).join('')
      : '<div class="empty" style="padding:18px"><p>' + esc(t('ins.no_errors')) + '</p></div>';

    return '<div class="stack">' +
      '<div class="grid cols-4">' +
      statCard('system', PC.fmtUptime(runtime.uptimeProcess || 0), t('ins.uptime'), 'pid ' + esc(String(runtime.pid || ''))) +
      statCard('activity', PC.fmtBytes(memory.rss || 0, 1), t('ins.memory'), t('ins.loop_lag') + ' ' + PC.num(runtime.eventLoop ? runtime.eventLoop.currentMs : 0) + 'ms') +
      statCard('api', PC.num(requests.count || 0), t('ins.requests'), t('ins.slow') + ' ' + PC.num(requests.slow || 0)) +
      statCard('shield', PC.num(summary.pass || 0) + ' / ' + PC.num((summary.pass || 0) + (summary.warn || 0) + (summary.fail || 0)), t('ins.selfcheck'), t('ins.warn') + ' ' + PC.num(summary.warn || 0) + ' · ' + t('ins.fail') + ' ' + PC.num(summary.fail || 0)) +
      '</div>' +

      '<div class="grid main-side"><div class="stack">' +
      '<div class="card"><div class="card-head"><h3>' + esc(t('ins.selfcheck')) + '</h3><div class="spacer"></div>' +
      '<button class="btn small ghost" data-action="runSelfcheck">' + PC.icon('refresh', 14) + ' ' + esc(t('common.refresh')) + '</button>' +
      '<button class="btn small" data-action="repair">' + PC.icon('zap', 14) + ' ' + esc(t('ins.repair')) + '</button></div>' +
      '<div class="list">' + (checks || '<div class="empty" style="padding:18px"><p>' + esc(t('common.loading')) + '</p></div>') + '</div></div>' +

      '<div class="card"><div class="card-head"><h3>' + esc(t('ins.errors')) + '</h3><div class="spacer"></div>' +
      '<button class="btn small ghost" data-action="clearErrors">' + esc(t('ins.clear')) + '</button></div>' +
      '<div class="list">' + errorRows + '</div></div>' +
      '</div>' +

      '<div class="stack">' +
      '<div class="card"><div class="card-head"><h3>' + esc(t('ins.digest')) + '</h3></div><div class="dl">' +
      '<div class="item"><div class="k">' + esc(t('ins.peers')) + '</div><div class="v">' + PC.num((digest.peers || {}).total || 0) + ' · ' + esc(t('ins.online')) + ' ' + PC.num((digest.peers || {}).online || 0) + '</div></div>' +
      '<div class="item"><div class="k">' + esc(t('ins.traffic24')) + '</div><div class="v">' + esc((digest.traffic24h || {}).human || '0') + '</div></div>' +
      '<div class="item"><div class="k">' + esc(t('ins.expiring')) + '</div><div class="v">' + PC.num(((digest.expiring || []).length)) + '</div></div>' +
      '<div class="item"><div class="k">' + esc(t('ins.revenue')) + '</div><div class="v">' + PC.num(digest.billing || 0) + '</div></div>' +
      '<div class="item"><div class="k">' + esc(t('ins.backups')) + '</div><div class="v">' + PC.num(digest.backups || 0) + '</div></div>' +
      '<div class="item"><div class="k">' + esc(t('ins.locks')) + '</div><div class="v">' + PC.num(digest.alerts || 0) + '</div></div>' +
      '</div></div>' +

      '<div class="card"><div class="card-head"><h3>' + esc(t('ins.slow')) + '</h3></div>' +
      '<div class="list">' + (((state.slow || {}).slow) || []).slice(0, 5).map(function (row) {
        return '<div class="list-item"><span class="pill warn mono-sm">' + PC.num(row.ms) + 'ms</span>' +
          '<div class="grow"><div class="title mono-sm">' + esc(row.method + ' ' + row.path) + '</div></div></div>';
      }).join('') || '<div class="empty" style="padding:18px"><p>' + esc(t('ins.no_slow')) + '</p></div>' + '</div></div>' +
      '</div></div></div>';
  }

  /* --------------------------------------------------------------- traffic */
  function trafficHtml(state) {
    var top = state.top || {};
    var rows = top.peers || [];
    var revenue = state.revenue || {};
    var expiring = ((state.expiring || {}).peers) || [];

    var windowButtons = ['1h', '24h', '7d', '30d'].map(function (key) {
      var active = (state.insightsWindow || '24h') === key;
      return '<button class="btn small ' + (active ? 'primary' : 'ghost') + '" data-action="insightsWindow" data-window="' + key + '">' + key + '</button>';
    }).join(' ');

    var topRows = rows.length ? rows.map(function (row) {
      return '<div class="list-item"><div class="grow">' +
        '<div class="title">' + esc(row.name) + (row.suspended ? ' <span class="pill danger">' + esc(t('ins.suspended')) + '</span>' : '') + '</div>' +
        bar(row.share) +
        '<div class="sub mono-sm">' + esc(row.usedHuman) + ' · ' + PC.num(row.share) + '%</div></div>' +
        '<a class="btn small ghost" href="#/peer/' + esc(row.id) + '">' + PC.icon('chevron', 14) + '</a></div>';
    }).join('') : '<div class="empty" style="padding:18px"><p>' + esc(t('ins.no_traffic')) + '</p></div>';

    var expiringRows = expiring.length ? expiring.map(function (row) {
      return '<div class="list-item"><span class="pill ' + (row.days <= 1 ? 'danger' : 'warn') + '">' + PC.num(row.days) + 'd</span>' +
        '<div class="grow"><div class="title">' + esc(row.name) + '</div></div>' +
        '<a class="btn small ghost" href="#/peer/' + esc(row.id) + '">' + PC.icon('chevron', 14) + '</a></div>';
    }).join('') : '<div class="empty" style="padding:18px"><p>' + esc(t('ins.none_expiring')) + '</p></div>';

    var revenueRows = (revenue.rows || []).slice(0, 8).map(function (row) {
      return '<div class="list-item"><span class="pill ' + (row.overdue ? 'danger' : 'ok') + ' mono-sm">' +
        PC.num(row.perMonth) + ' ' + esc(row.currency) + '</span>' +
        '<div class="grow"><div class="title">' + esc(row.name) + '</div><div class="sub mono-sm">' + esc(row.cycle) + '</div></div></div>';
    }).join('') || '<div class="empty" style="padding:18px"><p>' + esc(t('ins.no_billing')) + '</p></div>';

    return '<div class="stack">' +
      '<div class="card"><div class="card-head"><h3>' + esc(t('ins.top')) + '</h3><div class="spacer"></div>' +
      windowButtons + '</div>' +
      '<div class="sub mono-sm" style="padding:0 4px 8px">' + esc(top.totalHuman || '0') + ' · ' + esc(t('ins.window')) + '</div>' +
      '<div class="list">' + topRows + '</div></div>' +

      '<div class="grid main-side"><div class="card"><div class="card-head"><h3>' + esc(t('ins.expiring')) + '</h3></div>' +
      '<div class="list">' + expiringRows + '</div></div>' +
      '<div class="card"><div class="card-head"><h3>' + esc(t('ins.revenue')) + '</h3></div>' +
      '<div class="dl" style="border:none"><div class="item"><div class="k">' + esc(t('ins.monthly')) + '</div><div class="v">' +
      PC.num(revenue.monthly || 0) + ' ' + esc(revenue.currency || '') + '</div></div>' +
      '<div class="item"><div class="k">' + esc(t('ins.yearly')) + '</div><div class="v">' +
      PC.num(revenue.yearly || 0) + ' ' + esc(revenue.currency || '') + '</div></div>' +
      '<div class="item"><div class="k">' + esc(t('ins.paying')) + '</div><div class="v">' +
      PC.num(revenue.payingPeers || 0) + ' / ' + PC.num(revenue.activePeers || 0) + '</div></div></div>' +
      '<div class="divider"></div><div class="list">' + revenueRows + '</div></div></div></div>';
  }

  /* -------------------------------------------------------------- security */
  function securityHtml(state) {
    var policy = (state.securityPolicy || {}).policy || {};
    var locks = ((state.securityLocks || {}).locks) || [];
    var proxyList = (policy.trustedProxies || []).join(', ');

    var lockRows = locks.length ? locks.map(function (lock) {
      return '<div class="list-item"><span class="pill ' + (lock.active ? 'danger' : 'muted') + ' mono-sm">' + esc(lock.kind) + '</span>' +
        '<div class="grow"><div class="title mono-sm">' + esc(lock.value) + '</div>' +
        '<div class="sub mono-sm">' + esc(t('ins.remaining')) + ' ' + PC.num(lock.remaining || 0) + 's</div></div>' +
        '<button class="btn small ghost" data-action="unlock" data-kind="' + esc(lock.kind) + '" data-value="' + esc(lock.value) + '">' + esc(t('ins.unlock')) + '</button></div>';
    }).join('') : '<div class="empty" style="padding:18px"><p>' + esc(t('ins.no_locks')) + '</p></div>';

    return '<div class="stack"><div class="grid main-side">' +
      '<div class="card"><div class="card-head"><h3>' + esc(t('ins.policy')) + '</h3></div>' +
      '<form data-form="savePolicy" class="stack">' +
      '<div class="field-row three">' +
      '<div class="field"><label>' + esc(t('ins.password_min')) + '</label><input class="input mono" type="number" min="8" max="64" name="passwordMin" value="' + esc(policy.passwordMin || 10) + '"></div>' +
      '<div class="field"><label>' + esc(t('ins.require_classes')) + '</label><input class="input mono" type="number" min="1" max="4" name="requireClasses" value="' + esc(policy.requireClasses || 2) + '"></div>' +
      '<div class="field"><label>' + esc(t('ins.idle_minutes')) + '</label><input class="input mono" type="number" min="0" max="1440" name="idleMinutes" value="' + esc(policy.idleMinutes || 0) + '"></div>' +
      '</div>' +
      '<div class="field-row three">' +
      '<div class="field"><label>' + esc(t('ins.session_hours')) + '</label><input class="input mono" type="number" min="1" max="720" name="sessionHours" value="' + esc(policy.sessionHours || 12) + '"></div>' +
      '<div class="field"><label>' + esc(t('ins.max_failed')) + '</label><input class="input mono" type="number" min="3" max="50" name="maxFailed" value="' + esc(policy.maxFailed || 8) + '"></div>' +
      '<div class="field"><label>' + esc(t('ins.lock_minutes')) + '</label><input class="input mono" type="number" min="1" max="1440" name="lockMinutes" value="' + esc(policy.lockMinutes || 15) + '"></div>' +
      '</div>' +
      '<div class="field"><label>' + esc(t('ins.trusted_proxies')) + '</label>' +
      '<input class="input mono" name="trustedProxies" value="' + esc(proxyList) + '" placeholder="10.0.0.1, 192.168.1.0">' +
      '<span class="hint">' + esc(t('ins.trusted_hint')) + '</span></div>' +
      switchControl('requireStrong', policy.requireStrong !== false, t('ins.require_strong')) +
      switchControl('totpRequired', Boolean(policy.totpRequired), t('ins.totp_required')) +
      switchControl('csp', policy.csp !== false, 'Content-Security-Policy') +
      switchControl('hsts', policy.hsts !== false, 'Strict-Transport-Security') +
      '<div class="row mt-8"><div class="grow"></div><button class="btn primary" type="submit">' + esc(t('common.save')) + '</button></div>' +
      '</form></div>' +
      '<div class="card"><div class="card-head"><h3>' + esc(t('ins.locks')) + '</h3><div class="spacer"></div>' +
      '<button class="btn small ghost" data-action="clearLocks">' + esc(t('ins.unlock_all')) + '</button></div>' +
      '<div class="list">' + lockRows + '</div></div>' +
      '</div></div>';
  }

  /* --------------------------------------------------------------- backups */
  function backupsHtml(state) {
    var list = (state.backups || {}).backups || [];
    var schedule = (state.backups || {}).schedule || {};

    var rows = list.length ? list.map(function (row) {
      return '<div class="list-item"><span class="pill muted mono-sm">' + esc(row.kind) + '</span>' +
        '<div class="grow"><div class="title mono-sm">' + esc(row.name) + '</div>' +
        '<div class="sub mono-sm">' + PC.fmtBytes(row.size, 1) + ' · ' + esc(PC.fmtDate ? PC.fmtDate(row.createdAt) : new Date(row.createdAt * 1000).toLocaleString()) + '</div></div>' +
        '<a class="btn small ghost" href="/api/backups/' + encodeURIComponent(row.name) + '" download>' + PC.icon('download', 14) + '</a>' +
        '<button class="btn small ghost" data-action="restoreBackup" data-name="' + esc(row.name) + '">' + PC.icon('refresh', 14) + '</button>' +
        '<button class="btn small ghost" data-action="deleteBackup" data-name="' + esc(row.name) + '">' + PC.icon('trash', 14) + '</button></div>';
    }).join('') : '<div class="empty" style="padding:18px"><p>' + esc(t('ins.no_backups')) + '</p></div>';

    return '<div class="stack">' +
      '<div class="card"><div class="card-head"><h3>' + esc(t('ins.backups')) + '</h3><div class="spacer"></div>' +
      '<button class="btn small ghost" data-action="createBackup">' + PC.icon('plus', 14) + ' ' + esc(t('ins.snapshot')) + '</button>' +
      '<a class="btn small" href="/api/export/dr-kit" download>' + PC.icon('download', 14) + ' ' + esc(t('ins.dr_kit')) + '</a></div>' +
      '<div class="sub mono-sm" style="padding:0 4px 10px">' + esc(t('ins.auto_backup')) + ': ' +
      esc(schedule.autoBackup ? t('common.yes') : t('common.no')) + ' · ' + esc(t('ins.keep')) + ' ' + PC.num(schedule.keep || 7) + '</div>' +
      '<div class="list">' + rows + '</div></div>' +
      '<div class="banner info">' + PC.icon('info', 16) + '<div class="grow">' + esc(t('ins.restore_note')) + '</div></div>' +
      '</div>';
  }

  /* ------------------------------------------------------------- templates */
  function templatesHtml(state) {
    var templates = ((state.templates || {}).templates) || [];
    var rows = templates.length ? templates.map(function (row) {
      return '<div class="list-item"><span class="pill accent">' + esc(row.name) + '</span>' +
        '<div class="grow"><div class="sub mono-sm">' +
        esc(t('ins.quota')) + ' ' + esc(row.quotaBytes ? PC.fmtBytes(row.quotaBytes, 0) : '∞') + ' · ' +
        esc(t('ins.days')) + ' ' + PC.num(row.expiresInDays || 0) + ' · ' +
        esc(t('ins.speed')) + ' ' + PC.num(row.limitMbps || 0) + ' Mbps</div></div>' +
        '<button class="btn small" data-action="peerFromTemplate" data-id="' + esc(row.id) + '">' + PC.icon('plus', 14) + ' ' + esc(t('ins.create_peer')) + '</button>' +
        '<button class="btn small ghost" data-action="deleteTemplate" data-id="' + esc(row.id) + '">' + PC.icon('trash', 14) + '</button></div>';
    }).join('') : '<div class="empty" style="padding:18px"><p>' + esc(t('ins.no_templates')) + '</p></div>';

    return '<div class="stack"><div class="grid main-side">' +
      '<div class="card"><div class="card-head"><h3>' + esc(t('ins.templates')) + '</h3></div>' +
      '<div class="list">' + rows + '</div></div>' +
      '<div class="card"><div class="card-head"><h3>' + esc(t('ins.new_template')) + '</h3></div>' +
      '<form data-form="createTemplate" class="stack">' +
      '<div class="field"><label>' + esc(t('ins.name')) + '</label><input class="input" name="name" placeholder="1GB / 30 days" required></div>' +
      '<div class="field-row three">' +
      '<div class="field"><label>' + esc(t('ins.quota_gb')) + '</label><input class="input mono" type="number" min="0" step="0.5" name="quotaGb" value="1"></div>' +
      '<div class="field"><label>' + esc(t('ins.days')) + '</label><input class="input mono" type="number" min="0" name="expiresInDays" value="30"></div>' +
      '<div class="field"><label>' + esc(t('ins.speed')) + '</label><input class="input mono" type="number" min="0" name="limitMbps" value="0"></div>' +
      '</div>' +
      '<div class="field"><label>' + esc(t('ins.tags')) + '</label><input class="input" name="tags" placeholder="vip, mobile"></div>' +
      '<div class="row mt-8"><div class="grow"></div><button class="btn primary" type="submit">' + esc(t('common.create')) + '</button></div>' +
      '</form></div></div></div>';
  }

  /* -------------------------------------------------------------- channels */
  function channelsHtml(state) {
    var data = state.channels || {};
    var channels = data.channels || [];
    var types = data.types || ['webhook', 'telegram', 'discord', 'slack'];
    var events = data.events || [];

    var rows = channels.length ? channels.map(function (row) {
      var last = row.lastResult || {};
      return '<div class="list-item"><span class="pill ' + (row.enabled === false ? 'muted' : 'ok') + '">' + esc(row.type) + '</span>' +
        '<div class="grow"><div class="title">' + esc(row.name) + '</div>' +
        '<div class="sub mono-sm">' + esc((row.events || []).join(', ') || 'all events') +
        (last.at ? ' · ' + esc(last.ok ? t('ins.delivered') : t('ins.failed')) : '') + '</div></div>' +
        '<button class="btn small ghost" data-action="testChannel" data-id="' + esc(row.id) + '">' + esc(t('ins.test')) + '</button>' +
        '<button class="btn small ghost" data-action="toggleChannel" data-id="' + esc(row.id) + '" data-enabled="' + (row.enabled === false ? '1' : '0') + '">' +
        PC.icon('power', 14) + '</button>' +
        '<button class="btn small ghost" data-action="deleteChannel" data-id="' + esc(row.id) + '">' + PC.icon('trash', 14) + '</button></div>';
    }).join('') : '<div class="empty" style="padding:18px"><p>' + esc(t('ins.no_channels')) + '</p></div>';

    return '<div class="stack"><div class="grid main-side">' +
      '<div class="card"><div class="card-head"><h3>' + esc(t('ins.channels')) + '</h3></div>' +
      '<div class="list">' + rows + '</div></div>' +
      '<div class="card"><div class="card-head"><h3>' + esc(t('ins.new_channel')) + '</h3></div>' +
      '<form data-form="createChannel" class="stack">' +
      '<div class="field-row"><div class="field"><label>' + esc(t('ins.name')) + '</label><input class="input" name="name" placeholder="Ops group" required></div>' +
      '<div class="field"><label>' + esc(t('ins.type')) + '</label><select class="select" name="type">' +
      types.map(function (type) { return '<option value="' + esc(type) + '">' + esc(type) + '</option>'; }).join('') +
      '</select></div></div>' +
      '<div class="field"><label>' + esc(t('ins.webhook_url')) + '</label><input class="input mono" name="url" placeholder="https://hooks.slack.com/services/…"></div>' +
      '<div class="field-row"><div class="field"><label>' + esc(t('ins.bot_token')) + '</label><input class="input mono" name="token" placeholder="123456:ABC…"></div>' +
      '<div class="field"><label>' + esc(t('ins.chat_id')) + '</label><input class="input mono" name="chatId" placeholder="-1001234567890"></div></div>' +
      '<div class="field"><label>' + esc(t('ins.events')) + '</label><input class="input mono" name="events" placeholder="' + esc(events.slice(0, 4).join(', ')) + '">' +
      '<span class="hint">' + esc(t('ins.events_hint')) + '</span></div>' +
      '<div class="row mt-8"><div class="grow"></div><button class="btn primary" type="submit">' + esc(t('common.create')) + '</button></div>' +
      '</form></div></div></div>';
  }

  /* ------------------------------------------------------------------ view */
  V.insights = {
    title: function () { return t('ins.title'); },
    subtitle: function () { return t('ins.subtitle'); },
    load: function (ctx) {
      var tab = ctx.state.insightsTab || 'overview';
      var win = ctx.state.insightsWindow || '24h';
      var jobs = [];
      if (tab === 'overview') {
        jobs.push(ctx.api('/api/system/runtime').then(function (data) { ctx.state.runtime = data; }));
        jobs.push(ctx.api('/api/system/selfcheck').then(function (data) { ctx.state.selfcheck = data; }));
        jobs.push(ctx.api('/api/reports/digest').then(function (data) { ctx.state.digest = data; }));
        jobs.push(ctx.api('/api/system/errors').then(function (data) { ctx.state.errors = data; }));
        jobs.push(ctx.api('/api/system/slow?window=3600').then(function (data) { ctx.state.slow = data; }));
      } else if (tab === 'traffic') {
        jobs.push(ctx.api('/api/reports/top?window=' + encodeURIComponent(win)).then(function (data) { ctx.state.top = data; }));
        jobs.push(ctx.api('/api/reports/revenue').then(function (data) { ctx.state.revenue = data; }));
        jobs.push(ctx.api('/api/reports/expiring?days=14').then(function (data) { ctx.state.expiring = data; }));
      } else if (tab === 'security') {
        jobs.push(ctx.api('/api/security/policy').then(function (data) { ctx.state.securityPolicy = data; }));
        jobs.push(ctx.api('/api/security/locks').then(function (data) { ctx.state.securityLocks = data; }));
      } else if (tab === 'backups') {
        jobs.push(ctx.api('/api/backups').then(function (data) { ctx.state.backups = data; }));
      } else if (tab === 'templates') {
        jobs.push(ctx.api('/api/templates').then(function (data) { ctx.state.templates = data; }));
      } else if (tab === 'channels') {
        jobs.push(ctx.api('/api/notify/channels').then(function (data) { ctx.state.channels = data; }));
      }
      return Promise.all(jobs).then(function () { ctx.setState({}); });
    },
    html: function (state) {
      var tab = state.insightsTab || 'overview';
      var body = tab === 'traffic' ? trafficHtml(state)
        : tab === 'security' ? securityHtml(state)
          : tab === 'backups' ? backupsHtml(state)
            : tab === 'templates' ? templatesHtml(state)
              : tab === 'channels' ? channelsHtml(state)
                : overviewHtml(state);

      return '<div class="stack">' +
        '<div class="row wrap">' +
        tabButton(state, 'overview', 'ins.tab.overview') +
        tabButton(state, 'traffic', 'ins.tab.traffic') +
        tabButton(state, 'security', 'ins.tab.security') +
        tabButton(state, 'backups', 'ins.tab.backups') +
        tabButton(state, 'templates', 'ins.tab.templates') +
        tabButton(state, 'channels', 'ins.tab.channels') +
        '</div>' + body + '</div>';
    },
    actions: {
      insightsTab: function (ctx, node) {
        ctx.state.insightsTab = node.getAttribute('data-tab') || 'overview';
        return ctx.reload();
      },
      insightsWindow: function (ctx, node) {
        ctx.state.insightsWindow = node.getAttribute('data-window') || '24h';
        return ctx.reload();
      },
      runSelfcheck: function (ctx) {
        return ctx.api('/api/system/selfcheck').then(function (data) {
          ctx.state.selfcheck = data;
          ctx.toast(t('ins.selfcheck_done'), 'ok');
          ctx.reload();
        });
      },
      repair: function (ctx) {
        return ctx.confirm({
          title: t('ins.repair'),
          body: t('ins.repair_confirm'),
          confirmLabel: t('ins.repair'),
        }).then(function (yes) {
          if (!yes) return null;
          return ctx.api('/api/system/repair', { method: 'POST', body: {} }).then(function (result) {
            ctx.toast(t('ins.repair_done') + ' · ' + (result.actions || []).length, 'ok');
            return ctx.reload();
          });
        });
      },
      clearErrors: function (ctx) {
        return ctx.api('/api/system/errors/clear', { method: 'POST', body: {} }).then(function (res) {
          ctx.toast(t('ins.clear') + ' · ' + (res.removed || 0), 'ok');
          return ctx.reload();
        });
      },
      unlock: function (ctx, node) {
        return ctx.api('/api/security/locks/clear', {
          method: 'POST',
          body: { kind: node.getAttribute('data-kind'), value: node.getAttribute('data-value') },
        }).then(function () { return ctx.reload(); });
      },
      clearLocks: function (ctx) {
        return ctx.api('/api/security/locks/clear', { method: 'POST', body: {} }).then(function (res) {
          ctx.toast(t('ins.unlock_all') + ' · ' + (res.removed || 0), 'ok');
          return ctx.reload();
        });
      },
      createBackup: function (ctx) {
        return ctx.api('/api/backups', { method: 'POST', body: {} }).then(function (res) {
          ctx.toast(t('ins.snapshot') + ' · ' + res.name, 'ok');
          return ctx.reload();
        });
      },
      deleteBackup: function (ctx, node) {
        var name = node.getAttribute('data-name');
        return ctx.confirm({ title: t('common.delete'), body: name, confirmLabel: t('common.delete'), danger: true }).then(function (yes) {
          if (!yes) return null;
          return ctx.api('/api/backups/' + encodeURIComponent(name), { method: 'DELETE' }).then(function () { return ctx.reload(); });
        });
      },
      restoreBackup: function (ctx, node) {
        var name = node.getAttribute('data-name');
        return ctx.confirm({
          title: t('ins.restore'),
          body: t('ins.restore_warning') + ' (' + name + ')',
          confirmLabel: t('ins.restore'),
          danger: true,
        }).then(function (yes) {
          if (!yes) return null;
          return ctx.api('/api/backups/restore', { method: 'POST', body: { name: name, confirm: 'RESTORE' } }).then(function (res) {
            ctx.toast(t('ins.restored') + ' · ' + (res.peers || 0), 'ok');
            return ctx.reboot();
          });
        });
      },
      deleteTemplate: function (ctx, node) {
        return ctx.api('/api/templates/' + encodeURIComponent(node.getAttribute('data-id')), { method: 'DELETE' })
          .then(function () { return ctx.reload(); });
      },
      peerFromTemplate: function (ctx, node) {
        var templateId = node.getAttribute('data-id');
        ctx.modal({
          title: t('ins.create_peer'),
          body: '<div class="field"><label>' + esc(t('peers.name')) + '</label>' +
            '<input class="input" id="tpl-name" placeholder="client-01"></div>' +
            '<div class="field"><label>' + esc(t('peers.email')) + '</label>' +
            '<input class="input" id="tpl-email" type="email" placeholder="client@example.com"></div>',
          footer: '<button class="btn ghost" data-close>' + esc(t('common.cancel')) + '</button>' +
            '<button class="btn primary" id="tpl-create">' + esc(t('common.create')) + '</button>',
          onMount: function (box, close) {
            var button = box.querySelector('#tpl-create');
            if (!button) return;
            button.addEventListener('click', function () {
              var name = (box.querySelector('#tpl-name') || {}).value || '';
              var email = (box.querySelector('#tpl-email') || {}).value || '';
              button.disabled = true;
              ctx.api('/api/peers/from-template', { method: 'POST', body: { templateId: templateId, name: name, email: email } })
                .then(function (res) {
                  close();
                  ctx.toast(t('ins.peer_created') + ' · ' + res.peer.name, 'ok');
                  return ctx.reload();
                }, function (err) {
                  button.disabled = false;
                  ctx.toast(err.message || t('error.generic'), 'error');
                });
            });
          },
        });
      },
      testChannel: function (ctx, node) {
        return ctx.api('/api/notify/channels/' + encodeURIComponent(node.getAttribute('data-id')) + '/test', { method: 'POST', body: {} })
          .then(function (res) {
            ctx.toast(res.ok ? t('ins.delivered') : (t('ins.failed') + ' · ' + (res.error || res.status)), res.ok ? 'ok' : 'error');
            return ctx.reload();
          });
      },
      toggleChannel: function (ctx, node) {
        var enabled = node.getAttribute('data-enabled') === '1';
        return ctx.api('/api/notify/channels/' + encodeURIComponent(node.getAttribute('data-id')), {
          method: 'PATCH', body: { enabled: enabled },
        }).then(function () { return ctx.reload(); });
      },
      deleteChannel: function (ctx, node) {
        return ctx.api('/api/notify/channels/' + encodeURIComponent(node.getAttribute('data-id')), { method: 'DELETE' })
          .then(function () { return ctx.reload(); });
      },
      savePolicy: function (ctx, form) {
        var proxies = String(form.trustedProxies || '').split(/[,\s]+/).filter(Boolean);
        return ctx.api('/api/security/policy', {
          method: 'PATCH',
          body: {
            passwordMin: Number(form.passwordMin),
            requireClasses: Number(form.requireClasses),
            idleMinutes: Number(form.idleMinutes),
            sessionHours: Number(form.sessionHours),
            maxFailed: Number(form.maxFailed),
            lockMinutes: Number(form.lockMinutes),
            requireStrong: form.requireStrong === '1' || form.requireStrong === 'on',
            totpRequired: form.totpRequired === '1' || form.totpRequired === 'on',
            csp: form.csp === '1' || form.csp === 'on',
            hsts: form.hsts === '1' || form.hsts === 'on',
            trustedProxies: proxies,
          },
        }).then(function () {
          ctx.toast(t('ins.policy_saved'), 'ok');
          return ctx.reload();
        });
      },
      createTemplate: function (ctx, form) {
        var tags = String(form.tags || '').split(',').map(function (tag) { return tag.trim(); }).filter(Boolean);
        return ctx.api('/api/templates', {
          method: 'POST',
          body: {
            name: form.name,
            quotaBytes: Math.round((Number(form.quotaGb) || 0) * 1024 * 1024 * 1024),
            expiresInDays: Number(form.expiresInDays) || 0,
            limitMbps: Number(form.limitMbps) || 0,
            tags: tags,
          },
        }).then(function () {
          ctx.toast(t('common.create'), 'ok');
          return ctx.reload();
        });
      },
      createChannel: function (ctx, form) {
        var events = String(form.events || '').split(',').map(function (event) { return event.trim(); }).filter(Boolean);
        return ctx.api('/api/notify/channels', {
          method: 'POST',
          body: {
            type: form.type,
            name: form.name,
            config: { url: form.url, token: form.token, chatId: form.chatId },
            events: events,
          },
        }).then(function () {
          ctx.toast(t('common.create'), 'ok');
          return ctx.reload();
        });
      },
    },
  };
}(typeof globalThis !== 'undefined' ? globalThis : this));
