'use strict';
/**
 * Demo seed (development only): creates owner + 2 demo users with known
 * passwords so you can click around immediately. NEVER run in production.
 * Usage: node scripts/seed-demo.js   (from repo root, backend deps installed)
 */
process.env.NODE_ENV = process.env.NODE_ENV || 'development';
const path = require('node:path');
process.env.DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'backend', 'data', 'zirahame.db');
const { db } = require('../backend/src/core');
const U = require('../backend/src/util');
const C = require('../backend/src/core');

function ensureUser({ phone, username, name, password, role = 'user' }) {
  let u = db.prepare('SELECT * FROM users WHERE username=?').get(username);
  if (u) return u;
  const id = U.uid('usr_');
  db.prepare(`INSERT INTO users(id,phone,username,password_hash,display_name,bio,role,created_at,last_seen_at) VALUES(?,?,?,?,?,?,?,?,?)`)
    .run(id, phone, username, U.hashPassword(password), name, role === 'owner' ? 'مالک سیستم زیرا همه' : 'کاربر آزمایشی زیرا همه', role, U.now(), U.now());
  C.ensureSavedChat(id);
  return db.prepare('SELECT * FROM users WHERE id=?').get(id);
}
const owner = ensureUser({ phone: '09120000001', username: 'owner', name: 'مدیر زیرا همه', password: 'ownerpass123', role: 'owner' });
const ali = ensureUser({ phone: '09120000002', username: 'ali', name: 'علی رضایی', password: 'password123' });
const sara = ensureUser({ phone: '09120000003', username: 'sara', name: 'سارا محمدی', password: 'password123' });
C.setSetting(db, 'installed', '1');
// demo DM + welcome messages (only if empty)
const chat = C.findOrCreateDM(ali.id, sara.id);
const cnt = db.prepare('SELECT COUNT(*) c FROM messages WHERE chat_id=?').get(chat.id).c;
if (cnt === 0) {
  C.createMessage({ chat_id: chat.id, sender_id: ali.id, type: 'text', body: 'سلام سارا 👋 به زیرا همه خوش آمدی!' });
  C.createMessage({ chat_id: chat.id, sender_id: sara.id, type: 'text', body: 'سلام علی! چه پیام‌رسان قشنگی 😍' });
  const gid = U.uid('chat_');
  db.prepare(`INSERT INTO chats(id,type,title,description,username,owner_id,invite_code,settings_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)`)
    .run(gid, 'group', 'تیم زیرا', 'گروه آزمایشی تیم', 'ziragroup', ali.id, U.uid('inv_'), '{}', U.now(), U.now());
  db.prepare('INSERT INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)').run(gid, ali.id, 'owner', U.now());
  db.prepare('INSERT INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)').run(gid, sara.id, 'member', U.now());
  db.prepare('INSERT INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)').run(gid, owner.id, 'admin', U.now());
  C.createMessage({ chat_id: gid, sender_id: ali.id, type: 'text', body: 'به گروه تیم زیرا خوش آمدید 🚀' });
}
console.log('Demo seed ready:');
console.log('  owner  : username=owner  password=ownerpass123  (phone 09120000001)');
console.log('  ali    : username=ali    password=password123   (phone 09120000002)');
console.log('  sara   : username=sara   password=password123   (phone 09120000003)');
