'use strict';

const fs = require('node:fs');
const path = require('node:path');
const archiver = require('archiver');
const { ensureDir, sanitizeFileName } = require('./atomicFs.cjs');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function formatBackupStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function listWorldBackups(serverDir) {
  const backupsDir = path.join(serverDir, 'backups');
  if (!fs.existsSync(backupsDir)) return [];
  try {
    return fs.readdirSync(backupsDir, { withFileTypes: true })
      .filter((d) => d.isFile() && d.name.toLowerCase().endsWith('.zip'))
      .map((d) => {
        const fullPath = path.join(backupsDir, d.name);
        const st = fs.statSync(fullPath);
        return {
          name: d.name,
          path: fullPath,
          sizeBytes: st.size,
          createdAt: st.mtimeMs,
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

/**
 * One-click .zip world backup.
 * When the server is running: sends save-off -> save-all flush -> archives world/ -> save-on.
 */
async function createWorldBackup({ serverDir, worldName = 'world', isRunning = false, sendCommandFn, onProgress }) {
  const safeWorld = sanitizeFileName(worldName) || 'world';
  const worldPath = path.join(serverDir, safeWorld);
  if (!fs.existsSync(worldPath)) {
    throw new Error(`World folder "${safeWorld}" does not exist in ${serverDir}.`);
  }

  const backupsDir = path.join(serverDir, 'backups');
  ensureDir(backupsDir);
  const fileName = `${safeWorld}-${formatBackupStamp()}.zip`;
  const finalPath = path.join(backupsDir, fileName);
  const tmpPath = `${finalPath}.${process.pid}.tmp`;

  const emit = (payload) => {
    if (typeof onProgress === 'function') onProgress({ fileName, worldName: safeWorld, ...payload });
  };

  let saveDisabled = false;
  try {
    if (isRunning && typeof sendCommandFn === 'function') {
      emit({ status: 'flushing', message: 'Sending save-off and save-all flush...' });
      await sendCommandFn('save-off');
      saveDisabled = true;
      await sleep(300);
      await sendCommandFn('save-all flush');
      await sleep(1800);
    }

    emit({ status: 'archiving', message: `Archiving ${safeWorld}/...`, entriesProcessed: 0, bytesWritten: 0 });

    await new Promise((resolve, reject) => {
      const output = fs.createWriteStream(tmpPath);
      const archive = archiver('zip', { zlib: { level: 6 } });
      let lastEmit = 0;

      output.on('close', resolve);
      output.on('error', reject);
      archive.on('error', (err) => reject(err));
      archive.on('warning', (err) => {
        // Ignore missing/locked transient session.lock warnings
        if (err.code !== 'ENOENT' && !String(err.message || '').includes('session.lock')) {
          reject(err);
        }
      });
      archive.on('progress', (data) => {
        const now = Date.now();
        if (now - lastEmit >= 150) {
          lastEmit = now;
          emit({
            status: 'archiving',
            message: `Compressed ${data.entries.processed} files...`,
            entriesProcessed: data.entries.processed,
            bytesWritten: archive.pointer(),
          });
        }
      });

      archive.pipe(output);

      // Include world folder and optional nether/end sibling folders if present
      const targets = [safeWorld];
      for (const suffix of ['_nether', '_the_end']) {
        const candidate = `${safeWorld}${suffix}`;
        if (fs.existsSync(path.join(serverDir, candidate))) {
          targets.push(candidate);
        }
      }

      for (const t of targets) {
        archive.glob('**/*', {
          cwd: path.join(serverDir, t),
          ignore: ['**/session.lock', 'session.lock'],
          dot: false,
        }, { prefix: t });
      }

      archive.finalize();
    });

    if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath);
    fs.renameSync(tmpPath, finalPath);

    const st = fs.statSync(finalPath);
    emit({ status: 'complete', message: `Backup saved: ${fileName}`, bytesWritten: st.size });
    return {
      ok: true,
      name: fileName,
      path: finalPath,
      sizeBytes: st.size,
      createdAt: st.mtimeMs,
      worldName: safeWorld,
    };
  } catch (err) {
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    throw err;
  } finally {
    if (saveDisabled && typeof sendCommandFn === 'function') {
      try {
        await sendCommandFn('save-on');
      } catch { /* ignore */ }
    }
  }
}

module.exports = {
  createWorldBackup,
  listWorldBackups,
};
