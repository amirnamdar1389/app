'use strict';
/**
 * Minimal Telegram Bot API client (no dependencies).
 * Every call is a JSON POST to https://api.telegram.org/bot<token>/<method>.
 *
 * The base URL can be overridden with PORTAL_TELEGRAM_API (used by the test
 * suite to point at a local fake Bot API).
 */
const https = require('https');
const http = require('http');

function apiBase(token) {
  const override = String(process.env.PORTAL_TELEGRAM_API || '').trim();
  if (override) return `${override.replace(/\/+$/, '')}/bot${token}`;
  return `https://api.telegram.org/bot${token}`;
}

function call(token, method, payload = {}, opts = {}) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(`${apiBase(token)}/${method}`);
    } catch (err) {
      reject(new Error(`invalid Telegram API base: ${err.message}`));
      return;
    }
    const body = Buffer.from(JSON.stringify(payload));
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request({
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: `${url.pathname}${url.search}`,
      method: 'POST',
      timeout: opts.timeout || 10000,
      headers: {
        'content-type': 'application/json',
        'content-length': body.length,
        'user-agent': 'Portal-Panel',
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { /* non-json */ }
        if (res.statusCode >= 400 || (json && json.ok === false)) {
          reject(Object.assign(new Error((json && json.description) || `telegram ${method} failed (${res.statusCode})`),
            { status: res.statusCode, body: json || text }));
          return;
        }
        resolve(json || { ok: true });
      });
    });
    req.on('timeout', () => { req.destroy(); reject(new Error(`telegram ${method} timed out`)); });
    req.on('error', (err) => reject(new Error(`telegram unreachable: ${err.message}`)));
    req.write(body);
    req.end();
  });
}

/* --------------------------------- helpers ---------------------------------- */
const keyboard = (rows) => ({ inline_keyboard: rows });
const button = (text, data) => ({ text, callback_data: data });
const urlButton = (text, url) => ({ text, url });

function escapeHtml(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sendMessage(token, chatId, text, extra = {}) {
  return call(token, 'sendMessage', {
    chat_id: chatId,
    text: String(text).slice(0, 4000),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...extra,
  });
}

function editMessage(token, chatId, messageId, text, extra = {}) {
  return call(token, 'editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text: String(text).slice(0, 4000),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...extra,
  });
}

function answerCallback(token, id, text = '', alert = false) {
  return call(token, 'answerCallbackQuery', { callback_query_id: id, text: String(text).slice(0, 200), show_alert: Boolean(alert) });
}

function sendDocument(token, chatId, filename, content, caption = '') {
  // Telegram requires multipart upload for documents
  return new Promise((resolve, reject) => {
    const boundary = `----portal${Date.now()}${Math.random().toString(16).slice(2)}`;
    const fileBuffer = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
    const parts = [];
    const field = (name, value) => {
      parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
    };
    field('chat_id', String(chatId));
    if (caption) field('caption', String(caption).slice(0, 1000));
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="document"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`));
    parts.push(fileBuffer);
    parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));
    const body = Buffer.concat(parts);
    let url;
    try {
      url = new URL(`${apiBase(token)}/sendDocument`);
    } catch (err) {
      reject(err);
      return;
    }
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request({
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: `${url.pathname}${url.search}`,
      method: 'POST',
      timeout: 20000,
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
        'content-length': body.length,
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { /* ignore */ }
        if (res.statusCode >= 400 || (json && json.ok === false)) {
          reject(new Error((json && json.description) || `sendDocument failed (${res.statusCode})`));
          return;
        }
        resolve(json || { ok: true });
      });
    });
    req.on('error', (err) => reject(err));
    req.write(body);
    req.end();
  });
}

const getMe = (token) => call(token, 'getMe');
const setWebhook = (token, url, secret) => call(token, 'setWebhook', {
  url,
  secret_token: secret || undefined,
  allowed_updates: ['message', 'callback_query'],
  drop_pending_updates: true,
  max_connections: 40,
});
const deleteWebhook = (token) => call(token, 'deleteWebhook', { drop_pending_updates: true });
const getWebhookInfo = (token) => call(token, 'getWebhookInfo');
const getUpdates = (token, offset = 0) => call(token, 'getUpdates', { offset, timeout: 0, allowed_updates: ['message', 'callback_query'] });
const setMyCommands = (token, commands) => call(token, 'setMyCommands', { commands });
const sendPhoto = (token, chatId, photo, caption = '') => call(token, 'sendPhoto', {
  chat_id: chatId, photo, caption: String(caption).slice(0, 1000), parse_mode: 'HTML',
});

module.exports = {
  call, sendMessage, editMessage, answerCallback, sendDocument, sendPhoto,
  getMe, setWebhook, deleteWebhook, getWebhookInfo, getUpdates, setMyCommands,
  keyboard, button, urlButton, escapeHtml,
};
