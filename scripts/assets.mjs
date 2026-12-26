import sharp from 'sharp';
import fs from 'node:fs/promises';
await fs.mkdir('public', { recursive: true });
await sharp('public/logo.svg').resize(512, 512).png().toFile('public/logo.png');
await sharp('public/logo.svg').resize(512, 512).webp({ quality: 90 }).toFile('public/logo.webp');
console.log('Created logo.png and logo.webp');
await import('./icons.mjs');
