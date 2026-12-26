// Generates FEATURES.md (the 253-feature catalogue) from src/lib/features.js
import fs from 'node:fs';
import { FEATURES, FEATURE_CATEGORIES, FEATURE_COUNT, STATUS_META } from '../src/lib/features.js';

const lines = [
  '# ✨ وان‌گرام — فهرست ۲۵۳ قابلیت اختصاصی',
  '',
  `مجموع: **${FEATURE_COUNT} قابلیت** در ${FEATURE_CATEGORIES.length} دسته`,
  'وضعیت‌ها: فعال ' + FEATURES.filter((f) => f.status === 'active').length + ' · بتا ' + FEATURES.filter((f) => f.status === 'beta').length + ' · به‌زودی ' + FEATURES.filter((f) => f.status === 'soon').length,
  '',
  '> همین فهرست به‌صورت زنده داخل برنامه هم هست: تنظیمات ← درباره وان‌گرام ← ۲۵۳ قابلیت (و پنل مدیر ← قابلیت‌ها).',
  '',
];
for (const c of FEATURE_CATEGORIES) {
  const items = FEATURES.filter((f) => f.cat === c.key);
  lines.push(`## ${c.fa} (${items.length})`, '');
  for (const f of items) {
    const st = f.status === 'active' ? '' : ` — _${STATUS_META[f.status].fa}_`;
    lines.push(`${f.id}. ${f.name}${st}`);
  }
  lines.push('');
}
fs.writeFileSync('FEATURES.md', lines.join('\n'), 'utf8');
console.log(`FEATURES.md written (${FEATURE_COUNT} features)`);
