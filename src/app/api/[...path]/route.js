import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  initDb, q, q1, run, now, getSetting, setSetting, allSettings,
  createUser, getUserById, getUserByPhone, getUserByUsername, ensureSavedChat,
  publish, publishToChat, membersOfChat, sseSubscribe, touchPresence, isOnline,
  setTyping, typingUsers, uploadsDir, dbPath, audit, cleanupExpired,
} from '@/lib/db.js';
import {
  hashPassword, verifyPassword, signToken, verifyToken, sessionCookie, clearCookie,
  parseCookies, getBearer, COOKIE_NAME, newSessionId, randomFilename, clientIp, userAgent,
} from '@/lib/auth.js';
import { normalizePhone, isValidUsername, issueLoginCode, checkLoginCode, smsConfigured, devCodesAllowed } from '@/lib/sms.js';
import { FEATURES, featuresByCategory, FEATURE_COUNT } from '@/lib/features.js';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

try { initDb(); } catch (e) { console.error('[initDb]', e); }
if (!globalThis.__ogCleanup) {
  globalThis.__ogCleanup = true;
  setTimeout(() => { try { cleanupExpired(); } catch {} }, 4000);
  setInterval(() => { try { cleanupExpired(); } catch {} }, 3600_000);
}
let seededOnce = false;
async function ensureSeed() {
  if (seededOnce) return; seededOnce = true;
  if (process.env.SEED_DEMO === '1' && getSetting('seeded') !== '1') {
    try { const m = await import('@/lib/seed.js'); m.seedDemo(); } catch (e) { console.error('[seed]', e); }
  }
}

// ─── helpers ──────────────────────────────────────────────────────────────────
const J = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const E = (error, status = 400, extra = {}) => J({ ok: false, error, ...extra }, status);
const parse = (s, d) => { try { return JSON.parse(s || '') ?? d; } catch { return d; } };
const themeOf = (u) => parse(u?.theme_json, {});
function deletedForList(m) {
  if (!m.deleted_for) return [];
  try { const p = JSON.parse(m.deleted_for); if (Array.isArray(p)) return p; } catch {}
  return String(m.deleted_for).split(',').map(Number).filter(Boolean);
}
function isDeletedForMe(m, meId) { return deletedForList(m).includes(meId); }

// ─── Rate limiting (in-memory, per instance) + brute-force lockout ───────────
const rateBuckets = new Map();
function rateOk(key, limit, windowMs) {
  const nowTs = Date.now();
  const b = rateBuckets.get(key);
  if (!b || nowTs - b.start > windowMs) { rateBuckets.set(key, { count: 1, start: nowTs }); return true; }
  b.count++;
  if (rateBuckets.size > 5000) rateBuckets.clear();
  return b.count <= limit;
}
const passFails = new Map();
const isOwnerUser = (u) => { const op = normalizePhone(process.env.ADMIN_PHONE || ''); return Boolean(op && u && u.phone === op); };
function botToken() { return `${Math.floor(100000 + Math.random() * 900000)}:${newSessionId()}${newSessionId()}`.slice(0, 60); }
async function fireBotEvent(bot, payload) {
  if (!bot?.webhook_url) return;
  try {
    const body = JSON.stringify(payload);
    const headers = { 'Content-Type': 'application/json', 'X-ZiraChat-Bot': bot.username };
    if (bot.webhook_secret) headers['X-ZiraChat-Signature'] = crypto.createHmac('sha256', bot.webhook_secret).update(body).digest('hex');
    await fetch(bot.webhook_url, { method: 'POST', headers, body, signal: AbortSignal.timeout(5000) });
  } catch {}
}
function authUser(req) {
  const token = parseCookies(req)[COOKIE_NAME] || getBearer(req);
  if (!token) return null;
  const payload = verifyToken(token);
  if (!payload?.uid) return null;
  const sess = payload.sid ? q1('SELECT * FROM sessions WHERE id=?', payload.sid) : null;
  if (!sess || sess.revoked) return null;
  const user = getUserById(payload.uid);
  if (!user) return null;
  run('UPDATE sessions SET last_seen_at=? WHERE id=?', now(), sess.id);
  return { user, session: sess, token };
}

function userLite(u, me = null) {
  if (!u) return null;
  const self = me && me.id === u.id;
  const privacy = themeOf(u).privacy || {};
  let phone = null;
  if (self) phone = u.phone;
  else if (privacy.phone === 'everyone') phone = u.phone;
  else if (privacy.phone !== 'nobody') {
    const contact = me && q1('SELECT * FROM contacts WHERE user_id=? AND contact_user_id=?', me.id, u.id);
    if (contact) phone = u.phone;
  }
  let lastSeen = u.last_seen;
  if (!self && privacy.lastSeen === 'nobody') lastSeen = null;
  if (!self && privacy.lastSeen === 'contacts' && me) {
    const c = q1('SELECT * FROM contacts WHERE user_id=? AND contact_user_id=?', u.id, me.id);
    if (!c) lastSeen = null;
  }
  return {
    id: u.id, numericId: u.numeric_id, name: u.display_name, username: u.username || null,
    bio: u.bio || '', avatarUrl: u.avatar_url || null, phone,
    isAdmin: !!u.is_admin, isMe: !!self, online: isOnline(u.id), isBot: !!u.is_bot,
    premium: Boolean(u.premium_until && u.premium_until > Date.now()),
    lastSeen: self || isOnline(u.id) ? u.last_seen : lastSeen,
    createdAt: u.created_at,
  };
}
function fullUser(u) {
  const lite = userLite(u, u);
  return {
    ...lite, email: u.email || '', twofaEnabled: !!u.twofa_enabled, pinEnabled: !!u.pin_hash,
    premiumUntil: u.premium_until || null, lang: u.lang || 'fa',
    theme: themeOf(u), privacy: themeOf(u).privacy || {},
  };
}
function contactIds(userId) {
  return q('SELECT contact_user_id AS id FROM contacts WHERE user_id=?', userId).map((r) => r.id);
}
function isBlockedBetween(a, b) {
  return !!q1('SELECT 1 x FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)', a, b, b, a);
}

function serializeMessage(m, meId, chatType = null) {
  const meta = parse(m.meta_json, {});
  const sender = m.sender_id ? getUserById(m.sender_id) : null;
  let replyTo = null;
  if (m.reply_to) {
    const r = q1('SELECT * FROM messages WHERE id=?', m.reply_to);
    if (r) {
      const rs = r.sender_id ? getUserById(r.sender_id) : null;
      replyTo = {
        id: r.id, type: r.type, senderName: rs ? rs.display_name : '',
        body: r.deleted_for_all ? '' : (r.body || previewOf(r)),
      };
    }
  }
  let reactions = [];
  try {
    reactions = q('SELECT emoji, COUNT(*) c, SUM(user_id=?) mine FROM message_reactions WHERE message_id=? GROUP BY emoji', meId, m.id)
      .map((r) => ({ emoji: r.emoji, count: r.c, mine: !!r.mine }));
  } catch {}
  let poll = null;
  if (m.type === 'poll') {
    const opts = Array.isArray(meta.options) ? meta.options : [];
    const counts = opts.map((_, i) => q1('SELECT COUNT(*) c FROM poll_votes WHERE message_id=? AND option_index=?', m.id, i).c);
    const myVotes = q('SELECT option_index FROM poll_votes WHERE message_id=? AND user_id=?', m.id, meId).map((r) => r.option_index);
    poll = { question: meta.question || m.body || '', options: opts, counts, myVotes, multiple: !!meta.multiple, total: counts.reduce((a, b) => a + b, 0) };
  }
  return {
    id: m.id, chatId: m.chat_id, type: m.type, body: m.deleted_for_all ? '' : (m.body || ''),
    sender: userLite(sender, getUserById(meId)), senderId: m.sender_id,
    fileUrl: m.file_url || null, fileName: m.file_name || null, fileMime: m.file_mime || null,
    fileSize: m.file_size || 0, duration: m.duration_sec || 0,
    replyTo, forwardFromName: m.forward_from_name || null,
    meta, poll, reactions, views: m.views || 0,
    editedAt: m.edited_at || null, deleted: !!m.deleted_for_all,
    createdAt: m.created_at, mine: m.sender_id === meId,
    read: m.sender_id === meId ? undefined : undefined,
  };
}
function previewOf(m) {
  if (m.type === 'photo') return '📷 عکس';
  if (m.type === 'video') return '🎬 ویدیو';
  if (m.type === 'voice') return '🎙 پیام صوتی';
  if (m.type === 'file') return '📎 ' + (m.file_name || 'فایل');
  if (m.type === 'sticker') return m.body || '🌟';
  if (m.type === 'poll') return '📊 نظرسنجی';
  if (m.type === 'location') return '📍 موقعیت مکانی';
  if (m.type === 'contact') return '👤 مخاطب';
  if (m.type === 'call') return '📞 تماس';
  return m.body || '';
}
function memberRow(chatId, userId) { return q1('SELECT * FROM chat_members WHERE chat_id=? AND user_id=?', chatId, userId); }

function serializeChat(chat, me) {
  const meId = me.id;
  const mem = memberRow(chat.id, meId);
  const isSaved = chat.type === 'saved';
  const rows = q('SELECT * FROM messages WHERE chat_id=? ORDER BY id DESC LIMIT 60', chat.id)
    .filter((m) => !isDeletedForMe(m, meId));
  const last = rows[0] || null;
  const myLastRead = mem?.last_read_msg_id || 0;
  const unreadExact = q('SELECT * FROM messages WHERE chat_id=? AND id>? AND sender_id!=? AND deleted_for_all=0 ORDER BY id DESC LIMIT 1000', chat.id, myLastRead, meId)
    .filter((m) => !isDeletedForMe(m, meId)).length;
  let title = chat.title || '';
  let avatarUrl = chat.avatar_url || null;
  let subtitleUser = null;
  if (chat.type === 'dm') {
    const other = q('SELECT u.* FROM chat_members cm JOIN users u ON u.id=cm.user_id WHERE cm.chat_id=? AND u.id!=?', chat.id, meId)[0]
      || (() => { const cm = q('SELECT user_id FROM chat_members WHERE chat_id=? AND user_id!=?', chat.id, meId)[0]; return cm ? getUserById(cm.user_id) : null; })();
    subtitleUser = other;
    title = other ? other.display_name : title;
    avatarUrl = other?.avatar_url || null;
  }
  if (isSaved) title = '__saved__';
  const memberCount = q1('SELECT COUNT(*) c FROM chat_members WHERE chat_id=?', chat.id).c;
  let pinnedMessage = null;
  if (chat.pinned_message_id) {
    const pm = q1('SELECT * FROM messages WHERE id=?', chat.pinned_message_id);
    if (pm && !pm.deleted_for_all && !isDeletedForMe(pm, meId)) pinnedMessage = serializeMessage(pm, meId, chat.type);
  }
  return {
    id: chat.id, type: chat.type, title, username: chat.username || null,
    description: chat.description || '', avatarUrl,
    otherUser: subtitleUser ? userLite(subtitleUser, me) : null,
    ownerId: chat.owner_id, slowModeSec: chat.slow_mode_sec || 0,
    linkedChatId: chat.linked_chat_id || null, isPublic: !!chat.is_public,
    memberCount, createdAt: chat.created_at,
    lastMessage: last ? serializeMessage(last, meId, chat.type) : null,
    lastActivityAt: last ? last.created_at : chat.created_at,
    unread: Math.max(0, unreadExact),
    myRole: mem?.role || null, muted: !!mem?.muted, archived: !!mem?.archived,
    pinnedAt: mem?.pinned_at || 0, folder: mem?.folder || 'all',
    wallpaper: mem?.wallpaper || null, draft: mem?.draft_text || '',
    titleOverride: mem?.title_override || null,
    pinnedMessage, autoDeleteHours: chat.auto_delete_hours || 0,
    typingUserIds: typingUsers(chat.id, meId),
  };
}
function myChats(me) {
  const rows = q(
    `SELECT c.* FROM chats c JOIN chat_members cm ON cm.chat_id=c.id
     WHERE cm.user_id=? AND cm.banned=0 ORDER BY c.created_at DESC`, me.id);
  return rows.map((c) => serializeChat(c, me));
}
function serviceMessage(chatId, kind, userId, extra = {}) {
  const u = userId ? getUserById(userId) : null;
  const info = run(
    `INSERT INTO messages(chat_id,sender_id,type,body,meta_json,created_at) VALUES(?,0,'service','',?,?)`,
    chatId, JSON.stringify({ kind, userId, userName: u?.display_name || '', ...extra }), now());
  const m = q1('SELECT * FROM messages WHERE id=?', Number(info.lastInsertRowid));
  publishToChat(chatId, { type: 'message', chatId, message: serializeMessage(m, 0) });
  return m;
}
function deleteChatCascade(chatId) {
  const ids = q('SELECT id FROM messages WHERE chat_id=?', chatId).map((r) => r.id);
  for (const id of ids) { run('DELETE FROM poll_votes WHERE message_id=?', id); run('DELETE FROM message_reactions WHERE message_id=?', id); }
  run('DELETE FROM messages WHERE chat_id=?', chatId);
  run('DELETE FROM chat_members WHERE chat_id=?', chatId);
  run('DELETE FROM chats WHERE id=?', chatId);
}
function deleteUserCascade(userId) {
  run('DELETE FROM sessions WHERE user_id=?', userId);
  run('DELETE FROM contacts WHERE user_id=? OR contact_user_id=?', userId, userId);
  run('DELETE FROM blocks WHERE blocker_id=? OR blocked_id=?', userId, userId);
  run('DELETE FROM story_views WHERE user_id=?', userId);
  run('DELETE FROM stories WHERE user_id=?', userId);
  run('DELETE FROM chat_members WHERE user_id=?', userId);
  run('DELETE FROM poll_votes WHERE user_id=?', userId);
  run('DELETE FROM message_reactions WHERE user_id=?', userId);
  run('DELETE FROM users WHERE id=?', userId);
}
function loginResponse(req, user) {
  const sid = newSessionId();
  run('INSERT INTO sessions(id,user_id,ua,ip,created_at,last_seen_at) VALUES(?,?,?,?,?,?)',
    sid, user.id, userAgent(req), clientIp(req), now(), now());
  const token = signToken({ uid: user.id, sid });
  touchPresence(user.id, true);
  audit(user.id, 'LOGIN', 'session', '', clientIp(req));
  return J({ ok: true, token, user: fullUser(getUserById(user.id)) }, 200, { 'Set-Cookie': sessionCookie(token) });
}
function resolveUserRef(ref) {
  if (!ref) return null;
  const s = String(ref).trim();
  if (/^\d{8,9}$/.test(s)) { const u = q1('SELECT * FROM users WHERE numeric_id=?', Number(s)); if (u) return u; }
  if (/^\d+$/.test(s)) { const u = getUserById(Number(s)); if (u) return u; }
  const byName = getUserByUsername(s.replace(/^@/, '')); if (byName) return byName;
  const ph = normalizePhone(s); if (ph) return getUserByPhone(ph);
  return null;
}

