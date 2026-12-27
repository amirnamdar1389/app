'use strict';
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const { openDb, getSetting, setSetting, audit } = require('./db');
const { FEATURES, KEYS } = require('./features');
const { uid, now, sha256, hashPassword, verifyPassword, encryptText, decryptText, signJwt, verifyJwt,
  totpCode, verifyTotp, normalizePhone, isValidPhone, isValidUsername, clientIp, parseJson, safeUser } = require('./util');
const realtime = require('./realtime');
const sms = require('./sms');

const db = openDb();
db.exec(`
CREATE TABLE IF NOT EXISTS message_hides(message_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY(message_id,user_id));
CREATE TABLE IF NOT EXISTS user_presence(user_id TEXT PRIMARY KEY, status TEXT DEFAULT 'online', hide_last_seen INTEGER DEFAULT 0, updated_at TEXT);
`);
const jwtSecret = decryptText(getSetting(db, 'jwt_secret')) || process.env.JWT_SECRET || 'dev-jwt-secret';
const UPLOADS = process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });

const err = (res, status, code, message) => res.status(status).json({ error: { code, message } });
const exception = (res, e) => {
  console.error(e);
  return err(res, e.status || 500, e.code || 'server_error', e.message || 'خطای سرور');
};
function featureEnabled(key) {
  const row = db.prepare('SELECT enabled FROM feature_flags WHERE key=?').get(key);
  return row ? !!row.enabled : true;
}
const feat = (key) => (req, res, next) =>
  featureEnabled(key) ? next() : err(res, 404, 'feature_disabled', `قابلیت «${key}» غیرفعال است`);
function auditLog(req, action, entity, meta) { audit(db, req.user?.id, action, entity, meta, clientIp(req)); }
function notify(userId, type, title, body = '', link = '') {
  const id = uid('ntf_');
  db.prepare('INSERT INTO notifications(id,user_id,type,title,body,link,created_at) VALUES(?,?,?,?,?,?,?)')
    .run(id, userId, type, title, body, link, now());
  realtime.sendToUser(userId, 'notification', { id, type, title, body, link, created_at: now() });
  return id;
}
function publicUser(u) {
  if (!u) return null;
  const pres = db.prepare('SELECT * FROM user_presence WHERE user_id=?').get(u.id);
  const deleted = !!u.deleted_at;
  return {
    ...safeUser(u), bio: deleted ? '' : u.bio, display_name: deleted ? 'کاربر حذف‌شده' : u.display_name,
    avatar_url: deleted ? null : (u.avatar_path ? `/api/files/avatar/${u.id}` : null),
    is_online: realtime.isOnline(u.id), presence_status: pres?.status || 'online',
    last_seen_at: pres?.hide_last_seen ? null : u.last_seen_at,
    phone: undefined, email: undefined,
  };
}
function signToken(payload, ttl) { return signJwt(payload, jwtSecret, ttl); }
function createSession(user, req, deviceName) {
  const sid = uid('ses_');
  const token = signToken({ sub: user.id, sid });
  db.prepare('INSERT INTO sessions(id,user_id,token_hash,device_name,ip,user_agent,created_at,last_used_at) VALUES(?,?,?,?,?,?,?,?)')
    .run(sid, user.id, sha256(token), deviceName || req?.headers?.['user-agent']?.slice(0, 120) || 'وب', clientIp(req || { headers: {}, socket: {} }), req?.headers?.['user-agent'] || '', now(), now());
  db.prepare("UPDATE users SET last_seen_at=? WHERE id=?").run(now(), user.id);
  return { token, sid };
}
function authMiddleware(req, res, next) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return err(res, 401, 'unauthenticated', 'وارد شوید');
  const token = h.slice(7);
  const payload = verifyJwt(token, jwtSecret);
  if (!payload || payload.twofa) return err(res, 401, 'invalid_token', 'نشست نامعتبر است');
  const session = db.prepare('SELECT * FROM sessions WHERE id=? AND revoked=0').get(payload.sid);
  if (!session || session.token_hash !== sha256(token)) return err(res, 401, 'session_revoked', 'نشست لغو شده است');
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(payload.sub);
  if (!user || user.deleted_at) return err(res, 401, 'user_gone', 'کاربر یافت نشد');
  if (user.status === 'banned') return err(res, 403, 'banned', 'حساب مسدود است');
  req.user = user; req.sessionId = payload.sid; req.token = token;
  db.prepare('UPDATE sessions SET last_used_at=? WHERE id=?').run(now(), payload.sid);
  next();
}
function optionalAuth(req, res, next) {
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ')) {
    const payload = verifyJwt(h.slice(7), jwtSecret);
    if (payload && !payload.twofa) {
      const user = db.prepare('SELECT * FROM users WHERE id=?').get(payload.sub);
      if (user && !user.deleted_at) req.user = user;
    }
  }
  next();
}
const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : err(res, 403, 'forbidden', 'دسترسی کافی ندارید');
const registrationOpen = () => getSetting(db, 'registration_open', '1') !== '0';
const isInstalled = () => getSetting(db, 'installed', '') === '1' || !!db.prepare("SELECT id FROM users WHERE role='owner' AND deleted_at IS NULL LIMIT 1").get();

