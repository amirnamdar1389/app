'use strict';
/**
 * SMS provider abstraction. Production default is SMS.ir (real HTTP API);
 * `console` provider is for local development only and never returns codes
 * to clients unless ALLOW_DEV_OTP=true (non-production).
 *  SMS.ir docs: POST https://api.sms.ir/v1/send/verify  header X-API-Key
 *  body { mobile, templateId, parameters:[{name,value}] }
 */
function settingsProvider(db) {
  const get = (k) => db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value || '';
  return {
    name: process.env.SMS_PROVIDER || get('sms_provider') || 'console',
    apiKey: get('sms_api_key') || process.env.SMS_API_KEY || '',
    line: get('sms_line') || process.env.SMS_LINE || '',
    templateId: Number(get('sms_template_id') || process.env.SMS_TEMPLATE_ID || 0),
    baseUrl: (get('sms_base_url') || process.env.SMS_BASE_URL || 'https://api.sms.ir').replace(/\/$/, ''),
  };
}
async function sendOtp(db, phone, code) {
  const cfg = settingsProvider(db);
  if (cfg.name === 'smsir' || cfg.name === 'sms.ir') {
    if (!cfg.apiKey || !cfg.templateId) throw Object.assign(new Error('SMS.ir پیکربندی نشده است (apiKey/templateId)'), { status: 503, code: 'sms_not_configured' });
    const res = await fetch(`${cfg.baseUrl}/v1/send/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': cfg.apiKey },
      body: JSON.stringify({ mobile: phone, templateId: cfg.templateId, parameters: [{ name: 'CODE', value: String(code) }] }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.status !== 1) throw Object.assign(new Error(`SMS.ir خطا: ${data.message || res.status}`), { status: 502, code: 'sms_provider_error' });
    return { provider: 'smsir', ref: data.data?.packetNumber || null };
  }
  if (cfg.name === 'console') {
    console.log(`[ZIRA][dev-sms] OTP for ${phone}: ${code}`);
    return { provider: 'console' };
  }
  throw Object.assign(new Error(`ارائه‌دهنده پیامک ناشناخته: ${cfg.name}`), { status: 503 });
}
async function sendText(db, phone, text) {
  const cfg = settingsProvider(db);
  if (cfg.name === 'console') { console.log(`[ZIRA][dev-sms] to ${phone}: ${text}`); return { provider: 'console' }; }
  if ((cfg.name === 'smsir' || cfg.name === 'sms.ir') && cfg.apiKey) {
    const res = await fetch(`${cfg.baseUrl}/v1/send/bulk`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-Key': cfg.apiKey },
      body: JSON.stringify({ mobiles: [phone], lineNumber: cfg.line || undefined, message: text }),
    });
    if (!res.ok) throw new Error(`SMS.ir send failed ${res.status}`);
    return { provider: 'smsir' };
  }
  throw Object.assign(new Error('سرویس پیامک پیکربندی نشده'), { status: 503 });
}
module.exports = { sendOtp, sendText, settingsProvider };
