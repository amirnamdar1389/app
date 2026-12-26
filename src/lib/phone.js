// Client-side mirror of server phone normalization
export function normalizePhoneClient(input) {
  let p = String(input || '').replace(/[\s\-()]/g, '').replace(/[^0-9+]/g, '');
  if (p.startsWith('+98')) p = '0' + p.slice(3);
  else if (p.startsWith('0098')) p = '0' + p.slice(4);
  else if (p.startsWith('98') && p.length === 12) p = '0' + p.slice(2);
  else if (/^9\d{9}$/.test(p)) p = '0' + p;
  return /^09\d{9}$/.test(p) ? p : null;
}
export function formatPhoneInput(v) {
  const d = String(v).replace(/\D/g, '').slice(0, 11);
  return d.replace(/^(\d{4})(\d{3})(\d{0,4})$/, (m, a, b, c) => [a, b, c].filter(Boolean).join(' '));
}
