'use strict';
/**
 * Update awareness + self-update.
 * The panel is git-versioned: tags look like v1.4.0. We compare the local
 * package version with the newest tag on the remote (git ls-remote) or, when
 * git is unavailable, with the published package.json over HTTPS.
 */
const { execFile } = require('child_process');
const https = require('https');
const path = require('path');
const paths = require('./paths');

const run = (cmd, args, timeout = 10000) => new Promise((resolve) => {
  execFile(cmd, args, { timeout, cwd: paths.HOME }, (err, stdout, stderr) => {
    if (err) resolve({ ok: false, error: String(stderr || err.message).trim() });
    else resolve({ ok: true, stdout: String(stdout).trim() });
  });
});

function parseVersion(v) {
  return String(v || '').replace(/^v/i, '').split(/[.-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);
}

function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

function fetchJson(url) {
  return new Promise((resolve) => {
    const req = https.get(url, { timeout: 8000, headers: { 'user-agent': 'Portal-Panel' } }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; if (data.length > 2e6) req.destroy(); });
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch { resolve(null); }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
  });
}

async function latestFromGit() {
  const remotes = await run('git', ['remote', 'get-url', 'origin']);
  if (!remotes.ok) return null;
  const tags = await run('git', ['ls-remote', '--tags', '--refs', 'origin'], 12000);
  if (!tags.ok || !tags.stdout) return null;
  const versions = tags.stdout
    .split('\n')
    .map((line) => line.split('\t')[1] || '')
    .map((ref) => ref.replace('refs/tags/', ''))
    .filter((tag) => /^v?\d+\.\d+\.\d+$/.test(tag));
  if (!versions.length) return null;
  versions.sort(compareVersions);
  return versions[versions.length - 1].replace(/^v/, '');
}

async function latestFromGithub(repo = process.env.PORTAL_REPO || 'amirnamdar1389/app') {
  const meta = await fetchJson(`https://raw.githubusercontent.com/${repo}/main/package.json`);
  if (meta && meta.version) return String(meta.version);
  return null;
}

async function check(store) {
  const local = paths.version;
  let remote = await latestFromGit();
  let source = 'git';
  if (!remote) {
    remote = await latestFromGithub();
    source = 'github';
  }
  const channel = (store.settings.updates && store.settings.updates.channel) || 'stable';
  const result = {
    installed: local,
    channel,
    latest: remote || local,
    available: remote ? compareVersions(remote, local) > 0 : false,
    upToDate: remote ? compareVersions(remote, local) <= 0 : true,
    source,
    checkedAt: Math.floor(Date.now() / 1000),
    git: null,
  };
  const branch = await run('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
  const commit = await run('git', ['rev-parse', '--short', 'HEAD']);
  if (branch.ok) result.git = { branch: branch.stdout, commit: commit.ok ? commit.stdout : null };
  store.doc.meta.lastUpdateCheck = result.checkedAt;
  if (remote) store.doc.meta.latestVersion = remote;
  store.save();
  if (result.available) {
    store.event({ type: 'update.available', version: remote });
  }
  return result;
}

/** Run the installer's update path (requires root + installed layout). */
async function selfUpdate() {
  if (String(process.env.PORTAL_ALLOW_SELF_UPDATE || '') !== '1') {
    return {
      ok: false,
      code: 'disabled',
      message: 'self-update is disabled; run `portal update` on the server (or set PORTAL_ALLOW_SELF_UPDATE=1)',
    };
  }
  const script = path.join(paths.HOME, 'scripts', 'update.sh');
  const result = await run('bash', [script, '--auto'], 600000);
  return {
    ok: result.ok,
    output: result.ok ? result.stdout.slice(-4000) : result.error.slice(-4000),
  };
}

module.exports = { check, selfUpdate, compareVersions, parseVersion };
