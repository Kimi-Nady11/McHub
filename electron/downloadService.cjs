'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { ensureDir, sanitizeFileName } = require('./atomicFs.cjs');

const USER_AGENT = 'McHub/1.0.0 (https://github.com/Kimi-Nady11/McHub)';

const PLUGIN_SOFTWARES = new Set(['paper', 'purpur', 'spigot', 'bukkit']);
const MOD_LOADERS = new Set(['fabric', 'forge', 'neoforge']);

async function fetchJson(url, timeoutMs = 15000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}: ${body.slice(0, 160) || res.statusText}`);
  }
  return res.json();
}

function compareVersionsDesc(a, b) {
  const pa = String(a).split(/[^0-9]+/).filter(Boolean).map(Number);
  const pb = String(b).split(/[^0-9]+/).filter(Boolean).map(Number);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pb[i] || 0) - (pa[i] || 0);
    if (diff !== 0) return diff;
  }
  return String(b).localeCompare(String(a));
}

async function listServerVersions(software) {
  const sw = String(software || 'paper').toLowerCase();

  if (sw === 'paper') {
    const data = await fetchJson('https://fill.papermc.io/v3/projects/paper');
    const versions = [];
    if (data && data.versions && typeof data.versions === 'object') {
      if (Array.isArray(data.versions)) {
        versions.push(...data.versions);
      } else {
        for (const arr of Object.values(data.versions)) {
          if (Array.isArray(arr)) versions.push(...arr);
        }
      }
    }
    const unique = Array.from(new Set(versions.filter(Boolean))).sort(compareVersionsDesc);
    return unique.map((v) => ({ id: v, type: 'release' }));
  }

  if (sw === 'purpur') {
    const data = await fetchJson('https://api.purpurmc.org/v2/purpur');
    const versions = Array.isArray(data?.versions) ? [...data.versions].sort(compareVersionsDesc) : [];
    return versions.map((v) => ({ id: v, type: 'release' }));
  }

  if (sw === 'fabric') {
    const data = await fetchJson('https://meta.fabricmc.net/v2/versions/game');
    return (Array.isArray(data) ? data : [])
      .filter((v) => v.stable)
      .map((v) => ({ id: v.version, type: 'release' }));
  }

  if (sw === 'vanilla') {
    const data = await fetchJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
    return (Array.isArray(data?.versions) ? data.versions : [])
      .filter((v) => v.type === 'release')
      .map((v) => ({ id: v.id, type: v.type, metaUrl: v.url }));
  }

  return [];
}

async function listServerBuilds(software, version) {
  const sw = String(software || 'paper').toLowerCase();
  if (!version) return [];

  if (sw === 'paper') {
    const data = await fetchJson(`https://fill.papermc.io/v3/projects/paper/versions/${encodeURIComponent(version)}/builds`);
    const list = Array.isArray(data) ? data : [];
    return list
      .map((b) => {
        const dl = b.downloads?.['server:default'] || b.downloads?.application || Object.values(b.downloads || {})[0];
        if (!dl || !dl.url) return null;
        return {
          id: String(b.id),
          channel: String(b.channel || 'STABLE'),
          fileName: String(dl.name || `paper-${version}-${b.id}.jar`),
          url: String(dl.url),
          checksum: dl.checksums?.sha256 ? { algo: 'sha256', value: String(dl.checksums.sha256) } : null,
          time: b.time || null,
        };
      })
      .filter(Boolean)
      .sort((a, b) => Number(b.id) - Number(a.id));
  }

  if (sw === 'purpur') {
    const data = await fetchJson(`https://api.purpurmc.org/v2/purpur/${encodeURIComponent(version)}`);
    const builds = Array.isArray(data?.builds?.all) ? [...data.builds.all].reverse() : [];
    return builds.slice(0, 30).map((id) => ({
      id: String(id),
      channel: String(id) === String(data?.builds?.latest) ? 'STABLE' : 'DEFAULT',
      fileName: `purpur-${version}-${id}.jar`,
      url: `https://api.purpurmc.org/v2/purpur/${encodeURIComponent(version)}/${encodeURIComponent(id)}/download`,
      checksum: null,
      time: null,
    }));
  }

  if (sw === 'fabric') {
    const [loaders, installers] = await Promise.all([
      fetchJson(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(version)}`),
      fetchJson('https://meta.fabricmc.net/v2/versions/installer'),
    ]);
    const latestInstaller = (Array.isArray(installers) ? installers : []).find((i) => i.stable)?.version || installers?.[0]?.version;
    if (!latestInstaller) return [];
    return (Array.isArray(loaders) ? loaders : []).slice(0, 15).map((l) => {
      const lv = l.loader?.version;
      return {
        id: lv,
        channel: l.loader?.stable ? 'STABLE' : 'BETA',
        fileName: `fabric-server-mc.${version}-loader.${lv}-launcher.${latestInstaller}.jar`,
        url: `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(version)}/${encodeURIComponent(lv)}/${encodeURIComponent(latestInstaller)}/server/jar`,
        checksum: null,
        time: null,
      };
    });
  }

  if (sw === 'vanilla') {
    const manifest = await fetchJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
    const entry = (manifest?.versions || []).find((v) => v.id === version);
    if (!entry?.url) return [];
    const meta = await fetchJson(entry.url);
    const serverDl = meta?.downloads?.server;
    if (!serverDl?.url) return [];
    return [
      {
        id: version,
        channel: 'STABLE',
        fileName: `minecraft_server.${version}.jar`,
        url: serverDl.url,
        checksum: serverDl.sha1 ? { algo: 'sha1', value: serverDl.sha1 } : null,
        size: serverDl.size || 0,
        time: entry.releaseTime || null,
      },
    ];
  }

  return [];
}

/**
 * Stream download a file to disk with optional hash verification and atomic rename.
 */
async function streamDownloadFile({ url, destPath, expectedChecksum = null, onProgress }) {
  ensureDir(path.dirname(destPath));
  const tmpPath = `${destPath}.${process.pid}-${Date.now().toString(36)}.tmp`;

  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    redirect: 'follow',
    signal: AbortSignal.timeout(10 * 60 * 1000),
  });
  if (!res.ok || !res.body) {
    throw new Error(`Download failed: HTTP ${res.status} ${res.statusText}`);
  }

  const totalBytes = Number(res.headers.get('content-length') || 0);
  const hashAlgo = expectedChecksum?.algo || null;
  const hasher = hashAlgo ? crypto.createHash(hashAlgo) : null;

  const outStream = fs.createWriteStream(tmpPath);
  const reader = Readable.fromWeb(res.body);

  let downloaded = 0;
  let lastEmit = 0;
  const startedAt = Date.now();

  try {
    await new Promise((resolve, reject) => {
      reader.on('data', (chunk) => {
        downloaded += chunk.length;
        if (hasher) hasher.update(chunk);
        const now = Date.now();
        if (onProgress && (now - lastEmit >= 120 || (totalBytes > 0 && downloaded >= totalBytes))) {
          lastEmit = now;
          const elapsedSec = Math.max(0.1, (now - startedAt) / 1000);
          onProgress({
            status: 'downloading',
            bytesDownloaded: downloaded,
            totalBytes,
            percent: totalBytes > 0 ? Math.min(99, Math.round((downloaded / totalBytes) * 100)) : 0,
            speedBps: Math.round(downloaded / elapsedSec),
          });
        }
      });
      reader.on('error', reject);
      outStream.on('error', reject);
      outStream.on('finish', resolve);
      reader.pipe(outStream);
    });

    if (downloaded < 1024) {
      throw new Error(`Downloaded file is unexpectedly tiny (${downloaded} bytes). Aborting.`);
    }

    if (expectedChecksum && hasher) {
      const actual = hasher.digest('hex').toLowerCase();
      const expected = String(expectedChecksum.value || '').toLowerCase();
      if (actual !== expected) {
        throw new Error(`Checksum mismatch (${hashAlgo}): expected ${expected.slice(0, 12)}..., got ${actual.slice(0, 12)}...`);
      }
    }

    if (fs.existsSync(destPath)) {
      fs.unlinkSync(destPath);
    }
    fs.renameSync(tmpPath, destPath);

    if (onProgress) {
      onProgress({
        status: 'complete',
        bytesDownloaded: downloaded,
        totalBytes: totalBytes || downloaded,
        percent: 100,
        speedBps: 0,
        verified: Boolean(expectedChecksum),
      });
    }

    return {
      ok: true,
      destPath,
      bytes: downloaded,
      verified: Boolean(expectedChecksum),
      checksumAlgo: expectedChecksum?.algo || null,
    };
  } catch (err) {
    try { outStream.destroy(); } catch { /* ignore */ }
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    throw err;
  }
}

async function downloadServerJar({ serverDir, software, version, buildId, jarName, onProgress }) {
  const builds = await listServerBuilds(software, version);
  if (builds.length === 0) {
    throw new Error(`No downloadable builds found for ${software} ${version}.`);
  }
  const selected = buildId
    ? builds.find((b) => String(b.id) === String(buildId)) || builds[0]
    : (builds.find((b) => b.channel === 'STABLE') || builds[0]);

  const safeJar = sanitizeFileName(jarName || selected.fileName || 'server.jar') || 'server.jar';
  const destPath = path.join(serverDir, safeJar);

  if (onProgress) {
    onProgress({
      status: 'starting',
      fileName: safeJar,
      bytesDownloaded: 0,
      totalBytes: selected.size || 0,
      percent: 0,
      speedBps: 0,
    });
  }

  const result = await streamDownloadFile({
    url: selected.url,
    destPath,
    expectedChecksum: selected.checksum,
    onProgress: (p) => onProgress && onProgress({ ...p, fileName: safeJar }),
  });

  return {
    ...result,
    fileName: safeJar,
    buildId: selected.id,
    channel: selected.channel,
    version,
    software,
  };
}

async function searchModrinth({ query = '', projectType = 'plugin', loader = '', mcVersion = '', limit = 20, offset = 0 }) {
  const facets = [[`project_type:${projectType}`]];
  const lowerLoader = String(loader || '').toLowerCase();
  if (lowerLoader) {
    // Paper/Purpur/Spigot/Bukkit share the plugin API ecosystem; query as an OR group
    if (projectType === 'plugin' && PLUGIN_SOFTWARES.has(lowerLoader)) {
      facets.push(['categories:paper', 'categories:purpur', 'categories:spigot', 'categories:bukkit']);
    } else {
      facets.push([`categories:${lowerLoader}`]);
    }
  }
  if (mcVersion) facets.push([`versions:${mcVersion}`]);

  const params = new URLSearchParams({
    query: String(query || '').trim(),
    limit: String(Math.min(50, Math.max(1, Number(limit) || 20))),
    offset: String(Math.max(0, Number(offset) || 0)),
    facets: JSON.stringify(facets),
  });
  const data = await fetchJson(`https://api.modrinth.com/v2/search?${params.toString()}`);
  return data;
}

async function getModrinthVersions({ projectId, loader = '', mcVersion = '' }) {
  const params = new URLSearchParams();
  const lowerLoader = String(loader || '').toLowerCase();
  if (lowerLoader) {
    if (PLUGIN_SOFTWARES.has(lowerLoader)) {
      params.set('loaders', JSON.stringify(['purpur', 'paper', 'spigot', 'bukkit']));
    } else {
      params.set('loaders', JSON.stringify([lowerLoader]));
    }
  }
  if (mcVersion) params.set('game_versions', JSON.stringify([mcVersion]));
  const qs = params.toString();
  const url = `https://api.modrinth.com/v2/project/${encodeURIComponent(projectId)}/version${qs ? `?${qs}` : ''}`;
  return fetchJson(url);
}

/**
 * Validate compatibility strictly so Fabric/Forge mods cannot be dropped into Paper plugins/.
 */
function resolveAddonTarget({ serverDir, activeWorld, software, mcVersion, projectType, versionObj }) {
  const sw = String(software || '').toLowerCase();
  const type = String(projectType || 'plugin').toLowerCase();
  const vLoaders = (versionObj.loaders || []).map((l) => String(l).toLowerCase());
  const vGameVersions = (versionObj.game_versions || []).map((v) => String(v));

  if (type === 'datapack') {
    const worldDir = sanitizeFileName(activeWorld || 'world') || 'world';
    if (!vLoaders.includes('datapack') && vLoaders.length > 0) {
      return { ok: false, error: `This artifact is built for [${vLoaders.join(', ')}], not a Minecraft datapack.` };
    }
    return {
      ok: true,
      targetDir: path.join(serverDir, worldDir, 'datapacks'),
      folderLabel: `${worldDir}/datapacks`,
      versionMismatch: Boolean(mcVersion && vGameVersions.length > 0 && !vGameVersions.includes(mcVersion)),
      supportedVersions: vGameVersions,
      supportedLoaders: vLoaders,
    };
  }

  if (type === 'plugin') {
    if (!PLUGIN_SOFTWARES.has(sw)) {
      return {
        ok: false,
        error: `Cannot install plugins into a "${sw}" server. Plugins require Paper, Purpur, Spigot, or Bukkit.`,
      };
    }
    const compatPluginLoaders = ['paper', 'purpur', 'spigot', 'bukkit'];
    const matchesPluginLoader = vLoaders.some((l) => compatPluginLoaders.includes(l));
    if (!matchesPluginLoader) {
      const looksMod = vLoaders.some((l) => MOD_LOADERS.has(l));
      return {
        ok: false,
        error: looksMod
          ? `Blocked incompatible file: this Modrinth version targets [${vLoaders.join(', ')}], not Paper/Spigot plugins.`
          : `Incompatible loader [${vLoaders.join(', ')}] for ${sw} plugins/.`,
      };
    }
    return {
      ok: true,
      targetDir: path.join(serverDir, 'plugins'),
      folderLabel: 'plugins',
      versionMismatch: Boolean(mcVersion && vGameVersions.length > 0 && !vGameVersions.includes(mcVersion)),
      supportedVersions: vGameVersions,
      supportedLoaders: vLoaders,
    };
  }

  if (type === 'mod') {
    if (!MOD_LOADERS.has(sw)) {
      return {
        ok: false,
        error: `Blocked incompatible file: "${sw}" servers cannot load mods in mods/. Switch to Fabric/Forge/NeoForge.`,
      };
    }
    if (!vLoaders.includes(sw)) {
      return {
        ok: false,
        error: `Incompatible mod loader: version supports [${vLoaders.join(', ')}], but server runs ${sw}.`,
      };
    }
    return {
      ok: true,
      targetDir: path.join(serverDir, 'mods'),
      folderLabel: 'mods',
      versionMismatch: Boolean(mcVersion && vGameVersions.length > 0 && !vGameVersions.includes(mcVersion)),
      supportedVersions: vGameVersions,
      supportedLoaders: vLoaders,
    };
  }

  return { ok: false, error: `Unsupported Modrinth project type: ${type}` };
}

function pickBestModrinthVersion(allVersions, { software, mcVersion, projectType }) {
  const sw = String(software || '').toLowerCase();
  const type = String(projectType || 'plugin').toLowerCase();

  // Step 1: Strictly filter to versions matching this server's loader ecosystem
  const loaderMatches = allVersions.filter((v) => {
    const vl = (v.loaders || []).map((l) => String(l).toLowerCase());
    if (type === 'datapack') return vl.includes('datapack') || vl.length === 0;
    if (type === 'plugin') {
      if (!PLUGIN_SOFTWARES.has(sw)) return false;
      return vl.some((l) => PLUGIN_SOFTWARES.has(l));
    }
    if (type === 'mod') {
      if (!MOD_LOADERS.has(sw)) return false;
      return vl.includes(sw);
    }
    return false;
  });

  if (loaderMatches.length === 0) return null;

  const majorMinor = (ver) => {
    const parts = String(ver || '').split('.');
    return parts.length >= 2 ? `${parts[0]}.${parts[1]}` : String(ver || '');
  };
  const targetFamily = majorMinor(mcVersion);

  const scoreVersion = (v) => {
    const vl = (v.loaders || []).map((l) => String(l).toLowerCase());
    const gvs = (v.game_versions || []).map((g) => String(g));
    let score = 0;

    // Game version compatibility (highest priority)
    if (mcVersion && gvs.includes(mcVersion)) score += 1000;
    else if (mcVersion && gvs.some((g) => majorMinor(g) === targetFamily)) score += 400;

    // Loader specificity (prefer exact software e.g. purpur > paper > spigot > bukkit)
    if (type === 'plugin') {
      if (vl.includes(sw)) score += 80;
      else if (vl.includes('paper')) score += 60;
      else if (vl.includes('purpur')) score += 50;
      else if (vl.includes('spigot')) score += 30;
      else if (vl.includes('bukkit')) score += 20;
    }

    // Prefer release channels over alpha/beta snapshots
    if (v.version_type === 'release') score += 40;
    else if (v.version_type === 'beta') score += 15;

    return score;
  };

  // AllVersions from Modrinth are newest-first, so stable sort preserves recency ties
  return loaderMatches
    .map((v, idx) => ({ v, score: scoreVersion(v), idx }))
    .sort((a, b) => b.score - a.score || a.idx - b.idx)[0].v;
}

async function downloadModrinthAddon({
  serverDir,
  activeWorld,
  software,
  mcVersion,
  projectId,
  projectType,
  versionId,
  allowVersionMismatch = false,
  onProgress,
}) {
  const allVersions = await fetchJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(projectId)}/version`);
  if (!Array.isArray(allVersions) || allVersions.length === 0) {
    throw new Error('No downloadable versions available for this Modrinth project.');
  }

  let versionObj;
  if (versionId) {
    versionObj = allVersions.find((v) => v.id === versionId);
  } else {
    // CRITICAL: Select the best loader-compatible build instead of blindly grabbing allVersions[0]
    // (Multi-loader plugins like ViaVersion/Chunky often list Fabric as index 0!)
    versionObj = pickBestModrinthVersion(allVersions, { software, mcVersion, projectType });
    if (!versionObj) {
      const availableLoaders = Array.from(new Set(allVersions.flatMap((v) => v.loaders || []))).slice(0, 8);
      throw new Error(
        `No compatible ${projectType} build found for ${software}. Available loaders: [${availableLoaders.join(', ') || 'none'}].`,
      );
    }
  }
  if (!versionObj) {
    throw new Error('Requested Modrinth version was not found.');
  }

  const check = resolveAddonTarget({ serverDir, activeWorld, software, mcVersion, projectType, versionObj });
  if (!check.ok) {
    throw new Error(check.error);
  }
  if (check.versionMismatch && !allowVersionMismatch) {
    throw new Error(
      `No ${software} build declares MC ${mcVersion}. Latest ${software} build supports [${check.supportedVersions.slice(-6).join(', ')}]. Uncheck "Match MC ${mcVersion}" to install anyway.`,
    );
  }

  const fileObj = (versionObj.files || []).find((f) => f.primary) || versionObj.files?.[0];
  if (!fileObj || !fileObj.url) {
    throw new Error('No downloadable file entry in Modrinth version.');
  }

  const safeName = sanitizeFileName(fileObj.filename || `${projectId}.jar`);
  const destPath = path.join(check.targetDir, safeName);
  const checksum = fileObj.hashes?.sha512
    ? { algo: 'sha512', value: fileObj.hashes.sha512 }
    : fileObj.hashes?.sha1
      ? { algo: 'sha1', value: fileObj.hashes.sha1 }
      : null;

  const result = await streamDownloadFile({
    url: fileObj.url,
    destPath,
    expectedChecksum: checksum,
    onProgress: (p) => onProgress && onProgress({ ...p, fileName: safeName, folder: check.folderLabel }),
  });

  return {
    ...result,
    fileName: safeName,
    folder: check.folderLabel,
    versionNumber: versionObj.version_number,
    versionId: versionObj.id,
    loaders: versionObj.loaders || [],
    gameVersions: versionObj.game_versions || [],
  };
}

module.exports = {
  listServerVersions,
  listServerBuilds,
  downloadServerJar,
  searchModrinth,
  getModrinthVersions,
  downloadModrinthAddon,
  pickBestModrinthVersion,
  resolveAddonTarget,
};
