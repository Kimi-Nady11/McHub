'use strict';

const fs = require('node:fs');
const os = require('node:os');
const { execFile } = require('node:child_process');

const cpuSamples = new Map(); // pid -> { cpuSec, wallMs }

function execFileAsync(bin, args, timeout = 6000) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function isJavaName(name) {
  const n = String(name || '').toLowerCase();
  return n === 'java.exe' || n === 'javaw.exe' || n === 'java';
}

function toArray(parsed) {
  if (!parsed) return [];
  return Array.isArray(parsed) ? parsed : [parsed];
}

/**
 * Resolve the actual Java process PID inside a spawned process tree.
 * Prevents tracking cmd.exe/bash wrappers that report 0% CPU and ~0 MB RAM.
 */
async function resolveJavaPid(rootPid) {
  if (!rootPid || !Number.isFinite(Number(rootPid))) {
    return { pid: null, isJavaProcess: false, treePids: [], processName: '' };
  }
  const pidNum = Number(rootPid);

  if (process.platform === 'win32') {
    const ps = 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,WorkingSetSize | ConvertTo-Json -Compress';
    const { err, stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], 6500);
    if (err || !stdout.trim()) {
      return { pid: pidNum, isJavaProcess: false, treePids: [pidNum], processName: '' };
    }
    let list;
    try {
      list = toArray(JSON.parse(stdout.trim()));
    } catch {
      return { pid: pidNum, isJavaProcess: false, treePids: [pidNum], processName: '' };
    }

    const byPid = new Map();
    const childrenByParent = new Map();
    for (const p of list) {
      const id = Number(p.ProcessId);
      const ppid = Number(p.ParentProcessId);
      byPid.set(id, p);
      if (!childrenByParent.has(ppid)) childrenByParent.set(ppid, []);
      childrenByParent.get(ppid).push(id);
    }

    const queue = [pidNum];
    const visited = new Set();
    const javaCandidates = [];
    while (queue.length > 0) {
      const cur = queue.shift();
      if (visited.has(cur)) continue;
      visited.add(cur);
      const proc = byPid.get(cur);
      if (proc && isJavaName(proc.Name)) {
        javaCandidates.push({
          pid: cur,
          name: String(proc.Name || ''),
          ws: Number(proc.WorkingSetSize || 0),
        });
      }
      const kids = childrenByParent.get(cur) || [];
      for (const k of kids) queue.push(k);
    }

    if (javaCandidates.length > 0) {
      javaCandidates.sort((a, b) => b.ws - a.ws);
      return {
        pid: javaCandidates[0].pid,
        isJavaProcess: true,
        treePids: Array.from(visited),
        processName: javaCandidates[0].name,
      };
    }

    const rootInfo = byPid.get(pidNum);
    return {
      pid: pidNum,
      isJavaProcess: Boolean(rootInfo && isJavaName(rootInfo.Name)),
      treePids: Array.from(visited),
      processName: rootInfo ? String(rootInfo.Name || '') : '',
    };
  }

  // POSIX (Linux/macOS)
  const { stdout } = await execFileAsync('ps', ['-eo', 'pid=,ppid=,comm='], 4000);
  const byPid = new Map();
  const childrenByParent = new Map();
  for (const line of stdout.split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);
    if (!m) continue;
    const id = Number(m[1]);
    const ppid = Number(m[2]);
    const comm = m[3].trim();
    byPid.set(id, comm);
    if (!childrenByParent.has(ppid)) childrenByParent.set(ppid, []);
    childrenByParent.get(ppid).push(id);
  }
  const queue = [pidNum];
  const visited = new Set();
  while (queue.length > 0) {
    const cur = queue.shift();
    if (visited.has(cur)) continue;
    visited.add(cur);
    const comm = byPid.get(cur) || '';
    if (isJavaName(comm)) {
      return { pid: cur, isJavaProcess: true, treePids: Array.from(visited), processName: comm };
    }
    for (const k of childrenByParent.get(cur) || []) queue.push(k);
  }
  return {
    pid: pidNum,
    isJavaProcess: isJavaName(byPid.get(pidNum) || ''),
    treePids: Array.from(visited),
    processName: byPid.get(pidNum) || '',
  };
}

