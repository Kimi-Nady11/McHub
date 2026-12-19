'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { Worker } = require('node:worker_threads');
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  dialog,
  shell,
  nativeImage,
} = require('electron');

const {
  ensureDir,
  atomicWriteFile,
  atomicWriteJson,
  safeReadJson,
  parseProperties,
  serializeProperties,
  isPathInside,
  sanitizeFileName,
} = require('./atomicFs.cjs');
const { PersistentRconClient, stripMcFormatting } = require('./rconClient.cjs');
const { sampleProcessMetrics, clearProcessSample, forceKillTree, parseRamArgToBytes } = require('./processMetrics.cjs');
const { LogEventIndexer, parseLogLineMeta, listWorldRegions, normalizeDimension } = require('./eventIndexer.cjs');
const { renderRegionTile } = require('./mapRenderer.cjs');

// Non-blocking worker pool for parallel Anvil .mca terrain tile rendering
const MAP_POOL_SIZE = Math.max(1, Math.min(4, os.cpus().length));
const mapWorkers = [];
const mapQueue = [];
const mapPending = new Map();
let mapJobSeq = 1;

function initMapWorker(idx) {
  const workerPath = path.join(__dirname, 'mapWorker.cjs');
  const w = new Worker(workerPath);
  const slot = { worker: w, busy: false, currentJobId: null, idx };
  w.on('message', (msg) => {
    const job = mapPending.get(msg.id);
    mapPending.delete(msg.id);
    slot.busy = false;
    slot.currentJobId = null;
    if (job) {
      if (msg.ok) job.resolve(msg.result);
      else job.resolve(null);
    }
    pumpMapQueue();
  });
  const failSlot = () => {
    const jid = slot.currentJobId;
    slot.busy = false;
    slot.currentJobId = null;
    if (jid !== null) {
      const job = mapPending.get(jid);
      mapPending.delete(jid);
      if (job) {
        try {
          job.resolve(renderRegionTile(job.payload));
        } catch {
          job.resolve(null);
        }
      }
    }
    pumpMapQueue();
  };
  w.on('error', failSlot);
  w.on('exit', (code) => {
    if (code !== 0) failSlot();
  });
  return slot;
}

function pumpMapQueue() {
  if (mapQueue.length === 0) return;
  for (const slot of mapWorkers) {
    if (mapQueue.length === 0) break;
    if (slot.busy) continue;
    const job = mapQueue.shift();
    slot.busy = true;
    slot.currentJobId = job.id;
    mapPending.set(job.id, job);
    slot.worker.postMessage({ id: job.id, payload: job.payload });
  }
}

function renderRegionTileAsync(payload) {
  if (mapWorkers.length === 0) {
    try {
      for (let i = 0; i < MAP_POOL_SIZE; i++) mapWorkers.push(initMapWorker(i));
    } catch {
      // Safe synchronous fallback if worker_threads cannot launch
      return Promise.resolve(renderRegionTile(payload));
    }
  }
  return new Promise((resolve) => {
    const id = mapJobSeq++;
    mapQueue.push({ id, payload, resolve });
    pumpMapQueue();
  });
}

function shutdownMapWorkers() {
  for (const slot of mapWorkers) {
    try { slot.worker.terminate(); } catch { /* ignore */ }
  }
  mapWorkers.length = 0;
}
const {
  listServerVersions,
  listServerBuilds,
  downloadServerJar,
  searchModrinth,
  getModrinthVersions,
  downloadModrinthAddon,
} = require('./downloadService.cjs');
const { getLocalIps, getPublicIp, checkPortAvailable, attemptUpnpMapping } = require('./networkService.cjs');
const { createWorldBackup, listWorldBackups } = require('./backupService.cjs');

const PROFILE_FILENAME = 'uni-profile.json';
const GRACEFUL_STOP_TIMEOUT_MS = 15000;
const LOG_FLUSH_INTERVAL_MS = 120;
const MAX_LINES_PER_FLUSH = 150;
const TELEMETRY_INTERVAL_MS = 3500;
const LOG_TAIL_INTERVAL_MS = 1000;

let mainWindow = null;
let tray = null;
let isQuitting = false;
let shutdownInProgress = false;

const indexer = new LogEventIndexer();
const serversById = new Map(); // serverId -> profile
const runtimes = new Map(); // serverId -> runtime object
const logBuffers = new Map(); // serverId -> array of log line objects
let logFlushTimer = null;

function getRegistryPath() {
  return path.join(app.getPath('userData'), 'servers-registry.json');
}

function getDefaultServersDir() {
  return path.join(app.getPath('documents'), 'Minecraft Servers');
}

function loadRegistry() {
  const data = safeReadJson(getRegistryPath(), { serversRoot: getDefaultServersDir(), extraServerDirs: [] });
  return {
    serversRoot: data?.serversRoot || getDefaultServersDir(),
    extraServerDirs: Array.isArray(data?.extraServerDirs) ? data.extraServerDirs : [],
  };
}

function saveRegistry(reg) {
  try {
    atomicWriteJson(getRegistryPath(), reg);
  } catch {
    // Non-fatal
  }
}

function makeDefaultProperties(port = 25565, rconPort = 25700, rconPassword = '', worldName = 'world') {
  const pwd = rconPassword || crypto.randomBytes(12).toString('hex');
  return {
    'server-port': String(port),
    'rcon.port': String(rconPort),
    'rcon.password': pwd,
    'enable-rcon': true,
    'max-players': '20',
    'level-name': worldName,
    'level-seed': '',
    'level-type': 'minecraft:normal',
    gamemode: 'survival',
    difficulty: 'normal',
    motd: 'A Minecraft Server managed by Mc Hub',
    pvp: true,
    hardcore: false,
    'allow-flight': false,
    'allow-nether': true,
    'enable-command-block': false,
    'spawn-protection': '16',
    'generate-structures': true,
    'spawn-animals': true,
    'spawn-monsters': true,
    'spawn-npcs': true,
    'online-mode': true,
    'white-list': false,
    'enforce-whitelist': false,
    'view-distance': '10',
    'simulation-distance': '10',
    'network-compression-threshold': '256',
    'sync-chunk-writes': true,
  };
}

function getRuntime(serverId) {
  if (!runtimes.has(serverId)) {
    runtimes.set(serverId, {
      status: 'offline', // offline | starting | online | stopping | crashed
      child: null,
      wrapperPid: null,
      javaPid: null,
      sessionStartedAt: null,
      lastExitCode: null,
      lastError: null,
      telemetry: null,
      onlinePlayers: [],
      tps: null,
      mspt: null,
      rconConnected: false,
      rconClient: new PersistentRconClient(),
      rconPollCounter: 0,
      telemetryTimer: null,
      tailTimer: null,
    });
  }
  return runtimes.get(serverId);
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents) {
    mainWindow.webContents.send(channel, payload);
  }
}

function enqueueLogLine(serverId, rawLine, stream = 'stdout') {
  if (!logBuffers.has(serverId)) logBuffers.set(serverId, []);
  const buf = logBuffers.get(serverId);
  const meta = parseLogLineMeta(rawLine, Date.now());
  // Respect explicit WARN/INFO/DEBUG levels even when Paper/Log4j writes them to stderr
  const hasExplicitLevel = /\b(TRACE|DEBUG|INFO|WARN|ERROR|FATAL)\b/.test(String(rawLine || ''));
  const resolvedLevel = meta && hasExplicitLevel
    ? meta.level
    : (stream === 'stderr' ? 'ERROR' : (meta ? meta.level : 'INFO'));
  buf.push({
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    ts: meta ? meta.ts : Date.now(),
    level: resolvedLevel,
    source: meta ? meta.source : (stream === 'stderr' ? 'stderr' : 'Server'),
    message: meta ? meta.message : String(rawLine),
    raw: String(rawLine),
    stream: resolvedLevel === 'ERROR' || resolvedLevel === 'FATAL' ? stream : 'stdout',
    simulated: false,
  });

  // Cap queued buffer to protect main-process memory during log storms
  if (buf.length > 2000) {
    buf.splice(0, buf.length - 2000);
  }

  if (!logFlushTimer) {
    logFlushTimer = setTimeout(flushLogBuffers, LOG_FLUSH_INTERVAL_MS);
  }
}

