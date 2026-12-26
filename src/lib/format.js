// Shared formatting helpers (server + client safe).
export const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
export function faNum(input, lang = 'fa') {
  if (input === null || input === undefined) return '';
  const s = String(input);
  return lang === 'fa' ? s.replace(/[0-9]/g, (d) => FA_DIGITS[+d]) : s;
}
export function compactNum(n, lang = 'fa') {
  n = Number(n) || 0;
  let s;
  if (n >= 1e9) s = (n / 1e9).toFixed(1).replace(/\.0$/, '') + (lang === 'fa' ? ' میلیارد' : 'B');
  else if (n >= 1e6) s = (n / 1e6).toFixed(1).replace(/\.0$/, '') + (lang === 'fa' ? ' میلیون' : 'M');
  else if (n >= 1e4) s = (n / 1e3).toFixed(1).replace(/\.0$/, '') + (lang === 'fa' ? ' هزار' : 'k');
  else s = String(n);
  return faNum(s, lang);
}
export function fmtSize(bytes, lang = 'fa') {
  if (!bytes) return faNum('0', lang);
  const u = lang === 'fa' ? ['B', 'KB', 'MB', 'GB'] : ['B', 'KB', 'MB', 'GB'];
  let i = 0, v = Number(bytes);
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return faNum((i ? v.toFixed(1).replace(/\.0$/, '') : v) + ' ' + u[i], lang);
}
export function fmtDuration(sec, lang = 'fa') {
  sec = Math.round(Number(sec) || 0);
  const m = Math.floor(sec / 60), s = sec % 60, h = Math.floor(m / 60);
  const p = (x) => String(x).padStart(2, '0');
  const out = h ? `${p(h)}:${p(m % 60)}:${p(s)}` : `${p(m)}:${p(s)}`;
  return faNum(out, lang);
}
export function fmtClock(ts, lang = 'fa') {
  if (!ts) return '';
  const d = new Date(ts);
  const p = (x) => String(x).padStart(2, '0');
  return faNum(`${p(d.getHours())}:${p(d.getMinutes())}`, lang);
}
const WEEKDAYS = { fa: ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'], en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] };
const MONTHS = { fa: ['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر'], en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] };
export function fmtDay(ts, lang = 'fa') {
  const d = new Date(ts), now = new Date();
  const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const yest = new Date(now); yest.setDate(now.getDate() - 1);
  if (same(d, now)) return lang === 'fa' ? 'امروز' : 'Today';
  if (same(d, yest)) return lang === 'fa' ? 'دیروز' : 'Yesterday';
  if (now - d < 7 * 864e5) return WEEKDAYS[lang][d.getDay()];
  return faNum(`${d.getDate()} ${MONTHS[lang][d.getMonth()]}`, lang);
}
export function fmtChatTime(ts, lang = 'fa') {
  if (!ts) return '';
  const diff = Date.now() - ts;
  if (diff < 864e5 && new Date(ts).getDate() === new Date().getDate()) return fmtClock(ts, lang);
  if (diff < 7 * 864e5) return fmtDay(ts, lang);
  const d = new Date(ts);
  return faNum(`${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`, lang);
}
export function timeAgo(ts, lang = 'fa') {
  if (!ts) return '';
  const s = Math.floor((Date.now() - ts) / 1000);
  const L = {
    fa: { just: 'الان', m: 'دقیقه پیش', h: 'ساعت پیش', d: 'روز پیش', w: 'هفته پیش' },
    en: { just: 'just now', m: 'm ago', h: 'h ago', d: 'd ago', w: 'w ago' },
  }[lang];
  if (s < 45) return L.just;
  if (s < 3600) return faNum(Math.floor(s / 60), lang) + ' ' + L.m;
  if (s < 86400) return faNum(Math.floor(s / 3600), lang) + ' ' + L.h;
  if (s < 7 * 86400) return faNum(Math.floor(s / 86400), lang) + ' ' + L.d;
  if (s < 30 * 86400) return faNum(Math.floor(s / 604800), lang) + ' ' + L.w;
  return fmtDay(ts, lang);
}
export function initials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
// Telegram-like deterministic avatar gradients
export const AVATAR_GRADS = [
  'linear-gradient(135deg,#ff8a5c,#e05299)', 'linear-gradient(135deg,#37aee2,#1e96c8)',
  'linear-gradient(135deg,#7b6cf0,#4a3aff)', 'linear-gradient(135deg,#2ecc71,#1abc9c)',
  'linear-gradient(135deg,#f39c12,#e74c3c)', 'linear-gradient(135deg,#e91e63,#9c27b0)',
  'linear-gradient(135deg,#00bcd4,#3f51b5)', 'linear-gradient(135deg,#8bc34a,#009688)',
];
export function avatarGrad(seed) {
  let h = 0; const s = String(seed ?? '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return AVATAR_GRADS[h % AVATAR_GRADS.length];
}
export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
