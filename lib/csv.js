'use strict';
/**
 * Tiny CSV reader/writer (RFC 4180-ish) used by the peer import/export
 * endpoints and the audit log download. No dependencies on purpose.
 */

function escapeCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function stringify(rows) {
  return `${rows.map((row) => row.map(escapeCell).join(',')).join('\r\n')}\r\n`;
}

function parse(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const input = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') { cell += '"'; i += 1; } else { quoted = false; }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') { quoted = true; continue; }
    if (ch === ',') { row.push(cell); cell = ''; continue; }
    if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
    cell += ch;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((value) => String(value).trim() !== ''));
}

/** Parse into objects keyed by the first row (lower-cased, trimmed headers). */
function parseObjects(text) {
  const rows = parse(text);
  if (!rows.length) return [];
  const headers = rows[0].map((h) => String(h).trim().toLowerCase());
  return rows.slice(1).map((row) => {
    const out = {};
    headers.forEach((key, index) => { out[key] = row[index] === undefined ? '' : String(row[index]).trim(); });
    return out;
  });
}

module.exports = { stringify, parse, parseObjects, escapeCell };