function flushLogBuffers() {
  logFlushTimer = null;
  for (const [serverId, buf] of logBuffers.entries()) {
    if (buf.length === 0) continue;
    const chunk = buf.splice(0, MAX_LINES_PER_FLUSH);
    sendToRenderer('server:logsBatch', { serverId, lines: chunk });
    if (buf.length > 0 && !logFlushTimer) {
      logFlushTimer = setTimeout(flushLogBuffers, LOG_FLUSH_INTERVAL_MS);
    }
  }
}

function getRuntimeSnapshot(serverId) {
  const rt = getRuntime(serverId);
  const profile = serversById.get(serverId);
  const jarExists = Boolean(profile && profile.jarName && fs.existsSync(path.join(profile.serverDir, profile.jarName)));
  const eulaAccepted = Boolean(profile && checkEulaFile(profile.serverDir));
  const props = profile ? readServerProps(profile.serverDir) : {};
  return {
    serverId,
    status: rt.status,
    wrapperPid: rt.wrapperPid,
    javaPid: rt.javaPid,
    sessionStartedAt: rt.sessionStartedAt,
    lastExitCode: rt.lastExitCode,
    lastError: rt.lastError,
    telemetry: rt.telemetry,
    onlinePlayers: rt.onlinePlayers,
    tps: rt.tps,
    mspt: rt.mspt,
    rconConnected: rt.rconConnected,
    jarExists,
    eulaAccepted,
    serverPort: Number(props['server-port'] || profile?.port || 25565),
    rconPort: Number(props['rcon.port'] || profile?.rconPort || 25700),
    rconEnabled: Boolean(props['enable-rcon'] !== false),
    maxPlayers: Number(props['max-players'] || 20),
    activeWorld: String(props['level-name'] || profile?.activeWorld || 'world'),
  };
}

function emitState(serverId) {
  sendToRenderer('server:stateChange', getRuntimeSnapshot(serverId));
}

function checkEulaFile(serverDir) {
  const eulaPath = path.join(serverDir, 'eula.txt');
  if (!fs.existsSync(eulaPath)) return false;
  try {
    const content = fs.readFileSync(eulaPath, 'utf8');
    return /^eula\s*=\s*true\s*$/im.test(content);
  } catch {
    return false;
  }
}

function readServerProps(serverDir) {
  const propPath = path.join(serverDir, 'server.properties');
  if (!fs.existsSync(propPath)) return {};
  try {
    return parseProperties(fs.readFileSync(propPath, 'utf8'));
  } catch {
    return {};
  }
}

function normalizeProfile(raw, dirPath) {
  const props = readServerProps(dirPath);
  const folderName = path.basename(dirPath);
  const jvmRaw = raw?.jvm || {};
  return {
    id: String(raw?.id || crypto.createHash('sha1').update(path.resolve(dirPath)).digest('hex').slice(0, 12)),
    name: String(raw?.name || folderName),
    software: String(raw?.software || 'paper').toLowerCase(),
    version: String(raw?.version || '1.21.4'),
    jarName: String(raw?.jarName || 'paper.jar'),
    serverDir: path.resolve(dirPath),
    port: Number(raw?.port || props['server-port'] || 25565),
    rconPort: Number(raw?.rconPort || props['rcon.port'] || 25700),
    easyAddress: String(raw?.easyAddress || ''),
    upnpEnabled: Boolean(raw?.upnpEnabled),
    discordWebhookUrl: String(raw?.discordWebhookUrl || ''),
    activeWorld: String(props['level-name'] || raw?.activeWorld || 'world'),
    createdAt: Number(raw?.createdAt || Date.now()),
    lastStartedAt: raw?.lastStartedAt || null,
    jvm: {
      javaPath: String(jvmRaw.javaPath || 'java'),
      minRam: String(jvmRaw.minRam || '2G'),
      maxRam: String(jvmRaw.maxRam || '4G'),
      extraJvmArgs: String(jvmRaw.extraJvmArgs || ''),
    },
    waypoints: Array.isArray(raw?.waypoints) ? raw.waypoints : [],
  };
}

function writeProfileToDisk(profile) {
  const filePath = path.join(profile.serverDir, PROFILE_FILENAME);
  atomicWriteJson(filePath, {
    id: profile.id,
    name: profile.name,
    software: profile.software,
    version: profile.version,
    jarName: profile.jarName,
    serverDir: profile.serverDir,
    port: profile.port,
    rconPort: profile.rconPort,
    easyAddress: profile.easyAddress || '',
    upnpEnabled: Boolean(profile.upnpEnabled),
    discordWebhookUrl: profile.discordWebhookUrl || '',
    activeWorld: profile.activeWorld || 'world',
    createdAt: profile.createdAt || Date.now(),
    lastStartedAt: profile.lastStartedAt || null,
    jvm: {
      javaPath: profile.jvm?.javaPath || 'java',
      minRam: profile.jvm?.minRam || '2G',
      maxRam: profile.jvm?.maxRam || '4G',
      extraJvmArgs: profile.jvm?.extraJvmArgs || '',
    },
    waypoints: Array.isArray(profile.waypoints) ? profile.waypoints : [],
  });
}

function enrichProfileForUi(profile) {
  const runtime = getRuntimeSnapshot(profile.id);
  const props = readServerProps(profile.serverDir);
  return {
    ...profile,
    jarExists: runtime.jarExists,
    eulaAccepted: runtime.eulaAccepted,
    properties: {
      ...makeDefaultProperties(profile.port, profile.rconPort, props['rcon.password'] || '', profile.activeWorld),
      ...props,
    },
    worlds: listWorldsOnDisk(profile.serverDir),
    runtime,
  };
}

function scanServersOnDisk(overrideRoot) {
  const reg = loadRegistry();
  const rootDir = overrideRoot ? path.resolve(overrideRoot) : reg.serversRoot;
  if (overrideRoot) {
    reg.serversRoot = rootDir;
    saveRegistry(reg);
  }
  ensureDir(rootDir);

  const candidateDirs = new Set();
  try {
    const entries = fs.readdirSync(rootDir, { withFileTypes: true });
    for (const ent of entries) {
      if (ent.isDirectory()) {
        candidateDirs.add(path.join(rootDir, ent.name));
      }
    }
  } catch {
    // ignore unreadable root
  }

  for (const extDir of reg.extraServerDirs) {
    if (extDir && fs.existsSync(extDir)) candidateDirs.add(path.resolve(extDir));
  }

  const found = [];
  const foundIds = new Set();
  for (const dir of candidateDirs) {
    const profilePath = path.join(dir, PROFILE_FILENAME);
    if (!fs.existsSync(profilePath)) continue;
    const raw = safeReadJson(profilePath, null);
    if (!raw || typeof raw !== 'object') continue;
    const normalized = normalizeProfile(raw, dir);
    // Keep serverDir authoritative to where uni-profile.json actually lives after moves
    if (raw.serverDir !== normalized.serverDir) {
      try { writeProfileToDisk(normalized); } catch { /* ignore */ }
    }
    serversById.set(normalized.id, normalized);
    foundIds.add(normalized.id);
    found.push(enrichProfileForUi(normalized));
  }

  // Drop cached profiles that were removed from disk (unless currently running)
  for (const id of Array.from(serversById.keys())) {
    if (!foundIds.has(id)) {
      const rt = getRuntime(id);
      if (rt.status === 'offline' || rt.status === 'crashed') {
        serversById.delete(id);
      }
    }
  }

  found.sort((a, b) => a.name.localeCompare(b.name));
  return { serversRoot: rootDir, servers: found };
}

