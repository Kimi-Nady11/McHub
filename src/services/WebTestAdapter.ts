import type { ServerBackendAdapter } from './ServerBackendAdapter';
import type {
  AccessEntry,
  AccessFiles,
  ActivityEvent,
  AnalyticsSnapshot,
  BackupInfo,
  BackupProgress,
  CreateServerInput,
  DownloadProgress,
  FileEntry,
  InstalledAddon,
  JavaCheckResult,
  LogEntry,
  ModrinthHit,
  ModrinthVersion,
  NetworkInfo,
  PortCheckResult,
  RenderedMapTile,
  ServerBuildItem,
  ServerProfile,
  ServerProperties,
  ServerRuntimeState,
  ServerSoftware,
  ServerVersionItem,
  StartResult,
  TelemetryDiagnostics,
  UpnpResult,
  WorldInfo,
  WorldRegions,
} from '../types/server';
import { makeDefaultProperties, makeId, parseRamStringToBytes } from '../utils/format';

const STORAGE_KEY = 'mchub_webtest_servers_v1';
const ACCESS_KEY = 'mchub_webtest_access_v1';
const ADDONS_KEY = 'mchub_webtest_addons_v1';
const BACKUPS_KEY = 'mchub_webtest_backups_v1';
const BRIDGE_URL = 'http://127.0.0.1:4195';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, data: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

function makeEmptyAnalytics(): AnalyticsSnapshot {
  return {
    lastUpdatedAt: null,
    lastTps: null,
    lastMspt: null,
    events: [],
    players: [],
    playerPositions: [],
    sessions: [],
    hourlyActivity: Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 })),
    relationships: [],
    onlineHistory: [],
    tpsHistory: [],
  };
}

/**
 * Browser / Vite dev mode adapter (`npm run dev:web`).
 * Optionally connects to local Node test bridge (http://127.0.0.1:4195) for live SSE logs & RCON.
 * Never fabricates pre-populated historical curves or silently fakes a desktop JAR launch.
 */
export class WebTestAdapter implements ServerBackendAdapter {
  readonly mode = 'web-test' as const;
  readonly supportsNativeFs = false;

  private logListeners = new Set<(payload: { serverId: string; lines: LogEntry[] }) => void>();
  private stateListeners = new Set<(state: ServerRuntimeState) => void>();
  private telemetryListeners = new Set<(payload: { serverId: string; telemetry: TelemetryDiagnostics; rconConnected: boolean }) => void>();
  private eventListeners = new Set<(payload: { serverId: string; events: ActivityEvent[] }) => void>();
  private downloadListeners = new Set<(p: DownloadProgress) => void>();
  private backupListeners = new Set<(p: BackupProgress) => void>();
  private sse: EventSource | null = null;
  private bridgeOnline = false;

  private getStoredServers(): ServerProfile[] {
    const list = readJson<ServerProfile[]>(STORAGE_KEY, []);
    if (list.length > 0) return list;
    return [];
  }

  private saveServers(list: ServerProfile[]) {
    writeJson(STORAGE_KEY, list);
  }

