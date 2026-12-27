/* Portal — admin views: servers, settings, API, logs, system. */
(function (root) {
  'use strict';

  var V = root.PortalViews = root.PortalViews || {};
  var PC = root.PC;
  var esc = PC.esc;
  var t = PC.t;

  function switchControl(name, on, label) {
    return '<label class="check" style="justify-content:space-between;width:100%;gap:14px">' +
      '<span>' + esc(label) + '</span>' +
      '<span class="switch' + (on ? ' on' : '') + '" role="switch" aria-checked="' + (on ? 'true' : 'false') +
      '" data-switch="' + esc(name) + '" tabindex="0"></span>' +
      '<input type="hidden" name="' + esc(name) + '" value="' + (on ? '1' : '0') + '">' +
      '</label>';
  }

  /* ---------------------------------------------------------------- servers */
  V.servers = {
    title: function () { return t('servers.title'); },
    subtitle: function () { return t('servers.subtitle'); },
    load: function (ctx) {
      return ctx.api('/api/servers').then(function (data) { ctx.setState({ servers: data }); });
    },
    toolbar: function () {
      return '<button class="btn primary" data-action="serverNew">' + PC.icon('plus', 16) + ' ' + esc(t('servers.new')) + '</button>';
    },
    html: function (state) {
      var servers = ((state.servers || {}).servers) || [];
      if (!servers.length) {
        return '<div class="empty"><div class="glyph">' + PC.icon('server', 26) + '</div>' +
          '<h4>' + esc(t('servers.new')) + '</h4><p>' + esc(t('setup.hint_port')) + '</p>' +
          '<button class="btn primary mt-8" data-action="serverNew">' + PC.icon('plus', 16) + ' ' + esc(t('servers.new')) + '</button></div>';
      }
      var cards = servers.map(function (server) {
        var status = server.status || {};
        return '<div class="card">' +
          '<div class="card-head"><span class="' + (status.up ? 'dot-live' : 'dot-live off') + '"></span>' +
          '<h3>' + esc(server.iface) + '</h3><span class="pill muted">' + esc(server.name) + '</span>' +
          '<div class="spacer"></div>' +
          '<span class="pill ' + (status.up ? 'ok' : 'danger') + '">' + esc(status.up ? t('servers.up') : t('servers.down')) + '</span>' +
          '<span class="pill accent mono-sm">UDP ' + PC.num(server.listenPort) + '</span></div>' +
          '<div class="dl">' +
          '<div class="item"><div class="k">' + esc(t('servers.endpoint')) + '</div><div class="v mono">' + esc(server.endpoint) + '</div></div>' +
          '<div class="item"><div class="k">' + esc(t('servers.peers')) + '</div><div class="v">' + PC.num(server.activePeers) + ' / ' + PC.num(server.peers) + '</div></div>' +
          '<div class="item"><div class="k">' + esc(t('servers.traffic')) + '</div><div class="v">' + esc(server.trafficHuman) + '</div></div>' +
          '<div class="item"><div class="k">' + esc(t('servers.address')) + '</div><div class="v mono">' + esc(server.addressV4) + '</div></div>' +
          '<div class="item"><div class="k">IPv6</div><div class="v mono">' + esc(server.addressV6 || '—') + '</div></div>' +
          '<div class="item"><div class="k">' + esc(t('servers.mtu')) + '</div><div class="v mono">' + PC.num(server.mtu) + '</div></div>' +
          ((server.extraPorts || []).length
            ? '<div class="item"><div class="k">' + esc(t('servers.extra_ports')) + '</div><div class="v mono">' + esc(server.extraPorts.join(', ')) + '</div></div>'
            : '') +
          '</div>' +
          '<div class="divider"></div>' +
          '<div class="kv"><div class="kv-row"><span class="k">' + esc(t('servers.public_key')) + '</span>' +
          '<span class="v mono-sm" data-copy="' + esc(server.publicKey) + '">' + esc(server.publicKey) + '</span></div></div>' +
          '<div class="row wrap mt-16">' +
          '<button class="btn small" data-action="serverApply" data-id="' + esc(server.id) + '">' + PC.icon('refresh', 14) + ' ' + esc(t('servers.apply')) + '</button>' +
          '<button class="btn small ghost" data-action="serverRestart" data-id="' + esc(server.id) + '">' + PC.icon('power', 14) + ' ' + esc(t('servers.restart')) + '</button>' +
          '<a class="btn small ghost" href="/api/servers/' + esc(server.id) + '/conf">' + PC.icon('download', 14) + ' ' + esc(t('servers.conf')) + '</a>' +
          '<button class="btn small ghost" data-action="serverEditOpen" data-id="' + esc(server.id) + '">' + PC.icon('edit', 14) + ' ' + esc(t('servers.edit')) + '</button>' +
          '<div class="grow"></div>' +
          '<button class="btn small danger" data-action="serverDelete" data-id="' + esc(server.id) + '">' + PC.icon('trash', 14) + '</button>' +
          '</div></div>';
      }).join('');
      return '<div class="stack">' +
        ((state.servers || {}).mode === 'simulate'
          ? '<div class="banner">' + PC.icon('alert', 16) + '<div class="grow"><b>' + esc(t('dash.mode.simulate')) + '</b> — ' +
            esc(t('dash.mode_note')) + '</div></div>'
          : '') +
        '<div class="grid cols-2">' + cards + '</div></div>';
    },
    actions: {
      serverNew: function (ctx) {
        var body = '<form data-form="server" id="server-form" class="stack">' +
          '<div class="field-row">' +
          '<div class="field"><label>' + esc(t('servers.name')) + '</label><input class="input" name="name" value="Interface" required></div>' +
          '<div class="field"><label>' + esc(t('servers.iface')) + '</label><input class="input mono" name="iface" value="wg1" required></div>' +
          '</div>' +
          '<div class="field-row three">' +
          '<div class="field"><label>' + esc(t('servers.listen_port')) + '</label><input class="input mono" name="listenPort" type="number" value="51821"></div>' +
          '<div class="field"><label>' + esc(t('servers.mtu')) + '</label><input class="input mono" name="mtu" type="number" value="1420"></div>' +
          '<div class="field"><label>' + esc(t('servers.out_iface')) + '</label><input class="input mono" name="outIface" value="eth0"></div>' +
          '</div>' +
          '<div class="field-row">' +
          '<div class="field"><label>' + esc(t('setup.subnet')) + '</label><input class="input mono" name="subnetV4" value="10.66.67.0/24"></div>' +
          '<div class="field"><label>' + esc(t('setup.subnet6')) + '</label><input class="input mono" name="subnetV6" value="fd42:43:43::/64"></div>' +
          '</div>' +
          '<div class="field"><label>' + esc(t('servers.port_hopping')) + '</label><input class="input mono" name="extraPorts" placeholder="51822, 51823">' +
          '<span class="hint">' + esc(t('servers.port_hopping_hint')) + '</span></div>' +
          '</form>';
        ctx.modal({
          title: t('servers.add_title'), body: body, wide: true,
          footer: '<button class="btn ghost" data-close>' + esc(t('common.cancel')) + '</button>' +
            '<button class="btn primary" data-submit="server-form">' + esc(t('common.create')) + '</button>'
        });
      },
      server: function (ctx, form) {
        var payload = {
          name: form.name,
          iface: form.iface,
          listenPort: Number(form.listenPort) || 51821,
          mtu: Number(form.mtu) || 1420,
          outIface: form.outIface || 'eth0',
          subnetV4: form.subnetV4,
          subnetV6: form.subnetV6,
          addressV4: (form.subnetV4 || '').replace(/\.0\/(\d+)$/, '.1/$1'),
          addressV6: (form.subnetV6 || '').replace(/::$/, '::1'),
          extraPorts: String(form.extraPorts || '').split(/[\s,]+/).map(Number).filter(function (n) { return n > 0; })
        };
        return ctx.api('/api/servers', { method: 'POST', body: payload }).then(function () {
          ctx.closeModal();
          ctx.toast(t('servers.created'), 'ok');
          return ctx.reload();
        });
      },
      serverApply: function (ctx, el) {
        return ctx.api('/api/servers/' + el.getAttribute('data-id') + '/apply', { method: 'POST' }).then(function (res) {
          var applied = (res && res.applied) || {};
          ctx.toast(applied.ok ? t('servers.applied') : (applied.error || t('toast.error')), applied.ok ? 'ok' : 'error');
          return ctx.reload();
        });
      },
      serverRestart: function (ctx, el) {
        return ctx.api('/api/servers/' + el.getAttribute('data-id') + '/restart', { method: 'POST' }).then(function () {
          ctx.toast(t('servers.restarted'), 'ok');
          return ctx.reload();
        });
      },
      serverDelete: function (ctx, el) {
        var id = el.getAttribute('data-id');
        return ctx.confirm({ title: t('servers.delete'), body: t('servers.delete_confirm'), danger: true })
          .then(function (yes) {
            if (!yes) return null;
            return ctx.api('/api/servers/' + id + '?force=1', { method: 'DELETE' }).then(function () {
              ctx.toast(t('toast.deleted'), 'ok');
              return ctx.reload();
            });
          });
      },
      serverEditOpen: function (ctx, el) {
        var id = el.getAttribute('data-id');
        var server = (((ctx.state.servers || {}).servers) || []).filter(function (item) { return item.id === id; })[0];
        if (!server) return null;
        var body = '<form data-form="serverEdit" id="server-edit" data-id="' + esc(id) + '" class="stack">' +
          '<div class="field-row">' +
          '<div class="field"><label>' + esc(t('servers.name')) + '</label><input class="input" name="name" value="' + esc(server.name) + '"></div>' +
          '<div class="field"><label>' + esc(t('servers.listen_port')) + '</label><input class="input mono" name="listenPort" type="number" value="' + esc(server.listenPort) + '"></div>' +
          '</div>' +
          '<div class="field-row">' +
          '<div class="field"><label>' + esc(t('servers.mtu')) + '</label><input class="input mono" name="mtu" type="number" value="' + esc(server.mtu) + '"></div>' +
          '<div class="field"><label>' + esc(t('servers.out_iface')) + '</label><input class="input mono" name="outIface" value="' + esc(server.outIface) + '"></div>' +
          '</div>' +
          '<div class="field"><label>' + esc(t('servers.port_hopping')) + '</label><input class="input mono" name="extraPorts" value="' +
          esc((server.extraPorts || []).join(', ')) + '"><span class="hint">' + esc(t('servers.port_hopping_hint')) + '</span></div>' +
          '</form>';
        ctx.modal({
          title: t('servers.edit') + ' · ' + server.iface, body: body, wide: true,
          footer: '<button class="btn ghost" data-close>' + esc(t('common.cancel')) + '</button>' +
            '<button class="btn primary" data-submit="server-edit">' + esc(t('common.save')) + '</button>'
        });
      },
      serverEdit: function (ctx, form, ev) {
        var id = ev.target.getAttribute('data-id');
        return ctx.api('/api/servers/' + id, {
          method: 'PATCH',
          body: {
            name: form.name,
            listenPort: Number(form.listenPort),
            mtu: Number(form.mtu),
            outIface: form.outIface,
            extraPorts: String(form.extraPorts || '').split(/[\s,]+/).map(Number).filter(function (n) { return n > 0; })
          }
        }).then(function () {
          ctx.closeModal();
          ctx.toast(t('servers.updated'), 'ok');
          return ctx.reload();
        });
      }
    }
  };

  /* --------------------------------------------------------------- settings */
  V.settings = {
    title: function () { return t('settings.title'); },
    subtitle: function () { return t('settings.subtitle'); },
    load: function (ctx) {
      return Promise.all([
        ctx.api('/api/settings'),
        ctx.api('/api/sessions').catch(function () { return { sessions: [] }; }),
        ctx.api('/api/alerts').catch(function () { return { open: [] }; })
      ]).then(function (results) {
        ctx.setState({ settings: results[0], sessions: results[1].sessions || [], alerts: results[2] });
      });
    },
    html: function (state) {
      var s = state.settings || {};
      var wg = s.wgDefaults || {};
      var sub = s.subscription || {};
      var notify = s.notifications || {};
      var sec = s.security || {};
      var maint = s.maintenance || {};
      var brand = s.branding || {};
      var tab = state.settingsTab || 'general';
      var presets = (state.boot || {}).dnsPresets || {};
      var allowed = (state.boot || {}).allowedIpsPresets || {};
      var tabs = [
        ['general', t('settings.tab.general'), 'settings'],
        ['wg', t('settings.tab.wg'), 'shield'],
        ['sub', t('settings.tab.sub'), 'link'],
        ['notify', t('settings.tab.notify'), 'alert'],
        ['security', t('settings.tab.security'), 'lock'],
        ['alerts', t('settings.tab.alerts'), 'alert'],
        ['branding', t('settings.tab.branding'), 'zap'],
        ['maintenance', t('settings.tab.maintenance'), 'database']
      ];
      var tabBar = '<div class="tabs">' + tabs.map(function (item) {
        return '<button class="tab' + (tab === item[0] ? ' active' : '') + '" data-action="settingsTab" data-tab="' + item[0] + '">' +
          PC.icon(item[2], 15) + ' ' + esc(item[1]) + '</button>';
      }).join('') + '</div>';

      var panels = {};

      panels.general = '<div class="grid cols-2">' +
        '<div class="field"><label>' + esc(t('settings.domain')) + '</label><input class="input mono" name="domain" value="' + esc(s.domain || '') + '"></div>' +
        '<div class="field"><label>' + esc(t('settings.public_host')) + '</label><input class="input mono" name="publicHost" value="' + esc(s.publicHost || '') + '"></div>' +
        '<div class="field"><label>' + esc(t('settings.panel_port')) + '</label><input class="input mono" name="panelPort" type="number" value="' + esc(s.panelPort || 443) + '"></div>' +
        '<div class="field"><label>' + esc(t('common.language')) + '</label><select class="select" name="language">' +
        '<option value="fa"' + (s.language === 'fa' ? ' selected' : '') + '>فارسی</option>' +
        '<option value="en"' + (s.language === 'en' ? ' selected' : '') + '>English</option></select></div>' +
        '<div class="field"><label>' + esc(t('common.theme')) + '</label><select class="select" name="theme">' +
        '<option value="dark"' + (s.theme === 'dark' ? ' selected' : '') + '>' + esc(t('common.dark')) + '</option>' +
        '<option value="light"' + (s.theme === 'light' ? ' selected' : '') + '>' + esc(t('common.light')) + '</option></select></div>' +
        '<div class="field"><label>' + esc(t('settings.tls')) + '</label>' +
        switchControl('panelTls', s.panelTls !== false, s.panelTls !== false ? 'TLS' : 'HTTP') + '</div>' +
        '</div>';

      panels.wg = '<div class="grid cols-2">' +
        '<div class="field"><label>' + esc(t('settings.wg_port')) + '</label><input class="input mono" name="wg.listenPort" type="number" value="' + esc(wg.listenPort || 51820) + '"></div>' +
        '<div class="field"><label>' + esc(t('settings.mtu')) + '</label><input class="input mono" name="wg.mtu" type="number" value="' + esc(wg.mtu || 1420) + '"></div>' +
        '<div class="field full"><label>' + esc(t('settings.endpoint_host')) + '</label><input class="input mono" name="wg.endpointHost" value="' +
        esc(wg.endpointHost || '') + '" placeholder="' + esc(s.publicHost || 'vpn.example.com') + '"><span class="hint">' +
        esc(t('settings.endpoint_hint')) + '</span></div>' +
        '<div class="field"><label>' + esc(t('settings.keepalive')) + '</label><input class="input mono" name="wg.keepalive" type="number" value="' + esc(wg.keepalive || 0) + '"></div>' +
        '<div class="field"><label>' + esc(t('settings.dns_preset')) + '</label><select class="select" name="wg.dnsPreset">' +
        Object.keys(presets).map(function (key) {
          return '<option value="' + esc(key) + '"' + (wg.dnsPreset === key ? ' selected' : '') + '>' + esc(presets[key].label) +
            ' — ' + esc((presets[key].v4 || []).join(', ') || presets[key].note) + '</option>';
        }).join('') + '</select><span class="hint">' + esc(t('settings.dns_hint')) + '</span></div>' +
        '<div class="field"><label>' + esc(t('settings.dns_custom')) + '</label><input class="input mono" name="wg.dnsCustom" value="' +
        esc((wg.dnsCustom || []).join(', ')) + '" placeholder="1.1.1.1, 9.9.9.9"></div>' +
        '<div class="field"><label>' + esc(t('settings.allowed')) + '</label><select class="select" name="wg.allowedIps">' +
        Object.keys(allowed).map(function (key) {
          return '<option value="' + esc(allowed[key].value) + '"' + (wg.allowedIps === allowed[key].value ? ' selected' : '') + '>' +
            esc(allowed[key].label) + '</option>';
        }).join('') + '</select></div>' +
        '</div>' +
        '<div class="divider"></div>' + switchControl('wg.ipv6', wg.ipv6 !== false, t('settings.ipv6')) +
        '<div class="banner info mt-16">' + PC.icon('info', 16) + '<div class="grow">' + esc(t('peer.sub_hint')) + '</div></div>';

      panels.sub = '<div class="grid cols-2">' +
        '<div class="field"><label>' + esc(t('settings.sub_path')) + '</label><input class="input mono" name="sub.path" value="' + esc(sub.path || 'sub') + '"></div>' +
        '<div class="field"><label>' + esc(t('settings.sub_base')) + '</label><input class="input mono" name="sub.baseUrl" value="' + esc(sub.baseUrl || '') + '" placeholder="https://' + esc(s.publicHost || 'example.com') + '"></div>' +
        '</div><div class="divider"></div>' + switchControl('sub.enabled', sub.enabled !== false, t('settings.sub_enabled')) +
        '<div class="mt-16"><div class="hr-label">' + esc(t('peer.sub_link')) + '</div>' +
        '<div class="copy-row mt-8"><span class="grow">' + esc((sub.baseUrl || ('https://' + (s.publicHost || ''))) + '/' + (sub.path || 'sub') + '/&lt;token&gt;') + '</span></div></div>';

      panels.notify = '<div class="grid cols-2">' +
        '<div class="field"><label>' + esc(t('settings.webhook')) + '</label><input class="input mono" name="notify.webhookUrl" value="' + esc(notify.webhookUrl || '') + '" placeholder="https://hooks.example.com/portal"></div>' +
        '<div class="field"><label>' + esc(t('settings.telegram_token')) + '</label><input class="input mono" name="notify.telegramToken" value="' + esc(notify.telegramToken || '') + '"></div>' +
        '<div class="field"><label>' + esc(t('settings.telegram_chat')) + '</label><input class="input mono" name="notify.telegramChatId" value="' + esc(notify.telegramChatId || '') + '"></div>' +
        '</div><div class="divider"></div>' +
        '<div class="hr-label">' + esc(t('settings.notify_events')) + '</div>' +
        '<div class="grid cols-2 mt-8">' +
        ['peerCreated', 'peerDisabled', 'quotaExceeded', 'expiringSoon'].map(function (event) {
          var on = notify.events && notify.events[event];
          return '<label class="check"><input type="checkbox" name="notify.event.' + event + '"' + (on ? ' checked' : '') + '> ' +
            esc(t('settings.event.' + event)) + '</label>';
        }).join('') +
        '</div>' +
        '<button type="button" class="btn ghost mt-16" data-action="testNotify">' + PC.icon('alert', 15) + ' ' + esc(t('settings.test_notify')) + '</button>';

      panels.security = '<div class="grid cols-3">' +
        '<div class="field"><label>' + esc(t('settings.session_hours')) + '</label><input class="input mono" name="sec.sessionHours" type="number" value="' + esc(sec.sessionHours || 12) + '"></div>' +
        '<div class="field"><label>' + esc(t('settings.max_failed')) + '</label><input class="input mono" name="sec.maxFailed" type="number" value="' + esc(sec.maxFailed || 8) + '"></div>' +
        '<div class="field"><label>' + esc(t('settings.lock_minutes')) + '</label><input class="input mono" name="sec.lockMinutes" type="number" value="' + esc(sec.lockMinutes || 15) + '"></div>' +
        '<div class="field full"><label>' + esc(t('settings.allowed_cidrs')) + '</label><input class="input mono" name="sec.allowedCidrs" value="' +
        esc((sec.allowedCidrs || []).join(', ')) + '" placeholder="1.2.3.4, 10.0.0.0/8"></div>' +
        '</div>' +
        '<div class="divider"></div>' +
        '<div class="card tight" style="background:var(--surface-2)"><div class="card-head"><h3>' + esc(t('settings.twofa')) + '</h3>' +
        '<div class="spacer"></div><span class="pill ' + ((state.me && state.me.owner && state.me.owner.twoFactor) ? 'ok' : 'muted') + '">' +
        esc((state.me && state.me.owner && state.me.owner.twoFactor) ? t('common.enabled') : t('common.disabled')) + '</span></div>' +
        '<p class="hint">' + esc(t('settings.twofa_hint')) + '</p>' +
        '<div class="row mt-8">' +
        ((state.me && state.me.owner && state.me.owner.twoFactor)
          ? '<button type="button" class="btn small danger" data-action="totpOff">' + esc(t('settings.twofa_disable')) + '</button>'
          : '<button type="button" class="btn small primary" data-action="totpOn">' + esc(t('settings.twofa_enable')) + '</button>') +
        '</div></div>' +
        '<div class="card tight mt-16" style="background:var(--surface-2)"><div class="card-head"><h3>' + esc(t('settings.change_password')) + '</h3></div>' +
        '<form data-form="password" class="grid cols-2">' +
        '<div class="field"><label>' + esc(t('settings.current_password')) + '</label><input class="input" name="current" type="password" required></div>' +
        '<div class="field"><label>' + esc(t('settings.new_password')) + '</label><input class="input" name="next" type="password" required minlength="8"></div>' +
        '<div><button class="btn primary" type="submit">' + esc(t('common.save')) + '</button></div>' +
        '</form></div>' +
        '<div class="card tight mt-16" style="background:var(--surface-2)"><div class="card-head"><h3>' + esc(t('settings.sessions')) + '</h3>' +
        '<div class="spacer"></div><button type="button" class="btn small ghost" data-action="revokeAll">' + esc(t('settings.revoke_all')) + '</button></div>' +
        '<div class="list">' + ((state.sessions || []).length
          ? state.sessions.map(function (session) {
            return '<div class="list-item"><div class="grow"><div class="title mono-sm">' + esc(session.ip) +
              (session.current ? ' · <span class="pill ok">' + esc(t('settings.current_session')) + '</span>' : '') + '</div>' +
              '<div class="sub">' + esc(String(session.ua || '').slice(0, 60)) + ' · ' + esc(PC.relTime(session.lastSeen)) + '</div></div>' +
              (session.current ? '' : '<button type="button" class="btn small ghost" data-action="revokeSession" data-sid="' + esc(session.sid) + '">' +
                esc(t('settings.revoke')) + '</button>') + '</div>';
          }).join('')
          : '<div class="empty" style="padding:16px"><p>' + esc(t('common.empty')) + '</p></div>') +
        '</div></div>';

      var alertsCfg = s.alerts || {};
      panels.alerts = '<div class="grid cols-3">' +
        '<div class="field"><label>' + esc(t('settings.alerts_quota')) + '</label><input class="input mono" name="alerts.quotaPct" type="number" min="0" max="100" value="' +
        esc(alertsCfg.quotaPct === undefined ? 90 : alertsCfg.quotaPct) + '"></div>' +
        '<div class="field"><label>' + esc(t('settings.alerts_disk')) + '</label><input class="input mono" name="alerts.diskPct" type="number" min="0" max="100" value="' +
        esc(alertsCfg.diskPct === undefined ? 90 : alertsCfg.diskPct) + '"></div>' +
        '<div class="field"><label>' + esc(t('settings.alerts_offline')) + '</label><input class="input mono" name="alerts.offlineMinutes" type="number" min="0" max="1440" value="' +
        esc(alertsCfg.offlineMinutes || 0) + '"></div>' +
        '</div><p class="hint mt-8">' + esc(t('settings.alerts_hint')) + '</p>' +
        '<div class="divider"></div>' +
        '<div class="row"><div class="grow"></div>' +
        '<button type="button" class="btn small ghost" data-action="evaluateAlerts">' + PC.icon('refresh', 14) + ' ' + esc(t('alerts.open')) + '</button>' +
        '<button type="button" class="btn small ghost" data-action="closeAlerts">' + PC.icon('check', 14) + ' ' + esc(t('alerts.close_all')) + '</button></div>' +
        '<div class="list mt-8">' + ((state.alerts && state.alerts.open && state.alerts.open.length)
          ? state.alerts.open.map(function (item) {
            return '<div class="list-item"><span class="pill warn">' + esc(item.level || 'warn') + '</span>' +
              '<div class="grow"><div class="title">' + esc(item.text || item.key) + '</div>' +
              '<div class="sub">' + esc(PC.relTime(item.at)) + '</div></div></div>';
          }).join('')
          : '<div class="empty" style="padding:14px"><p>' + esc(t('alerts.none')) + '</p></div>') + '</div>';

      panels.branding = '<div class="grid cols-2">' +
        '<div class="field"><label>' + esc(t('settings.brand_name')) + '</label><input class="input" name="brand.panelName" value="' + esc(brand.panelName || 'Portal') + '"></div>' +
        '<div class="field"><label>' + esc(t('settings.brand_tagline')) + '</label><input class="input" name="brand.tagline" value="' + esc(brand.tagline || '') + '"></div>' +
        '</div><div class="row mt-16"><img src="/assets/img/logo-192.png" alt="logo" width="64" height="64" style="border-radius:16px">' +
        '<div class="grow mono-sm">/assets/img/logo.png · /assets/img/favicon.png · /assets/img/apple-touch-icon.png</div></div>';

      panels.maintenance = '<div class="grid cols-2">' +
        '<div class="field"><label>' + esc(t('settings.backup_keep')) + '</label><input class="input mono" name="maint.backupKeep" type="number" value="' + esc(maint.backupKeep || 7) + '"></div>' +
        '<div class="field"><label>' + esc(t('settings.sample_seconds')) + '</label><input class="input mono" name="maint.sampleSeconds" type="number" value="' + esc(maint.sampleSeconds || 60) + '"></div>' +
        '</div><div class="divider"></div>' +
        switchControl('maint.autoBackup', maint.autoBackup !== false, t('settings.backup_auto')) +
        '<p class="hint mt-8">' + esc(t('settings.backup_note')) + '</p>' +
        '<div class="divider"></div>' +
        switchControl('maint.mode', maint.mode === true, t('settings.maintenance_mode')) +
        '<div class="grid cols-2 mt-16">' +
        '<div class="field"><label>' + esc(t('settings.maintenance_notice')) + '</label><input class="input" name="maint.notice" value="' + esc(maint.notice || '') + '"></div>' +
        '<div class="field"><label>' + esc(t('settings.updates_channel')) + '</label><select class="select" name="updates.channel">' +
        ['stable', 'beta'].map(function (ch) {
          var active = (s.updates && s.updates.channel || 'stable') === ch;
          return '<option value="' + ch + '"' + (active ? ' selected' : '') + '>' + ch + '</option>';
        }).join('') + '</select></div>' +
        '<div class="field"><label>' + esc(t('settings.window_start')) + '</label><input class="input mono" name="maint.windowStart" placeholder="02:00" value="' + esc(maint.windowStart || '') + '"></div>' +
        '<div class="field"><label>' + esc(t('settings.window_end')) + '</label><input class="input mono" name="maint.windowEnd" placeholder="04:00" value="' + esc(maint.windowEnd || '') + '"></div>' +
        '</div>' +
        switchControl('maint.monthlyReset', maint.monthlyReset === true, t('settings.monthly_reset')) +
        switchControl('updates.auto', Boolean(s.updates && s.updates.auto), t('settings.updates_auto')) +
        '<div class="row mt-16"><a class="btn small" href="/api/system/backup">' + PC.icon('download', 14) + ' ' + esc(t('system.download_backup')) + '</a>' +
        '<button type="button" class="btn small ghost" data-action="restore">' + PC.icon('upload', 14) + ' ' + esc(t('system.restore')) + '</button></div>';

      return '<form data-form="settings" class="stack">' + tabBar +
        '<div class="card">' + (panels[tab] || panels.general) + '</div>' +
        '<div class="row"><div class="grow"></div>' +
        '<button class="btn primary" type="submit">' + PC.icon('check', 16) + ' ' + esc(t('common.save')) + '</button></div>' +
        '</form>';
    },
    actions: {
      settingsTab: function (ctx, el) {
        ctx.setState({ settingsTab: el.getAttribute('data-tab') });
      },
      settings: function (ctx, form) {
        var payload = {
          domain: form.domain,
          publicHost: form.publicHost,
          panelPort: Number(form.panelPort) || 443,
          panelTls: String(form.panelTls) === '1',
          language: form.language,
          theme: form.theme,
          wgDefaults: {
            listenPort: Number(form['wg.listenPort']) || 51820,
            mtu: Number(form['wg.mtu']) || 1420,
            keepalive: Number(form['wg.keepalive']),
            endpointHost: form['wg.endpointHost'],
            dnsPreset: form['wg.dnsPreset'],
            dnsCustom: String(form['wg.dnsCustom'] || '').split(',').map(function (item) { return item.trim(); }).filter(Boolean),
            allowedIps: form['wg.allowedIps'],
            ipv6: String(form['wg.ipv6']) === '1'
          },
          subscription: {
            enabled: String(form['sub.enabled']) === '1',
            path: form['sub.path'],
            baseUrl: form['sub.baseUrl']
          },
          notifications: {
            webhookUrl: form['notify.webhookUrl'],
            telegramToken: form['notify.telegramToken'],
            telegramChatId: form['notify.telegramChatId'],
            events: {
              peerCreated: form['notify.event.peerCreated'] === true || form['notify.event.peerCreated'] === 'on',
              peerDisabled: form['notify.event.peerDisabled'] === true || form['notify.event.peerDisabled'] === 'on',
              quotaExceeded: form['notify.event.quotaExceeded'] === true || form['notify.event.quotaExceeded'] === 'on',
              expiringSoon: form['notify.event.expiringSoon'] === true || form['notify.event.expiringSoon'] === 'on'
            }
          },
          security: {
            sessionHours: Number(form['sec.sessionHours']) || 12,
            maxFailed: Number(form['sec.maxFailed']) || 8,
            lockMinutes: Number(form['sec.lockMinutes']) || 15,
            allowedCidrs: String(form['sec.allowedCidrs'] || '').split(/[,\s]+/).map(function (item) { return item.trim(); }).filter(Boolean)
          },
          alerts: {
            quotaPct: Number(form['alerts.quotaPct']) || 0,
            diskPct: Number(form['alerts.diskPct']) || 0,
            offlineMinutes: Number(form['alerts.offlineMinutes']) || 0
          },
          updates: {
            channel: form['updates.channel'] || 'stable',
            auto: String(form['updates.auto']) === '1'
          },
          maintenance: {
            autoBackup: String(form['maint.autoBackup']) === '1',
            backupKeep: Number(form['maint.backupKeep']) || 7,
            sampleSeconds: Number(form['maint.sampleSeconds']) || 60,
            mode: String(form['maint.mode']) === '1',
            notice: form['maint.notice'],
            monthlyReset: String(form['maint.monthlyReset']) === '1',
            windowStart: form['maint.windowStart'],
            windowEnd: form['maint.windowEnd']
          },
          branding: {
            panelName: form['brand.panelName'],
            tagline: form['brand.tagline']
          }
        };
        Object.keys(payload).forEach(function (key) {
          if (payload[key] === undefined) delete payload[key];
        });
        return ctx.api('/api/settings', { method: 'PATCH', body: payload }).then(function () {
          if (payload.language) ctx.applyLanguage(payload.language);
          if (payload.theme) ctx.applyTheme(payload.theme);
          ctx.toast(t('settings.saved'), 'ok');
          return ctx.reload();
        });
      },
      evaluateAlerts: function (ctx) {
        return ctx.api('/api/alerts/evaluate', { method: 'POST', body: {} }).then(function (res) {
          ctx.toast(t('alerts.open') + ' · ' + res.open, res.open ? 'warn' : 'ok');
          return ctx.reload();
        });
      },
      closeAlerts: function (ctx) {
        return ctx.api('/api/alerts/close', { method: 'POST', body: { all: true } }).then(function () {
          return ctx.reload();
        });
      },
      password: function (ctx, form) {
        return ctx.api('/api/me/password', { method: 'POST', body: { current: form.current, next: form.next } })
          .then(function () {
            ctx.toast(t('settings.password_changed'), 'ok');
            ctx.go('#/login');
          });
      },
      totpOn: function (ctx) {
        return ctx.api('/api/me/totp/setup', { method: 'POST' }).then(function (res) {
          ctx.modal({
            title: t('settings.twofa_enable'),
            body: '<p class="hint">' + esc(t('settings.twofa_scan')) + '</p>' +
              '<div class="row" style="gap:16px;align-items:center;flex-wrap:wrap">' +
              '<div class="qr-frame"><img src="/api/me/totp/qr.png?size=6" alt="otp" width="150" height="150" onerror="this.style.display=\'none\'"></div>' +
              '<div class="stack" style="gap:6px"><span class="hint">' + esc(t('settings.secret')) + '</span>' +
              '<code class="mono" data-copy="' + esc(res.secret) + '">' + esc(res.secret) + '</code></div></div>' +
              '<form data-form="totpEnable" id="totp-form" class="stack mt-16">' +
              '<div class="field"><label>' + esc(t('settings.twofa_code')) + '</label>' +
              '<input class="input mono" name="code" inputmode="numeric" maxlength="6" placeholder="123456" required></div></form>',
            footer: '<button class="btn ghost" data-close>' + esc(t('common.cancel')) + '</button>' +
              '<button class="btn primary" data-submit="totp-form">' + esc(t('common.confirm')) + '</button>'
          });
        });
      },
      totpEnable: function (ctx, form) {
        return ctx.api('/api/me/totp/enable', { method: 'POST', body: { code: form.code } }).then(function () {
          ctx.closeModal();
          ctx.toast(t('settings.twofa_enabled'), 'ok');
          return ctx.reload();
        });
      },
      totpOff: function (ctx) {
        return ctx.api('/api/me/totp/disable', { method: 'POST', body: {} }).then(function () {
          ctx.toast(t('settings.twofa_disabled'), 'warn');
          return ctx.reload();
        });
      },
      revokeSession: function (ctx, el) {
        return ctx.api('/api/sessions/' + el.getAttribute('data-sid'), { method: 'DELETE' }).then(function () {
          ctx.toast(t('logs.revoked'), 'ok');
          return ctx.reload();
        });
      },
      revokeAll: function (ctx) {
        return ctx.confirm({ title: t('settings.revoke_all'), body: t('settings.sessions'), danger: true }).then(function (yes) {
          if (!yes) return null;
          return ctx.api('/api/sessions/revoke-all', { method: 'POST' }).then(function () { return ctx.reload(); });
        });
      },
      testNotify: function (ctx) {
        return ctx.api('/api/system/test-notification', { method: 'POST' }).then(function (res) {
          ctx.toast(res.configured ? t('settings.notify_sent') : t('settings.notify_not_configured'), res.configured ? 'ok' : 'warn');
        });
      },
      restore: function (ctx) {
        var input = document.createElement('input');
        input.type = 'file';
        input.accept = 'application/json,.json';
        input.onchange = function () {
          var file = input.files && input.files[0];
          if (!file) return;
          var reader = new FileReader();
          reader.onload = function () {
            var parsed;
            try { parsed = JSON.parse(String(reader.result)); } catch (err) { ctx.toast(t('error.validation'), 'error'); return; }
            ctx.confirm({ title: t('system.restore'), body: t('system.restore_hint'), danger: true }).then(function (yes) {
              if (!yes) return null;
              return ctx.api('/api/system/restore', { method: 'POST', body: parsed }).then(function () {
                ctx.toast(t('system.restored'), 'ok');
                return ctx.reload();
              });
            });
          };
          reader.readAsText(file);
        };
        input.click();
      }
    }
  };

  /* -------------------------------------------------------------------- API */
  V.api = {
    title: function () { return t('api.title'); },
    subtitle: function () { return t('api.subtitle'); },
    load: function (ctx) {
      return ctx.api('/api/apikeys').then(function (data) { ctx.setState({ keys: data }); });
    },
    toolbar: function () {
      return '<button class="btn primary" data-action="keyNew">' + PC.icon('plus', 16) + ' ' + esc(t('api.new')) + '</button>';
    },
    html: function (state) {
      var data = state.keys || {};
      var keys = data.keys || [];
      var rows = keys.map(function (key) {
        return '<tr><td><div class="cell-name"><div class="avatar">' + PC.icon('key', 16) + '</div>' +
          '<div><div class="name">' + esc(key.name) + '</div><div class="sub mono">' + esc(key.prefix) + '…</div></div></div></td>' +
          '<td>' + (key.scopes || []).map(function (scope) {
            return '<span class="pill ' + (scope === 'write' ? 'accent' : 'muted') + '">' + esc(scope) + '</span>';
          }).join(' ') + '</td>' +
          '<td class="mono-sm">' + esc(PC.fmtDate(key.createdAt)) + '</td>' +
          '<td class="mono-sm">' + (key.lastUsed ? esc(PC.relTime(key.lastUsed)) : '—') + '</td>' +
          '<td class="mono-sm">' + (key.expiresAt ? esc(PC.fmtDate(key.expiresAt)) : esc(t('common.never'))) + '</td>' +
          '<td><div class="cell-actions"><button class="btn small danger" data-action="keyRevoke" data-id="' + esc(key.id) + '">' +
          esc(t('api.revoke')) + '</button></div></td></tr>';
      }).join('');

      var base = (data.baseUrl || ('https://' + ((state.settings || {}).publicHost || '') + '/api/v1'));
      var curl = 'curl -H "X-API-Key: pk_xxx" ' + base + '/peers';

      return '<div class="stack">' +
        (data.apiEnabled === false
          ? '<div class="banner">' + PC.icon('alert', 16) + '<div class="grow">' + esc(t('api.disabled_note')) + '</div></div>' : '') +
        '<div class="card" style="padding:0;overflow:hidden">' +
        (keys.length
          ? '<div class="table-wrap" style="border:none"><table class="data"><thead><tr>' +
            '<th>' + esc(t('api.name')) + '</th><th>' + esc(t('api.scopes')) + '</th><th>' + esc(t('api.created_at')) + '</th>' +
            '<th>' + esc(t('api.last_used')) + '</th><th>' + esc(t('api.expires')) + '</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
          : '<div class="empty"><div class="glyph">' + PC.icon('key', 24) + '</div><h4>' + esc(t('api.no_keys')) + '</h4>' +
            '<button class="btn primary mt-8" data-action="keyNew">' + PC.icon('plus', 16) + ' ' + esc(t('api.new')) + '</button></div>') +
        '</div>' +
        '<div class="grid cols-2">' +
        '<div class="card"><div class="card-head"><h3>' + esc(t('api.endpoints')) + '</h3><div class="spacer"></div>' +
        '<a class="btn small ghost" href="/api/openapi.json" target="_blank">' + PC.icon('external', 14) + ' ' + esc(t('api.openapi')) + '</a></div>' +
        '<div class="kv">' +
        [['GET', '/peers'], ['POST', '/peers'], ['GET', '/peers/{id}'], ['PATCH', '/peers/{id}'], ['DELETE', '/peers/{id}'],
          ['POST', '/peers/{id}/renew'], ['GET', '/peers/{id}/config'], ['GET', '/peers/{id}/qr.png'], ['GET', '/servers'],
          ['GET', '/stats'], ['GET', '/subscriptions']].map(function (row) {
          return '<div class="kv-row"><span class="pill muted mono-sm">' + row[0] + '</span>' +
            '<span class="v mono-sm">' + esc('/api/v1' + row[1]) + '</span></div>';
        }).join('') +
        '</div></div>' +
        '<div class="card"><div class="card-head"><h3>' + esc(t('api.example')) + '</h3></div>' +
        '<div class="code">' + esc(curl) + '</div>' +
        '<p class="hint mt-8">' + esc(t('api.token_hint')) + '</p>' +
        '<div class="copy-row mt-16"><span class="grow mono-sm">' + esc(base) + '</span>' +
        '<button class="btn small ghost" data-action="copyBase">' + PC.icon('copy', 14) + '</button></div></div>' +
        '</div></div>';
    },
    actions: {
      keyNew: function (ctx) {
        ctx.modal({
          title: t('api.new'),
          body: '<form data-form="key" id="key-form" class="stack">' +
            '<div class="field"><label>' + esc(t('api.name')) + '</label><input class="input" name="name" placeholder="ci-pipeline" required></div>' +
            '<div class="field"><label>' + esc(t('api.scopes')) + '</label><select class="select" name="scope">' +
            '<option value="read">' + esc(t('api.scope_read')) + '</option>' +
            '<option value="write">' + esc(t('api.scope_write')) + '</option></select></div>' +
            '<div class="field"><label>' + esc(t('api.expires')) + ' (' + esc(t('common.days')) + ')</label>' +
            '<input class="input mono" name="expiresInDays" type="number" min="0" placeholder="90"></div></form>',
          footer: '<button class="btn ghost" data-close>' + esc(t('common.cancel')) + '</button>' +
            '<button class="btn primary" data-submit="key-form">' + esc(t('common.create')) + '</button>'
        });
      },
      key: function (ctx, form) {
        return ctx.api('/api/apikeys', {
          method: 'POST',
          body: { name: form.name, scopes: [form.scope], expiresInDays: Number(form.expiresInDays) || null }
        }).then(function (res) {
          ctx.closeModal();
          ctx.modal({
            title: t('api.created'),
            body: '<p class="hint">' + esc(t('api.token_hint')) + '</p>' +
              '<div class="copy-row"><span class="grow mono" data-copy="' + esc(res.token) + '">' + esc(res.token) + '</span>' +
              '<button class="btn small ghost" data-action="copyToken" data-copy-value="' + esc(res.token) + '">' + PC.icon('copy', 14) + '</button></div>',
            footer: '<button class="btn primary" data-close>' + esc(t('common.close')) + '</button>'
          });
          return ctx.reload();
        });
      },
      keyRevoke: function (ctx, el) {
        var id = el.getAttribute('data-id');
        return ctx.confirm({ title: t('api.revoke'), body: t('api.revoke_confirm'), danger: true }).then(function (yes) {
          if (!yes) return null;
          return ctx.api('/api/apikeys/' + id, { method: 'DELETE' }).then(function () {
            ctx.toast(t('toast.deleted'), 'ok');
            return ctx.reload();
          });
        });
      },
      copyBase: function (ctx) {
        var base = ((ctx.state.keys || {}).baseUrl) || '';
        return ctx.copy(base).then(function () { ctx.toast(t('toast.copied'), 'ok'); });
      },
      copyToken: function (ctx, el) {
        return ctx.copy(el.getAttribute('data-copy-value') || '').then(function () { ctx.toast(t('toast.copied'), 'ok'); });
      }
    }
  };

  /* ------------------------------------------------------------------- logs */
  V.logs = {
    title: function () { return t('logs.title'); },
    subtitle: function () { return t('logs.subtitle'); },
    load: function (ctx) {
      return Promise.all([ctx.api('/api/audit?limit=200'), ctx.api('/api/sessions')])
        .then(function (results) {
          ctx.setState({ audit: results[0], sessions: results[1].sessions || [] });
        });
    },
    html: function (state) {
      var tab = state.logsTab || 'audit';
      var audit = (state.audit || {}).audit || [];
      var events = (state.audit || {}).events || [];
      var sessions = state.sessions || [];
      var tabs = [['audit', t('logs.tab.audit'), 'shield'], ['events', t('logs.tab.events'), 'activity'], ['sessions', t('logs.tab.sessions'), 'lock']];
      var bar = '<div class="tabs">' + tabs.map(function (item) {
        return '<button class="tab' + (tab === item[0] ? ' active' : '') + '" data-action="logsTab" data-tab="' + item[0] + '">' +
          PC.icon(item[2], 15) + ' ' + esc(item[1]) + '</button>';
      }).join('') + '</div>';

      var body = '';
      if (tab === 'audit') {
        body = audit.length
          ? '<div class="table-wrap"><table class="data"><thead><tr><th>' + esc(t('logs.th.time')) + '</th><th>' +
            esc(t('logs.th.action')) + '</th><th>' + esc(t('logs.th.actor')) + '</th><th>' + esc(t('logs.th.detail')) +
            '</th><th>' + esc(t('logs.th.ip')) + '</th></tr></thead><tbody>' +
            audit.map(function (row) {
              return '<tr><td class="mono-sm">' + esc(PC.fmtDateTime(row.ts)) + '</td>' +
                '<td><span class="pill ' + (String(row.action).indexOf('delete') > -1 || String(row.action).indexOf('revoke') > -1 ? 'danger' : 'muted') + '">' +
                esc(row.action) + '</span></td><td>' + esc(row.actor || '—') + '</td>' +
                '<td class="mono-sm">' + esc(row.detail || '') + '</td><td class="mono-sm">' + esc(row.ip || '—') + '</td></tr>';
            }).join('') + '</tbody></table></div>'
          : '<div class="empty"><p>' + esc(t('logs.empty')) + '</p></div>';
      } else if (tab === 'events') {
        body = events.length
          ? '<div class="list">' + events.map(function (event) {
            return '<div class="list-item"><span class="pill muted mono-sm">' + esc(PC.fmtDateTime(event.ts)) + '</span>' +
              '<div class="grow"><div class="title">' + esc(event.type) + '</div>' +
              '<div class="sub">' + esc([event.name, event.reason, event.version, event.event].filter(Boolean).join(' · ')) + '</div></div>' +
              (event.ok === false ? '<span class="pill danger">' + esc(t('common.error')) + '</span>' : '') + '</div>';
          }).join('') + '</div>'
          : '<div class="empty"><p>' + esc(t('logs.empty')) + '</p></div>';
      } else {
        body = sessions.length
          ? '<div class="list">' + sessions.map(function (session) {
            return '<div class="list-item"><div class="avatar">' + PC.icon('lock', 16) + '</div>' +
              '<div class="grow"><div class="title mono-sm">' + esc(session.ip) +
              (session.current ? ' <span class="pill ok">' + esc(t('settings.current_session')) + '</span>' : '') + '</div>' +
              '<div class="sub">' + esc(String(session.ua || '').slice(0, 70)) + '</div></div>' +
              '<div style="text-align:end"><div class="sub">' + esc(t('logs.th.created')) + ': ' + esc(PC.relTime(session.createdAt)) + '</div>' +
              '<div class="sub">' + esc(t('logs.th.last_seen')) + ': ' + esc(PC.relTime(session.lastSeen)) + '</div></div>' +
              (session.current ? '' : '<button class="btn small danger" data-action="revokeSession" data-sid="' + esc(session.sid) + '">' +
                esc(t('settings.revoke')) + '</button>') + '</div>';
          }).join('') + '</div>'
          : '<div class="empty"><p>' + esc(t('logs.empty')) + '</p></div>';
      }
      return '<div class="stack">' + bar + '<div class="card">' + body + '</div></div>';
    },
    actions: {
      logsTab: function (ctx, el) { ctx.setState({ logsTab: el.getAttribute('data-tab') }); },
      revokeSession: function (ctx, el) {
        return ctx.api('/api/sessions/' + el.getAttribute('data-sid'), { method: 'DELETE' }).then(function () {
          ctx.toast(t('logs.revoked'), 'ok');
          return ctx.reload();
        });
      }
    }
  };

  /* ----------------------------------------------------------------- system */
  V.system = {
    title: function () { return t('system.title'); },
    subtitle: function () { return t('system.subtitle'); },
    load: function (ctx) {
      return ctx.api('/api/system').then(function (data) { ctx.setState({ system: data }); });
    },
    html: function (state) {
      var sys = state.system || {};
      var host = sys.host || {};
      var mem = host.memory || {};
      var disk = host.disk || {};
      var cpu = host.cpu || {};
      var update = sys.update || {};
      var stats = sys.stats || {};
      var report = state.doctor;

      var doctorRows = report
        ? (report.checks || []).map(function (check) {
          var tone = check.status === 'pass' ? 'ok' : check.status === 'warn' ? 'warn' : 'danger';
          return '<div class="list-item"><span class="pill ' + tone + '">' + esc(t('system.doctor_' + check.status)) + '</span>' +
            '<div class="grow"><div class="title">' + esc(check.label) + '</div><div class="sub mono-sm">' + esc(check.detail) + '</div></div></div>';
        }).join('')
        : '<div class="empty" style="padding:20px"><p>' + esc(t('system.doctor_run')) + '</p></div>';

      return '<div class="stack">' +
        '<div class="grid cols-4">' +
        '<div class="stat"><div class="glyph">' + PC.icon('system', 20) + '</div><div><div class="value">' +
        esc(PC.fmtUptime(host.uptime || 0)) + '</div><div class="label">' + esc(t('system.uptime')) + '</div></div></div>' +
        '<div class="stat"><div class="glyph">' + PC.icon('activity', 20) + '</div><div><div class="value">' +
        PC.num(cpu.usage || 0) + '%</div><div class="label">' + esc(t('system.cpu')) + ' · ' + PC.num(cpu.cores || 0) +
        '</div></div></div>' +
        '<div class="stat"><div class="glyph">' + PC.icon('database', 20) + '</div><div><div class="value">' +
        PC.num(PC.pct(mem.used, mem.total)) + '%</div><div class="label">' + esc(t('system.memory')) + ' · ' +
        esc(PC.fmtBytes(mem.used, 1)) + '</div></div></div>' +
        '<div class="stat"><div class="glyph">' + PC.icon('server', 20) + '</div><div><div class="value">' +
        PC.num(PC.pct(disk.used, disk.total)) + '%</div><div class="label">' + esc(t('system.disk')) + ' · ' +
        esc(PC.fmtBytes(disk.free, 1)) + ' ' + esc(t('system.doctor_pass')) + '</div></div></div>' +
        '</div>' +

        '<div class="grid main-side"><div class="stack">' +
        '<div class="card"><div class="card-head"><h3>' + esc(t('system.environment')) + '</h3><div class="spacer"></div>' +
        '<span class="pill ' + (sys.mode === 'real' ? 'ok' : 'warn') + '">' +
        esc(sys.mode === 'real' ? t('system.mode.real') : t('system.mode.simulate')) + '</span></div>' +
        '<div class="dl">' +
        '<div class="item"><div class="k">' + esc(t('system.panel_version')) + '</div><div class="v">v' + esc(sys.version || '') + '</div></div>' +
        '<div class="item"><div class="k">' + esc(t('system.node')) + '</div><div class="v mono">' + esc(sys.node || '') + '</div></div>' +
        '<div class="item"><div class="k">' + esc(t('system.wg_version')) + '</div><div class="v mono">' + esc(sys.wgVersion || '—') + '</div></div>' +
        '<div class="item"><div class="k">' + esc(t('system.kernel_module')) + '</div><div class="v">' + esc(sys.kernelModule ? t('common.yes') : t('common.no')) + '</div></div>' +
        '<div class="item"><div class="k">' + esc(t('system.host')) + '</div><div class="v mono-sm">' + esc((host.hostname || '') + ' · ' + (host.platform || '')) + '</div></div>' +
        '<div class="item"><div class="k">' + esc(t('system.load')) + '</div><div class="v mono">' + esc((host.load || []).join(' · ')) + '</div></div>' +
        '</div>' +
        '<div class="divider"></div><div class="kv">' +
        Object.keys(sys.paths || {}).map(function (key) {
          return '<div class="kv-row"><span class="k">' + esc(key) + '</span><span class="v mono-sm">' + esc(sys.paths[key]) + '</span></div>';
        }).join('') +
        '</div></div>' +

        '<div class="card"><div class="card-head"><h3>' + esc(t('system.doctor')) + '</h3><div class="spacer"></div>' +
        '<button class="btn small ghost" data-action="doctor">' + PC.icon('refresh', 14) + ' ' + esc(t('system.doctor_run')) + '</button></div>' +
        '<div class="list">' + doctorRows + '</div></div>' +

        '<div class="card"><div class="card-head"><h3>' + esc(t('system.log_tail')) + '</h3><div class="spacer"></div>' +
        '<button class="btn small ghost" data-action="loadLog">' + PC.icon('terminal', 14) + ' ' + esc(t('common.refresh')) + '</button></div>' +
        '<div class="code" data-log>' + esc(state.logTail || t('system.logs_empty')) + '</div></div>' +
        '</div>' +

        '<div class="stack">' +
        '<div class="card"><div class="card-head"><h3>' + esc(t('system.update')) + '</h3></div>' +
        '<div class="kv">' +
        '<div class="kv-row"><span class="k">' + esc(t('common.current')) + '</span><span class="v">v' + esc(update.installed || '') + '</span></div>' +
        '<div class="kv-row"><span class="k">' + esc(t('system.last_check')) + '</span><span class="v">' +
        (update.checkedAt ? esc(PC.relTime(update.checkedAt)) : esc(t('system.no_update_info'))) + '</span></div>' +
        (update.latest ? '<div class="kv-row"><span class="k">' + esc(t('common.version')) + '</span><span class="v">v' + esc(update.latest) + '</span></div>' : '') +
        '</div>' +
        (update.available
          ? '<div class="banner ok mt-16">' + PC.icon('download', 16) + '<div class="grow">' +
            esc(t('system.update_available', { v: update.latest })) + '</div></div>'
          : '<div class="banner info mt-16">' + PC.icon('check', 16) + '<div class="grow">' + esc(t('system.up_to_date')) + '</div></div>') +
        '<div class="row mt-16"><button class="btn small" data-action="checkUpdate">' + PC.icon('refresh', 14) + ' ' + esc(t('system.check_update')) + '</button>' +
        (update.available
          ? '<button class="btn small primary" data-action="doUpdate">' + PC.icon('download', 14) + ' ' + esc(t('system.update_now')) + '</button>'
          : '') + '</div>' +
        '<div class="mt-16"><div class="hr-label">' + esc(t('system.install_cmd')) + '</div>' +
        '<div class="code mt-8" data-copy="portal update">portal update</div>' +
        (update.selfUpdateEnabled ? '' : '<p class="hint mt-8">' + esc(t('system.self_update_disabled')) + '</p>') +
        '</div></div>' +

        '<div class="card"><div class="card-head"><h3>' + esc(t('system.stats')) + '</h3></div>' +
        '<div class="dl">' +
        '<div class="item"><div class="k">' + esc(t('system.peers')) + '</div><div class="v">' + PC.num(stats.peers || 0) + '</div></div>' +
        '<div class="item"><div class="k">' + esc(t('system.servers')) + '</div><div class="v">' + PC.num(stats.servers || 0) + '</div></div>' +
        '<div class="item"><div class="k">' + esc(t('system.apikeys')) + '</div><div class="v">' + PC.num(stats.apiKeys || 0) + '</div></div>' +
        '<div class="item"><div class="k">' + esc(t('system.sessions')) + '</div><div class="v">' + PC.num(stats.sessions || 0) + '</div></div>' +
        '<div class="item"><div class="k">' + esc(t('system.audit_entries')) + '</div><div class="v">' + PC.num(stats.auditEntries || 0) + '</div></div>' +
        '</div></div>' +

        '<div class="card"><div class="card-head"><h3>' + esc(t('system.backup')) + '</h3></div>' +
        '<div class="stack">' +
        '<a class="btn block" href="/api/system/backup">' + PC.icon('download', 15) + ' ' + esc(t('system.download_backup')) + '</a>' +
        '<button class="btn ghost block" data-action="restore">' + PC.icon('upload', 15) + ' ' + esc(t('system.restore')) + '</button>' +
        '</div><p class="hint mt-8">' + esc(t('system.restore_hint')) + '</p></div>' +
        '</div></div></div>';
    },
    actions: {
      doctor: function (ctx) {
        return ctx.api('/api/system/doctor').then(function (res) {
          ctx.setState({ doctor: res.report });
          ctx.toast(t('system.checked'), 'ok');
        });
      },
      loadLog: function (ctx) {
        return ctx.api('/api/system/logs?lines=200').then(function (res) {
          ctx.setState({ logTail: res.log });
        });
      },
      checkUpdate: function (ctx) {
        return ctx.api('/api/system/update/check', { method: 'POST' }).then(function (res) {
          var update = res.update || {};
          ctx.toast(update.available ? t('system.update_available', { v: update.latest }) : t('system.up_to_date'),
            update.available ? 'warn' : 'ok');
          return ctx.reload();
        });
      },
      doUpdate: function (ctx) {
        return ctx.confirm({ title: t('system.update_now'), body: t('system.install_cmd') + ': portal update', danger: true })
          .then(function (yes) {
            if (!yes) return null;
            return ctx.api('/api/system/update', { method: 'POST' }).then(function (res) {
              ctx.toast((res.update && res.update.output) || t('common.success'), 'ok');
              return ctx.reload();
            });
          });
      },
      restore: function (ctx) { return V.settings.actions.restore(ctx); }
    }
  };
}(typeof globalThis !== 'undefined' ? globalThis : this));