function listWorldsOnDisk(serverDir) {
  if (!fs.existsSync(serverDir)) return [];
  const worlds = [];
  try {
    for (const ent of fs.readdirSync(serverDir, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      if (ent.name === 'backups' || ent.name === 'logs' || ent.name === 'plugins' || ent.name === 'mods' || ent.name === '.mchub' || ent.name === 'cache' || ent.name === 'libraries' || ent.name === 'versions' || ent.name === 'config') continue;
      const levelDat = path.join(serverDir, ent.name, 'level.dat');
      const regionDir = path.join(serverDir, ent.name, 'region');
      if (fs.existsSync(levelDat) || fs.existsSync(regionDir)) {
        const st = fs.statSync(path.join(serverDir, ent.name));
        worlds.push({
          name: ent.name,
          path: path.join(serverDir, ent.name),
          hasLevelDat: fs.existsSync(levelDat),
          modifiedAt: st.mtimeMs,
        });
      }
    }
  } catch {
    // ignore
  }
  return worlds.sort((a, b) => a.name.localeCompare(b.name));
}

function getRequiredJavaMajor(mcVersion) {
  const v = String(mcVersion || '').trim();
  const m = v.match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return 21;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3] || 0);
  if (major >= 26) return 21;
  if (major === 1 && (minor >= 21 || (minor === 20 && patch >= 5))) return 21;
  if (major === 1 && minor >= 18) return 17;
  if (major === 1 && minor === 17) return 16;
  return 8;
}

function checkJavaInstallation(javaPath = 'java', mcVersion = '1.21.4') {
  return new Promise((resolve) => {
    const bin = String(javaPath || 'java').trim() || 'java';
    const requiredMajor = getRequiredJavaMajor(mcVersion);
    execFile(bin, ['-version'], { timeout: 6000, windowsHide: true }, (err, stdout, stderr) => {
      const output = `${stderr || ''}\n${stdout || ''}`.trim();
      if (err && !output) {
        return resolve({
          ok: false,
          found: false,
          javaPath: bin,
          major: null,
          versionString: null,
          requiredMajor,
          warning: `Java executable not found ("${bin}"). Install Java ${requiredMajor}+ (e.g., Eclipse Temurin) or configure its full path in Settings → Java & JVM.`,
        });
      }
      const match = output.match(/version\s+"([^"]+)"/i);
      const versionString = match ? match[1] : output.split('\n')[0];
      let major = null;
      if (versionString) {
        const vm = versionString.match(/^1\.(\d+)/) || versionString.match(/^(\d+)/);
        if (vm) major = Number(vm[1]);
      }
      const compatible = major !== null ? major >= requiredMajor : false;
      resolve({
        ok: compatible,
        found: true,
        javaPath: bin,
        major,
        versionString,
        requiredMajor,
        warning: compatible
          ? null
          : `Detected Java ${major ?? 'unknown'} (${versionString}), but Minecraft ${mcVersion} requires Java ${requiredMajor}+. Please install Java ${requiredMajor}+ or update Java path in Settings.`,
      });
    });
  });
}

function parseJvmExtraArgs(argString) {
  const s = String(argString || '').trim();
  if (!s) return [];
  const args = [];
  const regex = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = regex.exec(s)) !== null) {
    args.push(m[1] ?? m[2] ?? m[3]);
  }
  return args;
}

function startMonitors(serverId) {
  const profile = serversById.get(serverId);
  const rt = getRuntime(serverId);
  if (!profile) return;

  stopMonitors(serverId);

  const maxBytes = parseRamArgToBytes(profile.jvm?.maxRam || '4G');

  const runTelemetry = async () => {
    if (!rt.wrapperPid) return;
    const sample = await sampleProcessMetrics(rt.wrapperPid, maxBytes);
    rt.telemetry = sample;
    if (sample.pid) rt.javaPid = sample.pid;
    sendToRenderer('server:telemetry', { serverId, telemetry: sample, rconConnected: rt.rconConnected });
  };

  runTelemetry();
  rt.telemetryTimer = setInterval(runTelemetry, TELEMETRY_INTERVAL_MS);
  rt.rconPollCounter = 0;

  rt.tailTimer = setInterval(async () => {
    const props = readServerProps(profile.serverDir);
    const activeWorld = String(props['level-name'] || profile.activeWorld || 'world');
    const res = indexer.readNewLogLines(profile.serverDir);
    if (res.events && res.events.length > 0) {
      sendToRenderer('server:activityEvents', { serverId, events: res.events });
      const idxSnap = indexer.getAnalyticsSnapshot(profile.serverDir, activeWorld, rt.status === 'online' ? null : []);
      if (rt.status === 'online') {
        rt.onlinePlayers = idxSnap.players.filter((p) => p.online).map((p) => p.name);
      }
      if (idxSnap.lastTps !== null) rt.tps = idxSnap.lastTps;
      emitState(serverId);
    }

    // Reuse a SINGLE persistent RCON socket and poll every 10s (eliminates 1s connect/disconnect log spam)
    rt.rconPollCounter = (rt.rconPollCounter || 0) + 1;
    if (rt.status === 'online' && rt.rconPollCounter % 10 === 1) {
      if (props['enable-rcon'] !== false && props['rcon.password']) {
        rt.rconClient.configure({
          host: '127.0.0.1',
          port: Number(props['rcon.port'] || profile.rconPort || 25700),
          password: String(props['rcon.password']),
        });
        const listRes = await rt.rconClient.send('list', 2800);
        const wasConnected = rt.rconConnected;
        rt.rconConnected = listRes.ok;
        let stateDirty = wasConnected !== rt.rconConnected;
        if (listRes.ok) {
          const clean = stripMcFormatting(listRes.response);
          const m = clean.match(/:\s*(.*)$/);
          if (m) {
            const names = m[1].split(',').map((n) => n.trim()).filter(Boolean);
            if (JSON.stringify(names) !== JSON.stringify(rt.onlinePlayers)) {
              rt.onlinePlayers = names;
              stateDirty = true;
            }
          }

          // Query live TPS via Paper/Purpur "tps" (silent, single persistent connection)
          const tpsRes = await rt.rconClient.send('tps', 2000);
          if (tpsRes.ok) {
            const cleanTps = stripMcFormatting(tpsRes.response);
            const tm = cleanTps.match(/TPS from last 1m, 5m, 15m:\s*\*?([\d.]+)/i);
            if (tm) {
              const tpsVal = Math.min(20, Number(tm[1]));
              if (Number.isFinite(tpsVal) && tpsVal !== rt.tps) {
                rt.tps = tpsVal;
                stateDirty = true;
              }
            }
          }

          // Query live player coordinates & dimension for the Map tab (up to 16 online players)
          for (const pName of rt.onlinePlayers.slice(0, 16)) {
            if (!/^[A-Za-z0-9_]{1,32}$/.test(pName)) continue;
            const [posRes, dimRes] = await Promise.all([
              rt.rconClient.send(`data get entity ${pName} Pos`, 2000),
              rt.rconClient.send(`data get entity ${pName} Dimension`, 2000),
            ]);
            if (posRes.ok) {
              const pm = stripMcFormatting(posRes.response).match(/\[\s*(-?[\d.]+)[dDfF]?,\s*(-?[\d.]+)[dDfF]?,\s*(-?[\d.]+)[dDfF]?\s*\]/);
              if (pm) {
                const dm = dimRes.ok ? stripMcFormatting(dimRes.response).match(/"([^"]+)"/) : null;
                indexer.updatePlayerPosition(
                  profile.serverDir,
                  pName,
                  dm ? normalizeDimension(dm[1]) : 'overworld',
                  Number(pm[1]),
                  Number(pm[2]),
                  Number(pm[3]),
                  Date.now(),
                  true,
                );
              }
            }
          }
        }
        if (stateDirty) emitState(serverId);
      }
    }
  }, LOG_TAIL_INTERVAL_MS);
}

