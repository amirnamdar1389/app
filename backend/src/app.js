'use strict';
const express = require('express');
const multer = require('multer');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const C = require('./core');
const realtime = require('./realtime');
const sms = require('./sms');
const { db, err, exception, feat, featureEnabled, authMiddleware, optionalAuth, requireRole } = C;
const U = C.util;

const app = express();
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Chat-Pin');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '8mb' }));

const BLOCKED_EXT = new Set(['.exe', '.sh', '.bat', '.php', '.js', '.html', '.htm', '.asp', '.aspx', '.jsp', '.cmd', '.scr', '.msi']);
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, C.UPLOADS),
    filename: (req, file, cb) => cb(null, U.uid('f_') + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: (Number(process.env.MAX_UPLOAD_MB || 100)) * 1024 * 1024, files: 20 },
  fileFilter: (req, file, cb) => {
    if (BLOCKED_EXT.has(path.extname(file.originalname).toLowerCase())) cb(Object.assign(new Error('پسوند فایل مجاز نیست'), { status: 400 }));
    else cb(null, true);
  },
});
const loginAttempts = new Map();
function rateGuard(key) {
  const now = Date.now(); const arr = (loginAttempts.get(key) || []).filter(t => now - t < 600e3);
  if (arr.length >= 10) return false;
  arr.push(now); loginAttempts.set(key, arr); return true;
}
function auditLog(req, action, entity, meta) { C.audit(db, req.user?.id, action, entity, meta, U.clientIp(req)); }

/* ---------- health / features ---------- */
app.get('/health', (req, res) => res.json({ ok: true, app: 'ZIRAHAME', version: '1.0.0', uptime: process.uptime(), ws_clients: [...realtime.clients.values()].reduce((a, s) => a + s.size, 0) }));
app.get('/features', (req, res) => res.json({
  features: C.FEATURES.map(f => ({ ...f, enabled: featureEnabled(f.key) })),
}));

