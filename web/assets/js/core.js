/* Portal — core helpers (formatting, i18n, icons, charts). No DOM access on load. */
(function (root) {
  'use strict';

  var state = { lang: 'fa' };

  function setLang(lang) {
    state.lang = lang === 'en' ? 'en' : 'fa';
    return state.lang;
  }
  function lang() { return state.lang; }
  function dir() { return state.lang === 'fa' ? 'rtl' : 'ltr'; }

  function dict() {
    var all = root.I18N || { fa: {}, en: {} };
    return all[state.lang] || all.fa || {};
  }

  function t(key, vars) {
    var table = dict();
    var value = table[key];
    if (value === undefined) {
      var fallback = (root.I18N && root.I18N.en && root.I18N.en[key]) || null;
      value = fallback === null ? '[[' + key + ']]' : fallback;
    }
    if (vars) {
      Object.keys(vars).forEach(function (name) {
        value = value.replace(new RegExp('\\{' + name + '\\}', 'g'), String(vars[name]));
      });
    }
    return value;
  }

  function esc(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function locale() {
    return state.lang === 'fa' ? 'fa-IR' : 'en-GB';
  }

  function num(value, opts) {
    var n = Number(value);
    if (!isFinite(n)) n = 0;
    try {
      return new Intl.NumberFormat(locale(), opts || {}).format(n);
    } catch (err) {
      return String(n);
    }
  }

  function fmtBytes(bytes, digits) {
    var n = Number(bytes) || 0;
    if (n <= 0) return state.lang === 'fa' ? '۰ B' : '0 B';
    var units = state.lang === 'fa'
      ? ['بایت', 'کیلوبایت', 'مگابایت', 'گیگابایت', 'ترابایت', 'پتابایت']
      : ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
    var i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    var value = n / Math.pow(1024, i);
    var d = digits === undefined ? (value >= 100 ? 0 : value >= 10 ? 1 : 2) : digits;
    return num(value.toFixed(d)) + ' ' + units[i];
  }

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  function fmtDate(ts) {
    if (!ts) return '—';
    var date = new Date(ts * 1000);
    try {
      return new Intl.DateTimeFormat(locale(), { dateStyle: 'medium' }).format(date);
    } catch (err) {
      return date.toISOString().slice(0, 10);
    }
  }

  function fmtDateTime(ts) {
    if (!ts) return '—';
    var date = new Date(ts * 1000);
    try {
      return new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeStyle: 'short' }).format(date);
    } catch (err) {
      return date.toISOString().replace('T', ' ').slice(0, 16);
    }
  }

  function relTime(ts) {
    if (!ts) return '—';
    var diff = Math.round(ts - Date.now() / 1000);
    var units = [
      ['year', 31536000], ['month', 2592000], ['day', 86400],
      ['hour', 3600], ['minute', 60], ['second', 1]
    ];
    for (var i = 0; i < units.length; i += 1) {
      var amount = Math.round(diff / units[i][1]);
      if (Math.abs(amount) >= 1 || i === units.length - 1) {
        try {
          return new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' }).format(amount, units[i][0]);
        } catch (err) {
          return fmtDateTime(ts);
        }
      }
    }
    return fmtDateTime(ts);
  }

  function fmtUptime(seconds) {
    var s = Math.max(0, Math.floor(seconds || 0));
    var d = Math.floor(s / 86400);
    var h = Math.floor((s % 86400) / 3600);
    var m = Math.floor((s % 3600) / 60);
    if (state.lang === 'fa') {
      if (d > 0) return num(d) + ' روز ' + num(h) + ' ساعت';
      if (h > 0) return num(h) + ' ساعت ' + num(m) + ' دقیقه';
      return num(m) + ' دقیقه';
    }
    if (d > 0) return d + 'd ' + h + 'h';
    if (h > 0) return h + 'h ' + m + 'm';
    return m + 'm';
  }

  function daysLeft(ts) {
    if (!ts) return null;
    return Math.ceil((ts - Date.now() / 1000) / 86400);
  }

  function pct(used, total) {
    if (!total || total <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((used / total) * 100)));
  }

  function statusOf(peer) {
    if (!peer) return { key: 'offline', label: t('common.offline'), tone: 'muted' };
    if (peer.suspended) {
      return {
        key: 'suspended',
        label: t('common.suspended'),
        tone: 'danger',
        reason: peer.suspendReason
      };
    }
    if (!peer.enabled) return { key: 'disabled', label: t('common.disabled'), tone: 'muted' };
    if (peer.expiresAt) {
      var left = daysLeft(peer.expiresAt);
      if (left !== null && left >= 0 && left <= 7) {
        return { key: 'expiring', label: t('peers.status.expiring'), tone: 'warn' };
      }
    }
    if (peer.quotaBytes > 0 && peer.usedBytes / peer.quotaBytes > 0.9) {
      return { key: 'expiring', label: t('peers.status.expiring'), tone: 'warn' };
    }
    return { key: 'active', label: t('peers.status.active'), tone: 'ok' };
  }

  var ICONS = {
    dashboard: '<rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z"/>',
    api: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
    logs: '<path d="M4 4h16v16H4z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    system: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
    download: '<path d="M12 3v12"/><path d="m7 12 5 5 5-5"/><path d="M5 21h14"/>',
    upload: '<path d="M12 21V9"/><path d="m7 12 5-5 5 5"/><path d="M5 4h14"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14h1M14 20h1M18 18h3v3h-3z"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    check: '<path d="m4 12 5 5L20 6"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    activity: '<path d="M3 12h4l2 6 4-12 2 6h6"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18z"/>',
    key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m11 12 9-9"/><path d="m17 6 3 3"/><path d="m14 9 3 3"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
    power: '<path d="M12 3v9"/><path d="M6.4 6.4a8 8 0 1 0 11.2 0"/>',
    rotate: '<path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/>',
    link: '<path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/>',
    terminal: '<path d="m4 17 6-6-6-6"/><path d="M12 19h8"/>',
    alert: '<path d="M12 3 2 21h20L12 3z"/><path d="M12 9v6M12 18h.01"/>',
    external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14 21 3"/>',
    filter: '<path d="M4 5h16l-6 8v6l-4 2v-8z"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 11h18"/>',
    database: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/><path d="M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
    wifi: '<path d="M5 12a10 10 0 0 1 14 0"/><path d="M8.5 15.5a6 6 0 0 1 7 0"/><path d="M12 19h.01"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
    zap: '<path d="M13 2 4 14h6l-1 8 9-12h-6z"/>',
    cash: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>',
    chart: '<path d="M3 3v18h18"/><path d="m7 15 4-5 3 3 5-7"/>',
    back: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>'
  };

  function icon(name, size, cls) {
    var body = ICONS[name] || ICONS.info;
    return '<svg class="ico ' + (cls || '') + '" width="' + (size || 18) + '" height="' + (size || 18) +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      body + '</svg>';
  }

  /* --------------------------------- charts --------------------------------- */
  function areaChart(values, opts) {
    var options = opts || {};
    var width = options.width || 720;
    var height = options.height || 190;
    var pad = { top: 14, right: 8, bottom: 22, left: 8 };
    var data = (values || []).map(function (v) { return Number(v) || 0; });
    if (!data.length) data = [0, 0];
    if (data.length === 1) data = [data[0], data[0]];
    var max = Math.max.apply(null, data);
    if (max <= 0) max = 1;
    var innerW = width - pad.left - pad.right;
    var innerH = height - pad.top - pad.bottom;
    var step = innerW / (data.length - 1);

    var points = data.map(function (value, index) {
      var x = pad.left + index * step;
      var y = pad.top + innerH - (value / max) * innerH;
      return [x, y];
    });

    var line = points.map(function (point, index) {
      if (index === 0) return 'M' + point[0].toFixed(1) + ' ' + point[1].toFixed(1);
      var prev = points[index - 1];
      var cx = (prev[0] + point[0]) / 2;
      return 'C' + cx.toFixed(1) + ' ' + prev[1].toFixed(1) + ' ' + cx.toFixed(1) + ' ' + point[1].toFixed(1) +
        ' ' + point[0].toFixed(1) + ' ' + point[1].toFixed(1);
    }).join(' ');

    var area = line + ' L' + points[points.length - 1][0].toFixed(1) + ' ' + (pad.top + innerH) +
      ' L' + points[0][0].toFixed(1) + ' ' + (pad.top + innerH) + ' Z';
    var gradientId = 'grad' + Math.random().toString(36).slice(2, 8);

    var grid = '';
    for (var g = 0; g <= 4; g += 1) {
      var gy = pad.top + (innerH / 4) * g;
      grid += '<line x1="' + pad.left + '" y1="' + gy.toFixed(1) + '" x2="' + (width - pad.right) + '" y2="' + gy.toFixed(1) + '" stroke="currentColor" stroke-opacity="0.08" stroke-width="1"/>';
    }

    var labels = '';
    if (options.labels && options.labels.length) {
      labels += '<text x="' + pad.left + '" y="' + (height - 6) + '" fill="currentColor" fill-opacity="0.45" font-size="10">' + esc(options.labels[0]) + '</text>';
      labels += '<text x="' + (width - pad.right) + '" y="' + (height - 6) + '" text-anchor="end" fill="currentColor" fill-opacity="0.45" font-size="10">' + esc(options.labels[1]) + '</text>';
    }

    return '<svg class="chart" viewBox="0 0 ' + width + ' ' + height + '" preserveAspectRatio="none" role="img">' +
      '<defs><linearGradient id="' + gradientId + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="' + (options.color || '#6d5efc') + '" stop-opacity="0.42"/>' +
      '<stop offset="100%" stop-color="' + (options.color || '#22d3ee') + '" stop-opacity="0.02"/>' +
      '</linearGradient></defs>' +
      grid +
      '<path d="' + area + '" fill="url(#' + gradientId + ')" stroke="none"/>' +
      '<path d="' + line + '" fill="none" stroke="' + (options.color || '#6d5efc') + '" stroke-width="2" stroke-linecap="round"/>' +
      labels +
      '</svg>';
  }

  function donut(value, opts) {
    var options = opts || {};
    var size = options.size || 92;
    var stroke = options.stroke || 9;
    var pctValue = Math.max(0, Math.min(100, Number(value) || 0));
    var radius = (size - stroke) / 2;
    var circumference = 2 * Math.PI * radius;
    var dash = (pctValue / 100) * circumference;
    var color = options.color || (pctValue >= 90 ? '#f43f5e' : pctValue >= 70 ? '#f59e0b' : '#6d5efc');
    return '<svg class="donut" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '">' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + radius + '" fill="none" stroke="currentColor" stroke-opacity="0.12" stroke-width="' + stroke + '"/>' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + radius + '" fill="none" stroke="' + color + '" stroke-width="' + stroke +
      '" stroke-linecap="round" stroke-dasharray="' + dash.toFixed(1) + ' ' + (circumference - dash).toFixed(1) +
      '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')"/>' +
      '<text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" font-size="' + (size / 4.2).toFixed(0) +
      '" fill="currentColor" font-weight="600">' + num(Math.round(pctValue)) + '%</text></svg>';
  }

  function bar(value, max, tone) {
    var percent = pct(value, max);
    var cls = tone || (percent >= 90 ? 'danger' : percent >= 70 ? 'warn' : 'accent');
    return '<div class="bar"><span class="bar-fill ' + cls + '" style="width:' + percent + '%"></span></div>';
  }

  function initials(name) {
    var parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
    return parts.map(function (part) { return part.charAt(0).toUpperCase(); }).join('') || '?';
  }

  function timeLabels(series) {
    if (!series || !series.length) return [];
    var first = series[0].t || series[0][0];
    var last = series[series.length - 1].t || series[series.length - 1][0];
    return [fmtDateTime(first / 1000), fmtDateTime(last / 1000)];
  }

  function clone(value) { return JSON.parse(JSON.stringify(value)); }

  var core = {
    setLang: setLang, lang: lang, dir: dir, t: t, esc: esc, num: num,
    fmtBytes: fmtBytes, fmtDate: fmtDate, fmtDateTime: fmtDateTime, relTime: relTime,
    fmtUptime: fmtUptime, daysLeft: daysLeft, pct: pct, statusOf: statusOf,
    icon: icon, ICONS: ICONS, areaChart: areaChart, donut: donut, bar: bar,
    initials: initials, timeLabels: timeLabels, pad: pad, clone: clone
  };

  root.PC = core;
}(typeof globalThis !== 'undefined' ? globalThis : this));