async function requestOtp(target, type, purpose = 'login') {
  const recentMin = db.prepare("SELECT COUNT(*) c FROM otp_codes WHERE target=? AND created_at>?").get(target, new Date(Date.now() - 60000).toISOString());
  if (recentMin.c >= 1) throw Object.assign(new Error('برای درخواست کد جدید حداقل ۶۰ ثانیه صبر کنید'), { status: 429, code: 'otp_too_fast' });
  const recentHour = db.prepare("SELECT COUNT(*) c FROM otp_codes WHERE target=? AND created_at>?").get(target, new Date(Date.now() - 3600e3).toISOString());
  if (recentHour.c >= 5) throw Object.assign(new Error('سقف درخواست OTP در ساعت رسیده است'), { status: 429, code: 'otp_limit' });
  const code = String(crypto.randomInt(100000, 1000000));
  const expires = new Date(Date.now() + 5 * 60e3).toISOString();
  db.prepare('INSERT INTO otp_codes(id,target,type,code_hash,purpose,expires_at,created_at) VALUES(?,?,?,?,?,?,?)')
    .run(uid('otp_'), target, type, sha256(code + ':' + target), purpose, expires, now());
  let provider = 'console';
  if (type === 'phone') { const r = await sms.sendOtp(db, target, code); provider = r.provider; }
  else console.log(`[ZIRA][dev-otp] ${type} ${target}: ${code}`);
  const devAllowed = process.env.ALLOW_DEV_OTP === 'true' || (process.env.NODE_ENV !== 'production' && process.env.ALLOW_DEV_OTP !== 'false');
  return { expires_at: expires, provider, dev_code: devAllowed ? code : undefined };
}
function verifyOtpCode(target, type, code, purpose = 'login') {
  const row = db.prepare('SELECT * FROM otp_codes WHERE target=? AND type=? AND purpose=? AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1')
    .get(target, type, purpose);
  if (!row) throw Object.assign(new Error('کد تأییدی یافت نشد؛ ابتدا درخواست کد دهید'), { status: 400, code: 'otp_not_found' });
  if (new Date(row.expires_at) < new Date()) throw Object.assign(new Error('کد تأیید منقضی شده است'), { status: 400, code: 'otp_expired' });
  if (row.attempts >= 5) throw Object.assign(new Error('تعداد تلاش بیش از حد مجاز'), { status: 429, code: 'otp_attempts' });
  if (row.code_hash !== sha256(String(code) + ':' + target)) {
    db.prepare('UPDATE otp_codes SET attempts=attempts+1 WHERE id=?').run(row.id);
    throw Object.assign(new Error('کد تأیید اشتباه است'), { status: 401, code: 'otp_wrong' });
  }
  db.prepare('UPDATE otp_codes SET consumed_at=? WHERE id=?').run(now(), row.id);
  return true;
}
function issueLogin(user, req, res) {
  if (user.twofa_enabled && !req.body?.totp_code) {
    const challenge = signToken({ sub: user.id, twofa: true }, 300);
    return res.json({ twofa_required: true, challenge_token: challenge });
  }
  if (user.twofa_enabled && req.body?.totp_code && !verifyTotp(req.body.totp_code, decryptText(user.twofa_secret)))
    return err(res, 401, 'totp_wrong', 'کد دومرحله‌ای اشتباه است');
  const { token, sid } = createSession(user, req);
  realtime.sendToUsers([user.id], 'sessions:updated', {});
  res.json({ token, session_id: sid, user: { ...safeUser(user) } });
}
function memberIds(chatId) {
  return db.prepare('SELECT user_id FROM chat_members WHERE chat_id=?').all(chatId).map(r => r.user_id);
}
function membership(chatId, userId) {
  return db.prepare('SELECT * FROM chat_members WHERE chat_id=? AND user_id=?').get(chatId, userId);
}
function requireMember(req, res, chatId) {
  const m = membership(chatId, req.user.id);
  if (!m) { err(res, 403, 'not_member', 'عضو این گفتگو نیستید'); return null; }
  return m;
}
function serializeMessage(m, viewerId) {
  if (!m) return null;
  const sender = m.sender_id ? db.prepare('SELECT * FROM users WHERE id=?').get(m.sender_id) : null;
  const reactions = db.prepare('SELECT emoji, COUNT(*) c, GROUP_CONCAT(user_id) users FROM reactions WHERE message_id=? GROUP BY emoji').all(m.id)
    .map(r => ({ emoji: r.emoji, count: r.c, mine: r.users.split(',').includes(viewerId) }));
  const receipts = db.prepare('SELECT COUNT(*) total, SUM(CASE WHEN read_at IS NOT NULL THEN 1 ELSE 0 END) read FROM message_receipts WHERE message_id=?').get(m.id);
  const payload = parseJson(m.payload_json, {});
  let poll = null;
  if (m.type === 'poll' && payload.options) {
    const votes = db.prepare('SELECT option_index, COUNT(*) c FROM poll_votes WHERE message_id=? GROUP BY option_index').all(m.id);
    const counts = payload.options.map((_, i) => votes.find(v => v.option_index === i)?.c || 0);
    const mine = db.prepare('SELECT option_index FROM poll_votes WHERE message_id=? AND user_id=?').get(m.id, viewerId);
    poll = { question: payload.question || m.body, options: payload.options, counts, total: counts.reduce((a, b) => a + b, 0), my_vote: mine?.option_index ?? null, multiple: !!payload.multiple };
  }
  let replyPreview = null;
  if (m.reply_to_id) {
    const r = db.prepare('SELECT * FROM messages WHERE id=?').get(m.reply_to_id);
    if (r) replyPreview = { id: r.id, type: r.type, body: (r.body || '').slice(0, 120), sender: r.sender_id ? publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(r.sender_id)) : null };
  }
  const file = m.file_id ? db.prepare('SELECT * FROM files WHERE id=?').get(m.file_id) : null;
  const pinned = !!db.prepare('SELECT 1 FROM pins WHERE chat_id=? AND message_id=?').get(m.chat_id, m.id);
  return {
    id: m.id, chat_id: m.chat_id, type: m.type, body: m.body, payload, silent: !!m.silent,
    sender: sender ? publicUser(sender) : null, sender_id: m.sender_id,
    file: file ? { id: file.id, name: file.original_name, mime: file.mime, size: file.size, url: `/api/files/${file.id}` } : null,
    reply_to_id: m.reply_to_id, reply_preview: replyPreview, forwarded_from_id: m.forwarded_from_id,
    reactions, receipts: { delivered: receipts.total || 0, read: receipts.read || 0 }, poll, pinned,
    scheduled_at: m.scheduled_at, edited_at: m.edited_at, created_at: m.created_at, views_count: m.views_count || 0,
  };
}
function visibleMessagesSql(chatId, viewerId) {
  return db.prepare(`SELECT m.* FROM messages m WHERE m.chat_id=? AND m.deleted_for_all_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM message_hides h WHERE h.message_id=m.id AND h.user_id=?)
    AND (m.scheduled_at IS NULL OR m.scheduled_at<=? OR m.sender_id=?) ORDER BY m.created_at ASC`);
}
function createMessage({ chat_id, sender_id, type = 'text', body = '', reply_to_id = null, forwarded_from_id = null, file_id = null, payload = {}, scheduled_at = null, silent = false }) {
  const id = uid('msg_');
  db.prepare(`INSERT INTO messages(id,chat_id,sender_id,type,body,reply_to_id,forwarded_from_id,file_id,payload_json,scheduled_at,silent,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, chat_id, sender_id, type, body, reply_to_id, forwarded_from_id, file_id, JSON.stringify(payload), scheduled_at, silent ? 1 : 0, now(), now());
  db.prepare('UPDATE chats SET updated_at=? WHERE id=?').run(now(), chat_id);
  // receipts for delivery tracking (all members except sender)
  for (const uid2 of memberIds(chat_id)) {
    if (uid2 === sender_id) continue;
    db.prepare('INSERT OR IGNORE INTO message_receipts(message_id,user_id,delivered_at) VALUES(?,?,?)').run(id, uid2, now());
  }
  return db.prepare('SELECT * FROM messages WHERE id=?').get(id);
}
function emitMessage(msg, excludeSender = true) {
  const recipients = memberIds(msg.chat_id).filter(id => !excludeSender || id !== msg.sender_id);
  for (const rid of recipients) realtime.sendToUser(rid, 'message:new', serializeMessage(msg, rid));
  if (msg.sender_id) realtime.sendToUser(msg.sender_id, 'message:sent', serializeMessage(msg, msg.sender_id));
}
function ensureSavedChat(userId) {
  let chat = db.prepare("SELECT c.* FROM chats c WHERE c.type='saved' AND c.owner_id=? LIMIT 1").get(userId);
  if (!chat) {
    const id = uid('chat_');
    db.prepare("INSERT INTO chats(id,type,title,owner_id,created_at,updated_at) VALUES(?,?,?, ?,?,?)").run(id, 'saved', 'پیام‌های ذخیره‌شده', userId, now(), now());
    db.prepare('INSERT INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)').run(id, userId, 'owner', now());
    chat = db.prepare('SELECT * FROM chats WHERE id=?').get(id);
  }
  return chat;
}
function findOrCreateDM(a, b) {
  const row = db.prepare(`SELECT c.* FROM chats c JOIN chat_members m ON m.chat_id=c.id
    WHERE c.type='dm' AND m.user_id IN (?,?) GROUP BY c.id HAVING COUNT(*)=2 LIMIT 1`).get(a, b);
  if (row) return row;
  const id = uid('chat_');
  db.prepare("INSERT INTO chats(id,type,owner_id,created_at,updated_at) VALUES(?,?,?, ?,?)").run(id, 'dm', a, now(), now());
  const t = now();
  db.prepare('INSERT INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)').run(id, a, 'owner', t);
  db.prepare('INSERT INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)').run(id, b, 'member', t);
  return db.prepare('SELECT * FROM chats WHERE id=?').get(id);
}
function serializeChat(chat, userId) {
  const m = membership(chat.id, userId);
  const settings = parseJson(chat.settings_json, {});
  let title = chat.title;
  let other = null;
  if (chat.type === 'dm') {
    const others = memberIds(chat.id).filter(id => id !== userId);
    other = others[0] ? publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(others[0])) : null;
    title = other?.display_name || title || 'گفتگو';
  }
  if (chat.type === 'bot' && settings.bot_id) {
    const bot = db.prepare('SELECT * FROM bots WHERE id=?').get(settings.bot_id);
    title = bot?.name || 'ربات';
    other = bot ? { id: bot.id, display_name: bot.name, username: bot.username, is_bot: true, is_online: bot.is_active === 1 } : null;
  }
  const unread = db.prepare(`SELECT COUNT(*) c FROM messages msg WHERE msg.chat_id=? AND msg.sender_id!=?
    AND msg.deleted_for_all_at IS NULL AND (msg.scheduled_at IS NULL OR msg.scheduled_at<=?)
    AND NOT EXISTS(SELECT 1 FROM message_receipts r WHERE r.message_id=msg.id AND r.user_id=? AND r.read_at IS NOT NULL)
    AND NOT EXISTS(SELECT 1 FROM message_hides h WHERE h.message_id=msg.id AND h.user_id=?)`).get(chat.id, userId, now(), userId, userId).c;
  const last = db.prepare(`SELECT * FROM messages WHERE chat_id=? AND deleted_for_all_at IS NULL ORDER BY created_at DESC LIMIT 1`).get(chat.id);
  return {
    id: chat.id, type: chat.type, title, description: chat.description, username: chat.username,
    avatar_url: chat.avatar_path ? `/api/files/chat/${chat.id}` : null,
    owner_id: chat.owner_id, member_count: memberIds(chat.id).length, other_user: other,
    my_role: m?.role, muted: !!m?.muted, pinned: !!m?.pinned, archived: !!m?.archived,
    locked: !!m?.lock_pin_hash, draft: m?.draft || null, can_send: m ? !!m.can_send : false,
    unread_count: unread, settings, has_invite: !!chat.invite_code,
    last_message: last ? serializeMessage(last, userId) : null,
    created_at: chat.created_at, updated_at: chat.updated_at,
  };
}
function storageUsed(userId) {
  const r = db.prepare('SELECT COALESCE(SUM(size),0) s FROM files WHERE owner_id=? AND deleted_at IS NULL').get(userId);
  return r.s;
}
function userQuotaBytes(user) {
  const sub = db.prepare("SELECT * FROM subscriptions WHERE user_id=? AND status='active' ORDER BY created_at DESC LIMIT 1").get(user.id);
  const plan = sub?.plan || (user.role === 'owner' ? 'pro' : 'free');
  const quotas = { free: 200 * 1024 * 1024, premium: 10 * 1024 ** 3, pro: 100 * 1024 ** 3, org: 1024 ** 4 };
  const custom = Number(getSetting(db, 'default_storage_quota_mb', '0'));
  return (plan === 'free' && custom > 0) ? custom * 1024 * 1024 : (quotas[plan] || quotas.free);
}
module.exports = {
  db, jwtSecret, UPLOADS, err, exception, featureEnabled, feat, auditLog, notify, publicUser,
  signToken, createSession, authMiddleware, optionalAuth, requireRole, registrationOpen, isInstalled,
  requestOtp, verifyOtpCode, issueLogin, memberIds, membership, requireMember, serializeMessage,
  createMessage, emitMessage, ensureSavedChat, findOrCreateDM, serializeChat, storageUsed, userQuotaBytes,
  visibleMessagesSql, getSetting, setSetting, audit, FEATURES, KEYS,
  util: { uid, now, sha256, hashPassword, verifyPassword, encryptText, decryptText, signJwt, verifyJwt, totpCode, verifyTotp, normalizePhone, isValidPhone, isValidUsername, clientIp, parseJson, safeUser },
};
