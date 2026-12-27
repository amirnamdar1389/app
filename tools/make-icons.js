'use strict';
/**
 * Developer utility: derive the panel's PNG icon set from the 512px master
 * `web/assets/img/logo.png`. Usage: node tools/make-icons.js
 * Pure Node (zlib) — no image libraries required.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { encodePng } = require('../lib/png');

const IMG_DIR = path.join(__dirname, '..', 'web', 'assets', 'img');

function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a png');
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  const idat = [];
  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += len + 12;
  }
  if (bitDepth !== 8) throw new Error(`unsupported bit depth ${bitDepth}`);
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error(`unsupported colour type ${colorType}`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(width * height * 4);
  const prev = Buffer.alloc(stride);
  let pos = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[pos];
    pos += 1;
    const line = Buffer.from(raw.subarray(pos, pos + stride));
    pos += stride;
    for (let i = 0; i < stride; i += 1) {
      const a = i >= channels ? line[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      switch (filter) {
        case 1: line[i] = (line[i] + a) & 0xff; break;
        case 2: line[i] = (line[i] + b) & 0xff; break;
        case 3: line[i] = (line[i] + ((a + b) >> 1)) & 0xff; break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          const pred = pa <= pb && pa <= pc ? a : (pb <= pc ? b : c);
          line[i] = (line[i] + pred) & 0xff;
          break;
        }
        default: break;
      }
    }
    line.copy(prev);
    for (let x = 0; x < width; x += 1) {
      const src = x * channels;
      const dst = (y * width + x) * 4;
      if (channels === 4) {
        out[dst] = line[src];
        out[dst + 1] = line[src + 1];
        out[dst + 2] = line[src + 2];
        out[dst + 3] = line[src + 3];
      } else if (channels === 3) {
        out[dst] = line[src];
        out[dst + 1] = line[src + 1];
        out[dst + 2] = line[src + 2];
        out[dst + 3] = 255;
      } else if (channels === 1) {
        out[dst] = out[dst + 1] = out[dst + 2] = line[src];
        out[dst + 3] = 255;
      } else {
        out[dst] = out[dst + 1] = out[dst + 2] = line[src];
        out[dst + 3] = line[src + 1];
      }
    }
  }
  return { width, height, rgba: out };
}

/** Box-filter resize (good quality for downscaling icons). */
function resize({ width, height, rgba }, targetW, targetH = targetW) {
  const out = Buffer.alloc(targetW * targetH * 4);
  const scaleX = width / targetW;
  const scaleY = height / targetH;
  for (let y = 0; y < targetH; y += 1) {
    const y0 = Math.floor(y * scaleY);
    const y1 = Math.min(height, Math.max(y0 + 1, Math.floor((y + 1) * scaleY)));
    for (let x = 0; x < targetW; x += 1) {
      const x0 = Math.floor(x * scaleX);
      const x1 = Math.min(width, Math.max(x0 + 1, Math.floor((x + 1) * scaleX)));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      for (let sy = y0; sy < y1; sy += 1) {
        for (let sx = x0; sx < x1; sx += 1) {
          const i = (sy * width + sx) * 4;
          r += rgba[i];
          g += rgba[i + 1];
          b += rgba[i + 2];
          a += rgba[i + 3];
          n += 1;
        }
      }
      const o = (y * targetW + x) * 4;
      out[o] = Math.round(r / n);
      out[o + 1] = Math.round(g / n);
      out[o + 2] = Math.round(b / n);
      out[o + 3] = Math.round(a / n);
    }
  }
  return { width: targetW, height: targetH, rgba: out };
}

const SOURCE = path.join(IMG_DIR, 'logo.png');
const source = decodePng(fs.readFileSync(SOURCE));
const targets = [
  ['logo-256.png', 256],
  ['logo-192.png', 192],
  ['apple-touch-icon.png', 180],
  ['favicon.png', 64],
  ['favicon-32.png', 32],
];

for (const [name, size] of targets) {
  const out = resize(source, size, size);
  fs.writeFileSync(path.join(IMG_DIR, name), encodePng(out.width, out.height, out.rgba));
  console.log(`wrote ${name} (${size}x${size})`);
}
console.log('source:', `${source.width}x${source.height}`);
