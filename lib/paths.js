'use strict';
/**
 * Portal — path resolution.
 * Works both when installed on a server (/opt/portal + /var/lib/portal + /etc/portal)
 * and when running straight out of a git checkout (./.data).
 */
const fs = require('fs');
const path = require('path');

const HOME = path.resolve(__dirname, '..');
const IS_ROOT = typeof process.getuid === 'function' && process.getuid() === 0;

function readMainConfig() {
  const file = process.env.PORTAL_CONFIG || '/etc/portal/config.json';
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const json = JSON.parse(raw);
    return { file, ...json };
  } catch {
    return { file, missing: true };
  }
}

function canWrite(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function resolveDataDir(mainConfig) {
  const candidates = [];
  if (process.env.PORTAL_DATA_DIR) candidates.push(path.resolve(process.env.PORTAL_DATA_DIR));
  if (mainConfig && mainConfig.dataDir) candidates.push(mainConfig.dataDir);
  if (IS_ROOT) candidates.push('/var/lib/portal');
  candidates.push(path.join(HOME, '.data'));
  for (const dir of candidates) {
    if (canWrite(dir)) return dir;
  }
  return path.join(HOME, '.data');
}

const mainConfig = readMainConfig();
const DATA_DIR = resolveDataDir(mainConfig);

const paths = {
  HOME,
  IS_ROOT,
  mainConfigFile: mainConfig.file,
  mainConfig,
  DATA_DIR,
  DB_FILE: path.join(DATA_DIR, 'portal.json'),
  BACKUP_DIR: process.env.PORTAL_BACKUP_DIR || path.join(DATA_DIR, 'backups'),
  LOG_DIR: process.env.PORTAL_LOG_DIR || (canWrite('/var/log/portal') ? '/var/log/portal' : path.join(DATA_DIR, 'logs')),
  WEB_DIR: path.join(HOME, 'web'),
  VENDOR_DIR: path.join(HOME, 'vendor'),
  WG_DIR: process.env.PORTAL_WG_DIR || '/etc/wireguard',
  TLS_DIR: process.env.PORTAL_TLS_DIR || '/etc/portal/tls',
  version: require('../package.json').version,
};

for (const dir of [paths.DATA_DIR, paths.BACKUP_DIR, paths.LOG_DIR]) {
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o750 });
  } catch { /* read-only fs — handled at runtime */ }
}

module.exports = paths;
