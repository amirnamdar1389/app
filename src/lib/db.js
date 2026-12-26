import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { normalizePhone } from './sms.js';

export const now = () => Date.now();
const g = globalThis;

export function dbPath() {
  return process.env.DATABASE_PATH || './data/onegram.db';
}
export function getDb() {
  if (!g.__onegramDb) {
    const p = dbPath();
    fs.mkdirSync(path.dirname(path.resolve(p)), { recursive: true });
    const db = new DatabaseSync(p);
    db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
    g.__onegramDb = db;
  }
  return g.__onegramDb;
}
export const q = (sql, ...params) => getDb().prepare(sql).all(...params);
export const q1 = (sql, ...params) => getDb().prepare(sql).get(...params);
export const run = (sql, ...params) => getDb().prepare(sql).run(...params);

// ─── Realtime bus (SSE) + presence + typing, shared via globalThis ───────────
export function bus() {
  if (!g.__onegramBus) g.__onegramBus = { clients: new Map(), typing: new Map(), online: new Map(), lastSeenWrite: new Map() };
  return g.__onegramBus;
}
export function sseSubscribe(userId, send) {
  const b = bus();
  if (!b.clients.has(userId)) b.clients.set(userId, new Set());
  b.clients.get(userId).add(send);
  touchPresence(userId, true);
  return () => { b.clients.get(userId)?.delete(send); touchPresence(userId, true); };
}
export function publish(userIds, event) {
  const b = bus();
  const data = 'data: ' + JSON.stringify(event) + '\n\n';
  for (const uid of new Set(userIds || [])) {
    const set = b.clients.get(uid);
    if (set) for (const send of [...set]) { try { send(data); } catch { set.delete(send); } }
  }
}
export function membersOfChat(chatId) {
  return q('SELECT user_id, role, banned FROM chat_members WHERE chat_id=?', chatId).map((r) => r.user_id);
}
export function publishToChat(chatId, event, exceptUserId = null) {
  publish(membersOfChat(chatId).filter((u) => u !== exceptUserId), event);
}
export function touchPresence(userId, force = false) {
  const b = bus();
  b.online.set(userId, Date.now());
  const last = b.lastSeenWrite.get(userId) || 0;
  if (force || Date.now() - last > 30_000) {
    b.lastSeenWrite.set(userId, Date.now());
    try { run('UPDATE users SET last_seen=? WHERE id=?', Date.now(), userId); } catch {}
  }
}
export function isOnline(userId) {
  const t = bus().online.get(userId);
  return Boolean(t && Date.now() - t < 55_000);
}
export function setTyping(chatId, userId) {
  bus().typing.set(`${chatId}:${userId}`, Date.now());
}
export function typingUsers(chatId, excludeUserId) {
  const b = bus(), out = [], t = Date.now();
  for (const [k, v] of b.typing) {
    const [c, u] = k.split(':').map(Number);
    if (c === chatId && u !== excludeUserId && t - v < 4000) out.push(u);
    if (t - v >= 4000) b.typing.delete(k);
  }
  return out;
}