function updateCpuPercent(pid, cpuSeconds) {
  const now = Date.now();
  const prev = cpuSamples.get(pid);
  cpuSamples.set(pid, { cpuSec: cpuSeconds, wallMs: now });
  if (!prev) return 0;
  const dt = (now - prev.wallMs) / 1000;
  const dc = cpuSeconds - prev.cpuSec;
  if (dt <= 0.1 || dc < 0) return 0;
  const cores = Math.max(1, os.cpus().length);
  const pct = (dc / (dt * cores)) * 100;
  return Math.max(0, Math.min(100, Number(pct.toFixed(1))));
}

function clearProcessSample(pid) {
  if (pid) cpuSamples.delete(Number(pid));
}

/**
 * Sample live CPU %, working set (RSS), and private memory bytes for a PID.
 * Returns exact raw bytes so UI never shows misleading rounded "0.0G" for active heaps.
 */
async function sampleProcessMetrics(wrapperPid, allocatedMaxBytes = 0) {
  const polledAt = Date.now();
  if (!wrapperPid || !Number.isFinite(Number(wrapperPid))) {
    return {
      ok: false,
      pid: null,
      wrapperPid: null,
      isJavaProcess: false,
      processName: '',
      cpuPercent: 0,
      rssBytes: 0,
      privateBytes: 0,
      rssGb: 0,
      allocatedMaxBytes,
      lastPollAt: polledAt,
      error: 'No active process PID',
    };
  }

  const resolved = await resolveJavaPid(wrapperPid);
  const targetPid = resolved.pid || Number(wrapperPid);

  if (process.platform === 'win32') {
    const ps = `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${targetPid}"; if ($p) { $p | Select-Object ProcessId,Name,WorkingSetSize,PrivatePageCount,KernelModeTime,UserModeTime | ConvertTo-Json -Compress }`;
    const { err, stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], 6500);
    if (err || !stdout.trim()) {
      return {
        ok: false,
        pid: targetPid,
        wrapperPid: Number(wrapperPid),
        isJavaProcess: resolved.isJavaProcess,
        processName: resolved.processName,
        cpuPercent: 0,
        rssBytes: 0,
        privateBytes: 0,
        rssGb: 0,
        allocatedMaxBytes,
        lastPollAt: polledAt,
        error: err ? err.message : 'Process exited or inaccessible',
      };
    }
    try {
      const p = JSON.parse(stdout.trim());
      const rssBytes = Number(p.WorkingSetSize || 0);
      const privateBytes = Number(p.PrivatePageCount || 0);
      // Win32_Process KernelModeTime/UserModeTime are in 100-nanosecond intervals
      const cpuSec = (Number(p.KernelModeTime || 0) + Number(p.UserModeTime || 0)) / 1e7;
      const cpuPercent = updateCpuPercent(targetPid, cpuSec);
      return {
        ok: true,
        pid: Number(p.ProcessId || targetPid),
        wrapperPid: Number(wrapperPid),
        isJavaProcess: isJavaName(p.Name || resolved.processName),
        processName: String(p.Name || resolved.processName || ''),
        cpuPercent,
        rssBytes,
        privateBytes,
        rssGb: rssBytes / (1024 ** 3),
        allocatedMaxBytes,
        lastPollAt: polledAt,
      };
    } catch (parseErr) {
      return {
        ok: false,
        pid: targetPid,
        wrapperPid: Number(wrapperPid),
        isJavaProcess: resolved.isJavaProcess,
        processName: resolved.processName,
        cpuPercent: 0,
        rssBytes: 0,
        privateBytes: 0,
        rssGb: 0,
        allocatedMaxBytes,
        lastPollAt: polledAt,
        error: parseErr.message,
      };
    }
  }

  // Linux /proc path
  try {
    if (process.platform === 'linux' && fs.existsSync(`/proc/${targetPid}/statm`)) {
      const statm = fs.readFileSync(`/proc/${targetPid}/statm`, 'utf8').trim().split(/\s+/);
      const rssPages = Number(statm[1] || 0);
      const rssBytes = rssPages * 4096;
      const statRaw = fs.readFileSync(`/proc/${targetPid}/stat`, 'utf8');
      const afterComm = statRaw.slice(statRaw.lastIndexOf(')') + 2).split(/\s+/);
      const utime = Number(afterComm[11] || 0);
      const stime = Number(afterComm[12] || 0);
      const cpuSec = (utime + stime) / 100;
      const cpuPercent = updateCpuPercent(targetPid, cpuSec);
      return {
        ok: true,
        pid: targetPid,
        wrapperPid: Number(wrapperPid),
        isJavaProcess: resolved.isJavaProcess,
        processName: resolved.processName || 'java',
        cpuPercent,
        rssBytes,
        privateBytes: rssBytes,
        rssGb: rssBytes / (1024 ** 3),
        allocatedMaxBytes,
        lastPollAt: polledAt,
      };
    }
  } catch { /* fallback to ps below */ }

  const { err, stdout } = await execFileAsync('ps', ['-p', String(targetPid), '-o', 'rss=,pcpu=,comm='], 4000);
  if (err || !stdout.trim()) {
    return {
      ok: false,
      pid: targetPid,
      wrapperPid: Number(wrapperPid),
      isJavaProcess: resolved.isJavaProcess,
      processName: resolved.processName,
      cpuPercent: 0,
      rssBytes: 0,
      privateBytes: 0,
      rssGb: 0,
      allocatedMaxBytes,
      lastPollAt: polledAt,
      error: 'Process not running',
    };
  }
  const m = stdout.trim().match(/^(\d+)\s+([\d.]+)\s+(.+)$/);
  const rssBytes = m ? Number(m[1]) * 1024 : 0;
  const cpuPercent = m ? Math.min(100, Number(m[2])) : 0;
  return {
    ok: true,
    pid: targetPid,
    wrapperPid: Number(wrapperPid),
    isJavaProcess: isJavaName(m ? m[3] : resolved.processName),
    processName: m ? m[3].trim() : resolved.processName,
    cpuPercent,
    rssBytes,
    privateBytes: rssBytes,
    rssGb: rssBytes / (1024 ** 3),
    allocatedMaxBytes,
    lastPollAt: polledAt,
  };
}

/**
 * Force-kill a process tree cleanly (Windows taskkill /T /F or POSIX SIGKILL).
 */
function forceKillTree(pid) {
  return new Promise((resolve) => {
    if (!pid) return resolve(false);
    clearProcessSample(pid);
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 8000 }, (err) => {
        resolve(!err);
      });
    } else {
      try {
        process.kill(-Number(pid), 'SIGKILL');
        resolve(true);
      } catch {
        try {
          process.kill(Number(pid), 'SIGKILL');
          resolve(true);
        } catch {
          resolve(false);
        }
      }
    }
  });
}

function parseRamArgToBytes(ramStr) {
  const m = String(ramStr || '').trim().match(/^(\d+(?:\.\d+)?)\s*([KMGkmg]?)[Bb]?$/);
  if (!m) return 0;
  const val = Number(m[1]);
  const unit = (m[2] || 'M').toUpperCase();
  if (unit === 'G') return Math.round(val * 1024 ** 3);
  if (unit === 'K') return Math.round(val * 1024);
  return Math.round(val * 1024 ** 2);
}

module.exports = {
  resolveJavaPid,
  sampleProcessMetrics,
  clearProcessSample,
  forceKillTree,
  parseRamArgToBytes,
};