/* ---------- installer ---------- */
app.get('/install/status', (req, res) => {
  let writable = false; try { fs.accessSync(C.UPLOADS, fs.constants.W_OK); writable = true; } catch {}
  res.json({
    installed: C.isInstalled(),
    checks: { node: process.version, memory_mb: Math.round(process.memoryUsage().rss / 1048576), uploads_writable: writable, database: 'sqlite (PostgreSQL via docker profile)' },
    app_version: '1.0.0',
  });
});
app.post('/install/config', async (req, res) => {
  try {
    if (C.isInstalled() && !req.user) {
      // still allow auth path below
      const h = req.headers.authorization || '';
      if (!h.startsWith('Bearer ')) return err(res, 403, 'already_installed', 'نصب انجام شده است');
    }
    const { app_name, support_email, app_url, domain, sms_provider, sms_api_key, sms_line, sms_template_id } = req.body || {};
    if (app_name) C.setSetting(db, 'app_name', app_name);
    if (support_email) C.setSetting(db, 'support_email', support_email);
    if (app_url) C.setSetting(db, 'app_url', app_url);
    if (domain) C.setSetting(db, 'app_url', domain.startsWith('http') ? domain : 'https://' + domain);
    if (sms_provider) C.setSetting(db, 'sms_provider', sms_provider);
    if (sms_api_key) C.setSetting(db, 'sms_api_key', U.encryptText(String(sms_api_key)));
    if (sms_line !== undefined) C.setSetting(db, 'sms_line', sms_line);
    if (sms_template_id !== undefined) C.setSetting(db, 'sms_template_id', sms_template_id);
    res.json({ ok: true });
  } catch (e) { exception(res, e); }
});
app.post('/install/request-otp', feat('auth.otp_phone'), async (req, res) => {
  try {
    if (C.isInstalled()) return err(res, 403, 'already_installed', 'نصب قبلاً انجام شده است');
    const phone = U.normalizePhone(req.body?.phone);
    if (!U.isValidPhone(phone)) return err(res, 400, 'bad_phone', 'شماره موبایل معتبر نیست');
    const r = await C.requestOtp(phone, 'phone', 'install-owner');
    res.json({ ok: true, ...r });
  } catch (e) { exception(res, e); }
});
app.post('/install/create-owner', feat('auth.otp_phone'), async (req, res) => {
  try {
    if (C.isInstalled()) return err(res, 403, 'already_installed', 'نصب قبلاً انجام شده است');
    const { name, phone: rawPhone, code, username, password, email } = req.body || {};
    const phone = U.normalizePhone(rawPhone);
    if (!name || !phone || !code || !username || !password) return err(res, 400, 'missing', 'همه فیلدها الزامی‌اند');
    if (!U.isValidPhone(phone)) return err(res, 400, 'bad_phone', 'شماره موبایل معتبر نیست');
    if (!U.isValidUsername(username)) return err(res, 400, 'bad_username', 'نام کاربری باید ۳ تا ۳۲ کاراکتر [a-z0-9_] باشد');
    if (String(password).length < 8) return err(res, 400, 'weak_password', 'رمز عبور حداقل ۸ کاراکتر');
    C.verifyOtpCode(phone, 'phone', code, 'install-owner');
    if (db.prepare('SELECT id FROM users WHERE username=? OR phone=?').get(username, phone))
      return err(res, 409, 'exists', 'نام کاربری یا شماره قبلاً ثبت شده');
    const id = U.uid('usr_');
    db.prepare(`INSERT INTO users(id,phone,email,username,password_hash,display_name,role,created_at,last_seen_at)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(id, phone, email || null, username, U.hashPassword(password), name, 'owner', U.now(), U.now());
    C.setSetting(db, 'installed', '1');
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(id);
    C.ensureSavedChat(id);
    auditLog({ user, headers: req.headers, socket: req.socket }, 'owner_created', 'users', { username });
    const { token, sid } = C.createSession(user, req);
    res.status(201).json({ token, session_id: sid, user: U.safeUser(user) });
  } catch (e) { exception(res, e); }
});

/* ---------- auth ---------- */
app.post('/auth/request-otp', feat('auth.otp_phone'), async (req, res) => {
  try {
    const phone = U.normalizePhone(req.body?.phone);
    if (!U.isValidPhone(phone)) return err(res, 400, 'bad_phone', 'شماره موبایل معتبر نیست');
    const r = await C.requestOtp(phone, 'phone', 'login');
    res.json({ ok: true, ...r });
  } catch (e) { exception(res, e); }
});
app.post('/auth/request-email-otp', feat('auth.otp_phone'), async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err(res, 400, 'bad_email', 'ایمیل معتبر نیست');
    const r = await C.requestOtp(email, 'email', 'login');
    res.json({ ok: true, ...r });
  } catch (e) { exception(res, e); }
});
function findOrCreateByPhone(phone, req) {
  let user = db.prepare('SELECT * FROM users WHERE phone=? AND deleted_at IS NULL').get(phone);
  if (user) return { user, isNew: false };
  if (!C.registrationOpen()) throw Object.assign(new Error('ثبت‌نام جدید بسته است'), { status: 403, code: 'registration_closed' });
  const id = U.uid('usr_');
  const username = 'u_' + id.slice(4, 12);
  db.prepare(`INSERT INTO users(id,phone,username,display_name,role,created_at,last_seen_at) VALUES(?,?,?,?,?,?,?)`)
    .run(id, phone, username, 'کاربر زیرا', 'user', U.now(), U.now());
  C.ensureSavedChat(id);
  user = db.prepare('SELECT * FROM users WHERE id=?').get(id);
  auditLog(req, 'user_registered_otp', 'users', { phone });
  return { user, isNew: true };
}
app.post('/auth/verify-otp', feat('auth.otp_phone'), async (req, res) => {
  try {
    const { phone: rawPhone, email: rawEmail, code, display_name, username } = req.body || {};
    if (!code) return err(res, 400, 'missing_code', 'کد تأیید الزامی است');
    let user, isNew = false;
    if (rawEmail) {
      const email = String(rawEmail).trim().toLowerCase();
      C.verifyOtpCode(email, 'email', code, 'login');
      user = db.prepare('SELECT * FROM users WHERE email=? AND deleted_at IS NULL').get(email);
      if (!user) {
        if (!C.registrationOpen()) return err(res, 403, 'registration_closed', 'ثبت‌نام بسته است');
        const id = U.uid('usr_');
        db.prepare(`INSERT INTO users(id,email,username,display_name,role,created_at,last_seen_at) VALUES(?,?,?,?,?,?,?)`)
          .run(id, email, 'u_' + id.slice(4, 12), display_name || 'کاربر زیرا', 'user', U.now(), U.now());
        C.ensureSavedChat(id);
        user = db.prepare('SELECT * FROM users WHERE id=?').get(id); isNew = true;
      }
    } else {
      const phone = U.normalizePhone(rawPhone);
      if (!U.isValidPhone(phone)) return err(res, 400, 'bad_phone', 'شماره موبایل معتبر نیست');
      C.verifyOtpCode(phone, 'phone', code, 'login');
      ({ user, isNew } = findOrCreateByPhone(phone, req));
    }
    if (display_name) db.prepare('UPDATE users SET display_name=? WHERE id=?').run(String(display_name).slice(0, 80), user.id);
    if (username) {
      if (!U.isValidUsername(username)) return err(res, 400, 'bad_username', 'نام کاربری نامعتبر');
      const taken = db.prepare('SELECT id FROM users WHERE username=? AND id!=?').get(username, user.id);
      if (taken) return err(res, 409, 'username_taken', 'نام کاربری گرفته شده');
      db.prepare('UPDATE users SET username=? WHERE id=?').run(username, user.id);
    }
    user = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
    if (user.twofa_enabled && !req.body.totp_code) {
      return res.json({ is_new: isNew, twofa_required: true, challenge_token: C.signToken({ sub: user.id, twofa: true }, 300) });
    }
    const out = await new Promise((resolve) => { resolve(null); });
    const { token, sid } = C.createSession(user, req);
    res.json({ token, session_id: sid, is_new: isNew, user: U.safeUser(user) });
  } catch (e) { exception(res, e); }
});
app.post('/auth/register', feat('auth.register'), async (req, res) => {
  try {
    const { phone: rawPhone, email, password, display_name, username } = req.body || {};
    if (!display_name || !username) return err(res, 400, 'missing', 'نام و نام کاربری الزامی‌اند');
    if (!U.isValidUsername(username)) return err(res, 400, 'bad_username', 'نام کاربری نامعتبر');
    if (db.prepare('SELECT id FROM users WHERE username=?').get(username)) return err(res, 409, 'username_taken', 'نام کاربری گرفته شده');
    const phone = rawPhone ? U.normalizePhone(rawPhone) : null;
    if (phone && !U.isValidPhone(phone)) return err(res, 400, 'bad_phone', 'شماره موبایل معتبر نیست');
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err(res, 400, 'bad_email', 'ایمیل معتبر نیست');
    if (password && String(password).length < 8) return err(res, 400, 'weak_password', 'رمز عبور حداقل ۸ کاراکتر');
    if (!phone && !email) return err(res, 400, 'missing_contact', 'موبایل یا ایمیل الزامی است');
    if (!C.registrationOpen()) return err(res, 403, 'registration_closed', 'ثبت‌نام بسته است');
    if (phone) C.verifyOtpCode(phone, 'phone', req.body.otp_code || '', 'login');
    if (phone && db.prepare('SELECT id FROM users WHERE phone=?').get(phone)) return err(res, 409, 'phone_taken', 'این شماره ثبت شده؛ وارد شوید');
    if (email && db.prepare('SELECT id FROM users WHERE email=?').get(email)) return err(res, 409, 'email_taken', 'این ایمیل ثبت شده');
    const id = U.uid('usr_');
    db.prepare(`INSERT INTO users(id,phone,email,username,password_hash,display_name,role,created_at,last_seen_at) VALUES(?,?,?,?,?,?,?,?,?)`)
      .run(id, phone, email || null, username, password ? U.hashPassword(password) : null, String(display_name).slice(0, 80), 'user', U.now(), U.now());
    C.ensureSavedChat(id);
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(id);
    const { token, sid } = C.createSession(user, req);
    res.status(201).json({ token, session_id: sid, user: U.safeUser(user) });
  } catch (e) { exception(res, e); }
});
app.post('/auth/login', feat('auth.email_password'), async (req, res) => {
  try {
    const idf = String(req.body?.phone || req.body?.email || req.body?.username || '').trim();
    if (!idf || !req.body?.password) return err(res, 400, 'missing', 'شناسه و رمز عبور الزامی است');
    const key = `login:${U.clientIp(req)}:${idf}`;
    if (!rateGuard(key)) return err(res, 429, 'rate_limit', 'تلاش بیش از حد؛ بعداً تلاش کنید');
    const phone = U.normalizePhone(idf);
    const user = db.prepare('SELECT * FROM users WHERE (phone=? OR email=? OR username=?) AND deleted_at IS NULL')
      .get(phone, idf.toLowerCase(), idf);
    if (!user || !U.verifyPassword(req.body.password, user.password_hash)) return err(res, 401, 'bad_credentials', 'شناسه یا رمز عبور اشتباه است');
    if (user.status === 'banned') return err(res, 403, 'banned', 'حساب مسدود است');
    if (user.twofa_enabled && !req.body.totp_code)
      return res.json({ twofa_required: true, challenge_token: C.signToken({ sub: user.id, twofa: true }, 300) });
    if (user.twofa_enabled && !U.verifyTotp(req.body.totp_code, U.decryptText(user.twofa_secret)))
      return err(res, 401, 'totp_wrong', 'کد دومرحله‌ای اشتباه است');
    const { token, sid } = C.createSession(user, req);
    res.json({ token, session_id: sid, user: U.safeUser(user) });
  } catch (e) { exception(res, e); }
});
app.post('/auth/twofa/verify', async (req, res) => {
  try {
    const payload = U.verifyJwt(req.body?.challenge_token || '', C.jwtSecret);
    if (!payload?.twofa) return err(res, 401, 'bad_challenge', 'نشست تأیید نامعتبر است');
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(payload.sub);
    if (!user || !U.verifyTotp(req.body?.code, U.decryptText(user.twofa_secret))) return err(res, 401, 'totp_wrong', 'کد اشتباه است');
    const { token, sid } = C.createSession(user, req);
    res.json({ token, session_id: sid, user: U.safeUser(user) });
  } catch (e) { exception(res, e); }
});
app.post('/auth/logout', authMiddleware, (req, res) => {
  db.prepare('UPDATE sessions SET revoked=1 WHERE id=?').run(req.sessionId);
  res.json({ ok: true });
});
/* 2FA management */
app.post('/me/2fa/setup', authMiddleware, feat('auth.twofa'), (req, res) => {
  const { secret } = U.totpCode();
  db.prepare('UPDATE users SET twofa_secret=? WHERE id=?').run(U.encryptText(secret), req.user.id);
  const otpauth = `otpauth://totp/ZIRAHAME:${req.user.username || req.user.id}?secret=${secret}&issuer=ZIRAHAME`;
  res.json({ secret, otpauth });
});
app.post('/me/2fa/enable', authMiddleware, feat('auth.twofa'), (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (!U.verifyTotp(req.body?.code, U.decryptText(user.twofa_secret))) return err(res, 401, 'totp_wrong', 'کد اشتباه است');
  db.prepare('UPDATE users SET twofa_enabled=1 WHERE id=?').run(user.id);
  auditLog(req, 'twofa_enabled', 'users', {});
  res.json({ ok: true });
});
app.post('/me/2fa/disable', authMiddleware, feat('auth.twofa'), (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (user.password_hash && !U.verifyPassword(req.body?.password || '', user.password_hash)) return err(res, 401, 'bad_password', 'رمز عبور اشتباه است');
  db.prepare('UPDATE users SET twofa_enabled=0, twofa_secret=NULL WHERE id=?').run(user.id);
  auditLog(req, 'twofa_disabled', 'users', {});
  res.json({ ok: true });
});
app.post('/auth/reset-password', feat('auth.password_reset'), async (req, res) => {
  try {
    const phone = U.normalizePhone(req.body?.phone);
    if (!U.isValidPhone(phone)) return err(res, 400, 'bad_phone', 'شماره معتبر نیست');
    C.verifyOtpCode(phone, 'phone', req.body?.code || '', 'login');
    if (String(req.body?.new_password || '').length < 8) return err(res, 400, 'weak_password', 'رمز حداقل ۸ کاراکتر');
    const user = db.prepare('SELECT * FROM users WHERE phone=?').get(phone);
    if (!user) return err(res, 404, 'not_found', 'کاربری با این شماره نیست');
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(U.hashPassword(req.body.new_password), user.id);
    db.prepare('UPDATE sessions SET revoked=1 WHERE user_id=?').run(user.id);
    res.json({ ok: true });
  } catch (e) { exception(res, e); }
});

/* ---------- users / profile / sessions ---------- */
const safeMe = (u) => ({ ...U.safeUser(u), avatar_url: u.avatar_path ? `/api/files/avatar/${u.id}` : null, profile_url: `/u/${u.username}` });
app.get('/me', authMiddleware, (req, res) => res.json({ user: safeMe(req.user) }));
app.patch('/me', authMiddleware, async (req, res) => {
  const { display_name, bio, username, email } = req.body || {};
  if (username && username !== req.user.username) {
    if (!U.isValidUsername(username)) return err(res, 400, 'bad_username', 'نام کاربری نامعتبر');
    if (db.prepare('SELECT id FROM users WHERE username=? AND id!=?').get(username, req.user.id)) return err(res, 409, 'username_taken', 'گرفته شده');
    db.prepare('UPDATE users SET username=? WHERE id=?').run(username, req.user.id);
  }
  if (display_name !== undefined) db.prepare('UPDATE users SET display_name=? WHERE id=?').run(String(display_name).slice(0, 80), req.user.id);
  if (bio !== undefined) db.prepare('UPDATE users SET bio=? WHERE id=?').run(String(bio).slice(0, 300), req.user.id);
  if (email !== undefined && email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) db.prepare('UPDATE users SET email=? WHERE id=?').run(email.toLowerCase(), req.user.id);
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  realtime.sendToUsers(C.memberIds ? [] : [], 'noop', {}); // presence fan-out below
  res.json({ user: safeMe(user) });
});
app.post('/me/avatar', authMiddleware, upload.single('file'), (req, res) => {
  if (!req.file) return err(res, 400, 'no_file', 'فایلی ارسال نشد');
  db.prepare('UPDATE users SET avatar_path=? WHERE id=?').run(req.file.filename, req.user.id);
  res.json({ ok: true, avatar_url: `/api/files/avatar/${req.user.id}` });
});
app.patch('/me/privacy', authMiddleware, feat('account.privacy'), (req, res) => {
  const allowed = ['everyone', 'contacts', 'nobody'];
  const p = { ...(U.parseJson(req.user.privacy_json, {})), ...(req.body || {}) };
  for (const k of ['last_seen', 'profile_photo', 'phone']) if (p[k] && !allowed.includes(p[k])) delete p[k];
  db.prepare('UPDATE users SET privacy_json=? WHERE id=?').run(JSON.stringify(p), req.user.id);
  res.json({ privacy: p });
});
app.patch('/me/presence', authMiddleware, (req, res) => {
  const status = ['online', 'busy', 'dnd'].includes(req.body?.status) ? req.body.status : 'online';
  db.prepare(`INSERT INTO user_presence(user_id,status,hide_last_seen,updated_at) VALUES(?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET status=excluded.status, hide_last_seen=excluded.hide_last_seen, updated_at=excluded.updated_at`)
    .run(req.user.id, status, req.body?.hide_last_seen ? 1 : 0, U.now());
  res.json({ ok: true, status });
});
app.get('/me/sessions', authMiddleware, feat('account.sessions'), (req, res) => {
  const rows = db.prepare('SELECT id,device_name,ip,user_agent,created_at,last_used_at FROM sessions WHERE user_id=? AND revoked=0 ORDER BY last_used_at DESC').all(req.user.id)
    .map(s => ({ ...s, current: s.id === req.sessionId }));
  res.json({ sessions: rows });
});
app.delete('/me/sessions/:id', authMiddleware, feat('account.sessions'), (req, res) => {
  db.prepare('UPDATE sessions SET revoked=1 WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});
app.post('/me/sessions/revoke-others', authMiddleware, feat('account.sessions'), (req, res) => {
  db.prepare('UPDATE sessions SET revoked=1 WHERE user_id=? AND id!=?').run(req.user.id, req.sessionId);
  res.json({ ok: true });
});
app.get('/me/export', authMiddleware, feat('account.export_data'), (req, res) => {
  const uid2 = req.user.id;
  const data = {
    exported_at: U.now(), user: U.safeUser(req.user),
    messages: db.prepare('SELECT * FROM messages WHERE sender_id=?').all(uid2),
    memberships: db.prepare('SELECT * FROM chat_members WHERE user_id=?').all(uid2),
    files: db.prepare('SELECT id,kind,folder,original_name,mime,size,created_at FROM files WHERE owner_id=?').all(uid2),
    transactions: db.prepare('SELECT * FROM transactions WHERE user_id=?').all(uid2),
    posts: db.prepare('SELECT * FROM posts WHERE user_id=?').all(uid2),
    notifications: db.prepare('SELECT * FROM notifications WHERE user_id=?').all(uid2),
  };
  res.setHeader('Content-Disposition', 'attachment; filename="zirahame-export.json"');
  res.json(data);
});
app.delete('/me', authMiddleware, feat('account.delete_self'), (req, res) => {
  const user = req.user;
  if (user.password_hash && req.body?.password && !U.verifyPassword(req.body.password, user.password_hash))
    return err(res, 401, 'bad_password', 'رمز عبور اشتباه است');
  db.prepare("UPDATE users SET deleted_at=?, status='deleted', phone=NULL, email=NULL, username=?, display_name='کاربر حذف‌شده', avatar_path=NULL, bio='' WHERE id=?")
    .run(U.now(), 'deleted_' + user.id.slice(4, 12), user.id);
  db.prepare('UPDATE sessions SET revoked=1 WHERE user_id=?').run(user.id);
  auditLog(req, 'account_deleted', 'users', {});
  res.json({ ok: true });
});
app.get('/users/:id', optionalAuth, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE (id=? OR username=?) AND deleted_at IS NULL').get(req.params.id, req.params.id);
  if (!u) return err(res, 404, 'not_found', 'کاربر یافت نشد');
  const follows = db.prepare('SELECT COUNT(*) c FROM follows WHERE followed_id=?').get(u.id).c;
  const following = db.prepare('SELECT COUNT(*) c FROM follows WHERE follower_id=?').get(u.id).c;
  const isFollowing = req.user ? !!db.prepare('SELECT 1 FROM follows WHERE follower_id=? AND followed_id=?').get(req.user.id, u.id) : false;
  res.json({ user: { ...C.publicUser(u), followers_count: follows, following_count: following, is_following: isFollowing } });
});
app.get('/users', optionalAuth, (req, res) => {
  const q = String(req.query.q || '').trim();
  let rows;
  if (q) {
    const like = `%${q}%`;
    rows = db.prepare(`SELECT * FROM users WHERE deleted_at IS NULL AND role!='bot' AND (display_name LIKE ? OR username LIKE ? OR phone=?) ORDER BY (username=?) DESC, display_name LIMIT 30`)
      .all(like, like, q, q);
  } else {
    rows = db.prepare("SELECT * FROM users WHERE deleted_at IS NULL AND id!=? AND role!='bot' ORDER BY display_name LIMIT 50").all(req.user?.id || '');
  }
  res.json({ users: rows.map(u => C.publicUser(u)) });
});
app.post('/users/:id/follow', authMiddleware, feat('social.follow'), (req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!target) return err(res, 404, 'not_found', 'یافت نشد');
  if (target.id === req.user.id) return err(res, 400, 'self', 'خودتان را نمی‌توانید دنبال کنید');
  db.prepare('INSERT OR IGNORE INTO follows(follower_id,followed_id,created_at) VALUES(?,?,?)').run(req.user.id, target.id, U.now());
  C.notify(target.id, 'follow', 'دنبال‌کننده جدید', `${req.user.display_name} شما را دنبال کرد`, `/u/${req.user.username}`);
  res.json({ ok: true });
});
app.delete('/users/:id/follow', authMiddleware, feat('social.follow'), (req, res) => {
  db.prepare('DELETE FROM follows WHERE follower_id=? AND followed_id=?').run(req.user.id, req.params.id);
  res.json({ ok: true });
});
app.post('/reports', authMiddleware, feat('reports.moderation'), (req, res) => {
  const { target_type, target_id, reason } = req.body || {};
  if (!target_type || !target_id) return err(res, 400, 'missing', 'هدف گزارش الزامی است');
  const id = U.uid('rep_');
  db.prepare('INSERT INTO reports(id,reporter_id,target_type,target_id,reason,created_at) VALUES(?,?,?,?,?,?)')
    .run(id, req.user.id, target_type, target_id, String(reason || '').slice(0, 500), U.now());
  res.status(201).json({ id, ok: true });
});
/* notifications */
app.get('/notifications', authMiddleware, (req, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 100').all(req.user.id);
  res.json({ notifications: rows, unread: rows.filter(n => !n.is_read).length });
});
app.post('/notifications/read-all', authMiddleware, (req, res) => {
  db.prepare('UPDATE notifications SET is_read=1 WHERE user_id=?').run(req.user.id);
  res.json({ ok: true });
});
app.post('/notifications/:id/read', authMiddleware, (req, res) => {
  db.prepare('UPDATE notifications SET is_read=1 WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});
/* push subscription stub-store (WebPush requires VAPID keys; stored for sender worker) */
app.post('/push/subscribe', authMiddleware, (req, res) => {
  C.setSetting(db, 'push_' + req.user.id, JSON.stringify(req.body || {}));
  res.json({ ok: true, note: 'اشتراک Push ذخیره شد؛ ارسال نیازمند کلید VAPID در تنظیمات است' });
});

/* ---------- chats ---------- */
function createGroupChannel(req, res, type) {
  const { title, description = '', username, member_ids = [], is_public = false } = req.body || {};
  if (!title) return err(res, 400, 'missing_title', 'عنوان الزامی است');
  if (username && !U.isValidUsername(username)) return err(res, 400, 'bad_username', 'نام کاربری عمومی نامعتبر');
  if (username && db.prepare('SELECT id FROM chats WHERE username=?').get(username)) return err(res, 409, 'username_taken', 'این آدرس گرفته شده');
  const id = U.uid('chat_');
  const invite = U.uid('inv_');
  db.prepare(`INSERT INTO chats(id,type,title,description,username,owner_id,invite_code,settings_json,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).run(id, type, String(title).slice(0, 120), String(description).slice(0, 500), is_public ? (username || null) : (username || null), req.user.id, invite, JSON.stringify({ topics: [] }), U.now(), U.now());
  db.prepare('INSERT INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)').run(id, req.user.id, 'owner', U.now());
  for (const mid of new Set(member_ids)) {
    if (mid === req.user.id || !db.prepare('SELECT id FROM users WHERE id=?').get(mid)) continue;
    db.prepare('INSERT OR IGNORE INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)').run(id, mid, 'member', U.now());
    C.notify(mid, 'chat_invite', type === 'channel' ? 'عضویت در کانال' : 'دعوت به گروه', `به «${title}» اضافه شدید`, `/chat/${id}`);
  }
  const chat = db.prepare('SELECT * FROM chats WHERE id=?').get(id);
  C.createMessage({ chat_id: id, sender_id: null, type: 'system', body: type === 'channel' ? 'کانال ساخته شد' : 'گروه ساخته شد', payload: { system: true } });
  res.status(201).json({ chat: C.serializeChat(chat, req.user.id) });
}
app.post('/chats/dm', authMiddleware, feat('chat.private'), (req, res) => {
  const otherId = req.body?.user_id;
  if (!otherId || otherId === req.user.id) return err(res, 400, 'bad_user', 'کاربر معتبر نیست');
  if (!db.prepare('SELECT id FROM users WHERE id=? AND deleted_at IS NULL').get(otherId)) return err(res, 404, 'not_found', 'کاربر یافت نشد');
  const chat = C.findOrCreateDM(req.user.id, otherId);
  res.json({ chat: C.serializeChat(chat, req.user.id) });
});
app.post('/chats/saved', authMiddleware, feat('chat.saved'), (req, res) => {
  res.json({ chat: C.serializeChat(C.ensureSavedChat(req.user.id), req.user.id) });
});
app.post('/chats/group', authMiddleware, feat('chat.group'), async (req, res) => { try { createGroupChannel(req, res, 'group'); } catch (e) { exception(res, e); } });
app.post('/chats/channel', authMiddleware, feat('chat.channel'), async (req, res) => { try { createGroupChannel(req, res, 'channel'); } catch (e) { exception(res, e); } });
app.get('/chats', authMiddleware, (req, res) => {
  const folder = String(req.query.folder || 'all');
  let rows = db.prepare(`SELECT c.* FROM chats c JOIN chat_members m ON m.chat_id=c.id WHERE m.user_id=? ORDER BY c.updated_at DESC`).all(req.user.id);
  let list = rows.map(c => C.serializeChat(c, req.user.id));
  if (folder === 'unread') list = list.filter(c => c.unread_count > 0);
  else if (folder === 'archived') list = list.filter(c => c.archived);
  else if (folder === 'groups') list = list.filter(c => c.type === 'group');
  else if (folder === 'channels') list = list.filter(c => c.type === 'channel');
  else list = list.filter(c => !c.archived);
  list.sort((a, b) => (b.pinned - a.pinned) || (new Date(b.updated_at) - new Date(a.updated_at)));
  res.json({ chats: list, unread_total: list.reduce((a, c) => a + c.unread_count, 0) });
});
app.get('/chats/:id', authMiddleware, (req, res) => {
  const chat = db.prepare('SELECT * FROM chats WHERE id=?').get(req.params.id);
  if (!chat) return err(res, 404, 'not_found', 'گفتگو یافت نشد');
  if (!C.requireMember(req, res, chat.id)) return;
  res.json({ chat: C.serializeChat(chat, req.user.id) });
});
app.patch('/chats/:id', authMiddleware, (req, res) => {
  const chat = db.prepare('SELECT * FROM chats WHERE id=?').get(req.params.id);
  if (!chat) return err(res, 404, 'not_found', 'یافت نشد');
  const m = C.membership(chat.id, req.user.id);
  if (!m || !['owner', 'admin'].includes(m.role)) return err(res, 403, 'forbidden', 'فقط مدیر/مالک');
  const { title, description, username } = req.body || {};
  if (username !== undefined && username && db.prepare('SELECT id FROM chats WHERE username=? AND id!=?').get(username, chat.id))
    return err(res, 409, 'username_taken', 'گرفته شده');
  db.prepare('UPDATE chats SET title=?, description=?, username=?, updated_at=? WHERE id=?')
    .run(title ?? chat.title, description ?? chat.description, username !== undefined ? (username || null) : chat.username, U.now(), chat.id);
  res.json({ chat: C.serializeChat(db.prepare('SELECT * FROM chats WHERE id=?').get(chat.id), req.user.id) });
});
app.get('/chats/:id/members', authMiddleware, (req, res) => {
  if (!C.requireMember(req, res, req.params.id)) return;
  const rows = db.prepare('SELECT u.*, m.role, m.can_send, m.can_media, m.muted, m.joined_at FROM chat_members m JOIN users u ON u.id=m.user_id WHERE m.chat_id=? ORDER BY m.role, u.display_name').all(req.params.id);
  res.json({ members: rows.map(({ password_hash, twofa_secret, ...u }) => ({ ...C.publicUser(u), role: u.role, can_send: !!u.can_send, joined_at: u.joined_at })) });
});
app.post('/chats/:id/members', authMiddleware, (req, res) => {
  const chat = db.prepare('SELECT * FROM chats WHERE id=?').get(req.params.id);
  if (!C.requireMember(req, res, req.params.id)) return;
  const m = C.membership(chat.id, req.user.id);
  if (chat.type === 'channel' && !['owner', 'admin'].includes(m.role)) return err(res, 403, 'forbidden', 'فقط مدیر کانال');
  let targetId = req.body?.user_id;
  if (!targetId && req.body?.username) {
    const u = db.prepare('SELECT id FROM users WHERE username=?').get(req.body.username);
    targetId = u?.id;
  }
  if (!targetId || !db.prepare('SELECT id FROM users WHERE id=?').get(targetId)) return err(res, 404, 'user_not_found', 'کاربر یافت نشد');
  db.prepare('INSERT OR IGNORE INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)').run(chat.id, targetId, 'member', U.now());
  C.createMessage({ chat_id: chat.id, sender_id: null, type: 'system', body: 'عضو جدید اضافه شد', payload: { user_id: targetId } });
  C.notify(targetId, 'chat_invite', 'افزوده شدن به گفتگو', chat.title || '', `/chat/${chat.id}`);
  res.json({ ok: true });
});
app.patch('/chats/:id/members/:userId', authMiddleware, (req, res) => {
  const my = C.membership(req.params.id, req.user.id);
  if (!my || !['owner', 'admin'].includes(my.role)) return err(res, 403, 'forbidden', 'فقط مدیر');
  const target = C.membership(req.params.id, req.params.userId);
  if (!target) return err(res, 404, 'not_member', 'عضو نیست');
  if (target.role === 'owner') return err(res, 403, 'owner_protected', 'مالک قابل تغییر نیست');
  const { role, can_send, can_media } = req.body || {};
  if (role) db.prepare('UPDATE chat_members SET role=? WHERE chat_id=? AND user_id=?').run(role, req.params.id, req.params.userId);
  if (can_send !== undefined) db.prepare('UPDATE chat_members SET can_send=? WHERE chat_id=? AND user_id=?').run(can_send ? 1 : 0, req.params.id, req.params.userId);
  if (can_media !== undefined) db.prepare('UPDATE chat_members SET can_media=? WHERE chat_id=? AND user_id=?').run(can_media ? 1 : 0, req.params.id, req.params.userId);
  res.json({ ok: true });
});
app.delete('/chats/:id/members/:userId', authMiddleware, (req, res) => {
  const my = C.membership(req.params.id, req.user.id);
  const self = req.params.userId === req.user.id;
  if (!self && (!my || !['owner', 'admin'].includes(my.role))) return err(res, 403, 'forbidden', 'فقط مدیر');
  const target = C.membership(req.params.id, req.params.userId);
  if (target?.role === 'owner' && !self) return err(res, 403, 'owner_protected', 'مالک را نمی‌توان حذف کرد');
  db.prepare('DELETE FROM chat_members WHERE chat_id=? AND user_id=?').run(req.params.id, req.params.userId);
  if (!self) C.createMessage({ chat_id: req.params.id, sender_id: null, type: 'system', body: 'عضو حذف شد', payload: { user_id: req.params.userId } });
  res.json({ ok: true });
});
app.post('/chats/:id/join', authMiddleware, (req, res) => {
  const chat = db.prepare('SELECT * FROM chats WHERE id=? OR username=?').get(req.params.id, req.params.id);
  if (!chat || !['group', 'channel'].includes(chat.type)) return err(res, 404, 'not_found', 'یافت نشد');
  if (chat.invite_code && req.body?.code && req.body.code !== chat.invite_code) return err(res, 403, 'bad_invite', 'کد دعوت نامعتبر');
  db.prepare('INSERT OR IGNORE INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)').run(chat.id, req.user.id, 'member', U.now());
  res.json({ chat: C.serializeChat(chat, req.user.id) });
});
app.get('/chats/:id/invite', authMiddleware, feat('group.invite_links'), (req, res) => {
  const chat = db.prepare('SELECT * FROM chats WHERE id=?').get(req.params.id);
  if (!chat) return err(res, 404, 'not_found', 'یافت نشد');
  const m = C.membership(chat.id, req.user.id);
  if (!m || !['owner', 'admin'].includes(m.role)) return err(res, 403, 'forbidden', 'فقط مدیر');
  if (req.query.reset === '1') { db.prepare('UPDATE chats SET invite_code=?, invite_uses=0 WHERE id=?').run(U.uid('inv_'), chat.id); }
  const fresh = db.prepare('SELECT * FROM chats WHERE id=?').get(chat.id);
  res.json({ code: fresh.invite_code, link: `${C.getSetting(db, 'app_url', '')}/join/${fresh.invite_code}`, uses: fresh.invite_uses, max_uses: fresh.invite_max_uses, expires_at: fresh.invite_expires_at });
});
app.post('/join/:code', authMiddleware, (req, res) => {
  const chat = db.prepare('SELECT * FROM chats WHERE invite_code=?').get(req.params.code);
  if (!chat) return err(res, 404, 'not_found', 'لینک دعوت نامعتبر');
  if (chat.invite_expires_at && new Date(chat.invite_expires_at) < new Date()) return err(res, 403, 'invite_expired', 'لینک دعوت منقضی شده');
  if (chat.invite_max_uses > 0 && chat.invite_uses >= chat.invite_max_uses) return err(res, 403, 'invite_exhausted', 'سقف استفاده از لینک دعوت پر شده');
  db.prepare('INSERT OR IGNORE INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)').run(chat.id, req.user.id, 'member', U.now());
  db.prepare('UPDATE chats SET invite_uses=invite_uses+1 WHERE id=?').run(chat.id);
  res.json({ chat: C.serializeChat(chat, req.user.id) });
});
app.post('/chats/:id/prefs', authMiddleware, (req, res) => {
  const m = C.requireMember(req, res, req.params.id); if (!m) return;
  const { muted, pinned, archived, draft, mark_unread } = req.body || {};
  if (muted !== undefined) db.prepare('UPDATE chat_members SET muted=? WHERE chat_id=? AND user_id=?').run(muted ? 1 : 0, req.params.id, req.user.id);
  if (pinned !== undefined) db.prepare('UPDATE chat_members SET pinned=? WHERE chat_id=? AND user_id=?').run(pinned ? 1 : 0, req.params.id, req.user.id);
  if (archived !== undefined) db.prepare('UPDATE chat_members SET archived=? WHERE chat_id=? AND user_id=?').run(archived ? 1 : 0, req.params.id, req.user.id);
  if (draft !== undefined) db.prepare('UPDATE chat_members SET draft=? WHERE chat_id=? AND user_id=?').run(draft ? String(draft).slice(0, 2000) : null, req.params.id, req.user.id);
  if (mark_unread) db.prepare('UPDATE message_receipts SET read_at=NULL WHERE user_id=? AND message_id IN (SELECT id FROM messages WHERE chat_id=?)').run(req.user.id, req.params.id);
  res.json({ chat: C.serializeChat(db.prepare('SELECT * FROM chats WHERE id=?').get(req.params.id), req.user.id) });
});
app.post('/chats/:id/lock', authMiddleware, feat('chat.lock'), (req, res) => {
  if (!C.requireMember(req, res, req.params.id)) return;
  const pin = String(req.body?.pin || '');
  if (!/^\d{4,8}$/.test(pin)) return err(res, 400, 'bad_pin', 'PIN باید ۴ تا ۸ رقم باشد');
  db.prepare('UPDATE chat_members SET lock_pin_hash=? WHERE chat_id=? AND user_id=?').run(U.sha256(pin), req.params.id, req.user.id);
  res.json({ ok: true });
});
app.delete('/chats/:id/lock', authMiddleware, feat('chat.lock'), (req, res) => {
  if (!C.requireMember(req, res, req.params.id)) return;
  db.prepare('UPDATE chat_members SET lock_pin_hash=NULL WHERE chat_id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});
app.post('/chats/:id/unlock', authMiddleware, feat('chat.lock'), (req, res) => {
  const m = C.requireMember(req, res, req.params.id); if (!m) return;
  if (m.lock_pin_hash && m.lock_pin_hash !== U.sha256(String(req.body?.pin || ''))) return err(res, 403, 'wrong_pin', 'PIN اشتباه است');
  res.json({ ok: true, chat: C.serializeChat(db.prepare('SELECT * FROM chats WHERE id=?').get(req.params.id), req.user.id) });
});
app.get('/chats/:id/stats', authMiddleware, (req, res) => {
  const chat = db.prepare('SELECT * FROM chats WHERE id=?').get(req.params.id);
  if (!chat || !C.requireMember(req, res, chat.id)) return;
  const counts = db.prepare('SELECT COUNT(*) messages, COALESCE(SUM(views_count),0) views FROM messages WHERE chat_id=?').get(chat.id);
  const top = db.prepare(`SELECT u.display_name, COUNT(*) c FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.chat_id=? GROUP BY m.sender_id ORDER BY c DESC LIMIT 5`).all(chat.id);
  res.json({ members: C.memberIds(chat.id).length, messages: counts.messages, views: counts.views, top_senders: top, type: chat.type });
});
app.get('/chats/:id/topics', authMiddleware, (req, res) => {
  const chat = db.prepare('SELECT * FROM chats WHERE id=?').get(req.params.id);
  if (!chat || !C.requireMember(req, res, chat.id)) return;
  res.json({ topics: U.parseJson(chat.settings_json, {}).topics || [] });
});
app.post('/chats/:id/topics', authMiddleware, feat('group.topics'), (req, res) => {
  const chat = db.prepare('SELECT * FROM chats WHERE id=?').get(req.params.id);
  if (!chat || !C.requireMember(req, res, chat.id)) return;
  const m = C.membership(chat.id, req.user.id);
  if (!['owner', 'admin'].includes(m.role)) return err(res, 403, 'forbidden', 'فقط مدیر');
  const s = U.parseJson(chat.settings_json, {}); s.topics = s.topics || [];
  const topic = { id: U.uid('topic_'), title: String(req.body?.title || '').slice(0, 80), created_at: U.now() };
  if (!topic.title) return err(res, 400, 'missing', 'عنوان موضوع الزامی است');
  s.topics.push(topic);
  db.prepare('UPDATE chats SET settings_json=? WHERE id=?').run(JSON.stringify(s), chat.id);
  res.status(201).json({ topic, topics: s.topics });
});

/* ---------- messages ---------- */
function checkChatLock(req, res, chatId) {
  const m = C.membership(chatId, req.user.id);
  if (m?.lock_pin_hash) {
    const pin = req.headers['x-chat-pin'];
    if (!pin || U.sha256(String(pin)) !== m.lock_pin_hash) { err(res, 403, 'chat_locked', 'این گفتگو قفل است؛ PIN لازم است'); return false; }
  }
  return true;
}
function canPost(chat, m) {
  if (chat.type === 'bot' || chat.type === 'saved' || chat.type === 'dm') return true;
  if (chat.type === 'channel') return ['owner', 'admin'].includes(m.role);
  return m.can_send === 1 || ['owner', 'admin'].includes(m.role);
}
function fireBotWebhookForChat(chatId, message) {
  const chat = db.prepare('SELECT * FROM chats WHERE id=?').get(chatId);
  const settings = U.parseJson(chat?.settings_json, {});
  if (chat?.type !== 'bot' || !settings.bot_id) return;
  const bot = db.prepare('SELECT * FROM bots WHERE id=? AND deleted_at IS NULL').get(settings.bot_id);
  if (!bot) return;
  const payload = { event: 'message', chat_id: chatId, message: C.serializeMessage(message, message.sender_id), update_id: U.uid('upd_') };
  db.prepare('INSERT INTO bot_logs(id,bot_id,direction,payload_json,created_at) VALUES(?,?,?,?,?)').run(U.uid('blog_'), bot.id, 'in', JSON.stringify(payload), U.now());
  if (bot.webhook_url) {
    const body = JSON.stringify(payload);
    const sig = crypto.createHmac('sha256', bot.token_hash).update(body).digest('hex');
    fetch(bot.webhook_url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Zira-Event': 'message', 'X-Zira-Signature': sig }, body, signal: AbortSignal.timeout(5000) })
      .then(async r => { db.prepare('INSERT INTO bot_logs(id,bot_id,direction,payload_json,created_at) VALUES(?,?,?,?,?)').run(U.uid('blog_'), bot.id, `out:${r.status}`, body.slice(0, 2000), U.now()); })
      .catch(e => { db.prepare('INSERT INTO bot_logs(id,bot_id,direction,payload_json,created_at) VALUES(?,?,?,?,?)').run(U.uid('blog_'), bot.id, 'out:error', String(e.message).slice(0, 500), U.now()); });
  }
}
async function sendMessageCore(req, res, overrides = {}) {
  const chatId = overrides.chat_id || req.params.id;
  const chat = db.prepare('SELECT * FROM chats WHERE id=?').get(chatId);
  if (!chat) return err(res, 404, 'chat_not_found', 'گفتگو یافت نشد');
  const m = C.requireMember(req, res, chatId); if (!m) return;
  if (!checkChatLock(req, res, chatId)) return;
  const body = overrides.body !== undefined ? overrides.body : (req.body?.body || '');
  const type = overrides.type || req.body?.type || 'text';
  const allowedTypes = ['text', 'image', 'video', 'file', 'audio', 'voice', 'location', 'contact', 'sticker', 'gif', 'poll', 'album'];
  if (!allowedTypes.includes(type)) return err(res, 400, 'bad_type', 'نوع پیام نامعتبر');
  if (type === 'poll' && (feat && !featureEnabled('msg.poll'))) return err(res, 404, 'feature_disabled', 'نظرسنجی غیرفعال است');
  if (!canPost(chat, m)) return err(res, 403, 'cannot_post', 'شما اجازه ارسال در این گفتگو را ندارید (ممکن است سکوت شده باشید)');
  if (type !== 'poll' && !String(body).trim() && !req.body?.file_id && !overrides.file_id && type === 'text') return err(res, 400, 'empty', 'متن پیام خالی است');
  if (String(body).length > 100000) return err(res, 400, 'too_long', 'پیام بیش از حد طولانی است');
  if (req.body?.reply_to_id && !db.prepare('SELECT id FROM messages WHERE id=? AND chat_id=?').get(req.body.reply_to_id, chatId))
    return err(res, 400, 'bad_reply', 'پیام مرجع یافت نشد');
  const fileId = overrides.file_id || req.body?.file_id || null;
  if (fileId) {
    const f = db.prepare('SELECT * FROM files WHERE id=? AND deleted_at IS NULL').get(fileId);
    if (!f) return err(res, 404, 'file_not_found', 'فایل یافت نشد');
    if (f.owner_id !== req.user.id && f.chat_id !== chatId) return err(res, 403, 'file_forbidden', 'فایل متعلق به شما/این گفتگو نیست');
    if (!m.can_media && !['owner', 'admin'].includes(m.role) && chat.type === 'group') return err(res, 403, 'cannot_media', 'ارسال رسانه برای شما محدود است');
  }
  const payload = overrides.payload || req.body?.payload || {};
  if (type === 'poll') {
    if (!payload.question || !Array.isArray(payload.options) || payload.options.length < 2 || payload.options.length > 10)
      return err(res, 400, 'bad_poll', 'نظرسنجی به سؤال و ۲ تا ۱۰ گزینه نیاز دارد');
    payload.options = payload.options.map(o => String(o).slice(0, 120));
  }
  const scheduledAt = overrides.scheduled_at || req.body?.scheduled_at || null;
  const msg = C.createMessage({
    chat_id: chatId, sender_id: req.user.id, type, body: String(body || '').slice(0, 100000),
    reply_to_id: req.body?.reply_to_id || null, forwarded_from_id: overrides.forwarded_from_id || req.body?.forwarded_from_id || null,
    file_id: fileId, payload, scheduled_at: scheduledAt, silent: !!(req.body?.silent || overrides.silent),
  });
  if (!scheduledAt) {
    C.emitMessage(msg);
    fireBotWebhookForChat(chatId, msg);
    if (!req.body?.silent) {
      for (const rid of C.memberIds(chatId)) {
        if (rid === req.user.id) continue;
        const rm = C.membership(chatId, rid);
        if (!rm?.muted) C.notify(rid, 'message', chat.type === 'channel' ? `پست جدید در ${chat.title}` : 'پیام جدید', String(body || payload.question || fileId || '').slice(0, 140), `/chat/${chatId}`);
      }
    }
    // scheduled messages are also emitted on read; tick below handles due ones
  }
  res.status(201).json({ message: C.serializeMessage(msg, req.user.id) });
}
app.post('/chats/:id/messages', authMiddleware, (req, res) => sendMessageCore(req, res).catch(e => exception(res, e)));
app.post('/chats/:id/messages/bulk', authMiddleware, feat('msg.bulk_send'), async (req, res) => {
  const fileIds = req.body?.file_ids || [];
  if (!Array.isArray(fileIds) || !fileIds.length || fileIds.length > 20) return err(res, 400, 'bad_files', '۱ تا ۲۰ فایل لازم است');
  const created = [];
  for (let i = 0; i < fileIds.length; i++) {
    const f = db.prepare('SELECT * FROM files WHERE id=?').get(fileIds[i]);
    const type = f?.mime?.startsWith('image/') ? 'image' : f?.mime?.startsWith('video/') ? 'video' : 'file';
    const fakeRes = { status: (s) => { fakeRes._s = s; return fakeRes; }, json: (o) => { created.push(o.message); return fakeRes; } };
    await sendMessageCore(req, fakeRes, { file_id: fileIds[i], type, body: i === 0 ? (req.body.caption || '') : '' });
    if (fakeRes._s >= 400) return err(res, fakeRes._s, 'bulk_failed', 'ارسال گروهی ناموفق بود');
  }
  res.status(201).json({ messages: created });
});
app.get('/chats/:id/messages', authMiddleware, (req, res) => {
  const chat = db.prepare('SELECT * FROM chats WHERE id=?').get(req.params.id);
  if (!chat || !C.requireMember(req, res, chat.id)) return;
  if (!checkChatLock(req, res, chat.id)) return;
  const limit = Math.min(Number(req.query.limit || 50), 200);
  let rows = C.visibleMessagesSql(chat.id, req.user.id).all(chat.id, req.user.id, U.now(), req.user.id);
  if (req.query.before) rows = rows.filter(m => m.created_at < req.query.before);
  if (req.query.q) rows = rows.filter(m => (m.body || '').includes(String(req.query.q)));
  if (req.query.type) rows = rows.filter(m => m.type === req.query.type);
  if (req.query.from || req.query.to) rows = rows.filter(m => (!req.query.from || m.created_at >= req.query.from) && (!req.query.to || m.created_at <= req.query.to));
  const page = rows.slice(-limit);
  const pin = db.prepare('SELECT m.* FROM pins p JOIN messages m ON m.id=p.message_id WHERE p.chat_id=? ORDER BY p.created_at DESC LIMIT 1').get(chat.id);
  res.json({ messages: page.map(m => C.serializeMessage(m, req.user.id)), pinned: pin ? C.serializeMessage(pin, req.user.id) : null, has_more: rows.length > limit });
});
app.get('/chats/:id/messages/scheduled', authMiddleware, feat('msg.schedule'), (req, res) => {
  if (!C.requireMember(req, res, req.params.id)) return;
  const rows = db.prepare('SELECT * FROM messages WHERE chat_id=? AND sender_id=? AND scheduled_at>? ORDER BY scheduled_at').all(req.params.id, req.user.id, U.now());
  res.json({ messages: rows.map(m => C.serializeMessage(m, req.user.id)) });
});
app.post('/chats/:id/read', authMiddleware, (req, res) => {
  if (!C.requireMember(req, res, req.params.id)) return;
  db.prepare(`UPDATE message_receipts SET read_at=? WHERE user_id=? AND read_at IS NULL AND message_id IN (SELECT id FROM messages WHERE chat_id=?)`).run(U.now(), req.user.id, req.params.id);
  for (const rid of C.memberIds(req.params.id)) if (rid !== req.user.id) realtime.sendToUser(rid, 'message:read', { chat_id: req.params.id, user_id: req.user.id });
  res.json({ ok: true });
});
app.patch('/messages/:id', authMiddleware, feat('msg.edit'), (req, res) => {
  const m = db.prepare('SELECT * FROM messages WHERE id=?').get(req.params.id);
  if (!m) return err(res, 404, 'not_found', 'پیام یافت نشد');
  if (m.sender_id !== req.user.id) return err(res, 403, 'forbidden', 'فقط فرستنده می‌تواند ویرایش کند');
  if (m.deleted_for_all_at) return err(res, 400, 'deleted', 'پیام حذف شده');
  const body = String(req.body?.body || '').slice(0, 100000);
  if (!body.trim()) return err(res, 400, 'empty', 'متن خالی است');
  db.prepare('UPDATE messages SET body=?, edited_at=?, updated_at=? WHERE id=?').run(body, U.now(), U.now(), m.id);
  const fresh = db.prepare('SELECT * FROM messages WHERE id=?').get(m.id);
  for (const rid of C.memberIds(m.chat_id)) realtime.sendToUser(rid, 'message:edited', C.serializeMessage(fresh, rid));
  res.json({ message: C.serializeMessage(fresh, req.user.id) });
});
app.delete('/messages/:id', authMiddleware, feat('msg.delete'), (req, res) => {
  const m = db.prepare('SELECT * FROM messages WHERE id=?').get(req.params.id);
  if (!m) return err(res, 404, 'not_found', 'یافت نشد');
  const member = C.membership(m.chat_id, req.user.id);
  if (!member) return err(res, 403, 'not_member', 'عضو نیستید');
  const forAll = req.body?.for_all || req.query.for_all === '1';
  if (forAll && featureEnabled('msg.delete_for_all')) {
    if (m.sender_id !== req.user.id && !['owner', 'admin'].includes(member.role)) return err(res, 403, 'forbidden', 'حذف دوطرفه فقط برای فرستنده/مدیر');
    db.prepare('UPDATE messages SET deleted_for_all_at=?, body=?, payload_json=? WHERE id=?').run(U.now(), '', '{}', m.id);
    for (const rid of C.memberIds(m.chat_id)) realtime.sendToUser(rid, 'message:deleted', { id: m.id, chat_id: m.chat_id, for_all: true });
  } else {
    db.prepare('INSERT OR IGNORE INTO message_hides(message_id,user_id) VALUES(?,?)').run(m.id, req.user.id);
    realtime.sendToUser(req.user.id, 'message:deleted', { id: m.id, chat_id: m.chat_id, for_all: false });
  }
  res.json({ ok: true });
});
app.post('/messages/:id/reactions', authMiddleware, feat('msg.reaction'), (req, res) => {
  const m = db.prepare('SELECT * FROM messages WHERE id=?').get(req.params.id);
  if (!m) return err(res, 404, 'not_found', 'یافت نشد');
  if (!C.requireMember(req, res, m.chat_id)) return;
  const emoji = String(req.body?.emoji || '').slice(0, 16);
  if (!emoji) return err(res, 400, 'bad_emoji', 'ایموجی لازم است');
  const exists = db.prepare('SELECT 1 FROM reactions WHERE message_id=? AND user_id=? AND emoji=?').get(m.id, req.user.id, emoji);
  if (exists) db.prepare('DELETE FROM reactions WHERE message_id=? AND user_id=? AND emoji=?').run(m.id, req.user.id, emoji);
  else {
    db.prepare('DELETE FROM reactions WHERE message_id=? AND user_id=?').run(m.id, req.user.id);
    db.prepare('INSERT INTO reactions(message_id,user_id,emoji,created_at) VALUES(?,?,?,?)').run(m.id, req.user.id, emoji, U.now());
  }
  const fresh = db.prepare('SELECT * FROM messages WHERE id=?').get(m.id);
  for (const rid of C.memberIds(m.chat_id)) realtime.sendToUser(rid, 'message:reaction', { message_id: m.id, chat_id: m.chat_id, reactions: C.serializeMessage(fresh, rid).reactions });
  res.json({ reactions: C.serializeMessage(fresh, req.user.id).reactions });
});
app.post('/messages/:id/pin', authMiddleware, feat('msg.pin'), (req, res) => {
  const m = db.prepare('SELECT * FROM messages WHERE id=?').get(req.params.id);
  if (!m || !C.requireMember(req, res, m.chat_id)) return;
  const member = C.membership(m.chat_id, req.user.id);
  const chat = db.prepare('SELECT * FROM chats WHERE id=?').get(m.chat_id);
  if (chat.type === 'channel' && !['owner', 'admin'].includes(member.role)) return err(res, 403, 'forbidden', 'فقط مدیر کانال');
  db.prepare('INSERT OR IGNORE INTO pins(chat_id,message_id,pinned_by,created_at) VALUES(?,?,?,?)').run(m.chat_id, m.id, req.user.id, U.now());
  C.createMessage({ chat_id: m.chat_id, sender_id: null, type: 'system', body: 'پیام سنجاق شد', payload: { message_id: m.id } });
  res.json({ ok: true });
});
app.delete('/messages/:id/pin', authMiddleware, feat('msg.pin'), (req, res) => {
  const m = db.prepare('SELECT * FROM messages WHERE id=?').get(req.params.id);
  if (!m || !C.requireMember(req, res, m.chat_id)) return;
  db.prepare('DELETE FROM pins WHERE chat_id=? AND message_id=?').run(m.chat_id, m.id);
  res.json({ ok: true });
});
app.post('/messages/:id/forward', authMiddleware, feat('msg.forward'), (req, res) => {
  const m = db.prepare('SELECT * FROM messages WHERE id=?').get(req.params.id);
  if (!m || !C.requireMember(req, res, m.chat_id)) return;
  const targetChatId = req.body?.chat_id;
  if (!targetChatId || !C.membership(targetChatId, req.user.id)) return err(res, 403, 'bad_target', 'عضو گفتگوی مقصد نیستید');
  if (!checkChatLock(req, res, targetChatId)) return;
  const copy = C.createMessage({ chat_id: targetChatId, sender_id: req.user.id, type: m.type === 'poll' ? 'text' : m.type, body: m.body, file_id: m.file_id, payload: U.parseJson(m.payload_json, {}), forwarded_from_id: m.id });
  C.emitMessage(copy);
  res.status(201).json({ message: C.serializeMessage(copy, req.user.id) });
});
app.post('/messages/:id/save', authMiddleware, feat('chat.saved'), (req, res) => {
  const m = db.prepare('SELECT * FROM messages WHERE id=?').get(req.params.id);
  if (!m || !C.requireMember(req, res, m.chat_id)) return;
  const saved = C.ensureSavedChat(req.user.id);
  const copy = C.createMessage({ chat_id: saved.id, sender_id: req.user.id, type: m.type, body: m.body, file_id: m.file_id, payload: U.parseJson(m.payload_json, {}), forwarded_from_id: m.id });
  res.status(201).json({ message: C.serializeMessage(copy, req.user.id) });
});
app.post('/messages/:id/vote', authMiddleware, feat('msg.poll'), (req, res) => {
  const m = db.prepare('SELECT * FROM messages WHERE id=?').get(req.params.id);
  if (!m || m.type !== 'poll' || !C.requireMember(req, res, m.chat_id)) return;
  const idx = Number(req.body?.option_index);
  const payload = U.parseJson(m.payload_json, {});
  if (!Number.isInteger(idx) || idx < 0 || idx >= (payload.options || []).length) return err(res, 400, 'bad_option', 'گزینه نامعتبر');
  db.prepare('INSERT INTO poll_votes(message_id,user_id,option_index,created_at) VALUES(?,?,?,?) ON CONFLICT(message_id,user_id) DO UPDATE SET option_index=excluded.option_index')
    .run(m.id, req.user.id, idx, U.now());
  const fresh = db.prepare('SELECT * FROM messages WHERE id=?').get(m.id);
  for (const rid of C.memberIds(m.chat_id)) realtime.sendToUser(rid, 'message:edited', C.serializeMessage(fresh, rid));
  res.json({ poll: C.serializeMessage(fresh, req.user.id).poll });
});
app.post('/channels/:id/view/:messageId', authMiddleware, (req, res) => {
  db.prepare('UPDATE messages SET views_count=views_count+1 WHERE id=? AND chat_id=?').run(req.params.messageId, req.params.id);
  res.json({ ok: true });
});

/* ---------- files & cloud ---------- */
function registerFile(req, fileMeta, kind, chatId = null, folder = '') {
  const id = U.uid('file_');
  db.prepare(`INSERT INTO files(id,owner_id,chat_id,kind,stored_name,folder,original_name,mime,size,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).run(id, req.user.id, chatId, kind, fileMeta.filename, folder, fileMeta.originalname, fileMeta.mimetype, fileMeta.size, U.now());
  return db.prepare('SELECT * FROM files WHERE id=?').get(id);
}
app.post('/files/upload', authMiddleware, upload.array('files', 20), (req, res) => {
  try {
    const files = req.files || [];
    if (!files.length) return err(res, 400, 'no_file', 'فایلی انتخاب نشد');
    const chatId = req.body?.chat_id || null;
    if (chatId && !C.membership(chatId, req.user.id)) return err(res, 403, 'not_member', 'عضو گفتگو نیستید');
    const total = files.reduce((a, f) => a + f.size, 0);
    if (C.storageUsed(req.user.id) + total > C.userQuotaBytes(req.user)) return err(res, 413, 'quota_exceeded', 'فضای ابری شما پر شده است؛ ارتقا دهید');
    const kind = req.body?.kind || 'file';
    const out = files.map(f => registerFile(req, f, kind, chatId, String(req.body?.folder || '')));
    res.status(201).json({ files: out.map(f => ({ id: f.id, name: f.original_name, mime: f.mime, size: f.size, url: `/api/files/${f.id}` })) });
  } catch (e) { exception(res, e); }
});
function sendFileById(req, res, file) {
  const p = path.join(C.UPLOADS, file.stored_name);
  if (!fs.existsSync(p)) return err(res, 404, 'file_missing', 'فایل روی دیسک نیست');
  res.setHeader('Content-Type', file.mime || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.query.download === '1') res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(file.original_name || 'file')}"`);
  res.sendFile(path.resolve(p));
}
app.get('/files/avatar/:userId', optionalAuth, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.userId);
  if (!u?.avatar_path) return err(res, 404, 'no_avatar', 'تصویری ندارد');
  const f = { stored_name: u.avatar_path, mime: 'image/*' };
  const p = path.join(C.UPLOADS, u.avatar_path);
  if (!fs.existsSync(p)) return err(res, 404, 'file_missing', 'یافت نشد');
  res.sendFile(path.resolve(p));
});
app.get('/files/chat/:id', optionalAuth, (req, res) => {
  const chat = db.prepare('SELECT * FROM chats WHERE id=?').get(req.params.id);
  if (!chat?.avatar_path || !fs.existsSync(path.join(C.UPLOADS, chat.avatar_path))) return err(res, 404, 'no_avatar', 'یافت نشد');
  res.sendFile(path.resolve(path.join(C.UPLOADS, chat.avatar_path)));
});
app.get('/share/:token', (req, res) => {
  const f = db.prepare('SELECT * FROM files WHERE share_token=? AND deleted_at IS NULL').get(req.params.token);
  if (!f) return err(res, 404, 'not_found', 'لینک اشتراک نامعتبر');
  sendFileById(req, res, f);
});
app.get('/files/:id', authMiddleware, (req, res) => {
  const f = db.prepare('SELECT * FROM files WHERE id=? AND deleted_at IS NULL').get(req.params.id);
  if (!f) return err(res, 404, 'not_found', 'فایل یافت نشد');
  const allowed = f.owner_id === req.user.id || (f.chat_id && C.membership(f.chat_id, req.user.id)) || req.user.role === 'owner';
  if (!allowed) return err(res, 403, 'forbidden', 'دسترسی ندارید');
  sendFileById(req, res, f);
});
app.delete('/files/:id', authMiddleware, (req, res) => {
  const f = db.prepare('SELECT * FROM files WHERE id=?').get(req.params.id);
  if (!f || (f.owner_id !== req.user.id && req.user.role !== 'owner')) return err(res, 404, 'not_found', 'یافت نشد');
  db.prepare('UPDATE files SET deleted_at=? WHERE id=?').run(U.now(), f.id);
  res.json({ ok: true });
});
app.get('/cloud', authMiddleware, feat('cloud.files'), (req, res) => {
  const folder = req.query.folder;
  const rows = folder !== undefined
    ? db.prepare('SELECT * FROM files WHERE owner_id=? AND deleted_at IS NULL AND folder=? ORDER BY created_at DESC').all(req.user.id, folder)
    : db.prepare('SELECT * FROM files WHERE owner_id=? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 200').all(req.user.id);
  res.json({
    files: rows.map(f => ({ id: f.id, name: f.original_name, mime: f.mime, size: f.size, kind: f.kind, folder: f.folder, has_share: !!f.share_token, created_at: f.created_at, url: `/api/files/${f.id}` })),
    used_bytes: C.storageUsed(req.user.id), quota_bytes: C.userQuotaBytes(req.user),
    folders: [...new Set(rows.map(f => f.folder || ''))],
  });
});
app.post('/cloud/:id/share', authMiddleware, feat('cloud.share'), (req, res) => {
  const f = db.prepare('SELECT * FROM files WHERE id=? AND owner_id=?').get(req.params.id, req.user.id);
  if (!f) return err(res, 404, 'not_found', 'یافت نشد');
  const token = f.share_token || U.uid('share_');
  db.prepare('UPDATE files SET share_token=? WHERE id=?').run(token, f.id);
  res.json({ token, link: `/api/share/${token}` });
});
app.delete('/cloud/:id/share', authMiddleware, feat('cloud.share'), (req, res) => {
  db.prepare('UPDATE files SET share_token=NULL WHERE id=? AND owner_id=?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

/* ---------- stories ---------- */
app.post('/stories', authMiddleware, feat('story.create'), upload.single('file'), (req, res) => {
  const type = req.body?.type || (req.file ? 'image' : 'text');
  let filePath = null;
  if (req.file) {
    const f = registerFile(req, req.file, 'story', null, 'stories');
    filePath = f.id;
    if (type === 'video' || req.file.mimetype.startsWith('video/')) {}
  }
  const ttlH = Math.min(Number(req.body?.ttl_hours || 24), 168);
  const id = U.uid('story_');
  const payload = U.parseJson(req.body?.payload || '{}', {});
  db.prepare(`INSERT INTO stories(id,user_id,type,body,file_path,bg,payload_json,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?)`)
    .run(id, req.user.id, type, String(req.body?.body || '').slice(0, 1000), filePath, String(req.body?.bg || ''), JSON.stringify(payload), new Date(Date.now() + ttlH * 3600e3).toISOString(), U.now());
  for (const rid of new Set([...C.memberIds(C.ensureSavedChat(req.user.id).id), ...db.prepare('SELECT follower_id FROM follows WHERE followed_id=?').all(req.user.id).map(r => r.follower_id)])) {
    if (rid !== req.user.id) realtime.sendToUser(rid, 'story:new', { id });
  }
  res.status(201).json({ story: serializeStory(db.prepare('SELECT * FROM stories WHERE id=?').get(id), req.user.id) });
});
function serializeStory(s, viewerId) {
  if (!s) return null;
  const owner = db.prepare('SELECT * FROM users WHERE id=?').get(s.user_id);
  let file = null;
  if (s.file_path) { const f = db.prepare('SELECT * FROM files WHERE id=?').get(s.file_path); if (f) file = { id: f.id, url: `/api/files/${f.id}`, mime: f.mime }; }
  const views = db.prepare('SELECT COUNT(*) c FROM story_views WHERE story_id=?').get(s.id).c;
  const reactions = db.prepare('SELECT user_id, emoji FROM story_reactions WHERE story_id=?').all(s.id);
  const viewed = viewerId ? !!db.prepare('SELECT 1 FROM story_views WHERE story_id=? AND user_id=?').get(s.id, viewerId) : false;
  return { id: s.id, type: s.type, body: s.body, bg: s.bg, file, payload: U.parseJson(s.payload_json, {}), owner: owner ? C.publicUser(owner) : null, expires_at: s.expires_at, created_at: s.created_at, views_count: views, reactions_count: reactions.length, viewed_by_me: viewed };
}
app.get('/stories', authMiddleware, feat('story.view'), (req, res) => {
  const followed = db.prepare('SELECT followed_id FROM follows WHERE follower_id=?').all(req.user.id).map(r => r.followed_id);
  const contacts = db.prepare(`SELECT DISTINCT u.id FROM users u JOIN chat_members m ON m.user_id=u.id JOIN chat_members m2 ON m2.chat_id=m.chat_id AND m2.user_id=? WHERE u.id!=?`).all(req.user.id, req.user.id).map(r => r.id);
  const ids = [...new Set([req.user.id, ...followed, ...contacts])];
  if (!ids.length) return res.json({ stories: [] });
  const rows = db.prepare(`SELECT * FROM stories WHERE deleted_at IS NULL AND expires_at>? ORDER BY created_at DESC LIMIT 100`).all(U.now())
    .filter(s => ids.includes(s.user_id));
  const grouped = {};
  for (const s of rows) { (grouped[s.user_id] ||= []).push(serializeStory(s, req.user.id)); }
  res.json({ stories: Object.entries(grouped).map(([user_id, items]) => ({ user: items[0].owner, items })) });
});
app.get('/stories/archive', authMiddleware, feat('story.highlights'), (req, res) => {
  const rows = db.prepare('SELECT * FROM stories WHERE user_id=? ORDER BY created_at DESC LIMIT 100').all(req.user.id);
  res.json({ stories: rows.map(s => serializeStory(s, req.user.id)) });
});
app.post('/stories/:id/view', authMiddleware, feat('story.view'), (req, res) => {
  const s = db.prepare('SELECT * FROM stories WHERE id=?').get(req.params.id);
  if (!s) return err(res, 404, 'not_found', 'یافت نشد');
  db.prepare('INSERT OR IGNORE INTO story_views(story_id,user_id,viewed_at) VALUES(?,?,?)').run(s.id, req.user.id, U.now());
  res.json({ ok: true });
});
app.post('/stories/:id/react', authMiddleware, (req, res) => {
  const s = db.prepare('SELECT * FROM stories WHERE id=?').get(req.params.id);
  if (!s) return err(res, 404, 'not_found', 'یافت نشد');
  db.prepare('INSERT INTO story_reactions(story_id,user_id,emoji,created_at) VALUES(?,?,?,?) ON CONFLICT(story_id,user_id) DO UPDATE SET emoji=excluded.emoji')
    .run(s.id, req.user.id, String(req.body?.emoji || '❤️').slice(0, 16), U.now());
  res.json({ ok: true });
});
app.post('/stories/:id/reply', authMiddleware, feat('story.reply'), (req, res) => {
  const s = db.prepare('SELECT * FROM stories WHERE id=?').get(req.params.id);
  if (!s) return err(res, 404, 'not_found', 'یافت نشد');
  const chat = C.findOrCreateDM(req.user.id, s.user_id);
  const msg = C.createMessage({ chat_id: chat.id, sender_id: req.user.id, type: 'text', body: String(req.body?.body || '').slice(0, 2000), payload: { story_id: s.id, story_preview: (s.body || '').slice(0, 100) } });
  C.emitMessage(msg);
  res.status(201).json({ message: C.serializeMessage(msg, req.user.id), chat_id: chat.id });
});
app.delete('/stories/:id', authMiddleware, (req, res) => {
  db.prepare('UPDATE stories SET deleted_at=? WHERE id=? AND user_id=?').run(U.now(), req.params.id, req.user.id);
  res.json({ ok: true });
});

/* ---------- calls (signaling via REST fallback + WS relay in server.js) ---------- */
app.post('/calls', authMiddleware, feat('call.voice'), (req, res) => {
  const { callee_id, chat_id, type = 'audio' } = req.body || {};
  if (!['audio', 'video'].includes(type)) typeParamFix(req);
  let target = callee_id;
  if (chat_id) {
    if (!C.requireMember(req, res, chat_id)) return;
    target = C.memberIds(chat_id).find(id => id !== req.user.id);
  }
  if (!target) return err(res, 400, 'no_target', 'مخاطب تماس مشخص نیست');
  const id = U.uid('call_');
  db.prepare('INSERT INTO calls(id,caller_id,callee_id,chat_id,type,status,created_at) VALUES(?,?,?,?,?,?,?)')
    .run(id, req.user.id, target, chat_id || null, ['audio', 'video'].includes(type) ? type : 'audio', 'ringing', U.now());
  const caller = C.publicUser(req.user);
  realtime.sendToUser(target, 'call:incoming', { call_id: id, type, from: caller, chat_id: chat_id || null });
  C.notify(target, 'call', type === 'video' ? 'تماس تصویری' : 'تماس صوتی', `تماس از ${req.user.display_name}`, `/chat/${chat_id || ''}`);
  res.status(201).json({ call_id: id, status: 'ringing' });
});
function typeParamFix() {}
app.post('/calls/:id/end', authMiddleware, (req, res) => {
  const call = db.prepare('SELECT * FROM calls WHERE id=?').get(req.params.id);
  if (!call) return err(res, 404, 'not_found', 'یافت نشد');
  const status = req.body?.status === 'rejected' ? 'rejected' : (call.status === 'ringing' && (req.body?.status === 'cancelled' || call.callee_id === req.user.id) ? (req.body?.status || 'ended') : 'ended');
  db.prepare('UPDATE calls SET status=?, ended_at=? WHERE id=?').run(status, U.now(), call.id);
  const other = call.caller_id === req.user.id ? call.callee_id : call.caller_id;
  if (other) realtime.sendToUser(other, 'call:ended', { call_id: call.id, status });
  res.json({ ok: true, status });
});
app.post('/calls/:id/answer', authMiddleware, (req, res) => {
  const call = db.prepare('SELECT * FROM calls WHERE id=?').get(req.params.id);
  if (!call || call.callee_id !== req.user.id) return err(res, 404, 'not_found', 'یافت نشد');
  db.prepare("UPDATE calls SET status='active', answered_at=? WHERE id=?").run(U.now(), call.id);
  realtime.sendToUser(call.caller_id, 'call:answered', { call_id: call.id });
  res.json({ ok: true });
});
app.post('/calls/:id/signal', authMiddleware, (req, res) => {
  const call = db.prepare('SELECT * FROM calls WHERE id=?').get(req.params.id);
  if (!call) return err(res, 404, 'not_found', 'یافت نشد');
  const other = call.caller_id === req.user.id ? call.callee_id : call.caller_id;
  if (other) realtime.sendToUser(other, 'call:signal', { call_id: call.id, signal_type: req.body?.signal_type, payload: req.body?.payload, from: req.user.id });
  res.json({ ok: true });
});
app.get('/calls/history', authMiddleware, feat('call.history'), (req, res) => {
  const rows = db.prepare('SELECT c.*, u.display_name, u.username FROM calls c JOIN users u ON u.id=(CASE WHEN c.caller_id=? THEN c.callee_id ELSE c.caller_id END) WHERE c.caller_id=? OR c.callee_id=? ORDER BY c.created_at DESC LIMIT 50')
    .all(req.user.id, req.user.id, req.user.id);
  res.json({ calls: rows.map(c => ({ id: c.id, type: c.type, status: c.status, direction: c.caller_id === req.user.id ? 'outgoing' : 'incoming', peer: { display_name: c.display_name, username: c.username }, created_at: c.created_at, ended_at: c.ended_at })) });
});

/* ---------- bots ---------- */
const botTokenOf = () => 'zira_' + crypto.randomBytes(24).toString('hex');
app.get('/bots/mine', authMiddleware, feat('bot.create'), (req, res) => {
  const rows = db.prepare('SELECT * FROM bots WHERE owner_id=? AND deleted_at IS NULL ORDER BY created_at DESC').all(req.user.id);
  res.json({ bots: rows.map(b => ({ id: b.id, name: b.name, username: b.username, webhook_url: b.webhook_url, is_active: !!b.is_active, created_at: b.created_at, last_used_at: b.last_used_at, updates: db.prepare('SELECT COUNT(*) c FROM bot_logs WHERE bot_id=?').get(b.id).c })) });
});
app.post('/bots', authMiddleware, feat('bot.create'), (req, res) => {
  const name = String(req.body?.name || '').slice(0, 80);
  let username = req.body?.username || ('bot_' + U.uid('').slice(0, 8));
  if (!name) return err(res, 400, 'missing', 'نام ربات الزامی است');
  if (!U.isValidUsername(username)) return err(res, 400, 'bad_username', 'نام کاربری ربات نامعتبر');
  if (db.prepare('SELECT id FROM bots WHERE username=?').get(username) || db.prepare('SELECT id FROM users WHERE username=?').get(username))
    return err(res, 409, 'username_taken', 'نام کاربری گرفته شده');
  const token = botTokenOf(); const id = U.uid('bot_');
  db.prepare('INSERT INTO bots(id,owner_id,name,username,token_hash,webhook_url,created_at) VALUES(?,?,?,?,?,?,?)')
    .run(id, req.user.id, name, username, U.sha256(token), String(req.body?.webhook_url || ''), U.now());
  auditLog(req, 'bot_created', 'bots', { username });
  res.status(201).json({ bot: { id, name, username }, token, note: 'توکن فقط یک‌بار نمایش داده می‌شود؛ امن نگه دارید' });
});
app.patch('/bots/:id', authMiddleware, feat('bot.create'), (req, res) => {
  const b = db.prepare('SELECT * FROM bots WHERE id=? AND owner_id=? AND deleted_at IS NULL').get(req.params.id, req.user.id);
  if (!b) return err(res, 404, 'not_found', 'یافت نشد');
  if (req.body?.name !== undefined) db.prepare('UPDATE bots SET name=? WHERE id=?').run(String(req.body.name).slice(0, 80), b.id);
  if (req.body?.webhook_url !== undefined) db.prepare('UPDATE bots SET webhook_url=? WHERE id=?').run(String(req.body.webhook_url), b.id);
  if (req.body?.is_active !== undefined) db.prepare('UPDATE bots SET is_active=? WHERE id=?').run(req.body.is_active ? 1 : 0, b.id);
  res.json({ ok: true });
});
app.post('/bots/:id/rotate-token', authMiddleware, feat('bot.create'), (req, res) => {
  const b = db.prepare('SELECT * FROM bots WHERE id=? AND owner_id=?').get(req.params.id, req.user.id);
  if (!b) return err(res, 404, 'not_found', 'یافت نشد');
  const token = botTokenOf();
  db.prepare('UPDATE bots SET token_hash=? WHERE id=?').run(U.sha256(token), b.id);
  res.json({ token });
});
app.delete('/bots/:id', authMiddleware, feat('bot.create'), (req, res) => {
  db.prepare('UPDATE bots SET deleted_at=? WHERE id=? AND owner_id=?').run(U.now(), req.params.id, req.user.id);
  res.json({ ok: true });
});
app.post('/bots/:id/open', authMiddleware, feat('bot.api'), (req, res) => {
  const bot = db.prepare('SELECT * FROM bots WHERE id=? AND deleted_at IS NULL').get(req.params.id);
  if (!bot) return err(res, 404, 'not_found', 'ربات یافت نشد');
  const id = U.uid('chat_');
  db.prepare("INSERT INTO chats(id,type,title,owner_id,settings_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
    .run(id, 'bot', bot.name, req.user.id, JSON.stringify({ bot_id: bot.id }), U.now(), U.now());
  db.prepare('INSERT INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)').run(id, req.user.id, 'owner', U.now());
  res.status(201).json({ chat: C.serializeChat(db.prepare('SELECT * FROM chats WHERE id=?').get(id), req.user.id) });
});
app.get('/bots/:id/updates', authMiddleware, feat('bot.webhook'), (req, res) => {
  const b = db.prepare('SELECT * FROM bots WHERE id=? AND owner_id=?').get(req.params.id, req.user.id);
  if (!b) return err(res, 404, 'not_found', 'یافت نشد');
  const rows = db.prepare('SELECT * FROM bot_logs WHERE bot_id=? ORDER BY created_at DESC LIMIT 100').all(b.id);
  res.json({ updates: rows.map(r => ({ id: r.id, direction: r.direction, payload: U.parseJson(r.payload_json, {}), created_at: r.created_at })) });
});
function botAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const bot = token ? db.prepare('SELECT * FROM bots WHERE token_hash=? AND deleted_at IS NULL AND is_active=1').get(U.sha256(token)) : null;
  if (!bot) return err(res, 401, 'bad_bot_token', 'توکن ربات نامعتبر است');
  req.bot = bot; next();
}
app.get('/bot/me', botAuth, feat('bot.api'), (req, res) => res.json({ bot: { id: req.bot.id, name: req.bot.name, username: req.bot.username } }));
app.post('/bot/send', botAuth, feat('bot.api'), (req, res) => {
  const { chat_id, text, chat_type } = req.body || {};
  let targetChatId = chat_id;
  if (!targetChatId) {
    const chat = db.prepare("SELECT c.* FROM chats c JOIN chat_members m ON m.chat_id=c.id WHERE c.type='bot' AND c.settings_json LIKE ? AND m.user_id=? LIMIT 1")
      .get(`%"bot_id":"${req.bot.id}"%`, req.bot.owner_id);
    targetChatId = chat?.id;
  }
  if (!targetChatId) return err(res, 400, 'no_chat', 'گفتگو مشخص نیست؛ ابتدا از پنل ربات را باز کنید یا chat_id بدهید');
  if (!C.membership(targetChatId, req.bot.owner_id)) return err(res, 403, 'forbidden', 'دسترسی ربات به این گفتگو مجاز نیست');
  const msg = C.createMessage({ chat_id: targetChatId, sender_id: null, type: 'text', body: String(text || '').slice(0, 100000), payload: { from_bot: req.bot.id } });
  const ownerId = db.prepare('SELECT owner_id FROM chats WHERE id=?').get(targetChatId)?.owner_id;
  db.prepare('UPDATE bots SET last_used_at=? WHERE id=?').run(U.now(), req.bot.id);
  db.prepare('INSERT INTO bot_logs(id,bot_id,direction,payload_json,created_at) VALUES(?,?,?,?,?)').run(U.uid('blog_'), req.bot.id, 'api:out', JSON.stringify({ chat_id: targetChatId, text }), U.now());
  for (const rid of C.memberIds(targetChatId)) realtime.sendToUser(rid, 'message:new', C.serializeMessage(msg, rid));
  res.status(201).json({ message: C.serializeMessage(msg, ownerId) });
});
app.get('/bot/updates', botAuth, feat('bot.webhook'), (req, res) => {
  const rows = db.prepare('SELECT * FROM bot_logs WHERE bot_id=? AND direction=? ORDER BY created_at DESC LIMIT 100').all(req.bot.id, 'in');
  res.json({ updates: rows.map(r => U.parseJson(r.payload_json, {})) });
});

/* ---------- AI provider (OpenAI-compatible) ---------- */
function aiCfg() {
  return {
    base: (C.getSetting(db, 'ai_base_url', 'https://api.openai.com/v1') || 'https://api.openai.com/v1').replace(/\/$/, ''),
    key: U.decryptText(C.getSetting(db, 'ai_api_key', '')) || process.env.AI_API_KEY || '',
    model: C.getSetting(db, 'ai_model', '') || process.env.AI_MODEL || 'gpt-4o-mini',
  };
}
async function callAI(messages) {
  const cfg = aiCfg();
  if (!cfg.key) throw Object.assign(new Error('ارائه‌دهنده AI پیکربندی نشده است؛ از پنل مدیریت کلید API بدهید'), { status: 503, code: 'ai_not_configured' });
  const r = await fetch(`${cfg.base}/chat/completions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.key}` },
    body: JSON.stringify({ model: cfg.model, messages, temperature: 0.7 }),
    signal: AbortSignal.timeout(60000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`خطای ارائه‌دهنده AI: ${data.error?.message || r.status}`), { status: 502, code: 'ai_provider_error' });
  return data.choices?.[0]?.message?.content || '';
}
app.post('/ai/chat', authMiddleware, feat('ai.chat'), async (req, res) => {
  try {
    const msgs = (req.body?.messages || []).slice(-20).map(m => ({ role: ['system', 'user', 'assistant'].includes(m.role) ? m.role : 'user', content: String(m.content || '').slice(0, 8000) }));
    if (!msgs.length) return err(res, 400, 'empty', 'پیامی برای AI ارسال نشده');
    const text = await callAI([{ role: 'system', content: 'تو دستیار هوشمند «زیرا همه» هستی. فارسی و دقیق پاسخ بده.' }, ...msgs]);
    res.json({ reply: text, model: aiCfg().model });
  } catch (e) { exception(res, e); }
});
app.post('/ai/summarize-chat/:id', authMiddleware, feat('ai.summarize'), async (req, res) => {
  try {
    if (!C.requireMember(req, res, req.params.id)) return;
    const rows = db.prepare('SELECT * FROM messages WHERE chat_id=? AND deleted_for_all_at IS NULL ORDER BY created_at DESC LIMIT 100').all(req.params.id).reverse();
    const transcript = rows.map(m => `${m.sender_id ? (db.prepare('SELECT display_name FROM users WHERE id=?').get(m.sender_id)?.display_name || 'کاربر') : 'سیستم'}: ${m.body}`).join('\n').slice(0, 20000);
    if (!transcript.trim()) return err(res, 400, 'empty_chat', 'گفتگو خالی است');
    const text = await callAI([{ role: 'user', content: `این گفتگو را خلاصه کن (فارسی، بولت‌پوینت، تصمیم‌ها و کارهای باز را جدا کن):\n\n${transcript}` }]);
    res.json({ summary: text });
  } catch (e) { exception(res, e); }
});
app.post('/ai/translate', authMiddleware, feat('ai.translate'), async (req, res) => {
  try {
    const text = String(req.body?.text || '').slice(0, 8000);
    const target = String(req.body?.target || 'فارسی');
    if (!text) return err(res, 400, 'empty', 'متنی برای ترجمه نیست');
    const out = await callAI([{ role: 'user', content: `به ${target} ترجمه کن و فقط ترجمه را برگردان:\n${text}` }]);
    res.json({ translation: out });
  } catch (e) { exception(res, e); }
});

/* ---------- market / wallet / payments ---------- */
const PLANS = [
  { id: 'free', name: 'رایگان', price_toman: 0, quota_mb: 200, features: ['چت نامحدود', '۲۰۰ مگابایت فضای ابری'] },
  { id: 'premium', name: 'ویژه', price_toman: 99000, quota_mb: 10240, features: ['۱۰ گیگابایت فضا', 'استوری و کانال پیشرفته'] },
  { id: 'pro', name: 'حرفه‌ای', price_toman: 249000, quota_mb: 102400, features: ['۱۰۰ گیگابایت فضا', 'ربات و AI'] },
  { id: 'org', name: 'سازمانی', price_toman: 990000, quota_mb: 1048576, features: ['۱ ترابایت', 'فضای کاری تیمی'] },
];
function walletBalance(userId) {
  const r = db.prepare("SELECT COALESCE(SUM(CASE WHEN type='credit' THEN amount ELSE -amount END),0) b FROM transactions WHERE user_id=? AND status='done'").get(userId);
  return r.b;
}
app.get('/plans', optionalAuth, (req, res) => {
  const sub = req.user ? db.prepare("SELECT * FROM subscriptions WHERE user_id=? AND status='active' ORDER BY created_at DESC LIMIT 1").get(req.user.id) : null;
  res.json({ plans: PLANS, current: sub || null });
});
app.get('/wallet', authMiddleware, feat('market.wallet'), (req, res) => {
  const rows = db.prepare('SELECT * FROM transactions WHERE user_id=? ORDER BY created_at DESC LIMIT 100').all(req.user.id);
  res.json({ balance: walletBalance(req.user.id), transactions: rows });
});
app.post('/orders', authMiddleware, feat('market.purchase'), async (req, res) => {
  try {
    const { plan_id, provider, discount_code, amount_toman } = req.body || {};
    const plan = PLANS.find(p => p.id === plan_id);
    let amount = plan ? plan.price_toman : Number(amount_toman || 0);
    if (!amount || amount <= 0) return err(res, 400, 'bad_amount', 'مبلغ/پلن معتبر نیست');
    let discount = 0;
    if (discount_code) {
      const dc = db.prepare('SELECT * FROM discount_codes WHERE code=? AND active=1').get(discount_code);
      if (!dc) return err(res, 400, 'bad_discount', 'کد تخفیف نامعتبر');
      if (dc.max_uses > 0 && dc.uses >= dc.max_uses) return err(res, 400, 'discount_exhausted', 'کد تخفیف تمام شده');
      discount = Math.round(amount * dc.percent / 100);
      amount -= discount;
    }
    const orderId = U.uid('ord_');
    const prov = provider || C.getSetting(db, 'payment_provider', '');
    const merchant = prov === 'zibal' ? (C.getSetting(db, 'zibal_merchant', '') || process.env.ZIBAL_MERCHANT || '')
      : prov === 'zarinpal' ? (C.getSetting(db, 'zarinpal_merchant', '') || process.env.ZARINPAL_MERCHANT || '') : '';
    if (!['zibal', 'zarinpal'].includes(prov) || !merchant)
      return err(res, 503, 'payment_not_configured', 'درگاه پرداخت در پنل مدیریت پیکربندی نشده است');
    db.prepare('INSERT INTO transactions(id,user_id,type,amount,status,ref,description,created_at) VALUES(?,?,?,?,?,?,?,?)')
      .run(orderId, req.user.id, 'purchase', amount, 'pending', `order:${orderId}`, plan ? `اشتراک ${plan.name}` : 'شارژ کیف پول', U.now());
    const callbackUrl = `${C.getSetting(db, 'app_url', '')}/api/payments/callback/${prov}`;
    let paymentUrl = null, trackId = null;
    if (prov === 'zibal') {
      const r = await fetch('https://gateway.zibal.ir/v1/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ merchant, amount, callbackUrl, orderId }), signal: AbortSignal.timeout(15000) });
      const d = await r.json().catch(() => ({}));
      if (!d.trackId) return err(res, 502, 'payment_error', `زیبال: ${d.message || r.status}`);
      trackId = String(d.trackId); paymentUrl = `https://gateway.zibal.ir/start/${trackId}`;
    } else {
      const r = await fetch('https://api.zarinpal.com/pg/v4/payment/request.json', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ merchant_id: merchant, amount, callback_url: callbackUrl, metadata: { order_id: orderId, user_id: req.user.id } }), signal: AbortSignal.timeout(15000) });
      const d = await r.json().catch(() => ({}));
      if (d.data?.code !== 100) return err(res, 502, 'payment_error', `زرین‌پال: ${d.data?.message || r.status}`);
      trackId = d.data.authority; paymentUrl = `https://www.zarinpal.com/pg/StartPay/${trackId}`;
    }
    db.prepare('UPDATE transactions SET ref=? WHERE id=?').run(trackId, orderId);
    if (discount_code) db.prepare('UPDATE discount_codes SET uses=uses+1 WHERE code=?').run(discount_code);
    res.status(201).json({ order_id: orderId, amount, discount, payment_url: paymentUrl, track_id: trackId, provider: prov });
  } catch (e) { exception(res, e); }
});
app.post('/payments/callback/:provider', async (req, res) => {
  try {
    const prov = req.params.provider;
    const trackId = String(req.body?.trackId || req.query.trackId || req.body?.authority || req.query.Authority || '');
    const tx = db.prepare("SELECT * FROM transactions WHERE ref=? AND status='pending'").get(trackId);
    if (!tx) return err(res, 404, 'order_not_found', 'سفارش یافت نشد');
    const merchant = prov === 'zibal' ? (C.getSetting(db, 'zibal_merchant', '') || process.env.ZIBAL_MERCHANT || '') : (C.getSetting(db, 'zarinpal_merchant', '') || process.env.ZARINPAL_MERCHANT || '');
    let ok = false;
    if (prov === 'zibal') {
      const r = await fetch('https://gateway.zibal.ir/v1/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ merchant, trackId: Number(trackId) }), signal: AbortSignal.timeout(15000) });
      const d = await r.json().catch(() => ({})); ok = d.result === 100;
    } else {
      const r = await fetch('https://api.zarinpal.com/pg/v4/payment/verify.json', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ merchant_id: merchant, amount: tx.amount, authority: trackId }), signal: AbortSignal.timeout(15000) });
      const d = await r.json().catch(() => ({})); ok = d.data?.code === 100 || d.data?.code === 101;
    }
    if (!ok) { db.prepare("UPDATE transactions SET status='failed' WHERE id=?").run(tx.id); return err(res, 400, 'payment_failed', 'پرداخت تأیید نشد'); }
    db.prepare("UPDATE transactions SET status='done', type='credit' WHERE id=?").run(tx.id);
    const planMatch = String(tx.description || '');
    const plan = PLANS.find(p => planMatch.includes(p.name));
    if (plan && plan.id !== 'free') {
      db.prepare('INSERT INTO subscriptions(id,user_id,plan,status,expires_at,created_at) VALUES(?,?,?,?,?,?)')
        .run(U.uid('sub_'), tx.user_id, plan.id, 'active', new Date(Date.now() + 30 * 86400e3).toISOString(), U.now());
    }
    C.notify(tx.user_id, 'payment', 'پرداخت موفق', `${tx.amount.toLocaleString('fa-IR')} تومان`, '/wallet');
    res.json({ ok: true, order_id: tx.id });
  } catch (e) { exception(res, e); }
});

/* ---------- social ---------- */
app.post('/posts', authMiddleware, feat('social.posts'), upload.single('file'), (req, res) => {
  let mediaFileId = null;
  if (req.file) mediaFileId = registerFile(req, req.file, 'post', null, 'posts').id;
  const id = U.uid('post_');
  db.prepare('INSERT INTO posts(id,user_id,body,media_path,created_at) VALUES(?,?,?,?,?)')
    .run(id, req.user.id, String(req.body?.body || '').slice(0, 2000), mediaFileId, U.now());
  res.status(201).json({ post: serializePost(db.prepare('SELECT * FROM posts WHERE id=?').get(id), req.user.id) });
});
function serializePost(p, viewerId) {
  const owner = db.prepare('SELECT * FROM users WHERE id=?').get(p.user_id);
  const likes = db.prepare('SELECT COUNT(*) c FROM post_likes WHERE post_id=?').get(p.id).c;
  const liked = viewerId ? !!db.prepare('SELECT 1 FROM post_likes WHERE post_id=? AND user_id=?').get(p.id, viewerId) : false;
  const comments = db.prepare('SELECT * FROM post_comments WHERE post_id=? ORDER BY created_at').all(p.id)
    .map(c => ({ id: c.id, body: c.body, created_at: c.created_at, user: C.publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(c.user_id)) }));
  const file = p.media_path ? db.prepare('SELECT * FROM files WHERE id=?').get(p.media_path) : null;
  return {
    id: p.id, body: p.body, created_at: p.created_at, author: owner ? C.publicUser(owner) : null,
    media_url: file ? `/api/files/${file.id}` : null, likes_count: likes, liked_by_me: liked, comments, comments_count: comments.length,
    hashtags: (p.body.match(/#[^\s#]+/g) || []),
  };
}
app.get('/posts/feed', authMiddleware, feat('social.feed'), (req, res) => {
  const followed = db.prepare('SELECT followed_id FROM follows WHERE follower_id=?').all(req.user.id).map(r => r.followed_id);
  const ids = [req.user.id, ...followed];
  const placeholders = ids.map(() => '?').join(',');
  const rows = ids.length ? db.prepare(`SELECT * FROM posts WHERE deleted_at IS NULL AND user_id IN (${placeholders}) ORDER BY created_at DESC LIMIT 50`).all(...ids)
    : db.prepare('SELECT * FROM posts WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 50').all();
  res.json({ posts: rows.map(p => serializePost(p, req.user.id)) });
});
app.get('/posts/explore', authMiddleware, (req, res) => {
  const rows = db.prepare('SELECT * FROM posts WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 50').all();
  res.json({ posts: rows.map(p => serializePost(p, req.user.id)) });
});
app.post('/posts/:id/like', authMiddleware, feat('social.like_comment'), (req, res) => {
  const p = db.prepare('SELECT * FROM posts WHERE id=?').get(req.params.id);
  if (!p) return err(res, 404, 'not_found', 'پست یافت نشد');
  const exists = db.prepare('SELECT 1 FROM post_likes WHERE post_id=? AND user_id=?').get(p.id, req.user.id);
  if (exists) db.prepare('DELETE FROM post_likes WHERE post_id=? AND user_id=?').run(p.id, req.user.id);
  else { db.prepare('INSERT OR IGNORE INTO post_likes(post_id,user_id,created_at) VALUES(?,?,?)').run(p.id, req.user.id, U.now()); C.notify(p.user_id, 'like', 'لایک جدید', req.user.display_name, '/social'); }
  res.json({ post: serializePost(p, req.user.id) });
});
app.post('/posts/:id/comments', authMiddleware, feat('social.like_comment'), (req, res) => {
  const p = db.prepare('SELECT * FROM posts WHERE id=?').get(req.params.id);
  if (!p) return err(res, 404, 'not_found', 'یافت نشد');
  const body = String(req.body?.body || '').trim().slice(0, 1000);
  if (!body) return err(res, 400, 'empty', 'کامنت خالی است');
  db.prepare('INSERT INTO post_comments(id,post_id,user_id,body,created_at) VALUES(?,?,?,?,?)').run(U.uid('cmt_'), p.id, req.user.id, body, U.now());
  res.status(201).json({ post: serializePost(p, req.user.id) });
});
app.delete('/posts/:id', authMiddleware, (req, res) => {
  db.prepare('UPDATE posts SET deleted_at=? WHERE id=? AND (user_id=? OR ? IN (\'owner\',\'admin\'))').run(U.now(), req.params.id, req.user.id, req.user.role);
  res.json({ ok: true });
});

/* ---------- organizations ---------- */
app.post('/workspaces', authMiddleware, feat('org.workspace'), (req, res) => {
  const name = String(req.body?.name || '').slice(0, 120);
  if (!name) return err(res, 400, 'missing', 'نام فضای کاری لازم است');
  const id = U.uid('ws_');
  db.prepare('INSERT INTO workspaces(id,owner_id,name,created_at) VALUES(?,?,?,?)').run(id, req.user.id, name, U.now());
  db.prepare('INSERT INTO workspace_members(workspace_id,user_id,role) VALUES(?,?,?)').run(id, req.user.id, 'owner');
  res.status(201).json({ workspace: { id, name } });
});
app.get('/workspaces', authMiddleware, feat('org.workspace'), (req, res) => {
  const rows = db.prepare('SELECT w.* FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.user_id=?').all(req.user.id);
  res.json({ workspaces: rows.map(w => ({ id: w.id, name: w.name, owner_id: w.owner_id, member_count: db.prepare('SELECT COUNT(*) c FROM workspace_members WHERE workspace_id=?').get(w.id).c, tasks_done: db.prepare('SELECT COUNT(*) c FROM tasks WHERE workspace_id=? AND done=1').get(w.id).c, tasks_total: db.prepare('SELECT COUNT(*) c FROM tasks WHERE workspace_id=?').get(w.id).c })) });
});
app.post('/workspaces/:id/members', authMiddleware, feat('org.workspace'), (req, res) => {
  const mine = db.prepare('SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=?').get(req.params.id, req.user.id);
  if (!mine || mine.role !== 'owner') return err(res, 403, 'forbidden', 'فقط مالک');
  if (!db.prepare('SELECT id FROM users WHERE id=?').get(req.body?.user_id)) return err(res, 404, 'user_not_found', 'کاربر یافت نشد');
  db.prepare('INSERT OR IGNORE INTO workspace_members(workspace_id,user_id,role) VALUES(?,?,?)').run(req.params.id, req.body.user_id, 'member');
  res.json({ ok: true });
});
app.get('/workspaces/:id/tasks', authMiddleware, feat('org.tasks'), (req, res) => {
  if (!db.prepare('SELECT 1 FROM workspace_members WHERE workspace_id=? AND user_id=?').get(req.params.id, req.user.id)) return err(res, 403, 'forbidden', 'عضو نیستید');
  res.json({ tasks: db.prepare('SELECT * FROM tasks WHERE workspace_id=? ORDER BY done, due_at').all(req.params.id) });
});
app.post('/workspaces/:id/tasks', authMiddleware, feat('org.tasks'), (req, res) => {
  if (!db.prepare('SELECT 1 FROM workspace_members WHERE workspace_id=? AND user_id=?').get(req.params.id, req.user.id)) return err(res, 403, 'forbidden', 'عضو نیستید');
  const id = U.uid('task_');
  db.prepare('INSERT INTO tasks(id,workspace_id,title,assignee_id,due_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?)')
    .run(id, req.params.id, String(req.body?.title || '').slice(0, 300), req.body?.assignee_id || null, req.body?.due_at || null, U.now(), U.now());
  res.status(201).json({ task: db.prepare('SELECT * FROM tasks WHERE id=?').get(id) });
});
app.patch('/tasks/:id', authMiddleware, feat('org.tasks'), (req, res) => {
  const t = db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.id);
  if (!t || !db.prepare('SELECT 1 FROM workspace_members WHERE workspace_id=? AND user_id=?').get(t.workspace_id, req.user.id)) return err(res, 403, 'forbidden', 'دسترسی ندارید');
  if (req.body?.done !== undefined) db.prepare('UPDATE tasks SET done=?, updated_at=? WHERE id=?').run(req.body.done ? 1 : 0, U.now(), t.id);
  if (req.body?.title !== undefined) db.prepare('UPDATE tasks SET title=? WHERE id=?').run(String(req.body.title).slice(0, 300), t.id);
  res.json({ task: db.prepare('SELECT * FROM tasks WHERE id=?').get(t.id) });
});

/* ---------- global search ---------- */
app.get('/search', authMiddleware, feat('search.global'), (req, res) => {
  const q = String(req.query.q || '').trim();
  const type = String(req.query.type || 'all');
  if (!q) return res.json({ users: [], chats: [], messages: [], files: [], posts: [], bots: [] });
  const like = `%${q}%`;
  const out = { users: [], chats: [], messages: [], files: [], posts: [], bots: [] };
  if (type === 'all' || type === 'user') out.users = db.prepare('SELECT * FROM users WHERE deleted_at IS NULL AND (display_name LIKE ? OR username LIKE ? OR phone=?) LIMIT 20').all(like, like, q).map(u => C.publicUser(u));
  if (type === 'all' || type === 'chat') out.chats = db.prepare("SELECT * FROM chats WHERE type IN ('group','channel') AND (title LIKE ? OR username LIKE ?) LIMIT 20").all(like, like).map(c => ({ id: c.id, type: c.type, title: c.title, username: c.username, members: C.memberIds(c.id).length }));
  if (type === 'all' || type === 'message') {
    const myChats = db.prepare('SELECT chat_id FROM chat_members WHERE user_id=?').all(req.user.id).map(r => r.chat_id);
    if (myChats.length) {
      const ph = myChats.map(() => '?').join(',');
      out.messages = db.prepare(`SELECT * FROM messages WHERE chat_id IN (${ph}) AND body LIKE ? AND deleted_for_all_at IS NULL ORDER BY created_at DESC LIMIT 30`)
        .all(...myChats, like).map(m => C.serializeMessage(m, req.user.id));
    }
  }
  if (type === 'all' || type === 'file') out.files = db.prepare('SELECT * FROM files WHERE owner_id=? AND original_name LIKE ? AND deleted_at IS NULL LIMIT 20').all(req.user.id, like)
    .map(f => ({ id: f.id, name: f.original_name, mime: f.mime, size: f.size, url: `/api/files/${f.id}` }));
  if (type === 'all' || type === 'post') out.posts = db.prepare('SELECT * FROM posts WHERE body LIKE ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 20').all(like).map(p => serializePost(p, req.user.id));
  if (type === 'all' || type === 'bot') out.bots = db.prepare('SELECT id,name,username FROM bots WHERE deleted_at IS NULL AND (name LIKE ? OR username LIKE ?) LIMIT 20').all(like, like);
  res.json(out);
});

/* ---------- admin ---------- */
const adminOnly = requireRole('owner', 'admin');
app.get('/admin/stats', authMiddleware, adminOnly, (req, res) => {
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const since = (d) => new Date(Date.now() - d * 86400e3).toISOString();
  res.json({
    users_total: one('SELECT COUNT(*) c FROM users WHERE deleted_at IS NULL').c,
    users_today: one('SELECT COUNT(*) c FROM users WHERE created_at>?', since(1)).c,
    users_online: realtime.clients.size,
    messages_total: one('SELECT COUNT(*) c FROM messages').c,
    groups_total: one("SELECT COUNT(*) c FROM chats WHERE type='group'").c,
    channels_total: one("SELECT COUNT(*) c FROM chats WHERE type='channel'").c,
    bots_total: one('SELECT COUNT(*) c FROM bots WHERE deleted_at IS NULL').c,
    calls_total: one('SELECT COUNT(*) c FROM calls').c,
    storage_bytes: one('SELECT COALESCE(SUM(size),0) s FROM files WHERE deleted_at IS NULL').s,
    revenue_toman: one("SELECT COALESCE(SUM(amount),0) s FROM transactions WHERE status='done' AND type='credit'").s,
    transactions_total: one('SELECT COUNT(*) c FROM transactions').c,
    stories_total: one('SELECT COUNT(*) c FROM stories').c,
    posts_total: one('SELECT COUNT(*) c FROM posts WHERE deleted_at IS NULL').c,
    reports_open: one("SELECT COUNT(*) c FROM reports WHERE status='open'").c,
    messages_by_day: db.prepare("SELECT date(created_at) d, COUNT(*) c FROM messages WHERE created_at>? GROUP BY d ORDER BY d").all(since(14)),
    users_by_day: db.prepare("SELECT date(created_at) d, COUNT(*) c FROM users WHERE created_at>? GROUP BY d ORDER BY d").all(since(14)),
    services: { database: 'up', websocket: 'up', uploads_writable: true },
  });
});
app.get('/admin/users', authMiddleware, adminOnly, (req, res) => {
  const q = String(req.query.q || ''); const like = `%${q}%`;
  const rows = q
    ? db.prepare('SELECT * FROM users WHERE deleted_at IS NULL AND (display_name LIKE ? OR username LIKE ? OR phone=? OR email=?) ORDER BY created_at DESC LIMIT 100').all(like, like, q, q)
    : db.prepare('SELECT * FROM users WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 100').all();
  res.json({ users: rows.map(u => ({ ...U.safeUser(u), storage_bytes: C.storageUsed(u.id), balance: walletBalance(u.id) })) });
});
app.patch('/admin/users/:id', authMiddleware, adminOnly, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return err(res, 404, 'not_found', 'یافت نشد');
  const { role, status, is_verified, display_name } = req.body || {};
  if (role && ['user', 'admin'].includes(role) && u.role !== 'owner') db.prepare('UPDATE users SET role=? WHERE id=?').run(role, u.id);
  if (status) db.prepare('UPDATE users SET status=? WHERE id=?').run(status, u.id);
  if (is_verified !== undefined) db.prepare('UPDATE users SET is_verified=? WHERE id=?').run(is_verified ? 1 : 0, u.id);
  if (display_name) db.prepare('UPDATE users SET display_name=? WHERE id=?').run(String(display_name).slice(0, 80), u.id);
  auditLog(req, 'admin_user_updated', 'users', { target: u.id, role, status });
  res.json({ user: U.safeUser(db.prepare('SELECT * FROM users WHERE id=?').get(u.id)) });
});
app.get('/admin/chats', authMiddleware, adminOnly, (req, res) => {
  const type = req.query.type || 'group';
  const rows = db.prepare('SELECT * FROM chats WHERE type=? ORDER BY updated_at DESC LIMIT 100').all(type);
  res.json({ chats: rows.map(c => ({ id: c.id, type: c.type, title: c.title, username: c.username, members: C.memberIds(c.id).length, messages: db.prepare('SELECT COUNT(*) c FROM messages WHERE chat_id=?').get(c.id).c, created_at: c.created_at })) });
});
app.get('/admin/reports', authMiddleware, adminOnly, (req, res) => {
  res.json({ reports: db.prepare('SELECT * FROM reports ORDER BY created_at DESC LIMIT 100').all() });
});
app.post('/admin/reports/:id/resolve', authMiddleware, adminOnly, (req, res) => {
  db.prepare("UPDATE reports SET status='resolved', resolved_at=?, resolved_by=? WHERE id=?").run(U.now(), req.user.id, req.params.id);
  res.json({ ok: true });
});
app.get('/admin/transactions', authMiddleware, adminOnly, (req, res) => {
  res.json({ transactions: db.prepare('SELECT * FROM transactions ORDER BY created_at DESC LIMIT 100').all() });
});
app.post('/admin/wallet/credit', authMiddleware, adminOnly, (req, res) => {
  const { user_id, amount, description } = req.body || {};
  if (!user_id || !Number(amount) || Number(amount) <= 0) return err(res, 400, 'bad_amount', 'مبلغ نامعتبر');
  if (!db.prepare('SELECT id FROM users WHERE id=?').get(user_id)) return err(res, 404, 'user_not_found', 'کاربر یافت نشد');
  db.prepare('INSERT INTO transactions(id,user_id,type,amount,status,description,created_at) VALUES(?,?,?,?,?,?,?)')
    .run(U.uid('tx_'), user_id, 'credit', Number(amount), 'done', description || 'شارژ توسط مدیر', U.now());
  auditLog(req, 'wallet_credited', 'transactions', { user_id, amount });
  res.json({ balance: walletBalance(user_id) });
});
app.post('/admin/discount-codes', authMiddleware, adminOnly, (req, res) => {
  const { code, percent, max_uses } = req.body || {};
  if (!code || !Number(percent)) return err(res, 400, 'missing', 'کد و درصد لازم است');
  db.prepare('INSERT INTO discount_codes(code,percent,max_uses) VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET percent=excluded.percent, max_uses=excluded.max_uses, active=1')
    .run(String(code), Number(percent), Number(max_uses || 0));
  res.json({ ok: true });
});
app.get('/admin/audit', authMiddleware, adminOnly, (req, res) => {
  res.json({ audit: db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100').all() });
});
app.get('/admin/bots', authMiddleware, adminOnly, (req, res) => {
  res.json({ bots: db.prepare('SELECT id,owner_id,name,username,webhook_url,is_active,created_at,last_used_at FROM bots WHERE deleted_at IS NULL').all() });
});
const SETTING_KEYS = ['app_name', 'support_email', 'app_url', 'registration_open', 'sms_provider', 'sms_line', 'sms_template_id', 'sms_base_url', 'ai_base_url', 'ai_model', 'payment_provider', 'zibal_merchant', 'zarinpal_merchant', 'default_storage_quota_mb'];
const SECRET_KEYS = ['sms_api_key', 'ai_api_key'];
app.get('/admin/settings', authMiddleware, adminOnly, (req, res) => {
  const out = {};
  for (const k of SETTING_KEYS) out[k] = C.getSetting(db, k, '');
  for (const k of SECRET_KEYS) out[k] = { configured: !!C.getSetting(db, k, '') };
  res.json({ settings: out });
});
app.put('/admin/settings', authMiddleware, adminOnly, (req, res) => {
  for (const k of SETTING_KEYS) if (req.body?.[k] !== undefined) C.setSetting(db, k, req.body[k]);
  for (const k of SECRET_KEYS) if (req.body?.[k]) C.setSetting(db, k, U.encryptText(String(req.body[k])));
  auditLog(req, 'settings_updated', 'settings', { keys: Object.keys(req.body || {}) });
  res.json({ ok: true });
});
app.put('/admin/features', authMiddleware, adminOnly, (req, res) => {
  const { key, enabled } = req.body || {};
  if (!C.KEYS.has(key)) return err(res, 400, 'unknown_feature', 'قابلیت ناشناخته');
  db.prepare('UPDATE feature_flags SET enabled=?, updated_at=? WHERE key=?').run(enabled ? 1 : 0, U.now(), key);
  auditLog(req, 'feature_toggled', 'features', { key, enabled });
  res.json({ ok: true, key, enabled: !!enabled });
});
app.get('/admin/features', authMiddleware, adminOnly, (req, res) => {
  res.json({ features: C.FEATURES.map(f => ({ ...f, enabled: featureEnabled(f.key) })) });
});
app.post('/admin/backup', authMiddleware, adminOnly, (req, res) => {
  const tables = ['users', 'chats', 'chat_members', 'messages', 'files', 'stories', 'posts', 'bots', 'transactions', 'subscriptions', 'reports', 'feature_flags'];
  const dump = { exported_at: U.now(), version: '1.0.0', tables: {} };
  for (const t of tables) {
    try {
      const rows = db.prepare(`SELECT * FROM ${t}`).all();
      dump.tables[t] = rows.map(r => {
        const c = { ...r };
        for (const s of ['password_hash', 'token_hash', 'twofa_secret', 'code_hash']) if (s in c) c[s] = '[redacted]';
        return c;
      });
    } catch {}
  }
  auditLog(req, 'backup_created', 'system', {});
  res.setHeader('Content-Disposition', 'attachment; filename="zirahame-backup.json"');
  res.json(dump);
});
app.get('/admin/install-log', authMiddleware, adminOnly, (req, res) => {
  res.json({ audit: db.prepare("SELECT * FROM audit_logs WHERE action LIKE 'owner%' OR action LIKE '%install%' ORDER BY created_at DESC LIMIT 20").all() });
});

/* ---------- errors ---------- */
app.use((e, req, res, next) => {
  if (e.type === 'entity.too.large') return err(res, 413, 'payload_too_large', 'بدنه درخواست بزرگ است');
  exception(res, e);
});
module.exports = app;
