'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { FEATURES } = require('./features');
const { uid, now, encryptText } = require('./util');

function openDb(dbPath) {
  const file = dbPath || process.env.DB_PATH || path.join(__dirname, '..', 'data', 'zirahame.db');
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  db.exec(`
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS feature_flags(key TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1, updated_at TEXT);
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, phone TEXT UNIQUE, email TEXT UNIQUE, username TEXT UNIQUE,
  password_hash TEXT, display_name TEXT, bio TEXT DEFAULT '', avatar_path TEXT, role TEXT NOT NULL DEFAULT 'user',
  status TEXT NOT NULL DEFAULT 'active', is_verified INTEGER DEFAULT 0, twofa_secret TEXT, twofa_enabled INTEGER DEFAULT 0,
  privacy_json TEXT DEFAULT '{}', created_at TEXT, last_seen_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT NOT NULL,
  device_name TEXT, ip TEXT, user_agent TEXT, created_at TEXT, last_used_at TEXT, revoked INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS otp_codes(id TEXT PRIMARY KEY, target TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'phone',
  code_hash TEXT NOT NULL, purpose TEXT NOT NULL DEFAULT 'login', attempts INTEGER DEFAULT 0,
  expires_at TEXT NOT NULL, consumed_at TEXT, created_at TEXT, channel TEXT DEFAULT 'sms');
CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY, type TEXT NOT NULL, title TEXT, avatar_path TEXT,
  description TEXT DEFAULT '', username TEXT UNIQUE, owner_id TEXT, invite_code TEXT, invite_expires_at TEXT,
  invite_max_uses INTEGER DEFAULT 0, invite_uses INTEGER DEFAULT 0, settings_json TEXT DEFAULT '{}',
  created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS chat_members(chat_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member',
  muted INTEGER DEFAULT 0, pinned INTEGER DEFAULT 0, archived INTEGER DEFAULT 0, can_send INTEGER DEFAULT 1,
  can_media INTEGER DEFAULT 1, draft TEXT, lock_pin_hash TEXT, joined_at TEXT,
  PRIMARY KEY(chat_id,user_id));
CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY, chat_id TEXT NOT NULL, sender_id TEXT,
  type TEXT NOT NULL DEFAULT 'text', body TEXT DEFAULT '', reply_to_id TEXT, forwarded_from_id TEXT,
  file_id TEXT, payload_json TEXT DEFAULT '{}', scheduled_at TEXT, silent INTEGER DEFAULT 0,
  edited_at TEXT, deleted_at TEXT, deleted_for_all_at TEXT, views_count INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS reactions(message_id TEXT NOT NULL, user_id TEXT NOT NULL, emoji TEXT NOT NULL, created_at TEXT,
  PRIMARY KEY(message_id,user_id,emoji));
CREATE TABLE IF NOT EXISTS message_receipts(message_id TEXT NOT NULL, user_id TEXT NOT NULL,
  delivered_at TEXT, read_at TEXT, PRIMARY KEY(message_id,user_id));
CREATE TABLE IF NOT EXISTS pins(chat_id TEXT NOT NULL, message_id TEXT NOT NULL, pinned_by TEXT, created_at TEXT,
  PRIMARY KEY(chat_id,message_id));
CREATE TABLE IF NOT EXISTS poll_votes(message_id TEXT NOT NULL, user_id TEXT NOT NULL, option_index INTEGER NOT NULL,
  created_at TEXT, PRIMARY KEY(message_id,user_id));
CREATE TABLE IF NOT EXISTS stories(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'text',
  body TEXT DEFAULT '', file_path TEXT, bg TEXT DEFAULT '', payload_json TEXT DEFAULT '{}',
  expires_at TEXT NOT NULL, created_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS story_views(story_id TEXT NOT NULL, user_id TEXT NOT NULL, viewed_at TEXT, PRIMARY KEY(story_id,user_id));
CREATE TABLE IF NOT EXISTS story_reactions(story_id TEXT NOT NULL, user_id TEXT NOT NULL, emoji TEXT, created_at TEXT, PRIMARY KEY(story_id,user_id));
CREATE TABLE IF NOT EXISTS follows(follower_id TEXT NOT NULL, followed_id TEXT NOT NULL, created_at TEXT, PRIMARY KEY(follower_id,followed_id));
CREATE TABLE IF NOT EXISTS posts(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, body TEXT DEFAULT '', media_path TEXT,
  created_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS post_likes(post_id TEXT NOT NULL, user_id TEXT NOT NULL, created_at TEXT, PRIMARY KEY(post_id,user_id));
CREATE TABLE IF NOT EXISTS post_comments(id TEXT PRIMARY KEY, post_id TEXT NOT NULL, user_id TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT);
CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, chat_id TEXT, kind TEXT NOT NULL DEFAULT 'file',
  folder TEXT DEFAULT '', original_name TEXT, stored_name TEXT NOT NULL, mime TEXT, size INTEGER DEFAULT 0,
  share_token TEXT, created_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS bots(id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL, username TEXT UNIQUE,
  token_hash TEXT NOT NULL, webhook_url TEXT DEFAULT '', is_active INTEGER DEFAULT 1, created_at TEXT, last_used_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS bot_logs(id TEXT PRIMARY KEY, bot_id TEXT NOT NULL, direction TEXT NOT NULL, payload_json TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS calls(id TEXT PRIMARY KEY, caller_id TEXT NOT NULL, callee_id TEXT, chat_id TEXT,
  type TEXT NOT NULL DEFAULT 'audio', status TEXT NOT NULL DEFAULT 'ringing', created_at TEXT, answered_at TEXT, ended_at TEXT);
CREATE TABLE IF NOT EXISTS notifications(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'info',
  title TEXT DEFAULT '', body TEXT DEFAULT '', link TEXT DEFAULT '', is_read INTEGER DEFAULT 0, created_at TEXT);
CREATE TABLE IF NOT EXISTS transactions(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'credit',
  amount INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'done', ref TEXT, description TEXT DEFAULT '', created_at TEXT);
CREATE TABLE IF NOT EXISTS subscriptions(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, plan TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', expires_at TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS discount_codes(code TEXT PRIMARY KEY, percent INTEGER NOT NULL, active INTEGER DEFAULT 1, max_uses INTEGER DEFAULT 0, uses INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY, reporter_id TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT NOT NULL,
  reason TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'open', created_at TEXT, resolved_at TEXT, resolved_by TEXT);
CREATE TABLE IF NOT EXISTS audit_logs(id TEXT PRIMARY KEY, actor_id TEXT, action TEXT NOT NULL, entity TEXT DEFAULT '',
  meta_json TEXT DEFAULT '{}', ip TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS workspaces(id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL, created_at TEXT);
CREATE TABLE IF NOT EXISTS workspace_members(workspace_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT DEFAULT 'member', PRIMARY KEY(workspace_id,user_id));
CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, title TEXT NOT NULL, assignee_id TEXT,
  due_at TEXT, done INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS idx_msg_chat ON messages(chat_id, created_at);
CREATE INDEX IF NOT EXISTS idx_receipts_user ON message_receipts(user_id, read_at);
CREATE INDEX IF NOT EXISTS idx_files_owner ON files(owner_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read);
`);
  // seed settings + feature flags (idempotent)
  const getSet = db.prepare('SELECT value FROM settings WHERE key=?');
  const setSet = db.prepare('INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO NOTHING');
  if (!getSet.get('jwt_secret')) setSet.run('jwt_secret', encryptText(require('node:crypto').randomBytes(32).toString('hex')), now());
  if (!getSet.get('app_name')) setSet.run('app_name', 'زیرا همه | ZIRAHAME', now());
  if (!getSet.get('sms_provider')) setSet.run('sms_provider', process.env.SMS_PROVIDER || 'console', now());
  const insFlag = db.prepare('INSERT INTO feature_flags(key,enabled,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO NOTHING');
  for (const f of FEATURES) insFlag.run(f.key, 1, now());
  return db;
}
function getSetting(db, key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
  return row ? row.value : fallback;
}
function setSetting(db, key, value) {
  db.prepare('INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at')
    .run(key, value == null ? '' : String(value), now());
}
function audit(db, actorId, action, entity, meta, ip) {
  try { db.prepare('INSERT INTO audit_logs(id,actor_id,action,entity,meta_json,ip,created_at) VALUES(?,?,?,?,?,?,?)')
    .run(uid('aud_'), actorId || null, action, entity || '', JSON.stringify(meta || {}), ip || '', now()); } catch {}
}
module.exports = { openDb, getSetting, setSetting, audit };
