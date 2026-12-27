'use strict';
/**
 * WireGuard key material — pure Node crypto (X25519), no `wg` binary required.
 * WireGuard private keys are clamped 32-byte Curve25519 scalars in base64.
 */
const crypto = require('crypto');

const PKCS8_PREFIX = Buffer.from('302e020100300506032b656e04220420', 'hex'); // 16 bytes
const SPKI_PREFIX = Buffer.from('302a300506032b656e032100', 'hex'); // 12 bytes

function clampScalar(buf) {
  const out = Buffer.from(buf);
  out[0] &= 248;
  out[31] &= 127;
  out[31] |= 64;
  return out;
}

function genKey() {
  return clampScalar(crypto.randomBytes(32)).toString('base64');
}

function genPsk() {
  return crypto.randomBytes(32).toString('base64');
}

function rawFromBase64(key) {
  const buf = Buffer.from(String(key || '').trim(), 'base64');
  if (buf.length !== 32) throw new Error('invalid WireGuard key length');
  return buf;
}

function isValidKey(key) {
  try {
    rawFromBase64(key);
    return true;
  } catch {
    return false;
  }
}

function pubKey(privateKey) {
  const raw = clampScalar(rawFromBase64(privateKey));
  const der = Buffer.concat([PKCS8_PREFIX, raw]);
  const privateObj = crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
  const spki = crypto.createPublicKey(privateObj).export({ format: 'der', type: 'spki' });
  return spki.subarray(spki.length - 32).toString('base64');
}

module.exports = { genKey, genPsk, pubKey, isValidKey, clampScalar, rawFromBase64 };
