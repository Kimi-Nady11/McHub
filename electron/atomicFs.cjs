'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function sleepSync(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    // brief synchronous retry backoff for Windows file locks
  }
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

/**
 * Atomically write UTF-8 text or Buffer via a sibling .tmp file + fsync + rename.
 * Retries transient Windows EPERM/EBUSY/EACCES rename locks caused by AV or indexing.
 */
function atomicWriteFile(filePath, content, encoding = 'utf8') {
  const resolved = path.resolve(filePath);
  const dir = path.dirname(resolved);
  ensureDir(dir);

  const token = `${process.pid}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  const tmpPath = `${resolved}.${token}.tmp`;

  const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), encoding);
  let fd;
  try {
    fd = fs.openSync(tmpPath, 'w');
    fs.writeFileSync(fd, buf);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;

    let lastErr;
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        fs.renameSync(tmpPath, resolved);
        return resolved;
      } catch (err) {
        lastErr = err;
        if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES')) {
          sleepSync(40 * (attempt + 1));
          continue;
        }
        throw err;
      }
    }
    throw lastErr;
  } catch (err) {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch { /* ignore */ }
    throw err;
  }
}

function atomicWriteJson(filePath, data) {
  return atomicWriteFile(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function safeReadJson(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function parseProperties(text) {
  const result = {};
  const lines = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) continue;
    const eqIdx = rawLine.indexOf('=');
    const colIdx = rawLine.indexOf(':');
    let sepIdx = -1;
    if (eqIdx >= 0 && colIdx >= 0) sepIdx = Math.min(eqIdx, colIdx);
    else sepIdx = Math.max(eqIdx, colIdx);
    if (sepIdx <= 0) continue;
    const key = rawLine.slice(0, sepIdx).trim();
    const rawVal = rawLine.slice(sepIdx + 1).trim();
    if (rawVal === 'true') result[key] = true;
    else if (rawVal === 'false') result[key] = false;
    else result[key] = rawVal.replace(/\\:/g, ':').replace(/\\=/g, '=');
  }
  return result;
}

function serializeProperties(props, comment = 'Managed by Mc Hub') {
  const lines = [
    '# Minecraft server properties',
    `# ${comment} — ${new Date().toISOString()}`,
  ];
  const entries = Object.entries(props || {}).sort(([a], [b]) => a.localeCompare(b));
  for (const [k, v] of entries) {
    const valueStr = typeof v === 'boolean' ? (v ? 'true' : 'false') : String(v ?? '');
    lines.push(`${k}=${valueStr}`);
  }
  return `${lines.join('\n')}\n`;
}

function isPathInside(parentDir, targetPath) {
  const parent = path.resolve(parentDir);
  const target = path.resolve(targetPath);
  const rel = path.relative(parent, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function sanitizeFileName(name) {
  return String(name || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\.+$/g, '')
    .trim();
}

module.exports = {
  ensureDir,
  atomicWriteFile,
  atomicWriteJson,
  safeReadJson,
  parseProperties,
  serializeProperties,
  isPathInside,
  sanitizeFileName,
};
