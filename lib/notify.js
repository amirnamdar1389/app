'use strict';
/** Outbound notifications: generic webhook + Telegram bot. Fire and forget. */
const http = require('http');
const https = require('https');
const crypto = require('crypto');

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

/* ---------------------------- multi-channel layer --------------------------- */
const CHANNEL_TYPES = ['webhook', 'telegram', 'discord', 'slack'];
const CHANNEL_EVENTS = [
  'peerCreated', 'peerDisabled', 'quotaExceeded', 'expiringSoon', 'expired',
  'serverDown', 'updateAvailable', 'loginFailed', 'backupCreated',
];

function channelTarget(channel) {
  const cfg = (channel && channel.config) || {};
  if (channel.type === 'telegram') return cfg.token ? `https://api.telegram.org/bot${cfg.token}/sendMessage` : '';
  return String(cfg.url || '');
}

function plain(text) {
  return String(text || '').replace(/<\/?b>/g, '*').replace(/<\/?[a-z]+>/g, '').trim();
}

function channelPayload(channel, text) {
  const cfg = channel.config || {};
  if (channel.type === 'telegram') {
    return { chat_id: cfg.chatId, text: plain(text), disable_web_page_preview: true };
  }
  if (channel.type === 'discord') return { content: plain(text) };
  if (channel.type === 'slack') return { text: plain(text) };
  return { source: 'portal', event: 'custom', text };
}

/** Fan a message out to every configured extra channel that subscribes to `event`. */
async function dispatchChannels(store, event, text, data) {
  const channels = (store.doc.notifyChannels || []).filter((c) => c && c.enabled !== false);
  const results = [];
  for (const channel of channels) {
    const wanted = Array.isArray(channel.events) && channel.events.length ? channel.events : CHANNEL_EVENTS;
    if (event !== 'test' && !wanted.includes(event)) continue;
    const target = channelTarget(channel);
    if (!target) continue;
    const payload = channelPayload(channel, text);
    if (channel.type === 'webhook') Object.assign(payload, { event, data: data || {}, ts: Math.floor(Date.now() / 1000) });
    let body = payload;
    const headers = {};
    if (channel.secret) {
      // signed webhooks: receivers verify x-portal-signature against the raw body
      body = JSON.stringify(payload);
      headers['x-portal-signature'] = `sha256=${crypto.createHmac('sha256', channel.secret).update(body).digest('hex')}`;
      headers['x-portal-event'] = event;
    }
    const result = await post(target, body, headers);
    results.push({ id: channel.id, name: channel.name, ok: result.ok, status: result.status || 0, error: result.error || '' });
    channel.lastResult = { at: Math.floor(Date.now() / 1000), ok: result.ok, error: result.error || '' };
  }
  if (results.length) store.save();
  return results;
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
  const channelResults = await dispatchChannels(store, event, text, data);
  results.push(...channelResults.map((r) => ({ ok: r.ok, status: r.status, error: r.error })));
  if (results.length) {
    const ok = results.every((r) => r.ok);
    store.event({ type: 'notify', event, ok });
    if (!ok) enqueue(store, event, data, text);
  }
  return results;
}

/** Failed deliveries wait here and are retried by the scheduler (max 5 tries). */
function enqueue(store, event, data, text) {
  store.doc.notifyQueue = store.doc.notifyQueue || [];
  const duplicate = store.doc.notifyQueue.find((item) => item.event === event && item.text === text);
  if (duplicate) return duplicate;
  const item = {
    id: `nq_${Date.now()}_${store.doc.notifyQueue.length}`,
    event, data, text,
    attempts: 1,
    createdAt: Math.floor(Date.now() / 1000),
    nextAttemptAt: Math.floor(Date.now() / 1000) + 60,
  };
  store.doc.notifyQueue.push(item);
  while (store.doc.notifyQueue.length > 100) store.doc.notifyQueue.shift();
  store.save();
  return item;
}

async function flushQueue(store) {
  const queue = store.doc.notifyQueue || [];
  if (!queue.length) return 0;
  const now = Math.floor(Date.now() / 1000);
  let delivered = 0;
  for (const item of [...queue]) {
    if (item.nextAttemptAt > now) continue;
    const cfg = store.settings.notifications || {};
    const results = [];
    if (cfg.webhookUrl) {
      results.push(await post(cfg.webhookUrl, {
        source: 'portal', event: item.event, ts: now, text: item.text, data: item.data, retry: item.attempts,
      }));
    }
    if (cfg.telegramToken && cfg.telegramChatId) {
      results.push(await post(`https://api.telegram.org/bot${cfg.telegramToken}/sendMessage`,
        { chat_id: cfg.telegramChatId, text: item.text, parse_mode: 'HTML', disable_web_page_preview: true }));
    }
    if (!results.length) { store.doc.notifyQueue = []; store.save(); return 0; }
    if (results.every((r) => r.ok)) {
      delivered += 1;
      store.doc.notifyQueue = store.doc.notifyQueue.filter((entry) => entry.id !== item.id);
    } else {
      item.attempts += 1;
      item.nextAttemptAt = now + Math.min(3600, 60 * 2 ** item.attempts);
      item.lastError = results.map((r) => r.error || r.status).join(',');
      if (item.attempts >= 5) {
        store.doc.notifyQueue = store.doc.notifyQueue.filter((entry) => entry.id !== item.id);
      }
    }
  }
  store.save();
  return delivered;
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

module.exports = { notify, post, formatMessage, enqueue, flushQueue, dispatchChannels, channelTarget, channelPayload, CHANNEL_EVENTS, CHANNEL_TYPES };
