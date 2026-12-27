'use strict';
/** Host metrics for the dashboard: CPU, RAM, disk, load, uptime. No native deps. */
const os = require('os');
const fs = require('fs');
const { execFile } = require('child_process');
const { promisify } = require('util');

const run = promisify(execFile);
let prevCpu = null;

function cpuSample() {
  const cpus = os.cpus() || [];
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    for (const value of Object.values(cpu.times)) total += value;
    idle += cpu.times.idle;
  }
  const sample = { idle, total };
  let usage = 0;
  if (prevCpu && total > prevCpu.total) {
    const idleDiff = idle - prevCpu.idle;
    const totalDiff = total - prevCpu.total;
    usage = Math.max(0, Math.min(100, Math.round((1 - idleDiff / totalDiff) * 100)));
  }
  prevCpu = sample;
  return { usage, cores: cpus.length, model: cpus[0] ? cpus[0].model.trim() : 'unknown' };
}

function disk(path = '/') {
  try {
    const stats = fs.statfsSync(path);
    const total = stats.blocks * stats.bsize;
    const free = stats.bavail * stats.bsize;
    return { total, free, used: total - free, path };
  } catch {
    return { total: 0, free: 0, used: 0, path };
  }
}

async function wireguardVersion() {
  try {
    const { stdout } = await run('wg', ['--version'], { timeout: 4000 });
    return stdout.trim();
  } catch {
    return null;
  }
}

function memory() {
  const total = os.totalmem();
  const free = os.freemem();
  return { total, free, used: total - free };
}

function processInfo() {
  const mem = process.memoryUsage();
  return {
    pid: process.pid,
    rss: mem.rss,
    heapUsed: mem.heapUsed,
    uptime: Math.round(process.uptime()),
  };
}

async function snapshot() {
  const cpu = cpuSample();
  const mem = memory();
  const rootDisk = disk('/');
  return {
    ts: Math.floor(Date.now() / 1000),
    cpu,
    memory: mem,
    disk: rootDisk,
    load: os.loadavg().map((n) => Math.round(n * 100) / 100),
    uptime: Math.round(os.uptime()),
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()}`,
    arch: os.arch(),
    node: process.version,
    process: processInfo(),
  };
}

module.exports = { snapshot, cpuSample, disk, memory, processInfo, wireguardVersion };