// ─── Schema ───────────────────────────────────────────────────────────────────
export function initDb() {
  const db = getDb();
  db.exec(`
  CREATE TABLE IF NOT EXISTS users(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    numeric_id INTEGER UNIQUE NOT NULL,
    phone TEXT UNIQUE NOT NULL,
    username TEXT UNIQUE,
    display_name TEXT NOT NULL,
    bio TEXT DEFAULT '',
    avatar_url TEXT,
    email TEXT,
    password_hash TEXT,
    twofa_enabled INTEGER DEFAULT 0,
    is_admin INTEGER DEFAULT 0,
    is_banned INTEGER DEFAULT 0,
    lang TEXT DEFAULT 'fa',
    theme_json TEXT DEFAULT '{}',
    last_seen INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS otp_codes(
    id INTEGER PRIMARY KEY AUTOINCREMENT, phone TEXT NOT NULL, code_hash TEXT NOT NULL,
    purpose TEXT DEFAULT 'login', attempts INTEGER DEFAULT 0,
    expires_at INTEGER NOT NULL, consumed INTEGER DEFAULT 0, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions(
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, ua TEXT DEFAULT '', ip TEXT DEFAULT '',
    created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL, revoked INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS app_settings(key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE IF NOT EXISTS chats(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL DEFAULT 'dm',
    title TEXT DEFAULT '', username TEXT UNIQUE, description TEXT DEFAULT '',
    avatar_url TEXT, owner_id INTEGER, created_by INTEGER,
    linked_chat_id INTEGER, slow_mode_sec INTEGER DEFAULT 0,
    is_public INTEGER DEFAULT 0, pinned_message_id INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS chat_members(
    chat_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
    role TEXT DEFAULT 'member', muted INTEGER DEFAULT 0, archived INTEGER DEFAULT 0,
    pinned_at INTEGER DEFAULT 0, last_read_msg_id INTEGER DEFAULT 0,
    joined_at INTEGER NOT NULL, banned INTEGER DEFAULT 0, folder TEXT DEFAULT 'all',
    wallpaper TEXT, draft_text TEXT DEFAULT '', draft_reply INTEGER DEFAULT 0,
    title_override TEXT,
    PRIMARY KEY(chat_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS messages(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id INTEGER NOT NULL, sender_id INTEGER NOT NULL DEFAULT 0,
    type TEXT DEFAULT 'text', body TEXT DEFAULT '',
    file_url TEXT, file_name TEXT, file_mime TEXT, file_size INTEGER DEFAULT 0,
    duration_sec REAL DEFAULT 0, reply_to INTEGER, forward_from_msg INTEGER,
    forward_from_name TEXT, meta_json TEXT DEFAULT '{}',
    views INTEGER DEFAULT 0, edited_at INTEGER, deleted_for_all INTEGER DEFAULT 0,
    deleted_for INTEGER DEFAULT 0, created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id, id);
  CREATE TABLE IF NOT EXISTS poll_votes(
    message_id INTEGER NOT NULL, user_id INTEGER NOT NULL, option_index INTEGER NOT NULL,
    PRIMARY KEY(message_id, user_id, option_index)
  );
  CREATE TABLE IF NOT EXISTS message_reactions(
    message_id INTEGER NOT NULL, user_id INTEGER NOT NULL, emoji TEXT NOT NULL,
    PRIMARY KEY(message_id, user_id, emoji)
  );
  CREATE TABLE IF NOT EXISTS stories(
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
    type TEXT DEFAULT 'text', media_url TEXT, body TEXT DEFAULT '', bg TEXT DEFAULT 'grad1',
    audience TEXT DEFAULT 'all', duration_sec REAL DEFAULT 0, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS story_views(
    story_id INTEGER NOT NULL, user_id INTEGER NOT NULL, viewed_at INTEGER NOT NULL,
    PRIMARY KEY(story_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS contacts(
    user_id INTEGER NOT NULL, contact_user_id INTEGER NOT NULL, alias TEXT DEFAULT '',
    created_at INTEGER NOT NULL, PRIMARY KEY(user_id, contact_user_id)
  );
  CREATE TABLE IF NOT EXISTS blocks(
    blocker_id INTEGER NOT NULL, blocked_id INTEGER NOT NULL, created_at INTEGER NOT NULL,
    PRIMARY KEY(blocker_id, blocked_id)
  );
  CREATE TABLE IF NOT EXISTS reports(
    id INTEGER PRIMARY KEY AUTOINCREMENT, reporter_id INTEGER NOT NULL,
    target_type TEXT NOT NULL, target_id INTEGER NOT NULL, reason TEXT DEFAULT '',
    details TEXT DEFAULT '', status TEXT DEFAULT 'open', admin_note TEXT DEFAULT '',
    resolved_by INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ads(
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT DEFAULT '', body TEXT DEFAULT '',
    image_url TEXT, link_url TEXT DEFAULT '', active INTEGER DEFAULT 1,
    impressions INTEGER DEFAULT 0, clicks INTEGER DEFAULT 0,
    created_by INTEGER, created_at INTEGER NOT NULL, expires_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS calls(
    id INTEGER PRIMARY KEY AUTOINCREMENT, caller_id INTEGER NOT NULL, callee_id INTEGER NOT NULL,
    chat_id INTEGER, type TEXT DEFAULT 'voice', status TEXT DEFAULT 'ringing',
    created_at INTEGER NOT NULL, answered_at INTEGER, ended_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS call_signals(
    id INTEGER PRIMARY KEY AUTOINCREMENT, call_id INTEGER NOT NULL, from_user INTEGER NOT NULL,
    kind TEXT DEFAULT 'data', data TEXT DEFAULT '', created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_signals_call ON call_signals(call_id, id);
  CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
  CREATE INDEX IF NOT EXISTS idx_chats_username ON chats(username);
  CREATE INDEX IF NOT EXISTS idx_stories_user ON stories(user_id, created_at);
  CREATE TABLE IF NOT EXISTS bots(
    id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id INTEGER NOT NULL, user_id INTEGER,
    name TEXT NOT NULL, username TEXT UNIQUE NOT NULL, description TEXT DEFAULT '',
    token TEXT UNIQUE NOT NULL, webhook_url TEXT, webhook_secret TEXT,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS qr_logins(
    id TEXT PRIMARY KEY, status TEXT DEFAULT 'pending', user_id INTEGER, session_id TEXT,
    token TEXT, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS call_rooms(
    id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL, type TEXT DEFAULT 'voice',
    created_by INTEGER NOT NULL, active INTEGER DEFAULT 1, created_at INTEGER NOT NULL, ended_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS call_room_members(
    room_id INTEGER NOT NULL, user_id INTEGER NOT NULL, joined_at INTEGER NOT NULL, left_at INTEGER,
    PRIMARY KEY(room_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS call_room_signals(
    id INTEGER PRIMARY KEY AUTOINCREMENT, room_id INTEGER NOT NULL, from_user INTEGER NOT NULL,
    to_user INTEGER DEFAULT 0, kind TEXT DEFAULT 'data', data TEXT DEFAULT '', created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_room_signals ON call_room_signals(room_id, id);
  CREATE TABLE IF NOT EXISTS audit_logs(
    id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id INTEGER, action TEXT NOT NULL, target TEXT DEFAULT '',
    details TEXT DEFAULT '', ip TEXT DEFAULT '', created_at INTEGER NOT NULL
  );
  `);
  try { db.exec('ALTER TABLE chats ADD COLUMN is_system INTEGER DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE users ADD COLUMN premium_until INTEGER'); } catch {}
  try { db.exec('ALTER TABLE users ADD COLUMN pin_hash TEXT'); } catch {}
  try { db.exec('ALTER TABLE chats ADD COLUMN auto_delete_hours INTEGER DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE users ADD COLUMN is_bot INTEGER DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE users ADD COLUMN bot_owner_id INTEGER'); } catch {}
  try { db.exec('ALTER TABLE messages ADD COLUMN bot_id INTEGER'); } catch {}
  try { db.exec('ALTER TABLE messages ADD COLUMN caption TEXT'); } catch {}
  // defaults
  const defaults = { registration_open: '1', maintenance: '0', max_upload_mb: String(process.env.MAX_UPLOAD_MB || 100), seeded: '0' };
  for (const [k, v] of Object.entries(defaults)) {
    const row = q1('SELECT value FROM app_settings WHERE key=?', k);
    if (!row) run('INSERT INTO app_settings(key,value) VALUES(?,?)', k, v);
  }
  ensureSystemChannel();
  bootstrapAdmin();
  // brand migration (v2 rebrand to ZiraChat)
  try { run("UPDATE chats SET title='زیرا چت | اطلاعیه‌ها', username='zirra' WHERE is_system=1"); } catch {}
  try { run("UPDATE users SET display_name='مدیر زیرا چت' WHERE display_name='مدیر وان‌گرام'"); } catch {}
}