function stopMonitors(serverId) {
  const rt = getRuntime(serverId);
  if (rt.telemetryTimer) {
    clearInterval(rt.telemetryTimer);
    rt.telemetryTimer = null;
  }
  if (rt.tailTimer) {
    clearInterval(rt.tailTimer);
    rt.tailTimer = null;
  }
  if (rt.rconClient) {
    rt.rconClient.close();
  }
}

async function execServerCommand(serverId, command, preferRcon = false) {
  const profile = serversById.get(serverId);
  const rt = getRuntime(serverId);
  if (!profile) return { ok: false, error: 'Server not found' };
  const cmd = String(command || '').trim();
  if (!cmd) return { ok: false, error: 'Empty command' };

  const props = readServerProps(profile.serverDir);
  if ((preferRcon || !rt.child?.stdin?.writable) && props['enable-rcon'] !== false && props['rcon.password']) {
    rt.rconClient.configure({
      host: '127.0.0.1',
      port: Number(props['rcon.port'] || profile.rconPort || 25700),
      password: String(props['rcon.password']),
    });
    const rconRes = await rt.rconClient.send(cmd, 4000);
    if (rconRes.ok) {
      rt.rconConnected = true;
      const clean = stripMcFormatting(rconRes.response);
      if (clean && cmd !== 'list') enqueueLogLine(serverId, `[RCON] ${clean}`, 'stdout');
      return { ok: true, via: 'rcon', response: clean };
    }
  }

  if (rt.child && rt.child.stdin && rt.child.stdin.writable) {
    try {
      rt.child.stdin.write(`${cmd}\n`);
      enqueueLogLine(serverId, `> ${cmd}`, 'stdout');
      return { ok: true, via: 'stdin', response: '' };
    } catch (err) {
      return { ok: false, error: err?.message || 'Failed to write to stdin' };
    }
  }

  return { ok: false, error: 'Server is not running and RCON is unreachable' };
}

