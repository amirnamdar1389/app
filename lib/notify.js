'use strict';
/** Outbound notifications: generic webhook + Telegram bot. Fire and forget. */
const http = require('http');
const https = require('https');

function post(urlString, body, headers = {}, timeout = 8000) {
  return new Promise((resolve) => {
    let url;
    try {
      url = new URL(urlString);
    } catch {
      resolve({ ok: false, error: 'invalid url' });
      return;
    }
    const payload = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request({
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: `${url.pathname}${url.search}`,
      method: 'POST',
      timeout,
      headers: {
        'content-type': 'application/json',
        'content-length': payload.length,
        'user-agent': 'Portal-Panel',
        ...headers,
      },
    }, (res) => {
      res.resume();
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode }));
    });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: 'timeout' }); });
    req.on('error', (err) => resolve({ ok: false, error: err.message }));
    req.write(payload);
    req.end();
  });
}

async function notify(store, event, data = {}) {
  const cfg = store.settings.notifications || {};
  const results = [];
  const text = formatMessage(event, data);
  if (cfg.webhookUrl) {
    results.push(await post(cfg.webhookUrl, {
      source: 'portal',
      event,
      ts: Math.floor(Date.now() / 1000),
      text,
      data,
    }));
  }
  if (cfg.telegramToken && cfg.telegramChatId) {
    results.push(await post(
      `https://api.telegram.org/bot${cfg.telegramToken}/sendMessage`,
      { chat_id: cfg.telegramChatId, text, parse_mode: 'HTML', disable_web_page_preview: true },
    ));
  }
  if (results.length) {
    store.event({ type: 'notify', event, ok: results.every((r) => r.ok) });
  }
  return results;
}

function formatMessage(event, data) {
  const map = {
    peerCreated: () => `➕ Peer created: <b>${data.name}</b> (${data.ip})`,
    peerDisabled: () => `⛔ Peer disabled: <b>${data.name}</b> — reason: ${data.reason || 'manual'}`,
    quotaExceeded: () => `📊 Quota exceeded: <b>${data.name}</b> used ${data.used} of ${data.quota}`,
    expiringSoon: () => `⏳ Expiring soon: <b>${data.name}</b> in ${data.days} day(s)`,
    expired: () => `🕒 Expired: <b>${data.name}</b> — access suspended`,
    serverDown: () => `🚨 Interface <b>${data.iface}</b> is down`,
    updateAvailable: () => `⬆️ Portal update available: v${data.version}`,
  };
  return (map[event] ? map[event]() : `Portal event: ${event}`);
}

module.exports = { notify, post, formatMessage };
