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
    <stop offset="0" stop-color="#37aee2"/><stop offset="1" stop-color="#1e96c8"/>
  </linearGradient></defs>
  <rect width="512" height="512" rx="115" fill="url(#g)"/>
  <path fill="#ffffff" transform="translate(56,52) scale(16.6)" d="${ICON_PATHS.plane.d}"/>
</svg>
`;
fs.writeFileSync(path.join(out, 'onegram-logo.svg'), logo);
console.log(`Wrote ${Object.keys(ICON_PATHS).length + 1} SVG icons to assets/icons/svg/`);