async function startServerProcess(serverId) {
  const profile = serversById.get(serverId);
  if (!profile) return { ok: false, code: 'NOT_FOUND', error: 'Server profile not found.' };
  const rt = getRuntime(serverId);
  if (rt.status === 'online' || rt.status === 'starting') {
    return { ok: false, code: 'ALREADY_RUNNING', error: 'Server is already running.' };
  }

  // Real mode: block start if JAR missing — never silently simulate!
  const jarPath = path.join(profile.serverDir, profile.jarName);
  if (!fs.existsSync(jarPath)) {
    return {
      ok: false,
      code: 'JAR_MISSING',
      error: `Server JAR "${profile.jarName}" was not found in ${profile.serverDir}. Download it before starting.`,
    };
  }

  // Check EULA
  if (!checkEulaFile(profile.serverDir)) {
    return {
      ok: false,
      code: 'EULA_REQUIRED',
      error: 'You must accept the Minecraft EULA (eula.txt) before starting the server.',
    };
  }

  // Check Java installation & version
  const javaCheck = await checkJavaInstallation(profile.jvm?.javaPath || 'java', profile.version);
  if (!javaCheck.found) {
    return { ok: false, code: 'JAVA_MISSING', error: javaCheck.warning, javaCheck };
  }
  if (!javaCheck.ok) {
    enqueueLogLine(serverId, `[Mc Hub WARN] ${javaCheck.warning}`, 'stderr');
  }

  // Ensure server.properties exists atomically with RCON defaults
  const propsPath = path.join(profile.serverDir, 'server.properties');
  let props = readServerProps(profile.serverDir);
  if (!fs.existsSync(propsPath) || Object.keys(props).length === 0) {
    props = makeDefaultProperties(profile.port, profile.rconPort, '', profile.activeWorld);
    atomicWriteFile(propsPath, serializeProperties(props));
  }

  // Check game port conflict before spawning
  const serverPort = Number(props['server-port'] || profile.port || 25565);
  const portCheck = await checkPortAvailable(serverPort);
  if (!portCheck.free) {
    return {
      ok: false,
      code: 'PORT_IN_USE',
      error: portCheck.error || `Port ${serverPort} is already in use.`,
    };
  }

  // Optional UPnP auto-forward
  if (profile.upnpEnabled) {
    attemptUpnpMapping({ port: serverPort, description: `Mc Hub - ${profile.name}`, action: 'add' })
      .then((res) => enqueueLogLine(serverId, `[Mc Hub UPnP] ${res.message}`, res.ok ? 'stdout' : 'stderr'))
      .catch(() => {});
  }

  const minRam = String(profile.jvm?.minRam || '2G').trim();
  const maxRam = String(profile.jvm?.maxRam || '4G').trim();
  const extraArgs = parseJvmExtraArgs(profile.jvm?.extraJvmArgs || '');
  const args = [`-Xms${minRam}`, `-Xmx${maxRam}`, ...extraArgs, '-jar', profile.jarName, 'nogui'];

  rt.status = 'starting';
  rt.sessionStartedAt = Date.now();
  rt.lastExitCode = null;
  rt.lastError = null;
  rt.onlinePlayers = [];
  rt.tps = null;
  rt.mspt = null;
  rt.rconConnected = false;
  profile.lastStartedAt = rt.sessionStartedAt;
  try { writeProfileToDisk(profile); } catch { /* ignore */ }

  enqueueLogLine(serverId, `[Mc Hub] Launching: ${javaCheck.javaPath} ${args.join(' ')}`, 'stdout');
  enqueueLogLine(serverId, `[Mc Hub] Working directory: ${profile.serverDir}`, 'stdout');
  emitState(serverId);

  let child;
  try {
    child = spawn(javaCheck.javaPath, args, {
      cwd: profile.serverDir,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (err) {
    rt.status = 'crashed';
    rt.lastError = err?.message || 'Failed to spawn Java process';
    enqueueLogLine(serverId, `[Mc Hub ERROR] ${rt.lastError}`, 'stderr');
    emitState(serverId);
    return { ok: false, code: 'SPAWN_FAILED', error: rt.lastError };
  }

  rt.child = child;
  rt.wrapperPid = child.pid || null;
  rt.javaPid = child.pid || null;
  emitState(serverId);
  startMonitors(serverId);

  let stdoutCarry = '';
  let stderrCarry = '';

  const handleChunk = (chunk, stream) => {
    const text = chunk.toString('utf8');
    let combined = (stream === 'stdout' ? stdoutCarry : stderrCarry) + text;
    const lines = combined.split(/\r?\n/);
    const carry = lines.pop() || '';
    if (stream === 'stdout') stdoutCarry = carry;
    else stderrCarry = carry;

    for (const line of lines) {
      if (!line) continue;
      enqueueLogLine(serverId, line, stream);
      const ev = indexer.ingestLine(profile.serverDir, line, Date.now(), true);
      if (ev) sendToRenderer('server:activityEvents', { serverId, events: [ev] });
      if (/Done \([\d.]+s\)! For help, type "help"/.test(line) && rt.status === 'starting') {
        rt.status = 'online';
        rt.tps = 20.0;
        emitState(serverId);
      }
    }
  };

  child.stdout?.on('data', (d) => handleChunk(d, 'stdout'));
  child.stderr?.on('data', (d) => handleChunk(d, 'stderr'));

  child.on('error', (err) => {
    rt.status = 'crashed';
    rt.lastError = err?.message || 'Process error';
    enqueueLogLine(serverId, `[Mc Hub ERROR] Process error: ${rt.lastError}`, 'stderr');
    stopMonitors(serverId);
    emitState(serverId);
  });

  child.on('close', (code) => {
    if (stdoutCarry) enqueueLogLine(serverId, stdoutCarry, 'stdout');
    if (stderrCarry) enqueueLogLine(serverId, stderrCarry, 'stderr');
    stopMonitors(serverId);
    clearProcessSample(rt.javaPid);
    clearProcessSample(rt.wrapperPid);
    indexer.markAllPlayersOffline(profile.serverDir, Date.now());
    indexer.flushSync(profile.serverDir);

    const wasStopping = rt.status === 'stopping';
    rt.child = null;
    rt.wrapperPid = null;
    rt.javaPid = null;
    rt.rconConnected = false;
    rt.onlinePlayers = [];
    rt.tps = null;
    rt.lastExitCode = code;
    rt.telemetry = null;
    rt.status = wasStopping || code === 0 ? 'offline' : 'crashed';
    if (rt.status === 'crashed') {
      rt.lastError = `Server exited unexpectedly with code ${code}`;
      enqueueLogLine(serverId, `[Mc Hub ERROR] ${rt.lastError}`, 'stderr');
    } else {
      enqueueLogLine(serverId, `[Mc Hub] Server stopped cleanly (exit code ${code ?? 0}).`, 'stdout');
    }
    emitState(serverId);
  });

  return { ok: true, pid: child.pid, javaWarning: javaCheck.ok ? null : javaCheck.warning };
}

/**
 * Graceful shutdown: send stop\n -> wait up to 15s -> force kill tree (taskkill /T /F on Windows).
 */
async function stopServerProcess(serverId, timeoutMs = GRACEFUL_STOP_TIMEOUT_MS) {
  const rt = getRuntime(serverId);
  if (!rt.child && rt.status !== 'online' && rt.status !== 'starting' && rt.status !== 'stopping') {
    return { ok: true, alreadyStopped: true };
  }

  rt.status = 'stopping';
  emitState(serverId);
  enqueueLogLine(serverId, '[Mc Hub] Sending graceful "stop" command (waiting up to 15s)...', 'stdout');

  const child = rt.child;
  const pidToKill = rt.wrapperPid || child?.pid;

  await execServerCommand(serverId, 'stop', false);

  if (!child) {
    if (pidToKill) await forceKillTree(pidToKill);
    rt.status = 'offline';
    emitState(serverId);
    return { ok: true, forced: Boolean(pidToKill) };
  }

  const exitedCleanly = await new Promise((resolve) => {
    let done = false;
    const onClose = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      child.removeListener('close', onClose);
      resolve(false);
    }, timeoutMs);
    child.once('close', onClose);
  });

  if (!exitedCleanly && pidToKill) {
    enqueueLogLine(serverId, '[Mc Hub WARN] Graceful stop timed out after 15s; force-killing process tree...', 'stderr');
    await forceKillTree(pidToKill);
    return { ok: true, forced: true };
  }

  return { ok: true, forced: false };
}

function getRunningServerIds() {
  const active = [];
  for (const [id, rt] of runtimes.entries()) {
    if (rt.status === 'online' || rt.status === 'starting' || rt.status === 'stopping') {
      active.push(id);
    }
  }
  return active;
}

async function stopAllServersAndQuit() {
  if (shutdownInProgress) return;
  shutdownInProgress = true;
  const running = getRunningServerIds();
  await Promise.all(running.map((id) => stopServerProcess(id, GRACEFUL_STOP_TIMEOUT_MS)));
  for (const profile of serversById.values()) {
    indexer.flushSync(profile.serverDir);
  }
  shutdownMapWorkers();
  isQuitting = true;
  app.quit();
}

function getIconPath() {
  const candidate = path.join(__dirname, '..', 'build', 'icon.png');
  return fs.existsSync(candidate) ? candidate : null;
}

function createTray() {
  const iconPath = getIconPath();
  let trayIcon = nativeImage.createEmpty();
  if (iconPath) {
    const img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) trayIcon = img.resize({ width: 16, height: 16 });
  }
  tray = new Tray(trayIcon);
  tray.setToolTip('Mc Hub — Minecraft Server Control Panel');

  const buildMenu = () => Menu.buildFromTemplate([
    {
      label: 'Show Control Panel',
      click: () => {
        if (!mainWindow) createWindow();
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Stop All Servers',
      click: async () => {
        const running = getRunningServerIds();
        await Promise.all(running.map((id) => stopServerProcess(id, GRACEFUL_STOP_TIMEOUT_MS)));
      },
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: async () => {
        const running = getRunningServerIds();
        if (running.length === 0) {
          isQuitting = true;
          app.quit();
          return;
        }
        await stopAllServersAndQuit();
      },
    },
  ]);

  tray.setContextMenu(buildMenu());
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function createWindow() {
  const iconPath = getIconPath();
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1120,
    minHeight: 700,
    frame: false,
    backgroundColor: '#0f1117',
    icon: iconPath || undefined,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('maximize', () => sendToRenderer('window:maximized', true));
  mainWindow.on('unmaximize', () => sendToRenderer('window:maximized', false));

  mainWindow.on('close', (event) => {
    if (isQuitting) return;
    const running = getRunningServerIds();
    if (running.length > 0) {
      event.preventDefault();
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents) {
        mainWindow.show();
        mainWindow.focus();
        sendToRenderer('app:closePrompt', { runningCount: running.length });
      } else {
        dialog.showMessageBox({
          type: 'question',
          buttons: ['Keep running in background', 'Gracefully stop servers and quit', 'Cancel'],
          defaultId: 0,
          cancelId: 2,
          title: 'Servers still running',
          message: `${running.length} Minecraft server(s) are still running.`,
        }).then(({ response }) => {
          if (response === 0) mainWindow?.hide();
          else if (response === 1) stopAllServersAndQuit();
        });
      }
      return;
    }
    isQuitting = true;
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

function registerIpcHandlers() {
  // Window controls
  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:toggleMaximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());
  ipcMain.handle('window:isMaximized', () => Boolean(mainWindow?.isMaximized()));
  ipcMain.handle('app:closeChoice', async (_e, choice) => {
    if (choice === 'background') {
      mainWindow?.hide();
      return { ok: true };
    }
    if (choice === 'stopAndQuit') {
      await stopAllServersAndQuit();
      return { ok: true };
    }
    return { ok: true };
  });

  // App paths & dialogs
  ipcMain.handle('app:getDefaultServersDir', () => {
    const reg = loadRegistry();
    ensureDir(reg.serversRoot);
    return reg.serversRoot;
  });
  ipcMain.handle('dialog:pickFolder', async (_e, title) => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: title || 'Select Folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    return res.canceled ? null : (res.filePaths[0] || null);
  });
  ipcMain.handle('dialog:pickFile', async (_e, options = {}) => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: options.title || 'Select File',
      filters: options.filters || undefined,
      properties: ['openFile'],
    });
    return res.canceled ? null : (res.filePaths[0] || null);
  });
  ipcMain.handle('shell:openPath', async (_e, targetPath) => {
    if (!targetPath) return { ok: false };
    const err = await shell.openPath(String(targetPath));
    return { ok: !err, error: err || null };
  });
  ipcMain.handle('shell:openExternal', async (_e, url) => {
    const raw = String(url || '');
    if (!/^https?:\/\//i.test(raw)) return { ok: false, error: 'Only http/https URLs allowed' };
    await shell.openExternal(raw);
    return { ok: true };
  });

  // Servers CRUD & disk scan
  ipcMain.handle('servers:scan', (_e, rootDir) => scanServersOnDisk(rootDir));
  ipcMain.handle('servers:create', (_e, payload = {}) => {
    const reg = loadRegistry();
    const safeName = sanitizeFileName(payload.name || 'server') || 'server';
    const rootDir = payload.parentDir ? path.resolve(payload.parentDir) : reg.serversRoot;
    ensureDir(rootDir);
    const serverDir = path.join(rootDir, safeName);
    ensureDir(serverDir);

    const id = crypto.randomBytes(6).toString('hex');
    const port = Number(payload.port || 25565);
    const rconPort = Number(payload.rconPort || 25700);
    const software = String(payload.software || 'paper').toLowerCase();
    const version = String(payload.version || '1.21.4');
    const jarName = sanitizeFileName(payload.jarName || `${software}.jar`) || 'paper.jar';

    const profile = normalizeProfile({
      id,
      name: payload.name || safeName,
      software,
      version,
      jarName,
      serverDir,
      port,
      rconPort,
      activeWorld: payload.activeWorld || 'world',
      jvm: {
        javaPath: payload.jvm?.javaPath || 'java',
        minRam: payload.jvm?.minRam || '2G',
        maxRam: payload.jvm?.maxRam || '4G',
        extraJvmArgs: payload.jvm?.extraJvmArgs || '',
      },
      createdAt: Date.now(),
    }, serverDir);

    writeProfileToDisk(profile);
    const propsPath = path.join(serverDir, 'server.properties');
    if (!fs.existsSync(propsPath)) {
      atomicWriteFile(propsPath, serializeProperties(makeDefaultProperties(port, rconPort, '', profile.activeWorld)));
    }
    ensureDir(path.join(serverDir, 'logs'));
    ensureDir(path.join(serverDir, software === 'fabric' || software === 'forge' || software === 'neoforge' ? 'mods' : 'plugins'));
    ensureDir(path.join(serverDir, 'backups'));

    serversById.set(profile.id, profile);
    if (!isPathInside(reg.serversRoot, serverDir) && !reg.extraServerDirs.includes(serverDir)) {
      reg.extraServerDirs.push(serverDir);
      saveRegistry(reg);
    }
    return { ok: true, server: enrichProfileForUi(profile) };
  });

  ipcMain.handle('servers:import', (_e, folderPath) => {
    if (!folderPath || !fs.existsSync(folderPath)) {
      return { ok: false, error: 'Selected folder does not exist.' };
    }
    const dir = path.resolve(folderPath);
    const profilePath = path.join(dir, PROFILE_FILENAME);
    let profile;
    if (fs.existsSync(profilePath)) {
      profile = normalizeProfile(safeReadJson(profilePath, {}), dir);
    } else {
      // Auto-detect server JAR inside folder
      const jars = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.jar'));
      const guessed = jars.find((f) => /paper|purpur|fabric|spigot|server/i.test(f)) || jars[0] || 'paper.jar';
      const sw = /purpur/i.test(guessed) ? 'purpur' : /fabric/i.test(guessed) ? 'fabric' : /paper/i.test(guessed) ? 'paper' : 'paper';
      profile = normalizeProfile({ name: path.basename(dir), software: sw, jarName: guessed }, dir);
      writeProfileToDisk(profile);
    }
    serversById.set(profile.id, profile);
    const reg = loadRegistry();
    if (!isPathInside(reg.serversRoot, dir) && !reg.extraServerDirs.includes(dir)) {
      reg.extraServerDirs.push(dir);
      saveRegistry(reg);
    }
    return { ok: true, server: enrichProfileForUi(profile) };
  });

  ipcMain.handle('servers:updateProfile', (_e, serverId, patch = {}) => {
    const existing = serversById.get(serverId);
    if (!existing) return { ok: false, error: 'Server not found' };
    const updated = {
      ...existing,
      ...patch,
      id: existing.id,
      serverDir: existing.serverDir,
      jvm: {
        ...existing.jvm,
        ...(patch.jvm || {}),
      },
    };
    serversById.set(serverId, updated);
    writeProfileToDisk(updated);
    return { ok: true, server: enrichProfileForUi(updated) };
  });

  ipcMain.handle('servers:delete', async (_e, serverId, options = {}) => {
    const profile = serversById.get(serverId);
    if (!profile) return { ok: false, error: 'Server not found' };
    await stopServerProcess(serverId, 10000);
    serversById.delete(serverId);
    runtimes.delete(serverId);
    const reg = loadRegistry();
    reg.extraServerDirs = reg.extraServerDirs.filter((d) => path.resolve(d) !== path.resolve(profile.serverDir));
    saveRegistry(reg);

    if (options.deleteFiles) {
      try {
        fs.rmSync(profile.serverDir, { recursive: true, force: true });
      } catch (err) {
        return { ok: false, error: `Removed from list, but failed deleting folder: ${err.message}` };
      }
    }
    return { ok: true };
  });

  ipcMain.handle('servers:getState', (_e, serverId) => getRuntimeSnapshot(serverId));

  // Java & network
  ipcMain.handle('java:check', (_e, javaPath, mcVersion) => checkJavaInstallation(javaPath, mcVersion));
  ipcMain.handle('network:checkPort', (_e, port) => checkPortAvailable(port));
  ipcMain.handle('network:info', async (_e, port) => {
    const local = getLocalIps();
    const pub = await getPublicIp();
    const portInfo = port ? await checkPortAvailable(port) : null;
    return { localIp: local.primary, localIps: local.all, publicIp: pub.ip, publicIpError: pub.error || null, portCheck: portInfo };
  });
  ipcMain.handle('network:upnp', (_e, payload) => attemptUpnpMapping(payload));

  // JAR downloader & EULA
  ipcMain.handle('jar:listVersions', (_e, software) => listServerVersions(software));
  ipcMain.handle('jar:listBuilds', (_e, software, version) => listServerBuilds(software, version));
  ipcMain.handle('jar:download', async (_e, payload = {}) => {
    const profile = serversById.get(payload.serverId);
    if (!profile) throw new Error('Server not found');
    const result = await downloadServerJar({
      serverDir: profile.serverDir,
      software: payload.software || profile.software,
      version: payload.version || profile.version,
      buildId: payload.buildId,
      jarName: payload.jarName || profile.jarName,
      onProgress: (p) => sendToRenderer('download:progress', { scope: 'jar', serverId: profile.id, ...p }),
    });
    profile.software = String(payload.software || profile.software).toLowerCase();
    profile.version = String(payload.version || profile.version);
    profile.jarName = result.fileName;
    writeProfileToDisk(profile);
    emitState(profile.id);
    return { ...result, server: enrichProfileForUi(profile) };
  });
  ipcMain.handle('server:acceptEula', (_e, serverId) => {
    const profile = serversById.get(serverId);
    if (!profile) return { ok: false, error: 'Server not found' };
    atomicWriteFile(path.join(profile.serverDir, 'eula.txt'), `# Accepted via Mc Hub on ${new Date().toISOString()}\neula=true\n`);
    emitState(serverId);
    return { ok: true };
  });

  // Process lifecycle & commands
  ipcMain.handle('server:start', (_e, serverId) => startServerProcess(serverId));
  ipcMain.handle('server:stop', (_e, serverId) => stopServerProcess(serverId, GRACEFUL_STOP_TIMEOUT_MS));
  ipcMain.handle('server:restart', async (_e, serverId) => {
    await stopServerProcess(serverId, GRACEFUL_STOP_TIMEOUT_MS);
    return startServerProcess(serverId);
  });
  ipcMain.handle('server:kill', async (_e, serverId) => {
    const rt = getRuntime(serverId);
    const pid = rt.wrapperPid || rt.child?.pid;
    if (!pid) return { ok: true };
    await forceKillTree(pid);
    return { ok: true };
  });
  ipcMain.handle('server:sendCommand', (_e, serverId, command, options = {}) =>
    execServerCommand(serverId, command, Boolean(options.preferRcon)));
  ipcMain.handle('server:refreshPlayers', async (_e, serverId) => {
    const res = await execServerCommand(serverId, 'list', true);
    if (res.ok && res.response) {
      const m = res.response.match(/:\s*(.*)$/);
      const players = m ? m[1].split(',').map((s) => s.trim()).filter(Boolean) : [];
      const rt = getRuntime(serverId);
      rt.onlinePlayers = players;
      emitState(serverId);
      return { ok: true, players, raw: res.response };
    }
    return { ok: res.ok, players: getRuntime(serverId).onlinePlayers, error: res.error || null };
  });
  ipcMain.handle('server:pollTelemetry', async (_e, serverId) => {
    const profile = serversById.get(serverId);
    const rt = getRuntime(serverId);
    if (!profile || !rt.wrapperPid) return null;
    const sample = await sampleProcessMetrics(rt.wrapperPid, parseRamArgToBytes(profile.jvm?.maxRam || '4G'));
    rt.telemetry = sample;
    if (sample.pid) rt.javaPid = sample.pid;
    sendToRenderer('server:telemetry', { serverId, telemetry: sample, rconConnected: rt.rconConnected });
    return sample;
  });

  // Logs & indexed analytics
  ipcMain.handle('server:getInitialLogs', (_e, serverId) => {
    const profile = serversById.get(serverId);
    if (!profile) return [];
    const rawLines = indexer.readTailLines(profile.serverDir, 800);
    return rawLines.map((line, i) => {
      const meta = parseLogLineMeta(line, Date.now());
      return {
        id: `init-${i}-${Date.now().toString(36)}`,
        ts: meta ? meta.ts : Date.now(),
        level: meta ? meta.level : 'INFO',
        source: meta ? meta.source : 'Server',
        message: meta ? meta.message : line,
        raw: line,
        stream: 'stdout',
        simulated: false,
      };
    });
  });
  ipcMain.handle('server:getAnalytics', (_e, serverId) => {
    const profile = serversById.get(serverId);
    if (!profile) return null;
    const rt = getRuntime(serverId);
    const props = readServerProps(profile.serverDir);
    const activeWorld = String(props['level-name'] || profile.activeWorld || 'world');
    return indexer.getAnalyticsSnapshot(
      profile.serverDir,
      activeWorld,
      rt.status === 'online' ? (rt.rconConnected ? rt.onlinePlayers : null) : [],
    );
  });
  ipcMain.handle('worlds:regions', (_e, serverId) => {
    const profile = serversById.get(serverId);
    if (!profile) return { overworld: [], nether: [], the_end: [] };
    const props = readServerProps(profile.serverDir);
    const activeWorld = String(props['level-name'] || profile.activeWorld || 'world');
    return listWorldRegions(profile.serverDir, activeWorld);
  });
  ipcMain.handle('worlds:renderRegionTile', (_e, payload = {}) => {
    const profile = serversById.get(payload.serverId);
    if (!profile) return null;
    const props = readServerProps(profile.serverDir);
    const activeWorld = String(props['level-name'] || profile.activeWorld || 'world');
    return renderRegionTileAsync({
      serverDir: profile.serverDir,
      worldName: activeWorld,
      dimension: payload.dimension || 'overworld',
      rx: Number(payload.rx || 0),
      rz: Number(payload.rz || 0),
      force: Boolean(payload.force),
    });
  });

  // Atomic config & access files
  ipcMain.handle('config:readProperties', (_e, serverId) => {
    const profile = serversById.get(serverId);
    if (!profile) return {};
    const props = readServerProps(profile.serverDir);
    return {
      ...makeDefaultProperties(profile.port, profile.rconPort, props['rcon.password'] || '', profile.activeWorld),
      ...props,
    };
  });
  ipcMain.handle('config:writeProperties', (_e, serverId, props) => {
    const profile = serversById.get(serverId);
    if (!profile) return { ok: false, error: 'Server not found' };
    atomicWriteFile(path.join(profile.serverDir, 'server.properties'), serializeProperties(props));
    if (props['server-port']) profile.port = Number(props['server-port']);
    if (props['rcon.port']) profile.rconPort = Number(props['rcon.port']);
    if (props['level-name']) profile.activeWorld = String(props['level-name']);
    writeProfileToDisk(profile);
    emitState(serverId);
    return { ok: true, server: enrichProfileForUi(profile) };
  });
  ipcMain.handle('config:readAccessFiles', (_e, serverId) => {
    const profile = serversById.get(serverId);
    if (!profile) return { whitelist: [], ops: [], bannedPlayers: [], bannedIps: [] };
    return {
      whitelist: safeReadJson(path.join(profile.serverDir, 'whitelist.json'), []),
      ops: safeReadJson(path.join(profile.serverDir, 'ops.json'), []),
      bannedPlayers: safeReadJson(path.join(profile.serverDir, 'banned-players.json'), []),
      bannedIps: safeReadJson(path.join(profile.serverDir, 'banned-ips.json'), []),
    };
  });
  const ALLOWED_ACCESS_FILES = new Set(['whitelist.json', 'ops.json', 'banned-players.json', 'banned-ips.json']);
  ipcMain.handle('config:writeAccessFile', (_e, serverId, fileName, data) => {
    const profile = serversById.get(serverId);
    if (!profile) return { ok: false, error: 'Server not found' };
    if (!ALLOWED_ACCESS_FILES.has(fileName)) return { ok: false, error: 'Disallowed file name' };
    atomicWriteJson(path.join(profile.serverDir, fileName), Array.isArray(data) ? data : []);
    return { ok: true };
  });

  // Worlds & backups
  ipcMain.handle('worlds:list', (_e, serverId) => {
    const profile = serversById.get(serverId);
    return profile ? listWorldsOnDisk(profile.serverDir) : [];
  });
  ipcMain.handle('worlds:create', (_e, serverId, worldName) => {
    const profile = serversById.get(serverId);
    if (!profile) return { ok: false, error: 'Server not found' };
    const safe = sanitizeFileName(worldName);
    if (!safe) return { ok: false, error: 'Invalid world name' };
    const worldDir = path.join(profile.serverDir, safe);
    ensureDir(worldDir);
    ensureDir(path.join(worldDir, 'datapacks'));
    const props = readServerProps(profile.serverDir);
    props['level-name'] = safe;
    atomicWriteFile(path.join(profile.serverDir, 'server.properties'), serializeProperties(props));
    profile.activeWorld = safe;
    writeProfileToDisk(profile);
    emitState(serverId);
    return { ok: true, worlds: listWorldsOnDisk(profile.serverDir), activeWorld: safe };
  });
  ipcMain.handle('worlds:import', (_e, serverId, sourceFolder) => {
    const profile = serversById.get(serverId);
    if (!profile) return { ok: false, error: 'Server not found' };
    if (!sourceFolder || !fs.existsSync(sourceFolder)) return { ok: false, error: 'Source folder not found' };
    const name = sanitizeFileName(path.basename(sourceFolder)) || 'imported_world';
    const dest = path.join(profile.serverDir, name);
    fs.cpSync(sourceFolder, dest, { recursive: true });
    return { ok: true, worldName: name, worlds: listWorldsOnDisk(profile.serverDir) };
  });
  ipcMain.handle('worlds:delete', (_e, serverId, worldNames = []) => {
    const profile = serversById.get(serverId);
    if (!profile) return { ok: false, error: 'Server not found' };
    const rt = getRuntime(serverId);
    if (rt.status === 'online' || rt.status === 'starting') {
      return { ok: false, error: 'Stop the server before deleting worlds.' };
    }
    const deleted = [];
    for (const rawName of worldNames) {
      const safe = sanitizeFileName(rawName);
      if (!safe) continue;
      const target = path.join(profile.serverDir, safe);
      if (!isPathInside(profile.serverDir, target) || path.resolve(target) === path.resolve(profile.serverDir)) continue;
      if (fs.existsSync(target)) {
        fs.rmSync(target, { recursive: true, force: true });
        deleted.push(safe);
      }
    }
    return { ok: true, deleted, worlds: listWorldsOnDisk(profile.serverDir) };
  });
  ipcMain.handle('backup:create', async (_e, serverId, worldName) => {
    const profile = serversById.get(serverId);
    if (!profile) throw new Error('Server not found');
    const rt = getRuntime(serverId);
    const props = readServerProps(profile.serverDir);
    const targetWorld = worldName || props['level-name'] || profile.activeWorld || 'world';
    return createWorldBackup({
      serverDir: profile.serverDir,
      worldName: targetWorld,
      isRunning: rt.status === 'online',
      sendCommandFn: (cmd) => execServerCommand(serverId, cmd, true),
      onProgress: (p) => sendToRenderer('backup:progress', { serverId, ...p }),
    });
  });
  ipcMain.handle('backup:list', (_e, serverId) => {
    const profile = serversById.get(serverId);
    return profile ? listWorldBackups(profile.serverDir) : [];
  });

  // Modrinth search, validated streaming install & addon management
  ipcMain.handle('modrinth:search', (_e, payload) => searchModrinth(payload));
  ipcMain.handle('modrinth:versions', (_e, payload) => getModrinthVersions(payload));
  ipcMain.handle('modrinth:download', async (_e, payload = {}) => {
    const profile = serversById.get(payload.serverId);
    if (!profile) throw new Error('Server not found');
    const props = readServerProps(profile.serverDir);
    const activeWorld = String(props['level-name'] || profile.activeWorld || 'world');
    return downloadModrinthAddon({
      serverDir: profile.serverDir,
      activeWorld,
      software: profile.software,
      mcVersion: profile.version,
      projectId: payload.projectId,
      projectType: payload.projectType,
      versionId: payload.versionId,
      allowVersionMismatch: Boolean(payload.allowVersionMismatch),
      onProgress: (p) => sendToRenderer('download:progress', { scope: 'modrinth', serverId: profile.id, projectId: payload.projectId, ...p }),
    });
  });

  function resolveAddonDir(profile, kind) {
    const props = readServerProps(profile.serverDir);
    const activeWorld = sanitizeFileName(props['level-name'] || profile.activeWorld || 'world') || 'world';
    if (kind === 'datapack') return path.join(profile.serverDir, activeWorld, 'datapacks');
    if (kind === 'mod') return path.join(profile.serverDir, 'mods');
    return path.join(profile.serverDir, 'plugins');
  }

  ipcMain.handle('addons:list', (_e, serverId, kind = 'plugin') => {
    const profile = serversById.get(serverId);
    if (!profile) return [];
    const dir = resolveAddonDir(profile, kind);
    if (!fs.existsSync(dir)) return [];
    try {
      return fs.readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isFile() && /\.(jar|zip)(\.disabled)?$/i.test(d.name))
        .map((d) => {
          const full = path.join(dir, d.name);
          const st = fs.statSync(full);
          const enabled = !d.name.toLowerCase().endsWith('.disabled');
          return {
            name: d.name,
            displayName: d.name.replace(/\.disabled$/i, ''),
            enabled,
            sizeBytes: st.size,
            modifiedAt: st.mtimeMs,
          };
        })
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
    } catch {
      return [];
    }
  });
  ipcMain.handle('addons:toggle', (_e, serverId, kind, fileName) => {
    const profile = serversById.get(serverId);
    if (!profile) return { ok: false, error: 'Server not found' };
    const dir = resolveAddonDir(profile, kind);
    const current = path.join(dir, path.basename(fileName));
    if (!isPathInside(dir, current) || !fs.existsSync(current)) return { ok: false, error: 'File not found' };
    const isDisabled = current.toLowerCase().endsWith('.disabled');
    const next = isDisabled ? current.slice(0, -'.disabled'.length) : `${current}.disabled`;
    fs.renameSync(current, next);
    return { ok: true, newName: path.basename(next), enabled: isDisabled };
  });
  ipcMain.handle('addons:delete', (_e, serverId, kind, fileName) => {
    const profile = serversById.get(serverId);
    if (!profile) return { ok: false, error: 'Server not found' };
    const dir = resolveAddonDir(profile, kind);
    const target = path.join(dir, path.basename(fileName));
    if (!isPathInside(dir, target) || !fs.existsSync(target)) return { ok: false, error: 'File not found' };
    fs.unlinkSync(target);
    return { ok: true };
  });

  // Sandboxed File Browser
  ipcMain.handle('files:list', (_e, serverId, relativePath = '') => {
    const profile = serversById.get(serverId);
    if (!profile) return { ok: false, error: 'Server not found', entries: [] };
    const target = path.resolve(profile.serverDir, String(relativePath || ''));
    if (!isPathInside(profile.serverDir, target)) {
      return { ok: false, error: 'Access outside server directory blocked', entries: [] };
    }
    if (!fs.existsSync(target)) return { ok: false, error: 'Directory not found', entries: [] };
    try {
      const entries = fs.readdirSync(target, { withFileTypes: true }).map((d) => {
        const full = path.join(target, d.name);
        let size = 0;
        let mtimeMs = 0;
        try {
          const st = fs.statSync(full);
          size = st.size;
          mtimeMs = st.mtimeMs;
        } catch { /* ignore */ }
        return {
          name: d.name,
          isDirectory: d.isDirectory(),
          sizeBytes: size,
          modifiedAt: mtimeMs,
          relativePath: path.relative(profile.serverDir, full),
        };
      });
      entries.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name));
      return { ok: true, currentPath: path.relative(profile.serverDir, target), entries };
    } catch (err) {
      return { ok: false, error: err.message, entries: [] };
    }
  });

  // Discord Webhook Relay
  ipcMain.handle('webhook:send', async (_e, webhookUrl, content, username = 'Mc Hub') => {
    const urlStr = String(webhookUrl || '').trim();
    if (!/^https:\/\/(?:canary\.|ptb\.)?(?:discord\.com|discordapp\.com)\/api\/webhooks\//i.test(urlStr)) {
      return { ok: false, error: 'Enter a valid https://discord.com/api/webhooks/... URL.' };
    }
    try {
      const res = await fetch(urlStr, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, content: String(content || '').slice(0, 1900) }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return { ok: false, error: `Discord responded HTTP ${res.status}` };
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || 'Webhook delivery failed' };
    }
  });
}

// Single-instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    registerIpcHandlers();
    scanServersOnDisk();
    createTray();
    createWindow();
  });

  app.on('before-quit', async (event) => {
    if (isQuitting) return;
    const running = getRunningServerIds();
    if (running.length > 0) {
      event.preventDefault();
      await stopAllServersAndQuit();
    } else {
      isQuitting = true;
      for (const profile of serversById.values()) {
        indexer.flushSync(profile.serverDir);
      }
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && isQuitting) {
      app.quit();
    }
  });
}
