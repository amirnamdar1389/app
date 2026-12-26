// Rasterizes assets/icons/svg/*.svg → PNG + WebP icon pack using resvg.
// Run: npm run icons   (needs devDependency @resvg/resvg-js installed)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Resvg } from '@resvg/resvg-js';

const root = path.resolve('.');
const svgDir = path.join(root, 'assets/icons/svg');
const pngDir = path.join(root, 'assets/icons/png');
const webpDir = path.join(root, 'assets/icons/webp');
const pubDir = path.join(root, 'public/icons');
for (const d of [pngDir, webpDir, pubDir]) fs.mkdirSync(d, { recursive: true });

function render(svgPath, size, outPng) {
  const svg = fs.readFileSync(svgPath, 'utf8');
  const r = new Resvg(svg, {
    fitTo: { mode: 'width', value: size },
    background: 'rgba(0,0,0,0)',
    font: { loadSystemFonts: true },
  });
  fs.writeFileSync(outPng, r.render().asPng());
}
function toWebp(pngPath, outWebp) {
  try { execFileSync('convert', [pngPath, outWebp], { stdio: 'pipe' }); return true; } catch { return false; }
}

let count = 0, webpOk = 0;
for (const f of fs.readdirSync(svgDir).filter((x) => x.endsWith('.svg'))) {
  const name = f.replace(/\.svg$/, '');
  const png = path.join(pngDir, `${name}.png`);
  render(path.join(svgDir, f), 128, png);
  if (toWebp(png, path.join(webpDir, `${name}.webp`))) webpOk++;
  count++;
}
const logo = path.join(svgDir, 'zirachats-logo.svg');
render(logo, 192, path.join(pubDir, 'zirachats-192.png'));
render(logo, 512, path.join(pubDir, 'zirachats-512.png'));
render(logo, 180, path.join(pubDir, 'apple-touch-icon.png'));
render(logo, 192, path.join(pngDir, 'zirachats-logo-192.png'));
if (toWebp(path.join(pubDir, 'zirachats-192.png'), path.join(pubDir, 'zirachats-192.webp'))) webpOk++;
console.log(`Built ${count} icons (PNG 128px) · WebP converted: ${webpOk} · PWA icons in public/icons/`);