export function getSetting(key, fallback = null) {
  const r = q1('SELECT value FROM app_settings WHERE key=?', key);
  return r ? r.value : fallback;
}
export function setSetting(key, value) {
  run('INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, String(value));
}
export function allSettings() {
  const o = {};
  for (const r of q('SELECT key,value FROM app_settings')) o[r.key] = r.value;
  return o;
}

function genNumericId() {
  for (let i = 0; i < 50; i++) {
    const n = 10000000 + Math.floor(Math.random() * 89999999); // 8-digit telegram-like id
    if (!q1('SELECT id FROM users WHERE numeric_id=?', n)) return n;
  }
  return Date.now() % 100000000;
}

export function createUser({ phone, displayName, username = null, isAdmin = false }) {
  const cleanPhone = normalizePhone(phone) || phone;
  const info = run(
    'INSERT INTO users(numeric_id,phone,username,display_name,is_admin,last_seen,created_at) VALUES(?,?,?,?,?,?,?)',
    genNumericId(), cleanPhone, username ? String(username).toLowerCase() : null,
    displayName, isAdmin ? 1 : 0, now(), now(),
  );
  const id = Number(info.lastInsertRowid);
  ensureSavedChat(id);
  const sys = q1('SELECT id FROM chats WHERE is_system=1 LIMIT 1');
  if (sys) {
    run('INSERT OR IGNORE INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)', sys.id, id, 'subscriber', now());
  }
  return getUserById(id);
}
export function getUserById(id) { return id ? q1('SELECT * FROM users WHERE id=?', id) : null; }
export function getUserByPhone(phone) { return phone ? q1('SELECT * FROM users WHERE phone=?', phone) : null; }
export function getUserByUsername(u) { return u ? q1('SELECT * FROM users WHERE lower(username)=lower(?)', u) : null; }

export function ensureSavedChat(userId) {
  let c = q1("SELECT * FROM chats WHERE type='saved' AND created_by=?", userId);
  if (!c) {
    const info = run("INSERT INTO chats(type,title,created_by,created_at) VALUES('saved','Saved Messages',?,?)", userId, now());
    const cid = Number(info.lastInsertRowid);
    run('INSERT INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)', cid, userId, 'owner', now());
    c = q1('SELECT * FROM chats WHERE id=?', cid);
  }
  return c;
}
export function ensureSystemChannel() {
  let c = q1('SELECT * FROM chats WHERE is_system=1 LIMIT 1');
  if (!c) {
    const info = run(
      "INSERT INTO chats(type,title,username,description,is_system,created_at) VALUES('channel','زیرا چت | اطلاعیه‌ها','zirra','کانال رسمی اطلاعیه‌ها و اخبار زیرا چت',1,?)",
      now(),
    );
    c = q1('SELECT * FROM chats WHERE id=?', Number(info.lastInsertRowid));
  }
  return c;
}

function bootstrapAdmin() {
  const phone = normalizePhone(process.env.ADMIN_PHONE || '');
  if (!phone) return null;
  let user = getUserByPhone(phone);
  if (!user) {
    user = createUser({ phone, displayName: process.env.ADMIN_NAME || 'مدیر زیرا چت', username: 'zirachatsadmin', isAdmin: true });
    const sys = ensureSystemChannel();
    run("UPDATE chats SET owner_id=? WHERE id=?", user.id, sys.id);
    run("INSERT INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?) ON CONFLICT(chat_id,user_id) DO UPDATE SET role='owner'", sys.id, user.id, 'owner', now());
    console.log(`[OneGram] Admin created: ${phone} (id ${user.numeric_id})`);
  } else if (!user.is_admin) {
    run('UPDATE users SET is_admin=1 WHERE id=?', user.id);
    user = getUserById(user.id);
  }
  // everyone auto-subscribes to the official announcements channel
  const sys = ensureSystemChannel();
  run('INSERT OR IGNORE INTO chat_members(chat_id,user_id,role,joined_at) SELECT ?,id,?,? FROM users', sys.id, 'subscriber', now());
  return user;
}

export function uploadsDir() {
  const d = process.env.UPLOAD_DIR || './uploads';
  fs.mkdirSync(path.resolve(d), { recursive: true });
  return path.resolve(d);
}

// ─── Audit log + periodic cleanup ─────────────────────────────────────────────
export function audit(actorId, action, target = '', details = '', ip = '') {
  try { run('INSERT INTO audit_logs(actor_id,action,target,details,ip,created_at) VALUES(?,?,?,?,?,?)',
    actorId || null, action, String(target).slice(0, 200), String(details).slice(0, 500), String(ip || '').slice(0, 60), Date.now()); } catch {}
}
export function cleanupExpired() {
  const t = Date.now();
  try {
    run('DELETE FROM otp_codes WHERE consumed=1 OR expires_at<?', t);
    run('DELETE FROM qr_logins WHERE expires_at<?', t);
    run('DELETE FROM call_signals WHERE created_at<?', t - 3600_000);
    run('DELETE FROM stories WHERE created_at<?', t - 24 * 3600_000);
    run('DELETE FROM story_views WHERE story_id NOT IN (SELECT id FROM stories)');
    run('DELETE FROM call_room_signals WHERE created_at<?', t - 3600_000);
    // per-chat auto-delete
    const chats = q('SELECT id, auto_delete_hours FROM chats WHERE auto_delete_hours>0');
    for (const c of chats) {
      const cutoff = t - c.auto_delete_hours * 3600_000;
      const old = q('SELECT id FROM messages WHERE chat_id=? AND created_at<? AND type!=?', c.id, cutoff, 'service');
      for (const m of old) {
        run('DELETE FROM poll_votes WHERE message_id=?', m.id);
        run('DELETE FROM message_reactions WHERE message_id=?', m.id);
      }
      if (old.length) run('DELETE FROM messages WHERE chat_id=? AND created_at<? AND type!=?', c.id, cutoff, 'service');
    }
  } catch (e) { console.error('[cleanup]', e.message); }
}