// ─── upload ───────────────────────────────────────────────────────────────────
const MIME_BY_EXT = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  ogg: 'audio/ogg', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4',
  pdf: 'application/pdf', txt: 'text/plain', zip: 'application/zip', rar: 'application/octet-stream',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  apk: 'application/vnd.android.package-archive', json: 'application/json',
};
const BLOCKED_EXT = new Set(['exe', 'bat', 'cmd', 'sh', 'php', 'js', 'html', 'htm', 'jar', 'com', 'scr', 'ps1', 'vbs']);
async function handleUpload(req, me) {
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!file || typeof file === 'string') return E('no_file');
  const maxMb = Number(getSetting('max_upload_mb', '100')) || 100;
  if (file.size > maxMb * 1024 * 1024) return E('file_too_large', 413, { maxMb });
  const rawExt = (file.name.split('.').pop() || '').toLowerCase();
  if (BLOCKED_EXT.has(rawExt)) return E('file_type_blocked', 415);
  const ext = rawExt.replace(/[^a-z0-9]/g, '').slice(0, 8);
  const name = randomFilename(ext ? '.' + ext : '');
  const dir = uploadsDir();
  const buf = Buffer.from(await file.arrayBuffer());
  fs.writeFileSync(path.join(dir, name), buf);
  const mime = file.type || MIME_BY_EXT[ext] || 'application/octet-stream';
  return J({
    ok: true, url: '/api/files/' + name, name: file.name, size: file.size, mime,
    kind: mime.startsWith('image/') ? 'photo' : mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'voice' : 'file',
  });
}

