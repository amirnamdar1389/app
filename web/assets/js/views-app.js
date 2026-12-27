/* Portal — core views: login, first-run setup, dashboard, peers, peer detail. */
(function (root) {
  'use strict';

  var V = root.PortalViews = root.PortalViews || {};
  var PC = root.PC;
  var esc = PC.esc;
  var t = PC.t;

  function t2(key, vars) { return root.PC.t(key, vars); }

  /* ------------------------------------------------------------------ login */
  V.login = {
    public: true,
    standalone: true,
    title: function () { return t('login.title'); },
    html: function (state) {
      var boot = state.boot || {};
      var brand = boot.panelName || 'Portal';
      var twoFactor = state.loginTwoFactor;
      var feature = function (iconName, titleKey, bodyKey) {
        return '<div class="auth-feature"><div class="glyph">' + PC.icon(iconName, 19) + '</div>' +
          '<div><h4>' + esc(t(titleKey)) + '</h4><p>' + esc(t(bodyKey)) + '</p></div></div>';
      };
      return '<div class="auth">' +
        '<aside class="auth-side">' +
        '<div class="auth-logo">' +
        '<img src="/assets/img/logo-192.png" alt="' + esc(brand) + '" width="54" height="54">' +
        '<div><div class="name">' + esc(brand) + '</div><div class="tag">' + esc(boot.tagline || t('app.tagline')) + '</div></div>' +
        '</div>' +
        '<div class="auth-features">' +
        feature('shield', 'login.f1.title', 'login.f1.body') +
        feature('qr', 'login.f2.title', 'login.f2.body') +
        feature('api', 'login.f3.title', 'login.f3.body') +
        '</div>' +
        '<div class="auth-foot">' + esc(brand) + ' · v' + esc(boot.version || '') +
        ' · ' + esc(boot.domain || '') + '</div>' +
        '</aside>' +
        '<main class="auth-main"><div class="auth-card fade-in">' +
        '<div class="auth-badge">' + PC.icon('lock', 14) + ' ' + esc(state.secure !== false ? 'TLS' : 'HTTP') + '</div>' +
        '<h2 class="mt-16">' + esc(t('login.title')) + '</h2>' +
        '<p class="lead">' + esc(t('login.subtitle')) + '</p>' +
        '<form data-form="login">' +
        '<div class="field"><label for="pw">' + esc(t('login.password')) + '</label>' +
        '<input class="input" id="pw" name="password" type="password" autocomplete="current-password" required autofocus placeholder="••••••••"></div>' +
        (twoFactor
          ? '<div class="field"><label for="code">' + esc(t('login.code')) + '</label>' +
            '<input class="input mono" id="code" name="code" inputmode="numeric" pattern="[0-9]*" maxlength="6" placeholder="123456" required>' +
            '<span class="hint">' + esc(t('login.totp_hint')) + '</span></div>'
          : '') +
        '<button class="btn primary block" type="submit">' + PC.icon('logout', 17) + ' ' + esc(t('login.signin')) + '</button>' +
        '</form>' +
        '<div class="divider"></div>' +
        '<p class="hint" style="text-align:center;color:var(--text-mute);font-size:11.5px">' +
        esc(boot.mode === 'simulate' ? t('dash.mode_note') : '') + '</p>' +
        '</div></main></div>';
    },
    actions: {
      login: function (ctx, form) {
        return ctx.api('/api/login', { method: 'POST', body: { password: form.password, code: form.code } })
          .then(function () { return ctx.reboot(); })
          .catch(function (err) {
            if (err.code === 'totp_required') {
              ctx.setState({ loginTwoFactor: true });
              ctx.toast(t('error.totp_required'), 'warn');
              return;
            }
            throw err;
          });
      }
    }
  };

  /* ------------------------------------------------------------------ setup */
  V.setup = {
    public: true,
    standalone: true,
    title: function () { return t('setup.title'); },
    html: function (state) {
      var boot = state.boot || {};
      var data = state.setup || (state.setup = { step: 1 });
      var dnsPresets = boot.dnsPresets || {};
      var step = data.step || 1;
      var stepItem = function (number, key) {
        var cls = step === number ? 'step active' : step > number ? 'step done' : 'step';
        var mark = step > number ? PC.icon('check', 12) : number;
        return '<div class="' + cls + '"><span class="num">' + mark + '</span>' + esc(t(key)) + '</div>';
      };
      var shape = function (sel, value) { return sel === value ? ' selected' : ''; };
      var dnsOptions = Object.keys(dnsPresets).map(function (key) {
        return '<option value="' + esc(key) + '"' + shape(dnsPresets[key].label === dnsPresets[key].label && (data.dns || 'cloudflare'), key) + '>' +
          esc(dnsPresets[key].label) + '</option>';
      }).join('');

      var body = '';
      if (step === 1) {
        body =
          '<div class="field-row">' +
          '<div class="field"><label>' + esc(t('setup.owner_name')) + '</label><input class="input" name="name" value="' + esc(data.name || '') + '" placeholder="Amir" required></div>' +
          '<div class="field"><label>' + esc(t('setup.owner_email')) + '</label><input class="input" name="email" type="email" value="' + esc(data.email || '') + '" placeholder="owner@example.com"></div>' +
          '</div>' +
          '<div class="field-row">' +
          '<div class="field"><label>' + esc(t('setup.password')) + '</label><input class="input" name="password" type="password" autocomplete="new-password" required minlength="8"></div>' +
          '<div class="field"><label>' + esc(t('setup.password_confirm')) + '</label><input class="input" name="password2" type="password" autocomplete="new-password" required minlength="8"></div>' +
          '</div>' +
          '<div class="field"><label>' + esc(t('setup.domain')) + '</label>' +
          '<input class="input mono" name="domain" value="' + esc(data.domain || boot.domain || 'app.zirra.ir') + '" placeholder="app.zirra.ir">' +
          '<span class="hint">' + esc(t('setup.hint_domain')) + '</span></div>' +
          '<div class="field"><label>' + esc(t('setup.language')) + '</label>' +
          '<select class="select" name="language"><option value="fa"' + shape(data.language || boot.language || 'fa', 'fa') + '>فارسی</option>' +
          '<option value="en"' + shape(data.language, 'en') + '>English</option></select></div>';
      } else if (step === 2) {
        body =
          '<div class="field-row">' +
          '<div class="field"><label>' + esc(t('setup.server_name')) + '</label><input class="input" name="serverName" value="' + esc(data.serverName || 'Zirra-01') + '"></div>' +
          '<div class="field"><label>' + esc(t('setup.iface')) + '</label><input class="input mono" name="iface" value="' + esc(data.iface || 'wg0') + '"></div>' +
          '</div>' +
          '<div class="field-row three">' +
          '<div class="field"><label>' + esc(t('setup.listen_port')) + '</label><input class="input mono" name="listenPort" type="number" min="1" max="65535" value="' + esc(data.listenPort || 51820) + '"><span class="hint">' + esc(t('setup.hint_port')) + '</span></div>' +
          '<div class="field"><label>' + esc(t('setup.panel_port')) + '</label><input class="input mono" name="panelPort" type="number" min="1" max="65535" value="' + esc(data.panelPort || 443) + '"></div>' +
          '<div class="field"><label>' + esc(t('setup.mtu')) + '</label><input class="input mono" name="mtu" type="number" min="576" max="9000" value="' + esc(data.mtu || 1420) + '"></div>' +
          '</div>' +
          '<div class="field-row">' +
          '<div class="field"><label>' + esc(t('setup.subnet')) + '</label><input class="input mono" name="subnetV4" value="' + esc(data.subnetV4 || '10.66.66.0/24') + '"><span class="hint">' + esc(t('setup.hint_subnet')) + '</span></div>' +
          '<div class="field"><label>' + esc(t('setup.subnet6')) + '</label><input class="input mono" name="subnetV6" value="' + esc(data.subnetV6 || 'fd42:42:42::/64') + '"></div>' +
          '</div>' +
          '<div class="field-row">' +
          '<div class="field"><label>' + esc(t('setup.dns')) + '</label><select class="select" name="dnsPreset">' + dnsOptions + '</select></div>' +
          '<div class="field"><label>' + esc(t('setup.port_hopping')) + '</label><input class="input mono" name="extraPorts" value="' + esc(data.extraPorts || '') + '" placeholder="51821, 51822"><span class="hint">' + esc(t('setup.extra_ports')) + '</span></div>' +
          '</div>' +
          '<label class="check"><input type="checkbox" name="ipv6"' + (data.ipv6 === false ? '' : ' checked') + '> ' + esc(t('setup.ipv6')) + '</label>';
      } else {
        var rows = [
          [t('setup.owner_name'), data.name],
          [t('setup.owner_email'), data.email || '—'],
          [t('setup.domain'), data.domain],
          [t('setup.server_name'), data.serverName],
          [t('setup.iface'), data.iface + ' · UDP ' + data.listenPort],
          [t('setup.subnet'), data.subnetV4],
          [t('setup.dns'), (dnsPresets[data.dnsPreset] || {}).label || data.dnsPreset],
          [t('setup.panel_port'), data.panelPort],
          [t('setup.mtu'), data.mtu]
        ];
        body = '<div class="dl">' + rows.map(function (row) {
          return '<div class="item"><div class="k">' + esc(row[0]) + '</div><div class="v">' + esc(row[1] || '—') + '</div></div>';
        }).join('') + '</div>' +
          '<div class="banner info mt-16">' + PC.icon('info', 16) + '<div class="grow">' + esc(t('setup.done_body')) + '</div></div>';
      }

      return '<div class="auth"><aside class="auth-side">' +
        '<div class="auth-logo"><img src="/assets/img/logo-192.png" alt="Portal" width="54" height="54">' +
        '<div><div class="name">' + esc(boot.panelName || 'Portal') + '</div><div class="tag">' + esc(t('app.tagline')) + '</div></div></div>' +
        '<div class="auth-features">' +
        '<div class="auth-feature"><div class="glyph">' + PC.icon('zap', 18) + '</div><div><h4>' + esc(t('setup.title')) + '</h4><p>' + esc(t('setup.subtitle')) + '</p></div></div>' +
        '<div class="auth-feature"><div class="glyph">' + PC.icon('server', 18) + '</div><div><h4>' + esc(t('setup.step2')) + '</h4><p>' + esc(t('setup.hint_port')) + '</p></div></div>' +
        '</div>' +
        '<div class="auth-foot">' + esc(boot.domain || '') + '</div>' +
        '</aside><main class="auth-main"><div class="auth-card" style="width:min(680px,100%)">' +
        '<h2>' + esc(t('setup.title')) + '</h2><p class="lead">' + esc(t('setup.subtitle')) + '</p>' +
        '<div class="steps mt-24">' + stepItem(1, 'setup.step1') + '<div class="step-line"></div>' +
        stepItem(2, 'setup.step2') + '<div class="step-line"></div>' + stepItem(3, 'setup.step3') + '</div>' +
        '<form data-form="setupStep" data-step="' + step + '" class="stack fade-in" novalidate>' +
        '<div class="setup-error" id="setup-error" role="alert" style="display:' + (data.error ? 'block' : 'none') + '">' +
        esc(data.error || '') + '</div>' + body +
        '<div class="row mt-8">' +
        (step > 1 ? '<button type="button" class="btn ghost" data-action="setupBack">' + PC.icon('back', 16) + ' ' + esc(t('common.back')) + '</button>' : '') +
        '<div class="grow"></div>' +
        '<button class="btn primary" type="submit" id="setup-next">' + (step === 3
          ? PC.icon('check', 16) + ' ' + esc(t('setup.finish'))
          : esc(t('common.next')) + ' ' + PC.icon('chevron', 16)) + '</button>' +
        '</div></form></div></main></div>';
    },
    actions: {
      setupStep: function (ctx, form, ev) {
        var el = ev.target;
        var step = Number(el.getAttribute('data-step')) || 1;
        var data = ctx.state.setup || (ctx.state.setup = {});
        Object.keys(form).forEach(function (key) { data[key] = form[key]; });
        data.ipv6 = data.ipv6 === true || data.ipv6 === 'on' || data.ipv6 === undefined;
        data.error = '';

        // own validation instead of the browser bubbles (which can be invisible
        // and made the Next button look dead)
        var fail = function (message) {
          data.error = message;
          ctx.setState({ setup: data });
          ctx.toast(message, 'warn');
          var banner = document.getElementById('setup-error');
          if (banner) {
            banner.textContent = message;
            banner.style.display = 'block';
            banner.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
          var next = document.getElementById('setup-next');
          if (next) { next.disabled = false; next.removeAttribute('aria-busy'); }
          return null;
        };

        if (step === 1) {
          if (!String(data.name || '').trim()) return fail(t('setup.err_name'));
          if (String(data.password || '').length < 8) return fail(t('setup.password_weak'));
          if (data.password !== data.password2) return fail(t('setup.password_mismatch'));
          if (String(data.email || '').trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(data.email).trim())) {
            return fail(t('setup.err_email'));
          }
          if (!String(data.domain || '').trim()) return fail(t('setup.err_domain'));
          data.step = 2;
          ctx.setState({ setup: data });
          return null;
        }
        if (step === 2) {
          var listen = Number(data.listenPort);
          var panel = Number(data.panelPort);
          var mtu = Number(data.mtu);
          if (!(listen >= 1 && listen <= 65535)) return fail(t('setup.err_port'));
          if (!(panel >= 1 && panel <= 65535)) return fail(t('setup.err_port'));
          if (!(mtu >= 576 && mtu <= 9000)) return fail(t('setup.err_mtu'));
          data.step = 3;
          data.extraPorts = String(data.extraPorts || '');
          ctx.setState({ setup: data });
          return null;
        }
        var button = document.getElementById('setup-next');
        if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
        var payload = {
          name: data.name,
          email: data.email,
          password: data.password,
          domain: data.domain,
          panelPort: Number(data.panelPort) || 443,
          serverName: data.serverName || 'Portal server',
          iface: data.iface || 'wg0',
          listenPort: Number(data.listenPort) || 51820,
          mtu: Number(data.mtu) || 1420,
          subnetV4: data.subnetV4 || '10.66.66.0/24',
          subnetV6: data.subnetV6 || 'fd42:42:42::/64',
          dnsPreset: data.dnsPreset || 'cloudflare',
          ipv6: data.ipv6 !== false,
          language: data.language || 'fa',
          extraPorts: String(data.extraPorts || '').split(/[\s,]+/).map(Number).filter(function (n) { return n > 0; })
        };
        return ctx.api('/api/setup', { method: 'POST', body: payload }).then(function (res) {
          ctx.toast(t('setup.done_title'), 'ok');
          ctx.setState({ boot: Object.assign({}, ctx.state.boot, { setupRequired: false }), setup: null, twoFactor: false });
          return ctx.reboot();
        }, function (err) {
          if (button) { button.disabled = false; button.removeAttribute('aria-busy'); }
          data.error = (err && err.message) || t('error.generic');
          ctx.setState({ setup: data });
          throw err;
        });
      },
      setupBack: function (ctx) {
        var data = ctx.state.setup || {};
        data.step = Math.max(1, (data.step || 1) - 1);
        ctx.setState({ setup: data });
      }
    }
  };

  /* -------------------------------------------------------------- dashboard */
  V.dashboard = {
    title: function () { return t('dash.title'); },
    subtitle: function () { return t('dash.subtitle'); },
    load: function (ctx) {
      return ctx.api('/api/dashboard').then(function (data) { ctx.setState({ dash: data }); });
    },
    html: function (state) {
      var dash = state.dash || {};
      var counts = dash.counts || {};
      var metrics = dash.metrics || {};
      var series = (dash.traffic && dash.traffic.series) || [];
      var servers = dash.servers || [];

      var statCard = function (iconName, tone, value, label, extra) {
        return '<div class="stat"><div class="glyph ' + tone + '">' + PC.icon(iconName, 20) + '</div>' +
          '<div class="grow"><div class="value">' + value + '</div><div class="label">' + esc(label) + '</div>' +
          (extra ? '<div class="label">' + extra + '</div>' : '') + '</div></div>';
      };

      var trafficValues = series.map(function (point) { return point.bytes; });
      var totalTraffic = series.reduce(function (sum, point) { return sum + point.bytes; }, 0);

      var serverList = servers.length
        ? servers.map(function (server) {
          return '<div class="list-item">' +
            '<span class="' + (server.up ? 'dot-live' : 'dot-live off') + '"></span>' +
            '<div class="grow"><div class="title">' + esc(server.iface) + ' · ' + esc(server.name) + '</div>' +
            '<div class="sub mono-sm">' + esc(server.endpoint) + '</div></div>' +
            '<span class="pill muted">' + PC.num(server.peers) + ' ' + esc(t('servers.peers')) + '</span>' +
            '<span class="pill ' + (server.up ? 'ok' : 'danger') + '">' + esc(server.up ? t('servers.up') : t('servers.down')) + '</span>' +
            '</div>';
        }).join('')
        : '<div class="empty"><div class="glyph">' + PC.icon('server', 24) + '</div><p>' + esc(t('common.empty')) + '</p></div>';

      var topPeers = (dash.topPeers || []).length
        ? dash.topPeers.map(function (peer) {
          var percent = PC.pct(peer.used, peer.quota);
          return '<div class="list-item">' +
            '<div class="avatar">' + esc(PC.initials(peer.name)) + '</div>' +
            '<div class="grow"><div class="title">' + esc(peer.name) + '</div>' +
            PC.bar(peer.used, peer.quota || (peer.used * 1.6)) +
            '</div><div class="sub" style="text-align:end">' + esc(peer.usedHuman) +
            '<div class="mono-sm">' + (peer.quota ? PC.num(percent) + '%' : esc(t('common.unlimited'))) + '</div></div></div>';
        }).join('')
        : '<div class="empty"><p>' + esc(t('common.empty')) + '</p></div>';

      var expiring = (dash.expiring || []).length
        ? dash.expiring.map(function (peer) {
          var tone = peer.days <= 1 ? 'danger' : 'warn';
          return '<div class="list-item"><div class="grow"><div class="title">' + esc(peer.name) + '</div>' +
            '<div class="sub">' + esc(PC.fmtDate(peer.expiresAt)) + '</div></div>' +
            '<span class="pill ' + tone + '">' + PC.num(Math.max(0, peer.days)) + ' ' + esc(t('common.days')) + '</span></div>';
        }).join('')
        : '<div class="empty" style="padding:24px"><p>' + esc(t('common.empty')) + '</p></div>';

      var events = (dash.events || []).length
        ? dash.events.slice(0, 7).map(function (event) {
          return '<div class="list-item"><span class="pill muted mono-sm">' + esc(PC.relTime(event.ts)) + '</span>' +
            '<div class="grow"><div class="title">' + esc(event.type) + '</div>' +
            '<div class="sub">' + esc(event.name || event.version || event.reason || '') + '</div></div></div>';
        }).join('')
        : '<div class="empty" style="padding:20px"><p>' + esc(t('dash.no_events')) + '</p></div>';

      var banner = '';
      if (dash.mode === 'simulate') {
        banner += '<div class="banner">' + PC.icon('alert', 16) + '<div class="grow">' +
          '<b>' + esc(t('dash.mode.simulate')) + '</b> — ' + esc(t('dash.mode_note')) + '</div></div>';
      }
      if (dash.update && dash.update.available) {
        banner += '<div class="banner info">' + PC.icon('download', 16) + '<div class="grow">' +
          esc(t('dash.update_available')) + ' · v' + esc(dash.update.latest) + '</div>' +
          '<button class="btn small" data-action="goUpdate">' + esc(t('dash.update_now')) + '</button></div>';
      }

      var hostLine = [
        esc(metrics.hostname || ''),
        PC.num(metrics.cpu ? metrics.cpu.cores : 0) + ' ' + esc(t('dash.cpu')),
        'load ' + PC.num((metrics.load || [0])[0] || 0, { maximumFractionDigits: 2 })
      ].join(' · ');

      return '<div class="stack">' + banner +
        '<div class="grid cols-4">' +
        statCard('users', '', PC.num(counts.peers || 0), t('dash.card.peers'),
          PC.num(counts.online || 0) + ' ' + esc(t('common.online'))) +
        statCard('wifi', 'ok', PC.num(counts.online || 0), t('dash.card.online'),
          PC.num(counts.active || 0) + ' ' + esc(t('common.active'))) +
        statCard('database', '', esc((dash.traffic && dash.traffic.totalHuman) || '0 B'), t('dash.card.traffic'),
          (counts.suspended || 0) ? PC.num(counts.suspended) + ' ' + esc(t('dash.suspended_count')) : '') +
        statCard('server', '', PC.num(counts.servers || 0), t('dash.card.servers'), hostLine) +
        '</div>' +
        '<div class="grid main-side">' +
        '<div class="stack">' +
        '<div class="card"><div class="card-head"><h3>' + esc(t('dash.traffic_title')) + '</h3>' +
        '<span class="sub">' + esc(t('dash.traffic_hint')) + '</span><div class="spacer"></div>' +
        '<span class="pill accent mono-sm">' + esc(PC.fmtBytes(totalTraffic)) + '</span>' +
        '<button class="btn small ghost" data-action="refreshStats">' + PC.icon('refresh', 14) + '</button></div>' +
        (series.length
          ? '<div style="color:var(--accent-2)">' + PC.areaChart(trafficValues, { labels: PC.timeLabels(series), height: 200 }) + '</div>'
          : '<div class="empty" style="padding:34px"><div class="glyph">' + PC.icon('activity', 22) + '</div><p>' + esc(t('dash.no_data')) + '</p></div>') +
        '</div>' +
        '<div class="card"><div class="card-head"><h3>' + esc(t('dash.server_status')) + '</h3><div class="spacer"></div>' +
        '<button class="btn small ghost" data-action="goServers">' + esc(t('nav.servers')) + PC.icon('chevron', 13) + '</button></div>' +
        '<div class="list">' + serverList + '</div></div>' +
        '<div class="card"><div class="card-head"><h3>' + esc(t('dash.top_peers')) + '</h3></div>' +
        '<div class="list">' + topPeers + '</div></div>' +
        '</div>' +
        '<div class="stack">' +
        '<div class="card tight"><div class="card-head"><h3>' + esc(t('common.quick_actions')) + '</h3></div>' +
        '<div class="stack">' +
        '<button class="btn primary block" data-action="newPeer">' + PC.icon('plus', 16) + ' ' + esc(t('dash.quick_new_peer')) + '</button>' +
        '<button class="btn block" data-action="refreshStats">' + PC.icon('refresh', 16) + ' ' + esc(t('dash.quick_refresh')) + '</button>' +
        '<a class="btn block" href="/api/export/zip">' + PC.icon('download', 16) + ' ' + esc(t('dash.quick_export')) + '</a>' +
        '<button class="btn block" data-action="doctor">' + PC.icon('shield', 16) + ' ' + esc(t('dash.quick_doctor')) + '</button>' +
        '</div></div>' +
        '<div class="card tight"><div class="card-head"><h3>' + esc(t('dash.expiring')) + '</h3><div class="spacer"></div>' +
        '<span class="pill warn">' + PC.num(counts.expiring || 0) + '</span></div>' +
        '<div class="list">' + expiring + '</div></div>' +
        '<div class="card tight"><div class="card-head"><h3>' + esc(t('dash.recent_events')) + '</h3></div>' +
        '<div class="list scroll-y">' + events + '</div></div>' +
        '</div></div>' +
        '<div class="card tight"><div class="card-head"><h3>' + esc(t('system.host')) + '</h3><div class="spacer"></div>' +
        '<span class="pill muted mono-sm">' + esc(metrics.platform || '') + '</span></div>' +
        '<div class="dl">' +
        '<div class="item"><div class="k">' + esc(t('dash.cpu')) + '</div><div class="v">' + PC.num((metrics.cpu || {}).usage || 0) + '%</div></div>' +
        '<div class="item"><div class="k">' + esc(t('dash.memory')) + '</div><div class="v">' +
        esc(PC.fmtBytes((metrics.memory || {}).used, 1)) + ' / ' + esc(PC.fmtBytes((metrics.memory || {}).total, 1)) + '</div></div>' +
        '<div class="item"><div class="k">' + esc(t('dash.disk')) + '</div><div class="v">' + PC.num(PC.pct((metrics.disk || {}).used, (metrics.disk || {}).total)) + '%</div></div>' +
        '<div class="item"><div class="k">' + esc(t('dash.uptime')) + '</div><div class="v">' + esc(PC.fmtUptime(metrics.uptime || 0)) + '</div></div>' +
        '<div class="item"><div class="k">' + esc(t('dash.wg_version')) + '</div><div class="v mono">' + esc(dash.wgVersion || '—') + '</div></div>' +
        '<div class="item"><div class="k">' + esc(t('dash.kernel_module')) + '</div><div class="v">' +
        esc(dash.kernelModule ? t('common.yes') : t('common.no')) + '</div></div>' +
        '</div></div>' +
        '</div>';
    },
    actions: {
      refreshStats: function (ctx) {
        return ctx.api('/api/system/refresh', { method: 'POST' }).then(function () {
          ctx.toast(t('toast.refreshed'), 'ok');
          return ctx.reload();
        });
      },
      goServers: function (ctx) { ctx.go('#/servers'); },
      goUpdate: function (ctx) { ctx.go('#/system'); },
      newPeer: function (ctx) { return V.peers.actions.openCreate(ctx); },
      doctor: function (ctx) {
        return ctx.api('/api/system/doctor').then(function (res) {
          var report = res.report || {};
          var rows = (report.checks || []).map(function (check) {
            var tone = check.status === 'pass' ? 'ok' : check.status === 'warn' ? 'warn' : 'danger';
            return '<div class="list-item"><span class="pill ' + tone + '">' +
              esc(t('system.doctor_' + check.status)) + '</span><div class="grow"><div class="title">' +
              esc(check.label) + '</div><div class="sub">' + esc(check.detail) + '</div></div></div>';
          }).join('');
          ctx.modal({
            title: t('system.doctor'),
            body: '<div class="list">' + rows + '</div>',
            footer: '<button class="btn ghost" data-close>' + esc(t('common.close')) + '</button>',
            wide: true
          });
        });
      }
    }
  };

  /* ------------------------------------------------------------------ peers */
  function peerRow(ctx, peer, ui) {
    var status = PC.statusOf(peer);
    var percent = PC.pct(peer.usedBytes, peer.quotaBytes);
    var left = PC.daysLeft(peer.expiresAt);
    var expiry = peer.expiresAt
      ? (left !== null && left < 0
        ? '<span class="pill danger">' + esc(t('peers.expired')) + '</span>'
        : '<span class="mono-sm">' + esc(PC.fmtDate(peer.expiresAt)) + '</span><div class="sub">' +
          PC.num(Math.max(0, left)) + ' ' + esc(t('common.days')) + '</div>')
      : '<span class="sub">' + esc(t('peers.never_expires')) + '</span>';
    var checked = ui.selected && ui.selected.indexOf(peer.id) !== -1;
    return '<tr' + (checked ? ' class="selected"' : '') + '>' +
      '<td><input type="checkbox" data-select="' + esc(peer.id) + '"' + (checked ? ' checked' : '') + ' aria-label="select"></td>' +
      '<td><a href="#/peers/' + esc(peer.id) + '" class="cell-name" style="text-decoration:none;color:inherit">' +
      '<span class="' + (peer.online ? 'dot-live' : 'dot-live off') + '"></span>' +
      '<div class="avatar">' + esc(PC.initials(peer.name)) + '</div>' +
      '<div><div class="name">' + esc(peer.name) + '</div>' +
      '<div class="sub">' + esc(peer.email || (peer.tags || []).map(function (tag) { return '#' + tag; }).join(' ') || peer.server) + '</div></div></a></td>' +
      '<td><span class="mono">' + esc(peer.ip) + '</span>' + (peer.ip6 ? '<div class="mono-sm">' + esc(peer.ip6) + '</div>' : '') + '</td>' +
      '<td><div class="usage-row"><div class="top"><b>' + esc(peer.usedHuman) + '</b><span>' +
      (peer.quotaBytes ? esc(peer.quotaHuman) : esc(t('common.unlimited'))) + '</span></div>' +
      PC.bar(peer.usedBytes, peer.quotaBytes || (peer.usedBytes * 1.5) || 1) + '</div></td>' +
      '<td>' + expiry + '</td>' +
      '<td><span class="pill ' + status.tone + '">' + esc(status.label) + '</span></td>' +
      '<td><span class="sub">' + esc(peer.lastHandshake ? PC.relTime(peer.lastHandshake) : '—') + '</span></td>' +
      '<td><div class="cell-actions">' +
      '<a class="btn small icon-only ghost" href="#/peers/' + esc(peer.id) + '" title="' + esc(t('peer.config')) + '">' + PC.icon('qr', 14) + '</a>' +
      '<button class="btn small icon-only ghost" data-action="togglePeer" data-id="' + esc(peer.id) + '" title="' + esc(t('peers.toggle')) + '">' +
      PC.icon(peer.enabled && !peer.suspended ? 'power' : 'check', 14) + '</button>' +
      '<a class="btn small icon-only ghost" href="/api/peers/' + esc(peer.id) + '/config" title="' + esc(t('peer.download_conf')) + '">' + PC.icon('download', 14) + '</a>' +
      '<button class="btn small icon-only ghost" data-action="deletePeer" data-id="' + esc(peer.id) + '" title="' + esc(t('common.delete')) + '">' + PC.icon('trash', 14) + '</button>' +
      '</div></td></tr>';
  }

  function peerFormHtml(state, peer) {
    var peerData = peer || {};
    var servers = ((state.peers || {}).servers || []);
    var presets = (state.boot || {}).dnsPresets || {};
    var allowed = (state.boot || {}).allowedIpsPresets || {};
    var dnsOptions = Object.keys(presets).map(function (key) {
      return '<option value="' + esc(key) + '"' + (peerData.dnsPreset === key ? ' selected' : '') + '>' +
        esc(presets[key].label) + ' — ' + esc((presets[key].v4 || []).join(', ') || presets[key].note) + '</option>';
    }).join('');
    var allowedOptions = Object.keys(allowed).map(function (key) {
      return '<option value="' + esc(allowed[key].value) + '"' + (peerData.allowedIps === allowed[key].value ? ' selected' : '') + '>' +
        esc(allowed[key].label) + '</option>';
    }).join('');
    return '<div class="stack">' +
      '<div class="field-row">' +
      '<div class="field"><label>' + esc(t('peers.field.name')) + '</label><input class="input" name="name" required value="' + esc(peerData.name || '') + '" placeholder="Ali-iPhone"></div>' +
      '<div class="field"><label>' + esc(t('peers.field.email')) + ' <span class="hint">' + esc(t('common.optional')) + '</span></label><input class="input" name="email" type="email" value="' + esc(peerData.email || '') + '"></div>' +
      '</div>' +
      '<div class="field-row">' +
      '<div class="field"><label>' + esc(t('peers.field.quota')) + '</label><input class="input mono" name="quota" type="number" min="0" step="1" value="' +
      esc(peerData.quotaBytes ? Math.round(peerData.quotaBytes / Math.pow(1024, 3) * 100) / 100 : 0) + '"><span class="hint">' + esc(t('peers.field.quota_hint')) + '</span></div>' +
      '<div class="field"><label>' + esc(t('peers.field.days')) + '</label><input class="input mono" name="days" type="number" min="0" step="1" placeholder="30" value="' +
      esc(peerData.expiresAt ? Math.max(0, Math.ceil((peerData.expiresAt - Date.now() / 1000) / 86400)) : '') + '"><span class="hint">' + esc(t('peers.field.days_hint')) + '</span></div>' +
      '</div>' +
      '<div class="field-row">' +
      '<div class="field"><label>' + esc(t('peers.field.dns')) + '</label><select class="select" name="dnsPreset">' + dnsOptions + '</select></div>' +
      '<div class="field"><label>' + esc(t('peers.field.allowed')) + '</label><select class="select" name="allowedIps">' + allowedOptions + '</select></div>' +
      '</div>' +
      '<div class="field-row">' +
      '<div class="field"><label>' + esc(t('peers.field.tags')) + '</label><input class="input" name="tags" value="' +
      esc((peerData.tags || []).join(', ')) + '" placeholder="family, test"><span class="hint">' + esc(t('peers.field.tags_hint')) + '</span></div>' +
      (servers.length > 1
        ? '<div class="field"><label>' + esc(t('peers.field.server')) + '</label><select class="select" name="serverId">' +
          servers.map(function (server) {
            return '<option value="' + esc(server.id) + '"' + (peerData.serverId === server.id ? ' selected' : '') + '>' +
              esc(server.name + ' · ' + server.iface) + '</option>';
          }).join('') + '</select></div>'
        : '') +
      '</div>' +
      '<details class="card tight" style="background:var(--surface-2)"><summary style="cursor:pointer;font-size:12px;color:var(--text-dim)">' +
      esc(t('common.advanced')) + '</summary><div class="stack mt-16">' +
      '<div class="field-row three">' +
      '<div class="field"><label>' + esc(t('peers.field.mtu')) + '</label><input class="input mono" name="mtu" type="number" value="' + esc(peerData.mtu || 1420) + '"></div>' +
      '<div class="field"><label>' + esc(t('peers.field.keepalive')) + '</label><input class="input mono" name="keepalive" type="number" value="' + esc(peerData.keepalive === undefined ? 21 : peerData.keepalive) + '"></div>' +
      '<div class="field"><label>' + esc(t('peers.field.ip')) + '</label><input class="input mono" name="ip" value="' + esc(peerData.ip || '') + '" placeholder="' + esc(t('peers.field.ip_hint')) + '"></div>' +
      '</div>' +
      '<div class="field"><label>' + esc(t('peers.field.notes')) + '</label><textarea class="textarea" name="notes">' + esc(peerData.notes || '') + '</textarea></div>' +
      '</div></details>' +
      '</div>';
  }

  V.peers = {
    title: function () { return t('peers.title'); },
    subtitle: function () { return t('peers.subtitle'); },
    load: function (ctx) {
      var ui = ctx.state.peersUi || {};
      var query = [];
      if (ui.query) query.push('q=' + encodeURIComponent(ui.query));
      if (ui.status) query.push('status=' + encodeURIComponent(ui.status));
      if (ui.tag) query.push('tag=' + encodeURIComponent(ui.tag));
      if (ui.sort) query.push('sort=' + encodeURIComponent(ui.sort));
      return ctx.api('/api/peers' + (query.length ? '?' + query.join('&') : ''))
        .then(function (data) { ctx.setState({ peers: data }); });
    },
    toolbar: function (state) {
      var ui = state.peersUi || {};
      var tags = (state.peers || {}).tags || [];
      var statusOptions = [
        ['', t('common.all')], ['active', t('common.active')], ['online', t('common.online')],
        ['expiring', t('peers.status.expiring')], ['suspended', t('common.suspended')], ['disabled', t('common.disabled')]
      ];
      var sortOptions = [
        ['newest', t('peers.sort.newest')], ['oldest', t('peers.sort.oldest')], ['name', t('peers.sort.name')],
        ['usage', t('peers.sort.usage')], ['handshake', t('peers.sort.handshake')]
      ];
      return '<div class="row wrap" style="gap:8px;width:100%">' +
        '<div class="row" style="flex:1;min-width:220px;position:relative">' +
        '<span style="position:absolute;inset-inline-start:12px;color:var(--text-mute);top:10px">' + PC.icon('search', 16) + '</span>' +
        '<input class="input" style="padding-inline-start:36px" data-role="peer-search" value="' + esc(ui.query || '') + '" placeholder="' +
        esc(t('peers.search_ph')) + '"></div>' +
        '<select class="select" style="width:auto" data-role="peer-status">' + statusOptions.map(function (option) {
          return '<option value="' + esc(option[0]) + '"' + (ui.status === option[0] ? ' selected' : '') + '>' + esc(option[1]) + '</option>';
        }).join('') + '</select>' +
        (tags.length
          ? '<select class="select" style="width:auto" data-role="peer-tag"><option value="">' + esc(t('peers.tag_all')) + '</option>' +
            tags.map(function (tag) {
              return '<option value="' + esc(tag) + '"' + (ui.tag === tag ? ' selected' : '') + '>#' + esc(tag) + '</option>';
            }).join('') + '</select>'
          : '') +
        '<select class="select" style="width:auto" data-role="peer-sort">' + sortOptions.map(function (option) {
          var selected = (ui.sort || 'newest') === option[0] ? ' selected' : '';
          return '<option value="' + esc(option[0]) + '"' + selected + '>' + esc(option[1]) + '</option>';
        }).join('') + '</select>' +
        '<button class="btn primary" data-action="openCreate">' + PC.icon('plus', 16) + ' ' + esc(t('peers.new')) + '</button>' +
        '<button class="btn ghost" data-action="openImport">' + PC.icon('upload', 16) + ' ' + esc(t('peers.import')) + '</button>' +
        '<a class="btn ghost" href="/api/export/peers.csv">' + PC.icon('download', 16) + ' ' + esc(t('peers.export_csv')) + '</a>' +
        '<a class="btn ghost" href="/api/export/zip">' + PC.icon('download', 16) + ' ' + esc(t('peers.export_zip')) + '</a>' +
        '<a class="btn ghost" href="/api/export/sheet.html" target="_blank" rel="noopener">' + PC.icon('qr', 16) + ' ' + esc(t('peers.sheet')) + '</a>' +
        '</div>';
    },
    html: function (state) {
      var peers = (state.peers || {}).peers || [];
      var ui = state.peersUi || {};
      var selected = ui.selected || [];
      var rows = peers.map(function (peer) { return peerRow({ state: state }, peer, ui); }).join('');
      var bulkBar = selected.length
        ? '<div class="banner info" style="margin-bottom:12px"><b>' + PC.num(selected.length) + '</b> ' + esc(t('peers.bulk.selected')) +
          '<div class="grow"></div>' +
          '<button class="btn small ghost" data-action="bulk" data-op="enable">' + esc(t('peers.bulk.enable')) + '</button>' +
          '<button class="btn small ghost" data-action="bulk" data-op="disable">' + esc(t('peers.bulk.disable')) + '</button>' +
          '<button class="btn small ghost" data-action="bulk" data-op="reset-traffic">' + esc(t('peers.bulk.reset')) + '</button>' +
          '<button class="btn small ghost" data-action="bulk" data-op="renew">' + esc(t('peers.bulk.renew')) + '</button>' +
          '<button class="btn small danger" data-action="bulk" data-op="delete">' + esc(t('peers.bulk.delete')) + '</button>' +
          '</div>'
        : '';

      return '<div class="stack">' + bulkBar +
        '<div class="card" style="padding:0;overflow:hidden">' +
        (peers.length
          ? '<div class="table-wrap" style="border:none"><table class="data"><thead><tr>' +
            '<th style="width:36px"><input type="checkbox" data-role="select-all" aria-label="' + esc(t('peers.select_all')) + '"></th>' +
            '<th>' + esc(t('peers.th.name')) + '</th><th>' + esc(t('peers.th.ip')) + '</th>' +
            '<th>' + esc(t('peers.th.usage')) + '</th><th>' + esc(t('peers.th.expiry')) + '</th>' +
            '<th>' + esc(t('peers.th.status')) + '</th><th>' + esc(t('peers.th.handshake')) + '</th>' +
            '<th style="text-align:end">' + esc(t('peers.th.actions')) + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
          : '<div class="empty"><div class="glyph">' + PC.icon('users', 26) + '</div>' +
            '<h4>' + esc(t('peers.empty_title')) + '</h4><p>' + esc(t('peers.empty_body')) + '</p>' +
            '<button class="btn primary mt-8" data-action="openCreate">' + PC.icon('plus', 16) + ' ' + esc(t('peers.new')) + '</button></div>') +
        '</div>' +
        '<div class="row"><span class="pill muted">' + PC.num(peers.length) + ' ' + esc(t('peers.count')) + '</span>' +
        '<div class="grow"></div><span class="mono-sm">' + esc(((state.peers || {}).servers || []).map(function (s) {
          return s.iface + ':' + s.listenPort;
        }).join(' · ')) + '</span></div>' +
        '</div>';
    },
    actions: {
      openCreate: function (ctx) {
        return V.peers.actions.openForm(ctx, null);
      },
      openImport: function (ctx) {
        ctx.modal({
          title: t('peers.import_title'),
          wide: true,
          body: '<form data-form="doImport" class="stack">' +
            '<div class="field"><label>' + esc(t('peers.import_hint')) + '</label>' +
            '<textarea class="input" name="text" rows="10" style="font-family:var(--mono);font-size:12px" ' +
            'placeholder="Ali-iPhone&#10;Sara-Laptop,30GB,30&#10;name,email,quota,days,dnsPreset,tags"></textarea></div>' +
            '<div class="row"><div class="grow"></div><button class="btn primary" type="submit">' + PC.icon('upload', 15) + ' ' +
            esc(t('peers.import')) + '</button></div></form>',
        });
      },
      doImport: function (ctx, form) {
        return ctx.api('/api/peers/import', { method: 'POST', body: { text: form.text } }).then(function (res) {
          ctx.toast(t('peers.imported') + ' · ' + (res.created || []).length, 'ok');
          ctx.closeModal();
          return ctx.reload();
        });
      },
      openForm: function (ctx, peer) {
        var isEdit = Boolean(peer);
        ctx.modal({
          title: isEdit ? t('peers.edit_title') : t('peers.create_title'),
          body: '<form data-form="peers" id="peer-form">' + peerFormHtml(ctx.state, peer) + '</form>',
          footer: '<button class="btn ghost" data-close>' + esc(t('common.cancel')) + '</button>' +
            '<button class="btn primary" data-submit="peer-form">' + PC.icon('check', 16) + ' ' +
            esc(isEdit ? t('common.save') : t('common.create')) + '</button>',
          wide: true,
          onMount: function (rootEl) {
            var input = rootEl.querySelector('input[name="name"]');
            if (input && !isEdit) input.focus();
          }
        });
      },
      editPeer: function (ctx, el) {
        var id = el.getAttribute('data-id');
        return ctx.api('/api/peers/' + id).then(function (data) {
          return V.peers.actions.openForm(ctx, data.peer);
        });
      },
      togglePeer: function (ctx, el) {
        var id = el.getAttribute('data-id');
        var peer = ((ctx.state.peers || {}).peers || []).filter(function (item) { return item.id === id; })[0];
        var enable = !(peer && peer.enabled && !peer.suspended);
        return ctx.api('/api/peers/' + id + '/' + (enable ? 'enable' : 'disable'), { method: 'POST' })
          .then(function () {
            ctx.toast(enable ? t('toast.enabled') : t('toast.disabled'), 'ok');
            return ctx.reload();
          });
      },
      deletePeer: function (ctx, el) {
        var id = el.getAttribute('data-id');
        return ctx.confirm({ title: t('peers.delete_confirm'), body: t('peers.delete_confirm_body'), danger: true })
          .then(function (yes) {
            if (!yes) return null;
            return ctx.api('/api/peers/' + id, { method: 'DELETE' }).then(function () {
              ctx.toast(t('peers.deleted'), 'ok');
              return ctx.reload();
            });
          });
      },
      bulk: function (ctx, el) {
        var op = el.getAttribute('data-op');
        var ids = (ctx.state.peersUi || {}).selected || [];
        if (!ids.length) return null;
        var run = function () {
          return ctx.api('/api/peers/bulk', { method: 'POST', body: { action: op, ids: ids, days: 30 } })
            .then(function () {
              ctx.toast(t('common.success'), 'ok');
              ctx.setState({ peersUi: Object.assign({}, ctx.state.peersUi, { selected: [] }) });
              return ctx.reload();
            });
        };
        if (op === 'delete') {
          return ctx.confirm({ title: t('peers.delete_confirm'), body: t('peers.delete_confirm_body'), danger: true })
            .then(function (yes) { return yes ? run() : null; });
        }
        return run();
      },
      peers: function (ctx, form) {
        var editing = (ctx.state.editingPeerId || '');
        var payload = {
          name: form.name,
          email: form.email,
          quota: Number(form.quota) || 0,
          days: form.days === '' ? 0 : Number(form.days),
          dnsPreset: form.dnsPreset,
          allowedIps: form.allowedIps,
          tags: String(form.tags || '').split(',').map(function (tag) { return tag.trim(); }).filter(Boolean),
          mtu: Number(form.mtu) || 1420,
          keepalive: Number(form.keepalive),
          notes: form.notes || '',
          ip: form.ip || undefined,
          serverId: form.serverId || undefined
        };
        if (!payload.name) throw new Error(t('error.validation'));
        var request = editing
          ? ctx.api('/api/peers/' + editing, { method: 'PATCH', body: payload })
          : ctx.api('/api/peers', { method: 'POST', body: payload });
        return request.then(function (res) {
          ctx.closeModal();
          ctx.toast(editing ? t('peers.updated') : t('peers.created'), 'ok');
          if (!editing && res && res.peer) {
            ctx.go('#/peers/' + res.peer.id);
            return null;
          }
          return ctx.reload();
        });
      }
    }
  };

  /* ------------------------------------------------------------ peer detail */
  V.peer = {
    title: function (state) { return ((state.peer || {}).peer || {}).name || t('peers.title'); },
    subtitle: function () { return t('peer.details'); },
    load: function (ctx, id) {
      return ctx.api('/api/peers/' + id).then(function (data) { ctx.setState({ peer: data }); });
    },
    html: function (state) {
      var data = state.peer || {};
      var peer = data.peer;
      if (!peer) {
        return '<div class="empty"><div class="glyph">' + PC.icon('alert', 24) + '</div><p>' + esc(t('peer.not_found')) + '</p>' +
          '<a class="btn ghost" href="#/peers">' + esc(t('common.back')) + '</a></div>';
      }
      var status = PC.statusOf(peer);
      var series = (data.series || []).map(function (point) { return point.rx + point.tx; });
      var usedPct = PC.pct(peer.usedBytes, peer.quotaBytes);
      var left = PC.daysLeft(peer.expiresAt);
      var config = data.config || '';
      var subUrl = data.subscriptionUrl || '';
      var limits = data.limits || {};

      return '<div class="stack">' +
        '<div class="card"><div class="row wrap" style="gap:14px">' +
        '<div class="avatar" style="width:48px;height:48px;font-size:16px">' + esc(PC.initials(peer.name)) + '</div>' +
        '<div class="grow"><div class="row" style="gap:10px"><h3 style="font-size:18px">' + esc(peer.name) + '</h3>' +
        '<span class="pill ' + status.tone + '">' + esc(status.label) + '</span>' +
        (peer.online ? '<span class="pill ok"><span class="dot"></span>' + esc(t('common.online')) + '</span>' : '') +
        (peer.hasPsk ? '<span class="pill muted">' + esc(t('peer.psk_on')) + '</span>' : '<span class="pill muted">' + esc(t('peer.psk_off')) + '</span>') +
        '</div>' +
        '<div class="row" style="gap:12px;font-size:11.5px;color:var(--text-mute)">' +
        '<span class="mono">' + esc(peer.ip) + '</span>' +
        (peer.ip6 ? '<span class="mono">' + esc(peer.ip6) + '</span>' : '') +
        '<span>' + esc(peer.server || '') + '</span>' +
        '<span>' + esc(t('peer.created_at')) + ': ' + esc(PC.fmtDate(peer.createdAt)) + '</span>' +
        '</div></div>' +
        '<div class="row" style="gap:8px">' +
        '<a class="btn ghost small" href="#/peers">' + PC.icon('back', 15) + ' ' + esc(t('common.back')) + '</a>' +
        '<button class="btn small" data-action="rotate">' + PC.icon('rotate', 15) + ' ' + esc(t('peer.rotate')) + '</button>' +
        '<button class="btn small" data-action="pause">' + PC.icon('clock', 15) + ' ' + esc(t('peer.pause')) + '</button>' +
        '<button class="btn small" data-action="makeLink">' + PC.icon('link', 15) + ' ' + esc(t('peer.link')) + '</button>' +
        '<button class="btn small" data-action="duplicate">' + PC.icon('copy', 15) + ' ' + esc(t('peer.duplicate')) + '</button>' +
        '<button class="btn small" data-action="transfer">' + PC.icon('server', 15) + ' ' + esc(t('peer.transfer')) + '</button>' +
        '<button class="btn small" data-action="history">' + PC.icon('file', 15) + ' ' + esc(t('peer.history')) + '</button>' +
        '<button class="btn small ' + (peer.enabled && !peer.suspended ? 'danger' : 'ok') + '" data-action="toggle">' +
        PC.icon('power', 15) + ' ' + esc(peer.enabled && !peer.suspended ? t('common.disabled') : t('common.enabled')) + '</button>' +
        '</div></div></div>' +

        '<div class="grid side-main">' +
        '<div class="stack">' +
        '<div class="card"><div class="card-head"><h3>' + esc(t('peer.traffic')) + '</h3><div class="spacer"></div>' +
        '<span class="pill muted mono-sm">' + esc(peer.usedHuman) + ' / ' + (peer.quotaBytes ? esc(peer.quotaHuman) : esc(t('common.unlimited'))) + '</span></div>' +
        '<div class="row" style="gap:18px;align-items:center">' +
        PC.donut(usedPct, { size: 104 }) +
        '<div class="grow stack" style="gap:8px">' +
        '<div class="row"><span class="grow" style="color:var(--text-mute);font-size:12px">' + esc(t('peer.expiry')) + '</span>' +
        '<b>' + (peer.expiresAt ? esc(PC.fmtDate(peer.expiresAt)) : esc(t('common.never'))) + '</b></div>' +
        '<div class="row"><span class="grow" style="color:var(--text-mute);font-size:12px">' + esc(t('peer.days_left')) + '</span>' +
        '<b>' + (left === null ? '—' : PC.num(Math.max(0, left))) + '</b></div>' +
        '<div class="row"><span class="grow" style="color:var(--text-mute);font-size:12px">' + esc(t('peer.last_handshake')) + '</span>' +
        '<b class="mono-sm">' + esc(peer.lastHandshake ? PC.relTime(peer.lastHandshake) : '—') + '</b></div>' +
        '<div class="row"><span class="grow" style="color:var(--text-mute);font-size:12px">' + esc(t('peer.endpoint')) + '</span>' +
        '<b class="mono-sm">' + esc(peer.endpoint || '—') + '</b></div>' +
        '</div></div>' +
        (series.length > 1
          ? '<div class="mt-16" style="color:var(--accent-2)">' + PC.areaChart(series, { height: 120 }) + '</div>'
          : '<p class="mono-sm mt-16">' + esc(t('peer.no_traffic_data')) + '</p>') +
        '</div>' +

        '<form class="card" data-form="limits"><div class="card-head"><h3>' + esc(t('peer.limits')) + '</h3></div>' +
        '<div class="field-row">' +
        '<div class="field"><label>' + esc(t('peers.field.quota')) + '</label><input class="input mono" name="quota" type="number" min="0" value="' +
        esc(peer.quotaBytes ? Math.round(peer.quotaBytes / Math.pow(1024, 3) * 100) / 100 : 0) + '"></div>' +
        '<div class="field"><label>' + esc(t('peer.renew_days')) + '</label><input class="input mono" name="renewDays" type="number" min="0" step="1" placeholder="30"></div>' +
        '</div>' +
        '<button class="btn primary block mt-8" type="submit">' + PC.icon('check', 15) + ' ' + esc(t('peer.save_limits')) + '</button>' +
        '<div class="row mt-8"><button type="button" class="btn ghost small grow" data-action="resetTraffic">' + PC.icon('refresh', 14) + ' ' + esc(t('peer.reset_traffic')) + '</button>' +
        '<button type="button" class="btn ghost small grow" data-action="regenerateSub">' + PC.icon('link', 14) + ' ' + esc(t('peer.regenerate_sub')) + '</button></div>' +
        '</form>' +

        '<div class="card"><div class="card-head"><h3>' + esc(t('peer.details')) + '</h3></div>' +
        '<div class="kv">' +
        '<div class="kv-row"><span class="k">' + esc(t('peer.public_key')) + '</span><span class="v mono">' + esc(peer.publicKey) + '</span></div>' +
        '<div class="kv-row"><span class="k">' + esc(t('peer.dns_servers')) + '</span><span class="v mono">' + esc((peer.dns || []).join(', ')) + '</span></div>' +
        '<div class="kv-row"><span class="k">' + esc(t('peer.allowed_ips')) + '</span><span class="v mono">' + esc(peer.allowedIps) + '</span></div>' +
        '<div class="kv-row"><span class="k">' + esc(t('peers.field.mtu')) + '</span><span class="v">' + PC.num(peer.mtu) + '</span></div>' +
        '<div class="kv-row"><span class="k">' + esc(t('peers.field.keepalive')) + '</span><span class="v">' + PC.num(peer.keepalive || 0) + '</span></div>' +
        '<div class="kv-row"><span class="k">' + esc(t('peer.tags')) + '</span><span class="v">' +
        ((peer.tags || []).map(function (tag) { return '<span class="pill tag">#' + esc(tag) + '</span>'; }).join(' ') || '—') + '</span></div>' +
        (peer.notes ? '<div class="kv-row"><span class="k">' + esc(t('peer.notes')) + '</span><span class="v">' + esc(peer.notes) + '</span></div>' : '') +
        '</div>' +
        '<div class="row mt-16"><button class="btn ghost small" data-action="edit">' + PC.icon('edit', 14) + ' ' + esc(t('common.edit')) + '</button>' +
        '<div class="grow"></div><button class="btn danger small" data-action="delete">' + PC.icon('trash', 14) + ' ' + esc(t('common.delete')) + '</button></div>' +
        '</div>' +
        '</div>' +

        '<div class="stack">' +
        '<div class="card"><div class="card-head"><h3>' + esc(t('peer.qr')) + '</h3><div class="spacer"></div>' +
        '<a class="btn small ghost" href="/api/peers/' + esc(peer.id) + '/qr.png?scale=12" download>' + PC.icon('download', 14) + ' ' + esc(t('peer.download_qr')) + '</a></div>' +
        '<div class="row" style="gap:16px;align-items:center;flex-wrap:wrap">' +
        '<div class="qr-frame"><img src="/api/peers/' + esc(peer.id) + '/qr.png?scale=6&v=' + esc(peer.configVersion) + '" alt="QR" width="168" height="168"></div>' +
        '<div class="grow"><p style="font-size:12px;color:var(--text-mute)">' + esc(t('peer.scan_hint')) + '</p>' +
        '<a class="btn small mt-8" href="/api/peers/' + esc(peer.id) + '/config">' + PC.icon('file', 14) + ' ' + esc(t('peer.download_conf')) + '</a>' +
        '<a class="btn small ghost mt-8" href="/sub/' + esc(peer.subToken) + '?format=zip">' + PC.icon('download', 14) + ' ZIP</a>' +
        '</div></div></div>' +

        '<div class="card"><div class="card-head"><h3>' + esc(t('peer.sub_link')) + '</h3></div>' +
        '<div class="copy-row"><span class="grow" data-copy="' + esc(subUrl) + '">' + esc(subUrl) + '</span>' +
        '<button class="btn small ghost" data-action="copySub">' + PC.icon('copy', 14) + '</button></div>' +
        '<p class="hint mt-8">' + esc(t('peer.sub_hint')) + '</p>' +
        '<div class="row mt-8"><span class="pill muted mono-sm" data-copy="' + esc(peer.subToken) + '">' + esc(peer.subToken.slice(0, 18)) + '…</span>' +
        '<div class="grow"></div><button class="btn small ghost" data-action="copyToken">' + esc(t('peer.sub_token')) + '</button></div>' +
        '</div>' +

        '<div class="card"><div class="card-head"><h3>' + esc(t('peer.config')) + '</h3><div class="spacer"></div>' +
        '<button class="btn small ghost" data-action="copyConfig">' + PC.icon('copy', 14) + ' ' + esc(t('common.copy')) + '</button></div>' +
        '<div class="code" data-config>' + esc(config) + '</div></div>' +
        '</div></div></div>';
    },
    actions: {
      toggle: function (ctx) {
        var peer = (ctx.state.peer || {}).peer;
        var enable = !(peer && peer.enabled && !peer.suspended);
        return ctx.api('/api/peers/' + peer.id + '/' + (enable ? 'enable' : 'disable'), { method: 'POST' })
          .then(function () { return ctx.reload(); });
      },
      rotate: function (ctx) {
        var peer = (ctx.state.peer || {}).peer;
        return ctx.confirm({ title: t('peer.rotate'), body: t('peer.rotate_confirm'), danger: true })
          .then(function (yes) {
            if (!yes) return null;
            return ctx.api('/api/peers/' + peer.id + '/rotate', { method: 'POST' }).then(function () {
              ctx.toast(t('peer.rotated'), 'ok');
              return ctx.reload();
            });
          });
      },
      resetTraffic: function (ctx) {
        var peer = (ctx.state.peer || {}).peer;
        return ctx.api('/api/peers/' + peer.id + '/reset-traffic', { method: 'POST' }).then(function () {
          ctx.toast(t('peer.reset_done'), 'ok');
          return ctx.reload();
        });
      },
      regenerateSub: function (ctx) {
        var peer = (ctx.state.peer || {}).peer;
        return ctx.api('/api/peers/' + peer.id + '/regenerate-sub', { method: 'POST' }).then(function () {
          ctx.toast(t('common.updated'), 'ok');
          return ctx.reload();
        });
      },
      edit: function (ctx) {
        var peer = (ctx.state.peer || {}).peer;
        ctx.setState({ editingPeerId: peer.id });
        return V.peers.actions.openForm(ctx, peer);
      },
      delete: function (ctx) {
        var peer = (ctx.state.peer || {}).peer;
        return ctx.confirm({ title: t('peers.delete_confirm'), body: t('peers.delete_confirm_body'), danger: true })
          .then(function (yes) {
            if (!yes) return null;
            return ctx.api('/api/peers/' + peer.id, { method: 'DELETE' }).then(function () {
              ctx.toast(t('peers.deleted'), 'ok');
              ctx.go('#/peers');
            });
          });
      },
      pause: function (ctx) {
        var peer = (ctx.state.peer || {}).peer;
        ctx.modal({
          title: t('peer.pause_title'),
          body: '<form data-form="doPause" class="stack">' +
            '<div class="field"><label>' + esc(t('peer.pause_minutes')) + '</label>' +
            '<input class="input mono" type="number" name="minutes" value="60" min="0" max="43200"></div>' +
            '<div class="row"><div class="grow"></div><button class="btn primary" type="submit">' + esc(t('common.save')) + '</button></div></form>',
        });
        void peer;
      },
      doPause: function (ctx, form) {
        var peer = (ctx.state.peer || {}).peer;
        return ctx.api('/api/peers/' + peer.id + '/pause', { method: 'POST', body: { minutes: Number(form.minutes) || 0 } })
          .then(function () { ctx.toast(t('peer.paused'), 'ok'); ctx.closeModal(); return ctx.reload(); });
      },
      makeLink: function (ctx) {
        ctx.modal({
          title: t('peer.link_title'),
          body: '<form data-form="doLink" class="stack">' +
            '<div class="field"><label>' + esc(t('peer.link_ttl')) + '</label>' +
            '<input class="input mono" type="number" name="ttlMinutes" value="60" min="1" max="525600"></div>' +
            '<div class="field"><label>' + esc(t('peer.link_uses')) + '</label>' +
            '<input class="input mono" type="number" name="maxUses" value="1" min="0" max="1000"></div>' +
            '<div class="row"><div class="grow"></div><button class="btn primary" type="submit">' + esc(t('common.create')) + '</button></div></form>',
        });
      },
      doLink: function (ctx, form) {
        var peer = (ctx.state.peer || {}).peer;
        return ctx.api('/api/peers/' + peer.id + '/link', {
          method: 'POST',
          body: { ttlMinutes: Number(form.ttlMinutes) || 60, maxUses: Number(form.maxUses) || 0 },
        }).then(function (res) {
          ctx.toast(t('peer.link_created'), 'ok');
          ctx.modal({
            title: t('peer.link_title'),
            body: '<div class="stack"><div class="field"><label>' + esc(t('peer.link')) + '</label>' +
              '<div class="row" style="gap:8px"><input class="input mono" readonly value="' + esc(res.url) + '" data-role="link-url">' +
              '<button class="btn small" data-copy="' + esc(res.url) + '">' + PC.icon('copy', 14) + '</button></div>' +
              '<span class="hint">' + esc(PC.fmtDate(res.expiresAt)) + '</span></div></div>',
          });
          return ctx.reload();
        });
      },
      duplicate: function (ctx) {
        var peer = (ctx.state.peer || {}).peer;
        return ctx.api('/api/peers/' + peer.id + '/duplicate', { method: 'POST', body: {} }).then(function (res) {
          ctx.toast(t('peer.duplicated'), 'ok');
          ctx.go('#/peers/' + res.peer.id);
        });
      },
      transfer: function (ctx) {
        var peer = (ctx.state.peer || {}).peer;
        return ctx.api('/api/servers').then(function (data) {
          var options = (data.servers || []).filter(function (srv) { return srv.id !== peer.serverId; });
          if (!options.length) { ctx.toast(t('settings.tab.wg'), 'warn'); return null; }
          ctx.modal({
            title: t('peer.transfer_title'),
            body: '<form data-form="doTransfer" class="stack"><div class="field"><label>' + esc(t('peer.transfer')) + '</label>' +
              '<select class="select" name="serverId">' + options.map(function (srv) {
                return '<option value="' + esc(srv.id) + '">' + esc(srv.iface + ' · ' + srv.name) + '</option>';
              }).join('') + '</select></div>' +
              '<div class="row"><div class="grow"></div><button class="btn primary" type="submit">' + esc(t('common.save')) + '</button></div></form>',
          });
          return null;
        });
      },
      doTransfer: function (ctx, form) {
        var peer = (ctx.state.peer || {}).peer;
        return ctx.api('/api/peers/' + peer.id + '/transfer', { method: 'POST', body: { serverId: form.serverId } })
          .then(function () { ctx.toast(t('peer.transferred'), 'ok'); ctx.closeModal(); return ctx.reload(); });
      },
      history: function (ctx) {
        var peer = (ctx.state.peer || {}).peer;
        return ctx.api('/api/peers/' + peer.id + '/history').then(function (data) {
          var rows = (data.versions || []).slice().reverse().map(function (version) {
            return '<div class="list-item"><div class="grow"><div class="title mono-sm">#' + (version.index + 1) +
              ' · v' + version.version + '</div><div class="sub">' + esc(PC.fmtDate(version.at)) + ' · ' +
              esc(version.hash) + '</div></div></div>';
          }).join('');
          ctx.modal({
            title: t('peer.history_title'),
            body: rows || '<div class="empty"><p>' + esc(t('common.empty')) + '</p></div>',
          });
          return null;
        });
      },
      copyConfig: function (ctx, el) {
        var peer = (ctx.state.peer || {});
        return ctx.copy(peer.config || '').then(function () { ctx.toast(t('toast.copied'), 'ok'); });
      },
      copySub: function (ctx) {
        return ctx.copy((ctx.state.peer || {}).subscriptionUrl || '').then(function () { ctx.toast(t('toast.copied'), 'ok'); });
      },
      copyToken: function (ctx) {
        return ctx.copy(((ctx.state.peer || {}).peer || {}).subToken || '').then(function () { ctx.toast(t('toast.copied'), 'ok'); });
      },
      limits: function (ctx, form) {
        var peer = (ctx.state.peer || {}).peer;
        var payload = { quota: Number(form.quota) || 0 };
        var days = Number(form.renewDays) || 0;
        var calls = [ctx.api('/api/peers/' + peer.id, { method: 'PATCH', body: payload })];
        if (days > 0) calls.push(ctx.api('/api/peers/' + peer.id + '/renew', { method: 'POST', body: { days: days } }));
        return Promise.all(calls).then(function () {
          ctx.toast(t('common.saved'), 'ok');
          return ctx.reload();
        });
      }
    }
  };

  void t2;
}(typeof globalThis !== 'undefined' ? globalThis : this));