  private ensureBridgeStream(activeServerId?: string) {
    if (this.sse || typeof EventSource === 'undefined') return;
    fetch(`${BRIDGE_URL}/api/health`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data?.ok) return;
        this.bridgeOnline = true;
        this.sse = new EventSource(`${BRIDGE_URL}/api/events`);
        this.sse.addEventListener('log', (ev) => {
          try {
            const payload = JSON.parse((ev as MessageEvent).data) as { lines: string[]; ts: number; simulated?: boolean };
            const targetId = activeServerId || this.getStoredServers()[0]?.id || 'web';
            const entries: LogEntry[] = payload.lines.map((raw) => ({
              id: makeId('br'),
              ts: payload.ts || Date.now(),
              level: raw.includes('ERROR') ? 'ERROR' : raw.includes('WARN') ? 'WARN' : 'INFO',
              source: 'Bridge',
              message: raw,
              raw,
              stream: 'stdout',
              simulated: Boolean(payload.simulated),
            }));
            for (const cb of this.logListeners) cb({ serverId: targetId, lines: entries });
          } catch {
            // ignore malformed frame
          }
        });
        this.sse.onerror = () => {
          this.bridgeOnline = false;
        };
      })
      .catch(() => {
        this.bridgeOnline = false;
      });
  }

  async windowMinimize() {}
  async windowToggleMaximize() { return false; }
  async windowClose() {}
  async windowIsMaximized() { return false; }
  onWindowMaximizedChange() { return () => {}; }
  onClosePrompt() { return () => {}; }
  async respondClosePrompt() {}

  async getDefaultServersDir() { return 'Documents\\Minecraft Servers (Web Test Mode)'; }
  async pickFolder() { return null; }
  async pickFile() { return null; }
  async openPath() { return { ok: false, error: 'Local folder opening requires the Electron desktop app.' }; }
  async openExternal(url: string) {
    if (/^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
    return { ok: true };
  }

  async scanServers() {
    const servers = this.getStoredServers();
    if (servers[0]) this.ensureBridgeStream(servers[0].id);
    return { serversRoot: 'Browser Storage (Web Test Mode)', servers };
  }

  async createServer(input: CreateServerInput) {
    const id = makeId('srv');
    const dir = `Documents\\Minecraft Servers\\${input.name}`;
    const props = makeDefaultProperties(input.port, input.rconPort || 25700, input.activeWorld || 'world');
    const profile: ServerProfile = {
      id,
      name: input.name,
      software: input.software,
      version: input.version,
      jarName: input.jarName || `${input.software}.jar`,
      serverDir: dir,
      port: input.port,
      rconPort: input.rconPort || 25700,
      easyAddress: '',
      upnpEnabled: false,
      discordWebhookUrl: '',
      activeWorld: input.activeWorld || 'world',
      createdAt: Date.now(),
      lastStartedAt: null,
      jvm: input.jvm,
      waypoints: [],
      jarExists: false,
      eulaAccepted: false,
      properties: props,
      worlds: [{ name: input.activeWorld || 'world', path: `${dir}\\${input.activeWorld || 'world'}`, hasLevelDat: false, modifiedAt: Date.now() }],
      runtime: {
        serverId: id,
        status: 'offline',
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
        jarExists: false,
        eulaAccepted: false,
        serverPort: input.port,
        rconPort: input.rconPort || 25700,
        rconEnabled: true,
        maxPlayers: 20,
        activeWorld: input.activeWorld || 'world',
      },
    };
    const next = [...this.getStoredServers(), profile];
    this.saveServers(next);
    return { ok: true, server: profile };
  }

  async importServer() {
    return { ok: false, error: 'Importing a local folder requires the Electron desktop app.' };
  }

  async updateProfile(serverId: string, patch: Partial<ServerProfile>) {
    const list = this.getStoredServers();
    const idx = list.findIndex((s) => s.id === serverId);
    if (idx < 0) return { ok: false, error: 'Server not found' };
    const updated: ServerProfile = {
      ...list[idx],
      ...patch,
      jvm: { ...list[idx].jvm, ...(patch.jvm || {}) },
    };
    list[idx] = updated;
    this.saveServers(list);
    return { ok: true, server: updated };
  }

  async deleteServer(serverId: string) {
    const next = this.getStoredServers().filter((s) => s.id !== serverId);
    this.saveServers(next);
    return { ok: true };
  }

  async getServerRuntimeState(serverId: string) {
    return this.getStoredServers().find((s) => s.id === serverId)?.runtime || null;
  }

  async checkJava(javaPath: string, mcVersion: string): Promise<JavaCheckResult> {
    return {
      ok: true,
      found: true,
      javaPath: javaPath || 'java',
      major: null,
      versionString: 'Web Test Mode (checked on desktop)',
      requiredMajor: mcVersion.startsWith('1.16') || mcVersion.startsWith('1.12') ? 8 : 21,
      warning: null,
    };
  }

  async checkPort(port: number): Promise<PortCheckResult> {
    return { free: true, port };
  }

  async getNetworkInfo(port = 25565): Promise<NetworkInfo> {
    let publicIp: string | null = null;
    try {
      const res = await fetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        const d = await res.json();
        publicIp = d.ip || null;
      }
    } catch {
      publicIp = null;
    }
    return {
      localIp: '127.0.0.1',
      localIps: [{ iface: 'web', address: '127.0.0.1' }],
      publicIp,
      publicIpError: publicIp ? null : 'Unavailable in browser',
      portCheck: { free: true, port },
    };
  }

  async upnpAction(payload: { port: number; action: 'test' | 'add' | 'delete' }): Promise<UpnpResult> {
    return {
      ok: false,
      status: 'web-mode',
      message: 'UPnP SSDP router discovery requires the Electron desktop app.',
      localIp: '127.0.0.1',
      port: payload.port,
    };
  }

  async listServerVersions(software: ServerSoftware): Promise<ServerVersionItem[]> {
    try {
      if (software === 'paper') {
        const res = await fetch('https://fill.papermc.io/v3/projects/paper');
        const data = await res.json();
        const versions: string[] = [];
        if (data?.versions && typeof data.versions === 'object') {
          for (const arr of Object.values(data.versions)) {
            if (Array.isArray(arr)) versions.push(...(arr as string[]));
          }
        }
        return Array.from(new Set(versions)).reverse().map((id) => ({ id, type: 'release' }));
      }
      if (software === 'purpur') {
        const res = await fetch('https://api.purpurmc.org/v2/purpur');
        const data = await res.json();
        return (data?.versions || []).slice().reverse().map((id: string) => ({ id, type: 'release' }));
      }
      if (software === 'fabric') {
        const res = await fetch('https://meta.fabricmc.net/v2/versions/game');
        const data = await res.json();
        return (data || []).filter((v: { stable: boolean }) => v.stable).map((v: { version: string }) => ({ id: v.version, type: 'release' }));
      }
      if (software === 'vanilla') {
        const res = await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
        const data = await res.json();
        return (data?.versions || []).filter((v: { type: string }) => v.type === 'release').map((v: { id: string }) => ({ id: v.id, type: 'release' }));
      }
    } catch {
      // Fallback list if browser CORS blocks request
    }
    return ['1.21.4', '1.21.3', '1.21.1', '1.20.6', '1.20.4'].map((id) => ({ id, type: 'release' }));
  }

  async listServerBuilds(software: ServerSoftware, version: string): Promise<ServerBuildItem[]> {
    try {
      if (software === 'paper') {
        const res = await fetch(`https://fill.papermc.io/v3/projects/paper/versions/${encodeURIComponent(version)}/builds`);
        const list = await res.json();
        if (Array.isArray(list)) {
          return list
            .map((b) => {
              const dl = b.downloads?.['server:default'] || Object.values(b.downloads || {})[0];
              if (!dl?.url) return null;
              return {
                id: String(b.id),
                channel: String(b.channel || 'STABLE'),
                fileName: String(dl.name || `paper-${version}-${b.id}.jar`),
                url: String(dl.url),
                checksum: dl.checksums?.sha256 ? { algo: 'sha256', value: String(dl.checksums.sha256) } : null,
              };
            })
            .filter(Boolean)
            .reverse() as ServerBuildItem[];
        }
      }
    } catch {
      // ignore CORS error
    }
    return [{
      id: 'latest',
      channel: 'STABLE',
      fileName: `${software}-${version}.jar`,
      url: '',
      checksum: null,
    }];
  }

  async downloadServerJar(payload: { serverId: string; software: ServerSoftware; version: string; buildId?: string; jarName?: string }) {
    const fileName = payload.jarName || `${payload.software}-${payload.version}.jar`;
    for (const cb of this.downloadListeners) {
      cb({
        scope: 'jar',
        serverId: payload.serverId,
        fileName,
        status: 'complete',
        bytesDownloaded: 0,
        totalBytes: 0,
        percent: 100,
        speedBps: 0,
        verified: false,
      });
    }
    // Note: Web Test Mode tracks readiness flag honestly without writing fake local disk binaries
    const list = this.getStoredServers();
    const idx = list.findIndex((s) => s.id === payload.serverId);
    if (idx < 0) return { ok: false, error: 'Server not found' };
    list[idx] = {
      ...list[idx],
      software: payload.software,
      version: payload.version,
      jarName: fileName,
      jarExists: true,
      runtime: { ...list[idx].runtime, jarExists: true },
    };
    this.saveServers(list);
    for (const cb of this.stateListeners) cb(list[idx].runtime);
    return {
      ok: true,
      fileName,
      verified: false,
      server: list[idx],
    };
  }

  async acceptEula(serverId: string) {
    const list = this.getStoredServers();
    const idx = list.findIndex((s) => s.id === serverId);
    if (idx < 0) return { ok: false, error: 'Server not found' };
    list[idx] = {
      ...list[idx],
      eulaAccepted: true,
      runtime: { ...list[idx].runtime, eulaAccepted: true },
    };
    this.saveServers(list);
    for (const cb of this.stateListeners) cb(list[idx].runtime);
    return { ok: true };
  }

  onDownloadProgress(cb: (p: DownloadProgress) => void) {
    this.downloadListeners.add(cb);
    return () => this.downloadListeners.delete(cb);
  }

  async startServer(serverId: string): Promise<StartResult> {
    const list = this.getStoredServers();
    const idx = list.findIndex((s) => s.id === serverId);
    if (idx < 0) return { ok: false, code: 'NOT_FOUND', error: 'Server not found' };
    const srv = list[idx];
    if (!srv.jarExists) {
      return {
        ok: false,
        code: 'JAR_MISSING',
        error: `Server JAR "${srv.jarName}" is not configured yet. Open Version Selector & Downloader first.`,
      };
    }
    if (!srv.eulaAccepted) {
      return { ok: false, code: 'EULA_REQUIRED', error: 'Accept the Minecraft EULA before starting.' };
    }
    const now = Date.now();
    const maxBytes = parseRamStringToBytes(srv.jvm.maxRam || '4G');
    const rt: ServerRuntimeState = {
      ...srv.runtime,
      status: 'online',
      sessionStartedAt: now,
      lastError: null,
      tps: null,
      rconConnected: this.bridgeOnline,
      telemetry: {
        ok: true,
        pid: null,
        wrapperPid: null,
        isJavaProcess: false,
        processName: 'web-test-mode',
        cpuPercent: 0,
        rssBytes: 0,
        privateBytes: 0,
        rssGb: 0,
        allocatedMaxBytes: maxBytes,
        lastPollAt: now,
      },
    };
    list[idx] = { ...srv, lastStartedAt: now, runtime: rt };
    this.saveServers(list);
    for (const cb of this.stateListeners) cb(rt);
    for (const cb of this.telemetryListeners) cb({ serverId, telemetry: rt.telemetry!, rconConnected: rt.rconConnected });
    for (const cb of this.logListeners) {
      cb({
        serverId,
        lines: [{
          id: makeId('log'),
          ts: now,
          level: 'INFO',
          source: 'WebTest',
          message: this.bridgeOnline
            ? 'Connected to local Node test bridge (http://127.0.0.1:4195).'
            : 'Web Test Mode active. Run "npm run test:bridge" for real log tailing & RCON, or use the desktop Electron build for local Java spawning.',
          raw: '[WebTest] Ready',
          stream: 'system',
          simulated: false,
        }],
      });
    }
    return { ok: true };
  }

  async stopServer(serverId: string) {
    const list = this.getStoredServers();
    const idx = list.findIndex((s) => s.id === serverId);
    if (idx < 0) return { ok: false, error: 'Server not found' };
    const rt: ServerRuntimeState = {
      ...list[idx].runtime,
      status: 'offline',
      onlinePlayers: [],
      tps: null,
      rconConnected: false,
      telemetry: null,
    };
    list[idx] = { ...list[idx], runtime: rt };
    this.saveServers(list);
    for (const cb of this.stateListeners) cb(rt);
    return { ok: true };
  }

  async restartServer(serverId: string) {
    await this.stopServer(serverId);
    return this.startServer(serverId);
  }

  async killServer(serverId: string) {
    await this.stopServer(serverId);
    return { ok: true };
  }

  async sendCommand(serverId: string, command: string) {
    const srv = this.getStoredServers().find((s) => s.id === serverId);
    if (!srv) return { ok: false, error: 'Server not found' };
    if (this.bridgeOnline) {
      try {
        const res = await fetch(`${BRIDGE_URL}/api/rcon`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            port: srv.rconPort,
            password: srv.properties['rcon.password'] || '',
            command,
          }),
        });
        const data = await res.json();
        return data;
      } catch (err) {
        return { ok: false, error: (err as Error).message };
      }
    }
    return { ok: false, error: 'No local Node test bridge connected (run npm run test:bridge) and Electron is not active.' };
  }

  async refreshPlayers() {
    return { ok: false, players: [], error: 'Connect the desktop app or local test bridge for live RCON player queries.' };
  }

  async pollTelemetry() { return null; }

  async getInitialLogs() { return []; }
  async getAnalytics() { return makeEmptyAnalytics(); }

  onLogsBatch(cb: (payload: { serverId: string; lines: LogEntry[] }) => void) {
    this.logListeners.add(cb);
    return () => this.logListeners.delete(cb);
  }
  onStateChange(cb: (state: ServerRuntimeState) => void) {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  }
  onTelemetry(cb: (payload: { serverId: string; telemetry: TelemetryDiagnostics; rconConnected: boolean }) => void) {
    this.telemetryListeners.add(cb);
    return () => this.telemetryListeners.delete(cb);
  }
  onActivityEvents(cb: (payload: { serverId: string; events: ActivityEvent[] }) => void) {
    this.eventListeners.add(cb);
    return () => this.eventListeners.delete(cb);
  }

  async readProperties(serverId: string): Promise<ServerProperties> {
    const srv = this.getStoredServers().find((s) => s.id === serverId);
    return srv?.properties || makeDefaultProperties();
  }

  async writeProperties(serverId: string, props: ServerProperties) {
    const list = this.getStoredServers();
    const idx = list.findIndex((s) => s.id === serverId);
    if (idx < 0) return { ok: false, error: 'Server not found' };
    list[idx] = {
      ...list[idx],
      port: Number(props['server-port'] || list[idx].port),
      rconPort: Number(props['rcon.port'] || list[idx].rconPort),
      activeWorld: String(props['level-name'] || list[idx].activeWorld),
      properties: props,
    };
    this.saveServers(list);
    return { ok: true, server: list[idx] };
  }

  async readAccessFiles(serverId: string): Promise<AccessFiles> {
    const all = readJson<Record<string, AccessFiles>>(ACCESS_KEY, {});
    return all[serverId] || { whitelist: [], ops: [], bannedPlayers: [], bannedIps: [] };
  }

  async writeAccessFile(serverId: string, fileName: 'whitelist.json' | 'ops.json' | 'banned-players.json' | 'banned-ips.json', data: AccessEntry[]) {
    const all = readJson<Record<string, AccessFiles>>(ACCESS_KEY, {});
    const cur = all[serverId] || { whitelist: [], ops: [], bannedPlayers: [], bannedIps: [] };
    if (fileName === 'whitelist.json') cur.whitelist = data;
    if (fileName === 'ops.json') cur.ops = data;
    if (fileName === 'banned-players.json') cur.bannedPlayers = data;
    if (fileName === 'banned-ips.json') cur.bannedIps = data;
    all[serverId] = cur;
    writeJson(ACCESS_KEY, all);
    return { ok: true };
  }

  async listWorlds(serverId: string): Promise<WorldInfo[]> {
    return this.getStoredServers().find((s) => s.id === serverId)?.worlds || [];
  }

  async getWorldRegions(): Promise<WorldRegions> {
    return { overworld: [], nether: [], the_end: [] };
  }

  async renderRegionTile(): Promise<RenderedMapTile | null> {
    return null;
  }

  async createWorld(serverId: string, worldName: string) {
    const list = this.getStoredServers();
    const idx = list.findIndex((s) => s.id === serverId);
    if (idx < 0) return { ok: false, error: 'Server not found' };
    const clean = worldName.trim();
    const exists = list[idx].worlds.some((w) => w.name === clean);
    const worlds = exists ? list[idx].worlds : [...list[idx].worlds, { name: clean, path: `${list[idx].serverDir}\\${clean}`, hasLevelDat: false, modifiedAt: Date.now() }];
    list[idx] = { ...list[idx], activeWorld: clean, worlds, properties: { ...list[idx].properties, 'level-name': clean } };
    this.saveServers(list);
    return { ok: true, worlds, activeWorld: clean };
  }

  async importWorld() {
    return { ok: false, error: 'Importing local world folders requires the Electron desktop app.' };
  }

  async deleteWorlds(serverId: string, worldNames: string[]) {
    const list = this.getStoredServers();
    const idx = list.findIndex((s) => s.id === serverId);
    if (idx < 0) return { ok: false, error: 'Server not found' };
    const worlds = list[idx].worlds.filter((w) => !worldNames.includes(w.name));
    list[idx] = { ...list[idx], worlds };
    this.saveServers(list);
    return { ok: true, deleted: worldNames, worlds };
  }

  async createBackup(serverId: string, worldName?: string): Promise<BackupInfo & { ok: boolean }> {
    const name = `${worldName || 'world'}-${new Date().toISOString().replace(/[:.]/g, '-')}.zip`;
    for (const cb of this.backupListeners) {
      cb({ serverId, fileName: name, worldName, status: 'error', message: 'Real .zip disk backups require the Electron desktop app.' });
    }
    throw new Error('Creating real .zip world backups requires the Electron desktop app.');
  }

  async listBackups(serverId: string): Promise<BackupInfo[]> {
    const all = readJson<Record<string, BackupInfo[]>>(BACKUPS_KEY, {});
    return all[serverId] || [];
  }

  onBackupProgress(cb: (p: BackupProgress) => void) {
    this.backupListeners.add(cb);
    return () => this.backupListeners.delete(cb);
  }

  async searchModrinth(payload: { query: string; projectType: 'plugin' | 'mod' | 'datapack'; loader?: string; mcVersion?: string; limit?: number; offset?: number }) {
    const facets: string[][] = [[`project_type:${payload.projectType}`]];
    if (payload.loader) {
      const lower = payload.loader.toLowerCase();
      if (payload.projectType === 'plugin' && ['paper', 'purpur', 'spigot', 'bukkit'].includes(lower)) {
        facets.push(['categories:paper', 'categories:purpur', 'categories:spigot', 'categories:bukkit']);
      } else {
        facets.push([`categories:${lower}`]);
      }
    }
    if (payload.mcVersion) facets.push([`versions:${payload.mcVersion}`]);
    const params = new URLSearchParams({
      query: payload.query || '',
      limit: String(payload.limit || 20),
      offset: String(payload.offset || 0),
      facets: JSON.stringify(facets),
    });
    const res = await fetch(`https://api.modrinth.com/v2/search?${params.toString()}`);
    if (!res.ok) throw new Error(`Modrinth HTTP ${res.status}`);
    return res.json() as Promise<{ hits: ModrinthHit[]; total_hits: number }>;
  }

  async getModrinthVersions(payload: { projectId: string; loader?: string; mcVersion?: string }) {
    const params = new URLSearchParams();
    if (payload.loader) params.set('loaders', JSON.stringify([payload.loader.toLowerCase()]));
    if (payload.mcVersion) params.set('game_versions', JSON.stringify([payload.mcVersion]));
    const res = await fetch(`https://api.modrinth.com/v2/project/${encodeURIComponent(payload.projectId)}/version?${params.toString()}`);
    if (!res.ok) throw new Error(`Modrinth HTTP ${res.status}`);
    return res.json() as Promise<ModrinthVersion[]>;
  }

  async downloadModrinthAddon() {
    return { ok: false, error: 'Direct streaming install into plugins/mods/datapacks requires the Electron desktop app.' };
  }

  async listInstalledAddons(serverId: string, kind: 'plugin' | 'mod' | 'datapack'): Promise<InstalledAddon[]> {
    const all = readJson<Record<string, InstalledAddon[]>>(ADDONS_KEY, {});
    return all[`${serverId}:${kind}`] || [];
  }

  async toggleAddon() { return { ok: false, error: 'Requires Electron desktop app.' }; }
  async deleteAddon() { return { ok: false, error: 'Requires Electron desktop app.' }; }
  async listFiles(): Promise<{ ok: boolean; entries: FileEntry[]; error?: string }> {
    return { ok: false, entries: [], error: 'Local file browsing requires the Electron desktop app.' };
  }
  async sendWebhook() {
    return { ok: false, error: 'Sending Discord webhooks safely without CORS requires the Electron desktop app.' };
  }
}