// ─── main handler ─────────────────────────────────────────────────────────────
async function handle(req, seg) {
  await ensureSeed();
  const method = req.method;
  const ct = req.headers.get('content-type') || '';
  const body = (method === 'GET' || !ct.includes('application/json'))
    ? {} : await req.json().catch(() => ({}));
  const [a, b, c, d] = seg;

  // public endpoints
  if (a === 'health' && method === 'GET') {
    let dbOk = true; try { q1('SELECT 1 x'); } catch { dbOk = false; }
    return J({ ok: dbOk, app: 'zirachats', version: '2.0.0', db: dbOk ? 'ok' : 'error', users: q1('SELECT COUNT(*) c FROM users').c, chats: q1('SELECT COUNT(*) c FROM chats').c, messages: q1('SELECT COUNT(*) c FROM messages').c, uptimeSec: Math.floor(process.uptime()) });
  }
  if (a === 'setup' && method === 'GET') {
    return J({
      ok: true, version: '2.0.0', usersCount: q1('SELECT COUNT(*) c FROM users').c,
      adminConfigured: Boolean(normalizePhone(process.env.ADMIN_PHONE || '')),
      devCodes: devCodesAllowed(), smsConfigured: smsConfigured(), seedDemo: process.env.SEED_DEMO === '1',
      registrationOpen: getSetting('registration_open', '1') === '1',
      maintenance: getSetting('maintenance', '0') === '1',
      features: FEATURE_COUNT, siteUrl: process.env.SITE_URL || '',
    });
  }
  if (a === 'features' && method === 'GET') {
    const au0 = authUser(req);
    if (!au0 || !au0.user.is_admin) return E('forbidden', 403);
    return J({ ok: true, total: FEATURE_COUNT, categories: featuresByCategory() });
  }
  if (a === 'auth' && b === 'request-code' && method === 'POST') {
    if (!rateOk('reqcode:' + clientIp(req), 20, 60_000)) return E('rate_limited', 429);
    const phone = normalizePhone(body.phone);
    if (!phone) return E('invalid_phone', 422);
    const existing = getUserByPhone(phone);
    if (existing?.is_banned) return E('banned', 403);
    if (!existing && getSetting('registration_open', '1') !== '1') return E('registration_closed', 403);
    const r = await issueLoginCode(getDb_safe(), phone);
    if (r.error === 'resend_too_soon') return E('resend_too_soon', 429, { waitSec: r.waitSec });
    if (r.error === 'too_many_today') return E('too_many_codes', 429);
    return J({ ok: true, phone, sentViaSms: r.sentViaSms, devCode: r.devCode || null });
  }
  if (a === 'auth' && b === 'verify-code' && method === 'POST') {
    if (!rateOk('verifycode:' + clientIp(req), 15, 60_000)) return E('rate_limited', 429);
    const phone = normalizePhone(body.phone);
    if (!phone) return E('invalid_phone', 422);
    const preUser = getUserByPhone(phone);
    const chk = checkLoginCode(getDb_safe(), phone, body.code, { consume: Boolean(preUser || body.name) });
    if (chk.error === 'wrong') return E('wrong_code', 401, { left: chk.left });
    if (chk.error === 'expired') return E('code_expired', 401);
    if (chk.error === 'locked') return E('code_locked', 429);
    if (chk.error) return E('no_code', 401);
    let user = getUserByPhone(phone);
    if (!user) {
      if (getSetting('registration_open', '1') !== '1') return E('registration_closed', 403);
      const name = String(body.name || '').trim();
      if (!name) return J({ ok: true, needProfile: true, phone });
      let username = null;
      if (body.username) {
        const un = String(body.username).trim().replace(/^@/, '').toLowerCase();
        if (!isValidUsername(un)) return E('invalid_username', 422);
        if (getUserByUsername(un)) return E('username_taken', 409);
        username = un;
      }
      user = createUser({ phone, displayName: name.slice(0, 60), username });
    }
    if (user.is_banned) return E('banned', 403);
    if (user.twofa_enabled && user.password_hash) {
      const pendingToken = signToken({ phone, step: '2fa' }, 300);
      return J({ ok: true, needPassword: true, pendingToken });
    }
    return loginResponse(req, user);
  }
  if (a === 'auth' && b === 'verify-password' && method === 'POST') {
    if (!rateOk('verifypw:' + clientIp(req), 15, 60_000)) return E('rate_limited', 429);
    const payload = verifyToken(body.pendingToken || '');
    if (!payload || payload.step !== '2fa') return E('session_expired', 401);
    const phone = normalizePhone(payload.phone);
    const user = phone ? getUserByPhone(phone) : null;
    if (!user || user.is_banned) return E('banned', 403);
    const pf = passFails.get(phone) || { count: 0, until: 0 };
    if (pf.until > Date.now()) return E('locked', 429, { retryAfterSec: Math.ceil((pf.until - Date.now()) / 1000) });
    if (!verifyPassword(body.password || '', user.password_hash)) {
      pf.count++; if (pf.count >= 5) { pf.until = Date.now() + 5 * 60_000; pf.count = 0; }
      passFails.set(phone, pf);
      audit(user.id, 'LOGIN_2FA_FAIL', 'password', '', clientIp(req));
      return E('wrong_password', 401);
    }
    passFails.delete(phone);
    return loginResponse(req, user);
  }
  if (a === 'auth' && b === 'quick-demo' && method === 'POST') {
    if (!(process.env.ALLOW_DEV_CODES === '1')) return E('disabled', 403);
    const phone = normalizePhone(body.phone);
    const user = phone ? getUserByPhone(phone) : null;
    if (!user) return E('not_found', 404);
    // only demo-range or admin phone may quick-login
    if (!/^0912000000\d$/.test(phone) && phone !== normalizePhone(process.env.ADMIN_PHONE || '')) return E('forbidden', 403);
    if (user.is_banned) return E('banned', 403);
    return loginResponse(req, user);
  }
  if (a === 'users' && b === 'demo' && method === 'GET') {
    // public (dev-mode only): quick-login sheet on the auth screen
    if (process.env.ALLOW_DEV_CODES !== '1') return E('disabled', 403);
    const rows = q("SELECT * FROM users WHERE phone LIKE '0912000000%' ORDER BY phone");
    return J({ ok: true, users: rows.map((u) => ({ id: u.id, numericId: u.numeric_id, name: u.display_name, username: u.username, phone: u.phone, isAdmin: !!u.is_admin, avatarUrl: u.avatar_url })) });
  }
  if (a === 'auth' && b === 'logout' && method === 'POST') {
    const au = authUser(req);
    if (au) run('UPDATE sessions SET revoked=1 WHERE id=?', au.session.id);
    return J({ ok: true }, 200, { 'Set-Cookie': clearCookie() });
  }


  // QR login public create/status
  if (a === 'qrlogin' && method === 'POST' && !b) {
    if (!rateOk('qr:' + clientIp(req), 10, 60_000)) return E('rate_limited', 429);
    const id = newSessionId() + newSessionId();
    const t = Date.now();
    run('INSERT INTO qr_logins(id,status,token,created_at,expires_at) VALUES(?,?,?,?,?)', id, 'pending', id, t, t + 120_000);
    return J({ ok: true, qrId: id, expiresInSec: 120 });
  }
  if (a === 'qrlogin' && b === 'status' && method === 'POST') {
    const row = q1('SELECT * FROM qr_logins WHERE id=?', String(body.qrId || ''));
    if (!row) return E('not_found', 404);
    if (row.expires_at < Date.now() && row.status === 'pending') {
      run("UPDATE qr_logins SET status='expired' WHERE id=?", row.id);
      return J({ ok: true, status: 'expired' });
    }
    if (row.status === 'confirmed') {
      const u = row.user_id ? q1('SELECT * FROM users WHERE id=?', row.user_id) : null;
      run('DELETE FROM qr_logins WHERE id=?', row.id);
      if (u) return loginResponse(req, u);
      return J({ ok: true, status: 'confirmed' });
    }
    return J({ ok: true, status: row.status });
  }

  // Bot API (token-based)
  if (a === 'botapi' && method === 'POST') {
    const token = String(body.token || '').trim();
    const bot = token ? q1('SELECT * FROM bots WHERE token=?', token) : null;
    if (!bot) return E('unauthorized_bot', 401);
    if (!rateOk('bot:' + bot.id, 30, 1000)) return E('rate_limited', 429);
    const botUser = q1('SELECT * FROM users WHERE id=?', bot.user_id);
    if (!botUser) return E('unauthorized_bot', 401);
    const mth = b;
    if (mth === 'getMe') {
      return J({ ok: true, result: { id: botUser.id, numericId: botUser.numeric_id, is_bot: true, first_name: bot.name, username: bot.username, description: bot.description || '' } });
    }
    if (mth === 'sendMessage' || mth === 'sendPhoto' || mth === 'sendDocument') {
      const chatIdB = Number(body.chat_id || body.chatId || 0);
      const chatB = chatIdB ? q1('SELECT * FROM chats WHERE id=?', chatIdB) : null;
      if (!chatB) return E('chat_not_found', 404);
      if (!q1('SELECT * FROM chat_members WHERE chat_id=? AND user_id=?', chatIdB, botUser.id)) return E('bot_not_member', 403);
      let typeB = 'text', fileNameB = null, captionB = null;
      const textB = String(body.text || '').slice(0, 4000);
      if (mth === 'sendPhoto') { typeB = 'photo'; fileNameB = String(body.photo_file_name || body.file_name || '').slice(0, 200); captionB = body.caption ? String(body.caption).slice(0, 1000) : null; }
      if (mth === 'sendDocument') { typeB = 'file'; fileNameB = String(body.document_file_name || body.file_name || '').slice(0, 200); captionB = body.caption ? String(body.caption).slice(0, 1000) : null; }
      if (mth !== 'sendMessage') {
        if (!fileNameB) return E('file_name_required', 422);
        if (!fs.existsSync(path.join(uploadsDir(), path.basename(fileNameB)))) return E('file_not_found', 404);
      } else if (!textB.trim()) return E('empty_message', 422);
      const infoB = run('INSERT INTO messages(chat_id,sender_id,type,body,file_name,file_url,caption,bot_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
        chatIdB, botUser.id, typeB, textB, (mth === 'sendMessage' ? null : path.basename(fileNameB)),
        (mth === 'sendMessage' ? null : '/api/files/' + path.basename(fileNameB)), captionB, bot.id, Date.now());
      const msgB = serializeMessage(q1('SELECT * FROM messages WHERE id=?', Number(infoB.lastInsertRowid)), botUser.id, chatB.type);
      publishToChat(chatIdB, { type: 'message', chatId: chatIdB, message: msgB });
      return J({ ok: true, result: msgB });
    }
    if (mth === 'getUpdates') {
      const afterB = Number(body.offset || body.after_id || 0);
      const rowsB = q('SELECT m.* FROM messages m JOIN chat_members cm ON cm.chat_id=m.chat_id AND cm.user_id=? WHERE m.id>? AND m.sender_id!=? ORDER BY m.id ASC LIMIT 100', botUser.id, afterB, botUser.id);
      return J({ ok: true, result: rowsB.map((x) => serializeMessage(x, botUser.id)) });
    }
    if (mth === 'setWebhook') {
      const wuB = String(body.url || body.webhookUrl || '').trim().slice(0, 500);
      if (!wuB || !wuB.startsWith('https://')) return E('webhook_must_be_https', 422);
      run('UPDATE bots SET webhook_url=?, webhook_secret=?, updated_at=? WHERE id=?', wuB, String(body.secret || body.webhookSecret || '').slice(0, 120) || null, Date.now(), bot.id);
      return J({ ok: true, result: true });
    }
    if (mth === 'getWebhookInfo') {
      return J({ ok: true, result: { url: bot.webhook_url || '', has_custom_certificate: false, pending_update_count: 0 } });
    }
    return E('method_not_found', 404);
  }

  // files serving (auth required)
  if (a === 'files' && b && method === 'GET') {
    const au = authUser(req);
    if (!au) return E('unauthorized', 401);
    const safe = path.basename(b);
    const fp = path.join(uploadsDir(), safe);
    if (!fs.existsSync(fp)) return E('not_found', 404);
    const ext = safe.split('.').pop().toLowerCase();
    const bytes = fs.readFileSync(fp);
    return new Response(bytes, {
      headers: {
        'Content-Type': MIME_BY_EXT[ext] || 'application/octet-stream',
        'Content-Disposition': ext === 'svg' ? 'attachment' : 'inline',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=86400',
      },
    });
  }

  // everything below needs auth
  const au = authUser(req);
  if (!au) return E('unauthorized', 401);
  const me = au.user;
  touchPresence(me.id);
  const adminOnly = () => (me.is_admin ? null : E('forbidden', 403));
  if (getSetting('maintenance', '0') === '1' && !me.is_admin && method !== 'GET' && a !== 'auth') {
    return E('maintenance', 503);
  }

  // ── SSE events ──
  if (a === 'events' && method === 'GET') {
    let cleanup = () => {};
    const stream = new ReadableStream({
      start(controller) {
        const send = (data) => { try { controller.enqueue(new TextEncoder().encode(data)); return true; } catch { return false; } };
        send(`data: ${JSON.stringify({ type: 'hello', userId: me.id })}\n\n`);
        cleanup = sseSubscribe(me.id, send);
        const hb = setInterval(() => { if (!send(': ping\n\n')) clearInterval(hb); }, 25000);
        if (req.signal) req.signal.addEventListener('abort', () => { clearInterval(hb); cleanup(); try { controller.close(); } catch {} });
      },
      cancel() { cleanup(); },
    });
    return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' } });
  }

  if (a === 'presence' && method === 'POST') { touchPresence(me.id, true); return J({ ok: true }); }

  // ── me ──
  if (a === 'me' && !b && method === 'GET') return J({ ok: true, user: fullUser(getUserById(me.id)) });
  if (a === 'me' && !b && method === 'PATCH') {
    const theme = themeOf(me);
    if (body.name !== undefined) run('UPDATE users SET display_name=? WHERE id=?', String(body.name).slice(0, 60), me.id);
    if (body.bio !== undefined) run('UPDATE users SET bio=? WHERE id=?', String(body.bio).slice(0, 160), me.id);
    if (body.avatarUrl !== undefined) run('UPDATE users SET avatar_url=? WHERE id=?', body.avatarUrl || null, me.id);
    if (body.email !== undefined) run('UPDATE users SET email=? WHERE id=?', String(body.email).slice(0, 120) || null, me.id);
    if (body.lang !== undefined) run('UPDATE users SET lang=? WHERE id=?', body.lang === 'en' ? 'en' : 'fa', me.id);
    if (body.username !== undefined) {
      const un = String(body.username || '').trim().replace(/^@/, '').toLowerCase();
      if (un === '') run('UPDATE users SET username=NULL WHERE id=?', me.id);
      else {
        if (!isValidUsername(un)) return E('invalid_username', 422);
        const taken = getUserByUsername(un);
        if (taken && taken.id !== me.id) return E('username_taken', 409);
        run('UPDATE users SET username=? WHERE id=?', un, me.id);
      }
    }
    if (body.theme && typeof body.theme === 'object') {
      const merged = { ...theme, ...body.theme };
      run('UPDATE users SET theme_json=? WHERE id=?', JSON.stringify(merged), me.id);
    }
    return J({ ok: true, user: fullUser(getUserById(me.id)) });
  }
  if (a === 'me' && b === 'avatar' && method === 'POST') {
    const r = await handleUpload(req, me);
    if (!r.ok) return r;
    const data = await r.clone().json();
    run('UPDATE users SET avatar_url=? WHERE id=?', data.url, me.id);
    return J({ ok: true, url: data.url, user: fullUser(getUserById(me.id)) });
  }
  if (a === 'me' && b === 'password' && method === 'POST') {
    const cur = getUserById(me.id);
    if (cur.twofa_enabled && cur.password_hash && !verifyPassword(body.currentPassword || '', cur.password_hash)) return E('wrong_current_password', 401);
    if (!body.newPassword || String(body.newPassword).length < 6) return E('password_too_short', 422);
    run('UPDATE users SET password_hash=?, twofa_enabled=1 WHERE id=?', hashPassword(body.newPassword), me.id);
    audit(me.id, '2FA_SET', 'user', '', clientIp(req));
    return J({ ok: true, twofaEnabled: true });
  }
  if (a === 'me' && b === 'password' && method === 'DELETE') {
    const cur = getUserById(me.id);
    if (!verifyPassword(body.currentPassword || '', cur.password_hash)) return E('wrong_current_password', 401);
    run('UPDATE users SET password_hash=NULL, twofa_enabled=0 WHERE id=?', me.id);
    audit(me.id, '2FA_DISABLED', 'user', '', clientIp(req));
    return J({ ok: true, twofaEnabled: false });
  }
  if (a === 'me' && b === 'sessions' && method === 'GET') {
    const rows = q('SELECT * FROM sessions WHERE user_id=? AND revoked=0 ORDER BY last_seen_at DESC', me.id);
    return J({ ok: true, sessions: rows.map((s) => ({ id: s.id, current: s.id === au.session.id, ua: s.ua, ip: s.ip, createdAt: s.created_at, lastSeenAt: s.last_seen_at })) });
  }
  if (a === 'me' && b === 'sessions' && c && method === 'DELETE') {
    run('UPDATE sessions SET revoked=1 WHERE id=? AND user_id=?', c, me.id);
    return J({ ok: true });
  }
  if (a === 'me' && b === 'logout-others' && method === 'POST') {
    run('UPDATE sessions SET revoked=1 WHERE user_id=? AND id!=?', me.id, au.session.id);
    return J({ ok: true });
  }
  if (a === 'me' && b === 'blocked' && method === 'GET') {
    const rows = q('SELECT u.* FROM blocks bl JOIN users u ON u.id=bl.blocked_id WHERE bl.blocker_id=?', me.id);
    return J({ ok: true, users: rows.map((u) => userLite(u, me)) });
  }
  if (a === 'me' && b === 'export' && method === 'GET') {
    const data = {
      exportedAt: new Date().toISOString(),
      user: fullUser(me),
      contacts: q('SELECT * FROM contacts WHERE user_id=?', me.id),
      stories: q('SELECT * FROM stories WHERE user_id=?', me.id),
      messages: q('SELECT * FROM messages WHERE sender_id=? ORDER BY id', me.id),
      chatMemberships: q('SELECT * FROM chat_members WHERE user_id=?', me.id),
      reports: q('SELECT * FROM reports WHERE reporter_id=?', me.id),
    };
    return new Response(JSON.stringify(data, null, 2), {
      headers: { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="onegram-export.json"' },
    });
  }
  if (a === 'me' && !b && method === 'DELETE') {
    run('UPDATE sessions SET revoked=1 WHERE user_id=?', me.id);
    deleteUserCascade(me.id);
    return J({ ok: true }, 200, { 'Set-Cookie': clearCookie() });
  }

  // ── users ──
  if (a === 'users' && b === 'search' && method === 'GET') {
    const term = String(req.nextUrl?.searchParams?.get('q') || new URL(req.url).searchParams.get('q') || '').trim();
    const inside = term.replace(/^@/, '');
    let rows = [];
    if (inside) {
      rows = q(`SELECT * FROM users WHERE is_banned=0 AND (display_name LIKE ? OR username LIKE ? OR phone LIKE ? OR CAST(numeric_id AS TEXT) LIKE ?) LIMIT 30`,
        `%${inside}%`, `%${inside}%`, `%${inside}%`, `%${inside}%`);
    }
    const cids = new Set(contactIds(me.id));
    rows.sort((x, y) => (cids.has(y.id) ? 1 : 0) - (cids.has(x.id) ? 1 : 0));
    return J({ ok: true, users: rows.map((u) => userLite(u, me)) });
  }
  if (a === 'users' && b === 'find' && method === 'POST') {
    const u = resolveUserRef(body.query ?? body.phone ?? body.username);
    if (!u) return E('not_found', 404);
    return J({ ok: true, user: userLite(u, me) });
  }
  if (a === 'users' && b === 'demo' && method === 'GET') {
    // demo accounts for the quick-login sheet (dev only)
    if (process.env.ALLOW_DEV_CODES !== '1') return E('disabled', 403);
    const rows = q("SELECT * FROM users WHERE phone LIKE '0912000000%' ORDER BY phone");
    return J({ ok: true, users: rows.map((u) => ({ ...userLite(u, me), phone: u.phone })) });
  }
  if (a === 'users' && /^\d+$/.test(b || '') ) {
    const target = getUserById(Number(b));
    if (!target) return E('not_found', 404);
    if (method === 'GET') {
      const isContact = !!q1('SELECT 1 x FROM contacts WHERE user_id=? AND contact_user_id=?', me.id, target.id);
      const blockedByMe = !!q1('SELECT 1 x FROM blocks WHERE blocker_id=? AND blocked_id=?', me.id, target.id);
      const blocksMe = !!q1('SELECT 1 x FROM blocks WHERE blocker_id=? AND blocked_id=?', target.id, me.id);
      return J({ ok: true, user: userLite(target, me), isContact, blockedByMe, blocksMe });
    }
    if (c === 'block' && method === 'POST') {
      run('INSERT OR IGNORE INTO blocks(blocker_id,blocked_id,created_at) VALUES(?,?,?)', me.id, target.id, now());
      return J({ ok: true });
    }
    if (c === 'unblock' && method === 'POST') {
      run('DELETE FROM blocks WHERE blocker_id=? AND blocked_id=?', me.id, target.id);
      return J({ ok: true });
    }
    if (c === 'report' && method === 'POST') {
      run('INSERT INTO reports(reporter_id,target_type,target_id,reason,details,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',
        me.id, body.targetType || 'user', body.targetId || target.id, String(body.reason || '').slice(0, 200), String(body.details || '').slice(0, 1000), now(), now());
      publish(q('SELECT id FROM users WHERE is_admin=1').map((r) => r.id), { type: 'report.new' });
      return J({ ok: true });
    }
    if (c === 'contact' && method === 'POST') {
      run('INSERT OR IGNORE INTO contacts(user_id,contact_user_id,created_at) VALUES(?,?,?)', me.id, target.id, now());
      if (body.alias !== undefined) run('UPDATE contacts SET alias=? WHERE user_id=? AND contact_user_id=?', String(body.alias).slice(0, 60), me.id, target.id);
      return J({ ok: true });
    }
  }

  // ── contacts ──
  if (a === 'contacts' && method === 'GET') {
    const rows = q('SELECT c.contact_user_id uid, c.alias FROM contacts c JOIN users u ON u.id=c.contact_user_id WHERE c.user_id=? ORDER BY u.display_name', me.id);
    return J({ ok: true, contacts: rows.map((r) => ({ user: userLite(getUserById(r.uid), me), alias: r.alias || '' })) });
  }
  if (a === 'contacts' && method === 'POST') {
    const u = resolveUserRef(body.userId ?? body.query ?? body.phone ?? body.username);
    if (!u) return E('not_found', 404);
    run('INSERT OR IGNORE INTO contacts(user_id,contact_user_id,alias,created_at) VALUES(?,?,?,?)', me.id, u.id, String(body.alias || '').slice(0, 60), now());
    return J({ ok: true, user: userLite(u, me) });
  }
  if (a === 'contacts' && b && method === 'DELETE') {
    run('DELETE FROM contacts WHERE user_id=? AND contact_user_id=?', me.id, Number(b));
    return J({ ok: true });
  }
  if (a === 'contacts' && b && method === 'PATCH') {
    run('UPDATE contacts SET alias=? WHERE user_id=? AND contact_user_id=?', String(body.alias || '').slice(0, 60), me.id, Number(b));
    return J({ ok: true });
  }

  // ── chats ──
  if (a === 'chats' && !b && method === 'GET') {
    const ads = q('SELECT * FROM ads WHERE active=1 AND (expires_at IS NULL OR expires_at>?) ORDER BY id DESC LIMIT 3', now());
    return J({ ok: true, chats: myChats(me), ads: ads.map(serializeAd) });
  }
  if (a === 'chats' && b === 'dm' && method === 'POST') {
    const other = resolveUserRef(body.userId ?? body.query);
    if (!other) return E('not_found', 404);
    if (other.id === me.id) {
      const saved = ensureSavedChat(me.id);
      return J({ ok: true, chat: serializeChat(saved, me) });
    }
    if (isBlockedBetween(me.id, other.id)) return E('blocked', 403);
    const existing = q1(
      `SELECT c.* FROM chats c WHERE c.type='dm' AND EXISTS(SELECT 1 FROM chat_members m1 WHERE m1.chat_id=c.id AND m1.user_id=?)
       AND EXISTS(SELECT 1 FROM chat_members m2 WHERE m2.chat_id=c.id AND m2.user_id=?) LIMIT 1`, me.id, other.id);
    if (existing) return J({ ok: true, chat: serializeChat(existing, me) });
    const info = run("INSERT INTO chats(type,created_by,created_at) VALUES('dm',?,?)", me.id, now());
    const cid = Number(info.lastInsertRowid);
    run('INSERT INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)', cid, me.id, 'owner', now());
    run('INSERT INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)', cid, other.id, 'member', now());
    const chat = q1('SELECT * FROM chats WHERE id=?', cid);
    publish([other.id], { type: 'chat.created', chatId: cid });
    return J({ ok: true, chat: serializeChat(chat, me) });
  }
  if (a === 'chats' && b === 'group' && method === 'POST') {
    const type = body.type === 'channel' ? 'channel' : 'group';
    const title = String(body.title || '').trim();
    if (!title) return E('title_required', 422);
    let username = null;
    if (body.username) {
      username = String(body.username).trim().replace(/^@/, '').toLowerCase();
      if (!isValidUsername(username)) return E('invalid_username', 422);
      if (q1('SELECT id FROM chats WHERE username=?', username) || getUserByUsername(username)) return E('username_taken', 409);
    }
    const info = run('INSERT INTO chats(type,title,username,description,avatar_url,owner_id,created_by,linked_chat_id,is_public,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
      type, title.slice(0, 120), username, String(body.description || '').slice(0, 500), body.avatarUrl || null,
      me.id, me.id, body.linkedChatId || null, username ? 1 : 0, now());
    const cid = Number(info.lastInsertRowid);
    run('INSERT INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)', cid, me.id, 'owner', now());
    const memberIds = [...new Set((body.memberIds || []).map(Number).filter((n) => n && n !== me.id))];
    for (const uid of memberIds) {
      if (getUserById(uid)) run('INSERT OR IGNORE INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)', cid, uid, type === 'channel' ? 'subscriber' : 'member', now());
    }
    serviceMessage(cid, 'created', me.id);
    publish(membersOfChat(cid), { type: 'chat.created', chatId: cid });
    return J({ ok: true, chat: serializeChat(q1('SELECT * FROM chats WHERE id=?', cid), me) });
  }
  if (a === 'chats' && b === 'join' && method === 'POST') {
    const uname = String(body.username || body.invite || '').trim().replace(/^@/, '').replace(/.*\//, '');
    const chat = q1('SELECT * FROM chats WHERE username=?', uname.toLowerCase());
    if (!chat) return E('not_found', 404);
    if (!memberRow(chat.id, me.id)) {
      run('INSERT INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)', chat.id, me.id, chat.type === 'channel' ? 'subscriber' : 'member', now());
      serviceMessage(chat.id, 'joined', me.id);
      publishToChat(chat.id, { type: 'chat.updated', chatId: chat.id }, me.id);
    }
    return J({ ok: true, chat: serializeChat(chat, me) });
  }

  if (a === 'chats' && /^\d+$/.test(b || '')) {
    const chatId = Number(b);
    const chat = q1('SELECT * FROM chats WHERE id=?', chatId);
    if (!chat) return E('not_found', 404);
    const mem = memberRow(chatId, me.id);

    if (!c && method === 'GET') {
      if (!mem && !(me.is_admin)) return E('forbidden', 403);
      const view = serializeChat(chat, me);
      const members = q('SELECT cm.user_id, cm.role, cm.banned, cm.joined_at, cm.last_read_msg_id, u.* FROM chat_members cm JOIN users u ON u.id=cm.user_id WHERE cm.chat_id=? ORDER BY cm.joined_at', chatId)
        .map((r) => ({ user: userLite(r, me), role: r.role, banned: !!r.banned, joinedAt: r.joined_at, lastReadMsgId: r.last_read_msg_id || 0 }));
      return J({ ok: true, chat: view, members });
    }
    if (!c && method === 'PATCH') {
      if (!mem || mem.banned) return E('forbidden', 403);
      const canEdit = mem.role === 'owner' || mem.role === 'admin' || me.is_admin;
      if (body.title !== undefined || body.description !== undefined || body.username !== undefined || body.avatarUrl !== undefined || body.slowModeSec !== undefined || body.linkedChatId !== undefined) {
        if (!canEdit) return E('forbidden', 403);
        if (body.title !== undefined) run('UPDATE chats SET title=? WHERE id=?', String(body.title).slice(0, 120), chatId);
        if (body.description !== undefined) run('UPDATE chats SET description=? WHERE id=?', String(body.description).slice(0, 500), chatId);
        if (body.avatarUrl !== undefined) run('UPDATE chats SET avatar_url=? WHERE id=?', body.avatarUrl || null, chatId);
        if (body.slowModeSec !== undefined) run('UPDATE chats SET slow_mode_sec=? WHERE id=?', Math.max(0, Math.min(3600, Number(body.slowModeSec) || 0)), chatId);
        if (body.linkedChatId !== undefined) run('UPDATE chats SET linked_chat_id=? WHERE id=?', body.linkedChatId || null, chatId);
        if (body.username !== undefined) {
          const un = String(body.username || '').trim().replace(/^@/, '').toLowerCase();
          if (un && getUserByUsername(un)) return E('username_taken', 409);
          if (un && q1('SELECT id FROM chats WHERE username=? AND id!=?', un, chatId)) return E('username_taken', 409);
          run('UPDATE chats SET username=?, is_public=? WHERE id=?', un || null, un ? 1 : 0, chatId);
        }
        publishToChat(chatId, { type: 'chat.updated', chatId });
      }
      if (body.autoDeleteHours !== undefined) {
        if (!canEdit) return E('forbidden', 403);
        run('UPDATE chats SET auto_delete_hours=? WHERE id=?', Math.max(0, Math.min(8760, Number(body.autoDeleteHours) || 0)), chatId);
        publishToChat(chatId, { type: 'chat.updated', chatId });
      }
      // my-settings fields
      const sets = [];
      const vals = [];
      if (body.muted !== undefined) { sets.push('muted=?'); vals.push(body.muted ? 1 : 0); }
      if (body.archived !== undefined) { sets.push('archived=?'); vals.push(body.archived ? 1 : 0); }
      if (body.pinned !== undefined) { sets.push('pinned_at=?'); vals.push(body.pinned ? now() : 0); }
      if (body.folder !== undefined) { sets.push('folder=?'); vals.push(String(body.folder).slice(0, 30)); }
      if (body.wallpaper !== undefined) { sets.push('wallpaper=?'); vals.push(body.wallpaper || null); }
      if (body.titleOverride !== undefined) { sets.push('title_override=?'); vals.push(String(body.titleOverride).slice(0, 60) || null); }
      if (sets.length) { vals.push(chatId, me.id); run(`UPDATE chat_members SET ${sets.join(',')} WHERE chat_id=? AND user_id=?`, ...vals); }
      return J({ ok: true, chat: serializeChat(q1('SELECT * FROM chats WHERE id=?', chatId), me) });
    }
    if (!c && method === 'DELETE') {
      if (!(me.is_admin || mem?.role === 'owner')) return E('forbidden', 403);
      const targets = membersOfChat(chatId);
      deleteChatCascade(chatId);
      publish(targets, { type: 'chat.deleted', chatId });
      return J({ ok: true });
    }
    if (c === 'read' && method === 'POST') {
      const lastId = Number(body.messageId) || q1('SELECT COALESCE(MAX(id),0) mx FROM messages WHERE chat_id=?', chatId).mx;
      run('UPDATE chat_members SET last_read_msg_id=MAX(last_read_msg_id,?) WHERE chat_id=? AND user_id=?', lastId, chatId, me.id);
      publishToChat(chatId, { type: 'read', chatId, userId: me.id, lastReadId: lastId }, me.id);
      return J({ ok: true });
    }
    if (c === 'clear' && method === 'POST') {
      if (!mem) return E('forbidden', 403);
      const ids = q('SELECT id FROM messages WHERE chat_id=?', chatId).map((r) => r.id);
      for (const id of ids) { run('DELETE FROM poll_votes WHERE message_id=?', id); run('DELETE FROM message_reactions WHERE message_id=?', id); }
      run('DELETE FROM messages WHERE chat_id=?', chatId);
      run('UPDATE chats SET pinned_message_id=NULL WHERE id=?', chatId);
      publishToChat(chatId, { type: 'chat.cleared', chatId });
      return J({ ok: true });
    }
    if (c === 'typing' && method === 'POST') {
      setTyping(chatId, me.id);
      publishToChat(chatId, { type: 'typing', chatId, userId: me.id }, me.id);
      return J({ ok: true });
    }
    if (c === 'draft' && method === 'PUT') {
      run('UPDATE chat_members SET draft_text=?, draft_reply=? WHERE chat_id=? AND user_id=?', String(body.text || '').slice(0, 4096), body.replyTo || 0, chatId, me.id);
      return J({ ok: true });
    }
    if (c === 'pin' && method === 'POST') {
      if (!mem || !(mem.role === 'owner' || mem.role === 'admin' || me.is_admin)) return E('forbidden', 403);
      run('UPDATE chats SET pinned_message_id=? WHERE id=?', body.messageId || null, chatId);
      publishToChat(chatId, { type: 'chat.updated', chatId });
      return J({ ok: true, chat: serializeChat(chat, me) });
    }
    if (c === 'members' && !d && method === 'POST') {
      if (!mem || mem.banned || !(mem.role === 'owner' || mem.role === 'admin' || me.is_admin)) return E('forbidden', 403);
      const ids = [...new Set([...(body.userIds || []), body.userId].filter(Boolean).map(Number))];
      for (const uid of ids) {
        if (!getUserById(uid) || memberRow(chatId, uid)) continue;
        run('INSERT INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)', chatId, uid, chat.type === 'channel' ? 'subscriber' : 'member', now());
        serviceMessage(chatId, 'joined', uid);
      }
      publishToChat(chatId, { type: 'chat.updated', chatId });
      return J({ ok: true });
    }
    if (c === 'members' && d && /^\d+$/.test(d)) {
      const targetId = Number(d);
      const targetMem = memberRow(chatId, targetId);
      const isSelf = targetId === me.id;
      if (method === 'PATCH') {
        if (body.role !== undefined) {
          if (!(mem?.role === 'owner' || me.is_admin) || isSelf) return E('forbidden', 403);
          if (targetMem?.role === 'owner' && !me.is_admin) return E('forbidden', 403);
          run('UPDATE chat_members SET role=? WHERE chat_id=? AND user_id=?', ['admin', 'member', 'subscriber'].includes(body.role) ? body.role : 'member', chatId, targetId);
        }
        if (body.banned !== undefined) {
          if (!(mem?.role === 'owner' || mem?.role === 'admin' || me.is_admin)) return E('forbidden', 403);
          run('UPDATE chat_members SET banned=? WHERE chat_id=? AND user_id=?', body.banned ? 1 : 0, chatId, targetId);
        }
        publishToChat(chatId, { type: 'chat.updated', chatId });
        publish([targetId], { type: 'chat.updated', chatId });
        return J({ ok: true });
      }
      if (method === 'DELETE') {
        if (isSelf) {
          if (mem?.role === 'owner' && chat.type !== 'dm') {
            // transfer ownership to earliest admin/member if possible
            const nxt = q('SELECT user_id FROM chat_members WHERE chat_id=? AND user_id!=? ORDER BY joined_at LIMIT 1', chatId, me.id)[0];
            if (nxt) { run("UPDATE chat_members SET role='owner' WHERE chat_id=? AND user_id=?", chatId, nxt.user_id); run('UPDATE chats SET owner_id=? WHERE id=?', nxt.user_id, chatId); }
          }
          serviceMessage(chatId, 'left', me.id);
          run('DELETE FROM chat_members WHERE chat_id=? AND user_id=?', chatId, me.id);
          publishToChat(chatId, { type: 'chat.updated', chatId });
          publish([me.id], { type: 'chat.left', chatId });
          return J({ ok: true });
        }
        if (!(mem?.role === 'owner' || mem?.role === 'admin' || me.is_admin)) return E('forbidden', 403);
        if (targetMem?.role === 'owner') return E('forbidden', 403);
        serviceMessage(chatId, 'kicked', targetId);
        run('DELETE FROM chat_members WHERE chat_id=? AND user_id=?', chatId, targetId);
        publish([targetId], { type: 'chat.left', chatId });
        publishToChat(chatId, { type: 'chat.updated', chatId });
        return J({ ok: true });
      }
    }
    if (c === 'messages' && method === 'GET') {
      if (!mem) return E('forbidden', 403);
      const sp = new URL(req.url).searchParams;
      const before = Number(sp.get('before') || 0);
      const limit = Math.min(80, Number(sp.get('limit') || 50));
      let rows = before
        ? q('SELECT * FROM messages WHERE chat_id=? AND id<? ORDER BY id DESC LIMIT ?', chatId, before, limit)
        : q('SELECT * FROM messages WHERE chat_id=? ORDER BY id DESC LIMIT ?', chatId, limit);
      rows = rows.filter((m) => !isDeletedForMe(m, me.id)).reverse();
      return J({ ok: true, messages: rows.map((m) => serializeMessage(m, me.id, chat.type)) });
    }
    if (c === 'messages' && method === 'POST') {
      if (!mem || mem.banned) return E('forbidden', 403);
      if (chat.type === 'channel' && !(mem.role === 'owner' || mem.role === 'admin' || me.is_admin)) return E('channel_readonly', 403);
      if (chat.type === 'dm') {
        const other = q('SELECT user_id FROM chat_members WHERE chat_id=? AND user_id!=?', chatId, me.id)[0];
        if (other && isBlockedBetween(me.id, other.user_id)) return E('blocked', 403);
      }
      if (chat.slow_mode_sec > 0 && (chat.type === 'group')) {
        const lastMine = q1('SELECT created_at FROM messages WHERE chat_id=? AND sender_id=? ORDER BY id DESC LIMIT 1', chatId, me.id);
        const wait = chat.slow_mode_sec * 1000 - (now() - (lastMine?.created_at || 0));
        if (lastMine && wait > 0 && mem.role !== 'owner' && mem.role !== 'admin') return E('slowmode', 429, { waitSec: Math.ceil(wait / 1000) });
      }
      const type = ['text', 'photo', 'video', 'file', 'voice', 'sticker', 'poll', 'location', 'contact'].includes(body.type) ? body.type : 'text';
      let text = String(body.body || '').slice(0, 4096);
      let meta = body.meta && typeof body.meta === 'object' ? body.meta : {};
      let fileUrl = body.fileUrl || null, fileName = body.fileName || null, mime = body.fileMime || null;
      let size = Number(body.fileSize) || 0, dur = Number(body.duration) || 0;
      let fwdFrom = null, fwdName = null;
      let fwdType = null;
      if (body.forwardFromMessageId) {
        const src = q1('SELECT * FROM messages WHERE id=?', Number(body.forwardFromMessageId));
        if (src) {
          text = src.body || ''; meta = parse(src.meta_json, {});
          fileUrl = src.file_url; fileName = src.file_name; mime = src.file_mime; size = src.file_size; dur = src.duration_sec;
          fwdFrom = src.id; fwdType = src.type; const su = src.sender_id ? getUserById(src.sender_id) : null; fwdName = su?.display_name || null;
        }
      } else if (type === 'poll') {
        const opts = (meta.options || []).map((o) => String(o).trim()).filter(Boolean).slice(0, 10);
        if (!meta.question || opts.length < 2) return E('invalid_poll', 422);
        meta = { question: String(meta.question).slice(0, 200), options: opts, multiple: !!meta.multiple };
        text = '';
      } else if (type === 'location') {
        if (typeof meta.lat !== 'number' || typeof meta.lng !== 'number') return E('invalid_location', 422);
      } else if (!['sticker', 'contact'].includes(type) && !fileUrl && !text.trim()) {
        return E('empty_message', 422);
      }
      if (body.replyTo) {
        const r = q1('SELECT id FROM messages WHERE chat_id=? AND id=?', chatId, Number(body.replyTo));
        if (!r) return E('reply_not_found', 404);
      }
      const info = run(
        `INSERT INTO messages(chat_id,sender_id,type,body,file_url,file_name,file_mime,file_size,duration_sec,reply_to,forward_from_msg,forward_from_name,meta_json,created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        chatId, me.id, fwdType || type,
        text, fileUrl, fileName, mime, size, dur, body.replyTo ? Number(body.replyTo) : null, fwdFrom, fwdName, JSON.stringify(meta), now());
      const mrow = q1('SELECT * FROM messages WHERE id=?', Number(info.lastInsertRowid));
      const view = serializeMessage(mrow, me.id, chat.type);
      publishToChat(chatId, { type: 'message', chatId, message: view }, null);
      try {
        const chatRowW = q1('SELECT * FROM chats WHERE id=?', chatId);
        const botsW = q('SELECT b.* FROM bots b JOIN chat_members cm ON cm.user_id=b.user_id WHERE cm.chat_id=? AND b.webhook_url IS NOT NULL', chatId);
        for (const bbW of botsW) {
          if (bbW.user_id === me.id) continue;
          fireBotEvent(bbW, { update_id: mrow.id, type: 'message', bot: { id: bbW.id, username: bbW.username, name: bbW.name }, message: view, chat: { id: chatId, type: chatRowW ? chatRowW.type : '', title: chatRowW ? chatRowW.title : '' } });
        }
      } catch {}
      // dm partner gets explicit push too (already in members, publishToChat covers)
      return J({ ok: true, message: view });
    }
    if (c === 'media' && method === 'GET') {
      const sp = new URL(req.url).searchParams;
      const t = sp.get('type') || 'all';
      const types = t === 'image' ? ['photo'] : t === 'video' ? ['video'] : t === 'file' ? ['file', 'voice'] : ['photo', 'video', 'file', 'voice'];
      const rows = q(`SELECT * FROM messages WHERE chat_id=? AND type IN (${types.map(() => '?').join(',')}) AND deleted_for_all=0 ORDER BY id DESC LIMIT 120`, chatId, ...types)
        .filter((m) => !isDeletedForMe(m, me.id));
      return J({ ok: true, messages: rows.map((m) => serializeMessage(m, me.id, chat.type)) });
    }
    if (c === 'search' && method === 'GET') {
      const term = String(new URL(req.url).searchParams.get('q') || '').trim();
      if (!mem || !term) return J({ ok: true, messages: [] });
      const rows = q('SELECT * FROM messages WHERE chat_id=? AND body LIKE ? ORDER BY id DESC LIMIT 50', chatId, `%${term}%`)
        .filter((m) => !isDeletedForMe(m, me.id));
      return J({ ok: true, messages: rows.map((m) => serializeMessage(m, me.id, chat.type)) });
    }
  }

  // ── messages by id ──
  if (a === 'messages' && /^\d+$/.test(b || '')) {
    const mid = Number(b);
    const m = q1('SELECT * FROM messages WHERE id=?', mid);
    if (!m) return E('not_found', 404);
    const mem = memberRow(m.chat_id, me.id);
    if (!mem) return E('forbidden', 403);
    if (c === 'react' && method === 'POST') {
      const emoji = String(body.emoji || '').slice(0, 8);
      if (!emoji) return E('no_emoji', 422);
      const ex = q1('SELECT 1 x FROM message_reactions WHERE message_id=? AND user_id=? AND emoji=?', mid, me.id, emoji);
      if (ex) run('DELETE FROM message_reactions WHERE message_id=? AND user_id=? AND emoji=?', mid, me.id, emoji);
      else run('INSERT INTO message_reactions(message_id,user_id,emoji) VALUES(?,?,?)', mid, me.id, emoji);
      const fresh = serializeMessage(q1('SELECT * FROM messages WHERE id=?', mid), me.id);
      publishToChat(m.chat_id, { type: 'message.updated', chatId: m.chat_id, message: fresh });
      return J({ ok: true, message: fresh });
    }
    if (c === 'poll' && d === 'vote' && method === 'POST') {
      const idx = Number(body.optionIndex);
      const meta = parse(m.meta_json, {});
      const opts = meta.options || [];
      if (m.type !== 'poll' || idx < 0 || idx >= opts.length) return E('invalid_vote', 422);
      const mine = q('SELECT option_index FROM poll_votes WHERE message_id=? AND user_id=?', mid, me.id).map((r) => r.option_index);
      if (meta.multiple) {
        if (mine.includes(idx)) run('DELETE FROM poll_votes WHERE message_id=? AND user_id=? AND option_index=?', mid, me.id, idx);
        else run('INSERT OR IGNORE INTO poll_votes(message_id,user_id,option_index) VALUES(?,?,?)', mid, me.id, idx);
      } else {
        const wasMine = mine.length === 1 && mine[0] === idx;
        run('DELETE FROM poll_votes WHERE message_id=? AND user_id=?', mid, me.id);
        if (!wasMine) run('INSERT INTO poll_votes(message_id,user_id,option_index) VALUES(?,?,?)', mid, me.id, idx);
      }
      const fresh = serializeMessage(q1('SELECT * FROM messages WHERE id=?', mid), me.id);
      publishToChat(m.chat_id, { type: 'message.updated', chatId: m.chat_id, message: fresh });
      return J({ ok: true, message: fresh });
    }
    if (c === 'view' && method === 'POST') {
      run('UPDATE messages SET views=views+1 WHERE id=?', mid);
      return J({ ok: true });
    }
    if (method === 'PATCH') {
      if (m.sender_id !== me.id) return E('forbidden', 403);
      const text = String(body.body ?? m.body).slice(0, 4096);
      run('UPDATE messages SET body=?, edited_at=? WHERE id=?', text, now(), mid);
      const fresh = serializeMessage(q1('SELECT * FROM messages WHERE id=?', mid), me.id);
      publishToChat(m.chat_id, { type: 'message.updated', chatId: m.chat_id, message: fresh });
      return J({ ok: true, message: fresh });
    }
    if (method === 'DELETE') {
      const everyone = !!body.everyone;
      const chat = q1('SELECT * FROM chats WHERE id=?', m.chat_id);
      const canEveryone = m.sender_id === me.id || me.is_admin ||
        (mem.role === 'admin' || mem.role === 'owner');
      if (everyone && canEveryone) {
        run('UPDATE messages SET deleted_for_all=1, body=?, file_url=NULL WHERE id=?', '', mid);
        publishToChat(m.chat_id, { type: 'message.deleted', chatId: m.chat_id, messageId: mid, everyone: true });
        return J({ ok: true });
      }
      const list = deletedForList(m);
      if (!list.includes(me.id)) list.push(me.id);
      run('UPDATE messages SET deleted_for=? WHERE id=?', JSON.stringify(list), mid);
      publish([me.id], { type: 'message.deleted', chatId: m.chat_id, messageId: mid, everyone: false });
      return J({ ok: true });
    }
  }

  // ── stories ──

  // Bot Maker (authenticated)
  if (a === 'bots' && method === 'GET' && !b) {
    const mybots = q('SELECT * FROM bots WHERE owner_id=? ORDER BY created_at DESC', me.id);
    return J({ ok: true, bots: mybots.map((bt) => ({ ...bt, webhook_secret: bt.webhook_secret ? '(set)' : '' })) });
  }
  if (a === 'bots' && method === 'POST' && !b) {
    const bname = String(body.name || '').trim().slice(0, 60);
    const buname = String(body.username || '').trim().toLowerCase().replace(/^@/, '');
    if (!bname || buname.length < 5 || buname.length > 32 || !/^[a-z0-9_]+$/.test(buname) || !buname.endsWith('bot')) return E('invalid_username', 422);
    if (q1('SELECT id FROM bots WHERE username=?', buname) || q1('SELECT id FROM users WHERE username=?', buname)) return E('username_taken', 409);
    if (q1('SELECT COUNT(*) c FROM bots WHERE owner_id=?', me.id).c >= 10) return E('bot_limit', 429);
    const bdesc = String(body.description || '').slice(0, 300);
    const botUserNew = createUser({ phone: 'bot:' + buname, displayName: bname, username: buname });
    run('UPDATE users SET is_bot=1, bot_owner_id=?, bio=? WHERE id=?', me.id, bdesc, botUserNew.id);
    const tB = Date.now();
    const rb = run('INSERT INTO bots(owner_id,user_id,name,username,description,token,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
      me.id, botUserNew.id, bname, buname, bdesc, botToken(), tB, tB);
    audit(me.id, 'BOT_CREATED', 'bot', buname, clientIp(req));
    return J({ ok: true, bot: q1('SELECT * FROM bots WHERE id=?', Number(rb.lastInsertRowid)) });
  }
  if (a === 'bots' && b && method === 'PATCH') {
    const botP = q1('SELECT * FROM bots WHERE id=? AND owner_id=?', Number(b), me.id);
    if (!botP) return E('not_found', 404);
    if (body.resetToken) {
      run('UPDATE bots SET token=?, updated_at=? WHERE id=?', botToken(), Date.now(), botP.id);
      audit(me.id, 'BOT_TOKEN_RESET', 'bot', botP.username, clientIp(req));
      return J({ ok: true, bot: q1('SELECT * FROM bots WHERE id=?', botP.id) });
    }
    const wuP = String(body.webhookUrl ?? botP.webhook_url ?? '').trim().slice(0, 500);
    if (wuP && !wuP.startsWith('https://')) return E('webhook_must_be_https', 422);
    run('UPDATE bots SET webhook_url=?, webhook_secret=?, updated_at=? WHERE id=?',
      wuP || null, String(body.webhookSecret || '').slice(0, 120) || null, Date.now(), botP.id);
    audit(me.id, 'BOT_WEBHOOK_SET', 'bot', botP.username, clientIp(req));
    return J({ ok: true, bot: q1('SELECT * FROM bots WHERE id=?', botP.id) });
  }
  if (a === 'bots' && b && c === 'test-webhook' && method === 'POST') {
    const botT = q1('SELECT * FROM bots WHERE id=? AND owner_id=?', Number(b), me.id);
    if (!botT) return E('not_found', 404);
    if (!botT.webhook_url) return E('no_webhook', 422);
    fireBotEvent(botT, { update_id: 1, type: 'test', bot: { id: botT.id, username: botT.username, name: botT.name }, test: true, at: new Date().toISOString() });
    return J({ ok: true, delivered: true });
  }
  if (a === 'bots' && b && method === 'DELETE') {
    const botD = q1('SELECT * FROM bots WHERE id=? AND owner_id=?', Number(b), me.id);
    if (!botD) return E('not_found', 404);
    run('DELETE FROM bots WHERE id=?', botD.id);
    if (botD.user_id) run('DELETE FROM users WHERE id=?', botD.user_id);
    audit(me.id, 'BOT_DELETED', 'bot', botD.username, clientIp(req));
    return J({ ok: true });
  }

  // QR confirm (phone side, authenticated)
  if (a === 'qrlogin' && b === 'confirm' && method === 'POST') {
    const qid = String(body.qrId || body.id || '');
    const rowC = q1('SELECT * FROM qr_logins WHERE id=?', qid);
    if (!rowC) return E('not_found', 404);
    if (rowC.expires_at < Date.now()) return E('expired', 410);
    if (String(body.action || 'confirm') === 'reject') {
      run("UPDATE qr_logins SET status='rejected' WHERE id=?", rowC.id);
      audit(me.id, 'QR_LOGIN_REJECTED', 'qrlogin', qid.slice(0, 12), clientIp(req));
      return J({ ok: true, status: 'rejected' });
    }
    run("UPDATE qr_logins SET status='confirmed', user_id=? WHERE id=?", me.id, rowC.id);
    audit(me.id, 'QR_LOGIN_CONFIRMED', 'qrlogin', qid.slice(0, 12), clientIp(req));
    return J({ ok: true, status: 'confirmed' });
  }

  // Group call rooms
  if (a === 'rooms' && method === 'GET' && !b) {
    const chatIdR = Number(new URL(req.url).searchParams.get('chatId') || 0);
    const roomsR = q('SELECT * FROM call_rooms WHERE active=1 AND chat_id=? ORDER BY created_at DESC', chatIdR);
    return J({ ok: true, rooms: roomsR.map((r) => ({
      ...r,
      members: q('SELECT user_id, joined_at FROM call_room_members WHERE room_id=? AND left_at IS NULL', r.id)
        .map((mm) => { const uu = q1('SELECT * FROM users WHERE id=?', mm.user_id); return uu ? { ...userLite(uu, me), joinedAt: mm.joined_at } : null; }).filter(Boolean),
    })) });
  }
  if (a === 'rooms' && method === 'POST' && !b) {
    const chatIdR = Number(body.chatId || 0);
    const typeR = body.type === 'video' ? 'video' : 'voice';
    const chatR = q1('SELECT * FROM chats WHERE id=?', chatIdR);
    if (!chatR) return E('not_found', 404);
    if (!q1('SELECT * FROM chat_members WHERE chat_id=? AND user_id=? AND banned=0', chatIdR, me.id)) return E('not_member', 403);
    const oldR = q1('SELECT id FROM call_rooms WHERE chat_id=? AND active=1', chatIdR);
    if (oldR) run('UPDATE call_rooms SET active=0, ended_at=? WHERE id=?', Date.now(), oldR.id);
    const tR = Date.now();
    const rr = run('INSERT INTO call_rooms(chat_id,type,created_by,created_at) VALUES(?,?,?,?)', chatIdR, typeR, me.id, tR);
    const roomIdR = Number(rr.lastInsertRowid);
    run('INSERT OR REPLACE INTO call_room_members(room_id,user_id,joined_at,left_at) VALUES(?,?,?,NULL)', roomIdR, me.id, tR);
    publishToChat(chatIdR, { type: 'room_started', chatId: chatIdR, roomId: roomIdR, by: me.id }, me.id);
    return J({ ok: true, room: q1('SELECT * FROM call_rooms WHERE id=?', roomIdR) });
  }
  if (a === 'rooms' && b && c === 'join' && method === 'POST') {
    const roomJ = q1('SELECT * FROM call_rooms WHERE id=? AND active=1', Number(b));
    if (!roomJ) return E('not_found', 404);
    if (!q1('SELECT * FROM chat_members WHERE chat_id=? AND user_id=? AND banned=0', roomJ.chat_id, me.id)) return E('not_member', 403);
    run('INSERT INTO call_room_members(room_id,user_id,joined_at,left_at) VALUES(?,?,?,NULL) ON CONFLICT(room_id,user_id) DO UPDATE SET left_at=NULL, joined_at=excluded.joined_at', roomJ.id, me.id, Date.now());
    publishToChat(roomJ.chat_id, { type: 'room_members', chatId: roomJ.chat_id, roomId: roomJ.id });
    return J({ ok: true, room: roomJ });
  }
  if (a === 'rooms' && b && c === 'leave' && method === 'POST') {
    run('UPDATE call_room_members SET left_at=? WHERE room_id=? AND user_id=?', Date.now(), Number(b), me.id);
    if (q1('SELECT COUNT(*) c FROM call_room_members WHERE room_id=? AND left_at IS NULL', Number(b)).c === 0)
      run('UPDATE call_rooms SET active=0, ended_at=? WHERE id=?', Date.now(), Number(b));
    publishToChat(Number(body.chatId || 0), { type: 'room_members', roomId: Number(b) });
    return J({ ok: true });
  }
  if (a === 'rooms' && b && c === 'signal' && method === 'POST') {
    if (!q1('SELECT * FROM call_rooms WHERE id=? AND active=1', Number(b))) return E('not_found', 404);
    run('INSERT INTO call_room_signals(room_id,from_user,to_user,kind,data,created_at) VALUES(?,?,?,?,?,?)',
      Number(b), me.id, Number(body.toUserId || 0), String(body.kind || 'data').slice(0, 30), JSON.stringify(body.data ?? {}), Date.now());
    publishToChat(Number(body.chatId || 0), { type: 'room_signal', roomId: Number(b), fromUserId: me.id });
    return J({ ok: true });
  }
  if (a === 'rooms' && b && c === 'signals' && method === 'GET') {
    const afterS = Number(new URL(req.url).searchParams.get('after') || 0);
    let rowsS = q('SELECT * FROM call_room_signals WHERE room_id=? AND id>? AND from_user!=? ORDER BY id ASC LIMIT 50', Number(b), afterS, me.id);
    rowsS = rowsS.filter((x) => !x.to_user || x.to_user === me.id);
    return J({ ok: true, signals: rowsS.map((x) => ({ id: x.id, fromUserId: x.from_user, toUserId: x.to_user, kind: x.kind, data: parse(x.data, {}), createdAt: x.created_at })) });
  }
  if (a === 'rooms' && b && c === 'members' && method === 'GET') {
    const rowsM = q('SELECT user_id, joined_at FROM call_room_members WHERE room_id=? AND left_at IS NULL ORDER BY joined_at', Number(b));
    return J({ ok: true, members: rowsM.map((mm) => { const uu = q1('SELECT * FROM users WHERE id=?', mm.user_id); return uu ? { ...userLite(uu, me), joinedAt: mm.joined_at } : null; }).filter(Boolean) });
  }

  // Premium (sandbox activation)
  if (a === 'me' && b === 'premium' && method === 'POST') {
    const planP = body.plan === 'yearly' ? 'yearly' : 'monthly';
    const daysP = planP === 'yearly' ? 365 : 30;
    const baseP = me.premium_until && me.premium_until > Date.now() ? me.premium_until : Date.now();
    const untilP = baseP + daysP * 24 * 3600_000;
    run('UPDATE users SET premium_until=? WHERE id=?', untilP, me.id);
    audit(me.id, 'PREMIUM_ACTIVATED', 'premium', planP, clientIp(req));
    return J({ ok: true, premiumUntil: untilP, plan: planP });
  }

  // App PIN lock
  if (a === 'me' && b === 'pin' && !c && method === 'POST') {
    const pinV = String(body.pin || '');
    if (!/^\d{4,8}$/.test(pinV)) return E('invalid_pin', 422);
    run('UPDATE users SET pin_hash=? WHERE id=?', hashPassword(pinV), me.id);
    audit(me.id, 'PIN_SET', 'user', '', clientIp(req));
    return J({ ok: true, pinEnabled: true });
  }
  if (a === 'me' && b === 'pin' && !c && method === 'DELETE') {
    const curP = q1('SELECT pin_hash FROM users WHERE id=?', me.id);
    if (curP && curP.pin_hash && !verifyPassword(String(body.pin || ''), curP.pin_hash)) return E('wrong_pin', 401);
    run('UPDATE users SET pin_hash=NULL WHERE id=?', me.id);
    audit(me.id, 'PIN_REMOVED', 'user', '', clientIp(req));
    return J({ ok: true, pinEnabled: false });
  }
  if (a === 'me' && b === 'pin' && c === 'verify' && method === 'POST') {
    const curP2 = q1('SELECT pin_hash FROM users WHERE id=?', me.id);
    if (!curP2 || !curP2.pin_hash) return J({ ok: true, verified: true });
    if (!rateOk('pin:' + me.id, 10, 60_000)) return E('rate_limited', 429);
    return J({ ok: true, verified: verifyPassword(String(body.pin || ''), curP2.pin_hash) });
  }

  if (a === 'stories' && !b && method === 'GET') {
    const since = now() - 24 * 3600_000;
    const rows = q('SELECT s.*, u.display_name, u.username, u.avatar_url, u.numeric_id FROM stories s JOIN users u ON u.id=s.user_id WHERE s.created_at>? ORDER BY s.created_at DESC', since);
    const groups = new Map();
    for (const r of rows) {
      const owner = getUserById(r.user_id);
      const mine = r.user_id === me.id;
      const isContact = !!q1('SELECT 1 x FROM contacts WHERE user_id=? AND contact_user_id=?', owner.id, me.id);
      const sharesChat = !!q1('SELECT 1 x FROM chat_members x JOIN chat_members y ON x.chat_id=y.chat_id WHERE x.user_id=? AND y.user_id=?', me.id, owner.id);
      if (!mine && r.audience === 'contacts' && !isContact) continue;
      if (!mine && !isContact && !sharesChat) continue;
      if (!groups.has(r.user_id)) {
        groups.set(r.user_id, {
          user: userLite(owner, me), stories: [], seenAll: true,
        });
      }
      const g = groups.get(r.user_id);
      const viewed = !!q1('SELECT 1 x FROM story_views WHERE story_id=? AND user_id=?', r.id, me.id);
      if (!viewed && !mine) g.seenAll = false;
      g.stories.push({
        id: r.id, userId: r.user_id, type: r.type, mediaUrl: r.media_url || null,
        body: r.body || '', bg: r.bg || 'grad1', audience: r.audience, createdAt: r.created_at,
        viewed: viewed || mine,
      });
    }
    const arr = [...groups.values()].map((g) => ({ ...g, stories: g.stories.reverse() }));
    arr.sort((x, y) => (x.user.id === me.id ? -1 : y.user.id === me.id ? 1 : (!x.seenAll) - (!y.seenAll)));
    return J({ ok: true, groups: arr });
  }
  if (a === 'stories' && !b && method === 'POST') {
    const type = ['photo', 'video', 'text'].includes(body.type) ? body.type : 'text';
    if (type !== 'text' && !body.mediaUrl) return E('media_required', 422);
    if (type === 'text' && !String(body.body || '').trim()) return E('text_required', 422);
    const info = run('INSERT INTO stories(user_id,type,media_url,body,bg,audience,duration_sec,created_at) VALUES(?,?,?,?,?,?,?,?)',
      me.id, type, body.mediaUrl || null, String(body.body || '').slice(0, 700), String(body.bg || 'grad1').slice(0, 20),
      body.audience === 'contacts' ? 'contacts' : 'all', Number(body.duration) || 0, now());
    const targets = new Set([...contactIds(me.id), ...q('SELECT DISTINCT user_id uid FROM chat_members WHERE chat_id IN (SELECT chat_id FROM chat_members WHERE user_id=?)', me.id).map((r) => r.uid)]);
    targets.delete(me.id);
    publish([...targets], { type: 'story.new', userId: me.id });
    return J({ ok: true, storyId: Number(info.lastInsertRowid) });
  }
  if (a === 'stories' && /^\d+$/.test(b || '')) {
    const sid = Number(b);
    const s = q1('SELECT * FROM stories WHERE id=?', sid);
    if (!s) return E('not_found', 404);
    if (c === 'view' && method === 'POST') {
      run('INSERT OR IGNORE INTO story_views(story_id,user_id,viewed_at) VALUES(?,?,?)', sid, me.id, now());
      if (s.user_id !== me.id) publish([s.user_id], { type: 'story.viewed', storyId: sid, userId: me.id });
      return J({ ok: true });
    }
    if (c === 'views' && method === 'GET') {
      if (s.user_id !== me.id) return E('forbidden', 403);
      const rows = q('SELECT u.* FROM story_views sv JOIN users u ON u.id=sv.user_id WHERE sv.story_id=? ORDER BY sv.viewed_at', sid);
      return J({ ok: true, users: rows.map((u) => userLite(u, me)) });
    }
    if (method === 'DELETE') {
      if (s.user_id !== me.id && !me.is_admin) return E('forbidden', 403);
      run('DELETE FROM story_views WHERE story_id=?', sid);
      run('DELETE FROM stories WHERE id=?', sid);
      return J({ ok: true });
    }
  }

  // ── calls ──
  if (a === 'calls' && !b && method === 'GET') {
    const rows = q('SELECT * FROM calls WHERE caller_id=? OR callee_id=? ORDER BY id DESC LIMIT 60', me.id, me.id);
    return J({ ok: true, calls: rows.map((r) => serializeCall(r, me)) });
  }
  if (a === 'calls' && !b && method === 'POST') {
    const callee = getUserById(Number(body.calleeId));
    if (!callee) return E('not_found', 404);
    if (callee.id === me.id) return E('self_call', 422);
    if (isBlockedBetween(me.id, callee.id)) return E('blocked', 403);
    const type = body.type === 'video' ? 'video' : 'voice';
    let chatId = body.chatId ? Number(body.chatId) : null;
    if (chatId && !memberRow(chatId, me.id)) chatId = null;
    const info = run('INSERT INTO calls(caller_id,callee_id,chat_id,type,status,created_at) VALUES(?,?,?,?,?,?)',
      me.id, callee.id, chatId, type, 'ringing', now());
    const callId = Number(info.lastInsertRowid);
    publish([callee.id], { type: 'call.ringing', call: serializeCall(q1('SELECT * FROM calls WHERE id=?', callId), callee) });
    return J({ ok: true, call: serializeCall(q1('SELECT * FROM calls WHERE id=?', callId), me) });
  }
  if (a === 'calls' && /^\d+$/.test(b || '')) {
    const callId = Number(b);
    const call = q1('SELECT * FROM calls WHERE id=?', callId);
    if (!call) return E('not_found', 404);
    if (call.caller_id !== me.id && call.callee_id !== me.id) return E('forbidden', 403);
    const otherId = call.caller_id === me.id ? call.callee_id : call.caller_id;
    if (c === 'signal' && method === 'POST') {
      run('INSERT INTO call_signals(call_id,from_user,kind,data,created_at) VALUES(?,?,?,?,?)',
        callId, me.id, String(body.kind || 'data').slice(0, 30), JSON.stringify(body.data ?? {}).slice(0, 60000), now());
      publish([otherId], { type: 'call.signal', callId, from: me.id, kind: body.kind, data: body.data });
      return J({ ok: true });
    }
    if (c === 'signals' && method === 'GET') {
      const after = Number(new URL(req.url).searchParams.get('after') || 0);
      const rows = q('SELECT * FROM call_signals WHERE call_id=? AND id>? ORDER BY id', callId, after);
      return J({ ok: true, signals: rows.map((r) => ({ id: r.id, from: r.from_user, kind: r.kind, data: parse(r.data, {}), createdAt: r.created_at })) });
    }
    if (c === 'status' && method === 'PATCH') {
      const st = String(body.status || '');
      const t = now();
      if (st === 'answered') run('UPDATE calls SET status=?, answered_at=? WHERE id=?', 'answered', call.answered_at || t, callId);
      else if (st === 'ended') run('UPDATE calls SET status=?, ended_at=? WHERE id=?', call.answered_at ? 'ended' : 'missed', t, callId);
      else if (st === 'rejected') run('UPDATE calls SET status=?, ended_at=? WHERE id=?', 'rejected', t, callId);
      else if (st === 'busy') run('UPDATE calls SET status=?, ended_at=? WHERE id=?', 'busy', t, callId);
      else return E('invalid_status', 422);
      const fresh = q1('SELECT * FROM calls WHERE id=?', callId);
      publish([otherId], { type: 'call.state', call: serializeCall(fresh, me), status: fresh.status });
      // in-chat call record
      if (fresh.chat_id && (st === 'ended' || st === 'rejected')) {
        const durSec = fresh.answered_at ? Math.max(0, Math.round((fresh.ended_at - fresh.answered_at) / 1000)) : 0;
        run("INSERT INTO messages(chat_id,sender_id,type,body,meta_json,created_at) VALUES(?,?,'call',?,?)",
          fresh.chat_id, 0, '', JSON.stringify({ callType: fresh.type, status: fresh.status, duration: durSec, callerId: fresh.caller_id }), t);
        publishToChat(fresh.chat_id, { type: 'chat.updated', chatId: fresh.chat_id });
      }
      return J({ ok: true, call: serializeCall(fresh, me) });
    }
  }

  // ── upload ──
  if (a === 'upload' && method === 'POST') return handleUpload(req, me);

  // ── ads ──
  if (a === 'ads' && b === 'active' && method === 'GET') {
    const rows = q('SELECT * FROM ads WHERE active=1 AND (expires_at IS NULL OR expires_at>?) ORDER BY id DESC', now());
    return J({ ok: true, ads: rows.map(serializeAd) });
  }
  if (a === 'ads' && /^\d+$/.test(b || '') && c === 'impression' && method === 'POST') {
    run('UPDATE ads SET impressions=impressions+1 WHERE id=?', Number(b));
    return J({ ok: true });
  }
  if (a === 'ads' && /^\d+$/.test(b || '') && c === 'click' && method === 'POST') {
    run('UPDATE ads SET clicks=clicks+1 WHERE id=?', Number(b));
    const ad = q1('SELECT * FROM ads WHERE id=?', Number(b));
    return J({ ok: true, linkUrl: ad?.link_url || '' });
  }

  // ── reports ──
  if (a === 'reports' && method === 'POST') {
    run('INSERT INTO reports(reporter_id,target_type,target_id,reason,details,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',
      me.id, String(body.targetType || 'user'), Number(body.targetId) || 0, String(body.reason || '').slice(0, 200), String(body.details || '').slice(0, 1000), now(), now());
    publish(q('SELECT id FROM users WHERE is_admin=1').map((r) => r.id), { type: 'report.new' });
    return J({ ok: true });
  }

  // ── global search ──
  if (a === 'search' && b === 'global' && method === 'GET') {
    const term = String(new URL(req.url).searchParams.get('q') || '').trim();
    if (!term) return J({ ok: true, users: [], chats: [], messages: [] });
    const users = q('SELECT * FROM users WHERE is_banned=0 AND (display_name LIKE ? OR username LIKE ? OR CAST(numeric_id AS TEXT)=?) LIMIT 10', `%${term}%`, `%${term}%`, term)
      .map((u) => userLite(u, me));
    const chats = myChats(me).filter((ch) => (ch.title || '').toLowerCase().includes(term.toLowerCase())).slice(0, 10);
    const msgs = q(`SELECT m.* FROM messages m JOIN chat_members cm ON cm.chat_id=m.chat_id AND cm.user_id=?
      WHERE m.body LIKE ? AND m.deleted_for_all=0 ORDER BY m.id DESC LIMIT 20`, me.id, `%${term}%`)
      .filter((m) => !isDeletedForMe(m, me.id))
      .map((m) => serializeMessage(m, me.id));
    return J({ ok: true, users, chats, messages: msgs });
  }

  // ── admin ──
  if (a === 'admin') {
    const forbid = adminOnly();
    if (forbid) return forbid;
    if (b === 'audit' && method === 'GET') {
      const rowsA = q('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 200');
      return J({ ok: true, logs: rowsA.map((x) => { const au2 = x.actor_id ? q1('SELECT * FROM users WHERE id=?', x.actor_id) : null; return { ...x, actor: au2 ? userLite(au2, me) : null }; }) });
    }
    if (b === 'bots' && method === 'GET') {
      const rowsB2 = q('SELECT b.id,b.name,b.username,b.description,b.webhook_url,b.created_at,b.updated_at,u.display_name AS owner_name FROM bots b LEFT JOIN users u ON u.id=b.owner_id ORDER BY b.created_at DESC LIMIT 200');
      return J({ ok: true, bots: rowsB2 });
    }
    if (b === 'stats' && method === 'GET') {
      const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
      let dbSize = 0, uploads = 0;
      try { dbSize = fs.statSync(path.resolve(dbPath())).size; } catch {}
      try {
        const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else uploads += fs.statSync(p).size; } };
        walk(uploadsDir());
      } catch {}
      return J({
        ok: true,
        stats: {
          users: q1('SELECT COUNT(*) c FROM users').c,
          bannedUsers: q1('SELECT COUNT(*) c FROM users WHERE is_banned=1').c,
          groups: q1("SELECT COUNT(*) c FROM chats WHERE type='group'").c,
          channels: q1("SELECT COUNT(*) c FROM chats WHERE type='channel'").c,
          dms: q1("SELECT COUNT(*) c FROM chats WHERE type='dm'").c,
          messages: q1('SELECT COUNT(*) c FROM messages').c,
          messagesToday: q1('SELECT COUNT(*) c FROM messages WHERE created_at>?', dayStart.getTime()).c,
          stories: q1('SELECT COUNT(*) c FROM stories WHERE created_at>?', now() - 864e5).c,
          openReports: q1("SELECT COUNT(*) c FROM reports WHERE status='open'").c,
          ads: q1('SELECT COUNT(*) c FROM ads').c,
          callsToday: q1('SELECT COUNT(*) c FROM calls WHERE created_at>?', dayStart.getTime()).c,
          dbSize, uploadsSize: uploads, uptimeSec: Math.floor(process.uptime()),
        },
      });
    }
    if (b === 'users' && method === 'GET') {
      const sp = new URL(req.url).searchParams;
      const term = String(sp.get('q') || '').trim();
      const page = Math.max(1, Number(sp.get('page') || 1)), per = 30;
      const where = term ? 'WHERE (display_name LIKE ? OR username LIKE ? OR phone LIKE ? OR CAST(numeric_id AS TEXT) LIKE ?)' : '';
      const params = term ? [`%${term}%`, `%${term}%`, `%${term}%`, `%${term}%`] : [];
      const total = q1(`SELECT COUNT(*) c FROM users ${where}`, ...params).c;
      const rows = q(`SELECT * FROM users ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, ...params, per, (page - 1) * per);
      return J({
        ok: true, total, page,
        users: rows.map((u) => ({
          ...userLite(u, me), phoneRaw: u.phone, banned: !!u.is_banned,
          messagesCount: q1('SELECT COUNT(*) c FROM messages WHERE sender_id=?', u.id).c,
          chatsCount: q1('SELECT COUNT(*) c FROM chat_members WHERE user_id=?', u.id).c,
        })),
      });
    }
    if (b === 'users' && /^\d+$/.test(c || '')) {
      const uid = Number(c);
      const target = getUserById(uid);
      if (!target) return E('not_found', 404);
      if (method === 'PATCH') {
        if (isOwnerUser(target) && (body.isAdmin !== undefined || body.isBanned !== undefined)) return E('owner_protected', 403);
        if (body.isBanned !== undefined) {
          if (uid === me.id && body.isBanned) return E('cannot_ban_self', 422);
          run('UPDATE users SET is_banned=? WHERE id=?', body.isBanned ? 1 : 0, uid);
          if (body.isBanned) run('UPDATE sessions SET revoked=1 WHERE user_id=?', uid);
        }
        if (body.isAdmin !== undefined) run('UPDATE users SET is_admin=? WHERE id=?', body.isAdmin ? 1 : 0, uid);
        return J({ ok: true, user: userLite(getUserById(uid), me) });
      }
      if (method === 'DELETE') {
        if (isOwnerUser(target)) return E('owner_protected', 403);
        if (uid === me.id) return E('cannot_delete_self', 422);
        deleteUserCascade(uid);
        return J({ ok: true });
      }
    }
    if (b === 'chats' && method === 'GET') {
      const sp = new URL(req.url).searchParams;
      const type = sp.get('type'), term = String(sp.get('q') || '').trim();
      let rows = q('SELECT * FROM chats ORDER BY created_at DESC LIMIT 200');
      if (type) rows = rows.filter((r) => r.type === type);
      if (term) rows = rows.filter((r) => (r.title || '').toLowerCase().includes(term.toLowerCase()));
      return J({
        ok: true,
        chats: rows.map((r) => ({
          id: r.id, type: r.type, title: r.title || r.type, username: r.username,
          members: q1('SELECT COUNT(*) c FROM chat_members WHERE chat_id=?', r.id).c,
          messages: q1('SELECT COUNT(*) c FROM messages WHERE chat_id=?', r.id).c,
          createdAt: r.created_at,
        })),
      });
    }
    if (b === 'chats' && /^\d+$/.test(c || '') && method === 'DELETE') {
      deleteChatCascade(Number(c));
      return J({ ok: true });
    }
    if (b === 'reports' && method === 'GET') {
      const rows = q('SELECT * FROM reports ORDER BY CASE status WHEN \'open\' THEN 0 ELSE 1 END, created_at DESC LIMIT 200');
      return J({ ok: true, reports: rows.map((r) => ({ ...r, reporter: userLite(getUserById(r.reporter_id), me) })) });
    }
    if (b === 'reports' && /^\d+$/.test(c || '') && method === 'PATCH') {
      const rid = Number(c);
      const rep = q1('SELECT * FROM reports WHERE id=?', rid);
      if (!rep) return E('not_found', 404);
      const status = ['open', 'resolved', 'dismissed'].includes(body.status) ? body.status : rep.status;
      run('UPDATE reports SET status=?, admin_note=?, resolved_by=?, updated_at=? WHERE id=?',
        status, String(body.adminNote || rep.admin_note || ''), me.id, now(), rid);
      if (body.action === 'ban-user' && rep.target_type === 'user') {
        run('UPDATE users SET is_banned=1 WHERE id=?', rep.target_id);
        run('UPDATE sessions SET revoked=1 WHERE user_id=?', rep.target_id);
      }
      if (body.action === 'delete-target' && rep.target_type === 'message') {
        run('UPDATE messages SET deleted_for_all=1, body=? WHERE id=?', '', rep.target_id);
      }
      if (body.action === 'delete-target' && rep.target_type === 'chat') deleteChatCascade(rep.target_id);
      if (body.action === 'delete-target' && rep.target_type === 'story') run('DELETE FROM stories WHERE id=?', rep.target_id);
      return J({ ok: true });
    }
    if (b === 'ads' && method === 'GET') return J({ ok: true, ads: q('SELECT * FROM ads ORDER BY id DESC').map(serializeAd) });
    if (b === 'ads' && method === 'POST') {
      const info = run('INSERT INTO ads(title,body,image_url,link_url,active,created_by,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?)',
        String(body.title || '').slice(0, 120), String(body.body || '').slice(0, 500), body.imageUrl || null,
        String(body.linkUrl || '').slice(0, 500), body.active === false ? 0 : 1, me.id, now(),
        body.expiresAt ? Number(body.expiresAt) : null);
      return J({ ok: true, ad: serializeAd(q1('SELECT * FROM ads WHERE id=?', Number(info.lastInsertRowid))) });
    }
    if (b === 'ads' && /^\d+$/.test(c || '')) {
      const aid = Number(c);
      if (method === 'PATCH') {
        if (body.active !== undefined) run('UPDATE ads SET active=? WHERE id=?', body.active ? 1 : 0, aid);
        if (body.title !== undefined) run('UPDATE ads SET title=? WHERE id=?', String(body.title).slice(0, 120), aid);
        if (body.body !== undefined) run('UPDATE ads SET body=? WHERE id=?', String(body.body).slice(0, 500), aid);
        if (body.linkUrl !== undefined) run('UPDATE ads SET link_url=? WHERE id=?', String(body.linkUrl).slice(0, 500), aid);
        if (body.imageUrl !== undefined) run('UPDATE ads SET image_url=? WHERE id=?', body.imageUrl || null, aid);
        return J({ ok: true, ad: serializeAd(q1('SELECT * FROM ads WHERE id=?', aid)) });
      }
      if (method === 'DELETE') { run('DELETE FROM ads WHERE id=?', aid); return J({ ok: true }); }
    }
    if (b === 'broadcast' && method === 'POST') {
      const text = String(body.text || '').trim();
      if (!text) return E('text_required', 422);
      const sys = q1('SELECT * FROM chats WHERE is_system=1 LIMIT 1');
      const info = run("INSERT INTO messages(chat_id,sender_id,type,body,created_at) VALUES(? ,?,'text',?,?)", sys.id, me.id, text.slice(0, 4096), now());
      const m = serializeMessage(q1('SELECT * FROM messages WHERE id=?', Number(info.lastInsertRowid)), me.id);
      publish(membersOfChat(sys.id), { type: 'message', chatId: sys.id, message: m });
      return J({ ok: true });
    }
    if (b === 'settings' && method === 'GET') {
      return J({ ok: true, settings: allSettings(), env: { smsConfigured: smsConfigured(), devCodes: devCodesAllowed(), version: '2.0.0' } });
    }
    if (b === 'settings' && method === 'PATCH') {
      if (body.registration_open !== undefined) setSetting('registration_open', body.registration_open ? '1' : '0');
      if (body.maintenance !== undefined) setSetting('maintenance', body.maintenance ? '1' : '0');
      if (body.max_upload_mb !== undefined) {
        const v = Math.max(1, Math.min(2000, Number(body.max_upload_mb) || 100));
        setSetting('max_upload_mb', v);
      }
      return J({ ok: true, settings: allSettings() });
    }
    if (b === 'features' && method === 'GET') {
      return J({ ok: true, total: FEATURE_COUNT, categories: featuresByCategory(), features: FEATURES });
    }
  }

  return E('not_found', 404);
}

function getDb_safe() { return (awaitDb()); }
function awaitDb() {
  // lazy import cycle-avoidance: db helpers use the same singleton internally
  return { prepare: (s) => globalThis.__onegramDb.prepare(s) };
}
function serializeAd(r) {
  if (!r) return null;
  return {
    id: r.id, title: r.title || '', body: r.body || '', imageUrl: r.image_url || null,
    linkUrl: r.link_url || '', active: !!r.active, impressions: r.impressions || 0,
    clicks: r.clicks || 0, createdAt: r.created_at, expiresAt: r.expires_at || null,
  };
}
function serializeCall(r, me) {
  const other = getUserById(r.caller_id === me.id ? r.callee_id : r.caller_id);
  return {
    id: r.id, type: r.type, status: r.status, chatId: r.chat_id,
    callerId: r.caller_id, calleeId: r.callee_id,
    direction: r.caller_id === me.id ? 'out' : 'in',
    other: userLite(other, me),
    createdAt: r.created_at, answeredAt: r.answered_at || null, endedAt: r.ended_at || null,
    duration: r.answered_at && r.ended_at ? Math.round((r.ended_at - r.answered_at) / 1000) : 0,
  };
}

export async function GET(req, ctx) { const p = await ctx.params; return handle(req, p.path); }
export async function POST(req, ctx) { const p = await ctx.params; return handle(req, p.path); }
export async function PATCH(req, ctx) { const p = await ctx.params; return handle(req, p.path); }
export async function PUT(req, ctx) { const p = await ctx.params; return handle(req, p.path); }
export async function DELETE(req, ctx) { const p = await ctx.params; return handle(req, p.path); }
