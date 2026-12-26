import { hashCode } from './auth.js';

// ─── Phone normalization (Iran) ───────────────────────────────────────────────
export function normalizePhone(input) {
  let p = String(input || '').replace(/[\s\-()]/g, '').replace(/[^0-9+]/g, '');
  if (p.startsWith('+98')) p = '0' + p.slice(3);
  else if (p.startsWith('0098')) p = '0' + p.slice(4);
  else if (p.startsWith('98') && p.length === 12) p = '0' + p.slice(2);
  else if (/^9\d{9}$/.test(p)) p = '0' + p;
  return /^09\d{9}$/.test(p) ? p : null;
}
export function isValidUsername(u) {
  return /^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(String(u || ''));
}
export const smsConfigured = () => Boolean(process.env.SMSIR_API_KEY && (process.env.SMSIR_VERIFY_TEMPLATE_ID || process.env.SMSIR_LINE_NUMBER));
export const devCodesAllowed = () => process.env.ALLOW_DEV_CODES === '1' && !smsConfigured();

// ─── SMS.ir integration ───────────────────────────────────────────────────────
// Docs: POST https://api.sms.ir/v1/send/verify  {mobile, templateId, parameters:[{name,value}]}
// Fallback classic endpoint needs a line number + message text.
async function sendViaSmsIr(phone, code) {
  const key = process.env.SMSIR_API_KEY;
  if (!key) return false;
  try {
    if (process.env.SMSIR_VERIFY_TEMPLATE_ID) {
      const res = await fetch('https://api.sms.ir/v1/send/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': key },
        body: JSON.stringify({
          mobile: phone,
          templateId: Number(process.env.SMSIR_VERIFY_TEMPLATE_ID),
          parameters: [{ name: 'CODE', value: code }],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && (data.status === 1 || data.status === 'SUCCESS' || data.success)) return true;
      console.error('[sms.ir verify]', res.status, data);
      return false;
    }
    if (process.env.SMSIR_LINE_NUMBER) {
      const text = `کد تأیید زیرا چت: ${code}`;
      const res = await fetch('https://api.sms.ir/v1/send/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': key },
        body: JSON.stringify({ lineNumber: Number(process.env.SMSIR_LINE_NUMBER), messageTexts: [text], mobiles: [phone] }),
      });
      return res.ok;
    }
  } catch (e) { console.error('[sms.ir]', e); }
  return false;
}

// ─── Login codes (stored hashed, rate-limited) ────────────────────────────────
export function makeCode() { return String(Math.floor(10000 + Math.random() * 90000)); }

export async function issueLoginCode(db, phone) {
  const now = Date.now();
  const last = db.prepare('SELECT created_at FROM otp_codes WHERE phone=? ORDER BY id DESC LIMIT 1').get(phone);
  if (last && now - last.created_at < 60_000) {
    return { error: 'resend_too_soon', waitSec: Math.ceil((60_000 - (now - last.created_at)) / 1000) };
  }
  const hourAgo = db.prepare('SELECT COUNT(*) c FROM otp_codes WHERE phone=? AND created_at>?').get(phone, now - 3600_000);
  if (hourAgo.c >= 5) return { error: 'too_many_today' };
  const code = makeCode();
  db.prepare('INSERT INTO otp_codes(phone,code_hash,purpose,expires_at,created_at) VALUES(?,?,?,?,?)')
    .run(phone, hashCode(phone + ':' + code), 'login', now + 2 * 60_000, now);
  const sent = await sendViaSmsIr(phone, code);
  if (!sent && devCodesAllowed()) {
    console.log(`\n[ZiraChat DEV CODE] ${phone} → ${code}\n`);
    return { ok: true, devCode: code, sentViaSms: false };
  }
  if (!sent && !smsConfigured()) {
    // SMS not configured and dev codes disabled: still refuse silently-but-clearly.
    console.log(`\n[ZiraChat CODE] ${phone} → ${code} (SMS.ir not configured)\n`);
    return { ok: true, devCode: process.env.ALLOW_DEV_CODES === '1' ? code : null, sentViaSms: false };
  }
  return { ok: true, devCode: null, sentViaSms: sent };
}

export function checkLoginCode(db, phone, code, { consume = true } = {}) {
  const row = db.prepare("SELECT * FROM otp_codes WHERE phone=? AND purpose='login' AND consumed=0 ORDER BY id DESC LIMIT 1").get(phone);
  if (!row) return { error: 'no_code' };
  if (row.expires_at < Date.now()) return { error: 'expired' };
  if (row.attempts >= 5) return { error: 'locked' };
  if (row.code_hash !== hashCode(phone + ':' + String(code).trim())) {
    db.prepare('UPDATE otp_codes SET attempts=attempts+1 WHERE id=?').run(row.id);
    return { error: 'wrong', left: 5 - row.attempts - 1 };
  }
  if (consume) db.prepare('UPDATE otp_codes SET consumed=1 WHERE id=?').run(row.id);
  return { ok: true };
}
