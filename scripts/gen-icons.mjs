// Generates the OneGram icon pack (SVG sources) from src/lib/iconPaths.js
// Then run: bash scripts/build-icons.sh  → PNG + WebP versions via ImageMagick
import fs from 'node:fs';
import path from 'node:path';
import { ICON_PATHS } from '../src/lib/iconPaths.js';

const out = path.resolve('assets/icons/svg');
fs.mkdirSync(out, { recursive: true });

for (const [name, p] of Object.entries(ICON_PATHS)) {
  const body = p.fill
    ? `<path d="${p.d}" fill="#2aabee"/>`
    : `<path d="${p.d}" fill="none" stroke="#2aabee" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>`;
  fs.writeFileSync(path.join(out, `${name}.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg>\n`);
}

// App logo: rounded square, telegram gradient, white paper plane
const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#6d5cff"/><stop offset="1" stop-color="#00c2e8"/>
  </linearGradient></defs>
  <rect width="512" height="512" rx="118" fill="url(#g)"/>
  <path fill="#ffffff" d="M116 150h280a58 58 0 0 1 58 58v84a58 58 0 0 1-58 58H262l-66 52 10-52h-90a58 58 0 0 1-58-58v-84a58 58 0 0 1 58-58Z"/>
  <path fill="url(#g)" d="M188 192h140v34l-74 74h76v30H182v-30l74-76h-68v-32Z"/>
</svg>
`;
fs.writeFileSync(path.join(out, 'zirachats-logo.svg'), logo);
console.log(`Wrote ${Object.keys(ICON_PATHS).length + 1} SVG icons to assets/icons/svg/`);
