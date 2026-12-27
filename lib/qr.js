'use strict';
/**
 * QR rendering — true PNG (via ./png) and SVG, server side, zero dependencies.
 */
const qrcode = require('../vendor/qrcode.js');
const { encodePng } = require('./png');

qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];

function matrix(text, level = 'M') {
  const qr = qrcode(0, level);
  qr.addData(String(text));
  qr.make();
  const count = qr.getModuleCount();
  const rows = [];
  for (let r = 0; r < count; r += 1) {
    const row = [];
    for (let c = 0; c < count; c += 1) row.push(qr.isDark(r, c));
    rows.push(row);
  }
  return { count, rows };
}

/**
 * @param {string} text payload
 * @param {{scale?:number, margin?:number, dark?:number[], light?:number[]}} opts
 * @returns {Buffer} PNG
 */
function png(text, opts = {}) {
  const scale = Math.max(1, Math.min(24, opts.scale || 8));
  const margin = Math.max(0, opts.margin ?? 4);
  const dark = opts.dark || [11, 15, 25];
  const light = opts.light || [255, 255, 255, 255];
  const { count, rows } = matrix(text, opts.level || 'M');
  const size = (count + margin * 2) * scale;
  const canvas = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i += 1) {
    canvas[i * 4] = light[0];
    canvas[i * 4 + 1] = light[1];
    canvas[i * 4 + 2] = light[2];
    canvas[i * 4 + 3] = light[3] ?? 255;
  }
  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (!rows[r][c]) continue;
      const y0 = (r + margin) * scale;
      const x0 = (c + margin) * scale;
      for (let y = y0; y < y0 + scale; y += 1) {
        for (let x = x0; x < x0 + scale; x += 1) {
          const i = (y * size + x) * 4;
          canvas[i] = dark[0];
          canvas[i + 1] = dark[1];
          canvas[i + 2] = dark[2];
          canvas[i + 3] = 255;
        }
      }
    }
  }
  return encodePng(size, size, canvas);
}

function svg(text, opts = {}) {
  const margin = Math.max(0, opts.margin ?? 4);
  const { count, rows } = matrix(text, opts.level || 'M');
  const size = count + margin * 2;
  let path = '';
  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (rows[r][c]) path += `M${c + margin},${r + margin}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">`
    + `<rect width="${size}" height="${size}" fill="#ffffff"/><path d="${path}" fill="#0b0f19"/></svg>`;
}

function ascii(text, level = 'M') {
  const { count, rows } = matrix(text, level);
  return rows.map((row) => row.map((d) => (d ? '██' : '  ')).join('')).join('\n');
}

function dataUrl(text, opts = {}) {
  return `data:image/png;base64,${png(text, opts).toString('base64')}`;
}

module.exports = { png, svg, ascii, dataUrl, matrix };
