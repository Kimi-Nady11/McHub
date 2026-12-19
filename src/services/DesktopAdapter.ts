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

type ElectronAPI = {
  isElectron: true;
  windowMinimize: () => Promise<void>;
  windowToggleMaximize: () => Promise<boolean>;
  windowClose: () => Promise<void>;
  windowIsMaximized: () => Promise<boolean>;
  onWindowMaximizedChange: (cb: (m: boolean) => void) => () => void;
  onClosePrompt: (cb: (p: { runningCount: number }) => void) => () => void;
  respondClosePrompt: (choice: 'background' | 'stopAndQuit' | 'cancel') => Promise<void>;
  getDefaultServersDir: () => Promise<string>;
  pickFolder: (title?: string) => Promise<string | null>;
  pickFile: (options?: object) => Promise<string | null>;
  openPath: (targetPath: string) => Promise<{ ok: boolean; error?: string | null }>;
  openExternal: (url: string) => Promise<{ ok: boolean; error?: string | null }>;
  scanServers: (rootDir?: string) => Promise<{ serversRoot: string; servers: ServerProfile[] }>;
  createServer: (input: CreateServerInput) => Promise<{ ok: boolean; server?: ServerProfile; error?: string }>;
  importServer: (folderPath: string) => Promise<{ ok: boolean; server?: ServerProfile; error?: string }>;
  updateProfile: (serverId: string, patch: Partial<ServerProfile>) => Promise<{ ok: boolean; server?: ServerProfile; error?: string }>;
  deleteServer: (serverId: string, options?: { deleteFiles?: boolean }) => Promise<{ ok: boolean; error?: string }>;
  getServerRuntimeState: (serverId: string) => Promise<ServerRuntimeState | null>;
  checkJava: (javaPath: string, mcVersion: string) => Promise<JavaCheckResult>;
  checkPort: (port: number) => Promise<PortCheckResult>;
  getNetworkInfo: (port?: number) => Promise<NetworkInfo>;
  upnpAction: (payload: object) => Promise<UpnpResult>;
  listServerVersions: (software: ServerSoftware) => Promise<ServerVersionItem[]>;
  listServerBuilds: (software: ServerSoftware, version: string) => Promise<ServerBuildItem[]>;
  downloadServerJar: (payload: object) => Promise<{ ok: boolean; fileName?: string; server?: ServerProfile; verified?: boolean; error?: string }>;
  acceptEula: (serverId: string) => Promise<{ ok: boolean; error?: string }>;
  onDownloadProgress: (cb: (p: DownloadProgress) => void) => () => void;
  startServer: (serverId: string) => Promise<StartResult>;
  stopServer: (serverId: string) => Promise<{ ok: boolean; forced?: boolean; error?: string }>;
  restartServer: (serverId: string) => Promise<StartResult>;
  killServer: (serverId: string) => Promise<{ ok: boolean }>;
  sendCommand: (serverId: string, command: string, options?: { preferRcon?: boolean }) => Promise<{ ok: boolean; via?: string; response?: string; error?: string }>;
  refreshPlayers: (serverId: string) => Promise<{ ok: boolean; players: string[]; error?: string | null }>;
  pollTelemetry: (serverId: string) => Promise<TelemetryDiagnostics | null>;
  getInitialLogs: (serverId: string) => Promise<LogEntry[]>;
  getAnalytics: (serverId: string) => Promise<AnalyticsSnapshot | null>;
  onLogsBatch: (cb: (payload: { serverId: string; lines: LogEntry[] }) => void) => () => void;
  onStateChange: (cb: (state: ServerRuntimeState) => void) => () => void;
  onTelemetry: (cb: (payload: { serverId: string; telemetry: TelemetryDiagnostics; rconConnected: boolean }) => void) => () => void;
  onActivityEvents: (cb: (payload: { serverId: string; events: ActivityEvent[] }) => void) => () => void;
  readProperties: (serverId: string) => Promise<ServerProperties>;
  writeProperties: (serverId: string, props: ServerProperties) => Promise<{ ok: boolean; server?: ServerProfile; error?: string }>;
  readAccessFiles: (serverId: string) => Promise<AccessFiles>;
  writeAccessFile: (serverId: string, fileName: string, data: AccessEntry[]) => Promise<{ ok: boolean; error?: string }>;
  listWorlds: (serverId: string) => Promise<WorldInfo[]>;
  getWorldRegions: (serverId: string) => Promise<WorldRegions>;
  renderRegionTile: (payload: { serverId: string; dimension: 'overworld' | 'nether' | 'the_end'; rx: number; rz: number; force?: boolean }) => Promise<RenderedMapTile | null>;
  createWorld: (serverId: string, worldName: string) => Promise<{ ok: boolean; worlds?: WorldInfo[]; activeWorld?: string; error?: string }>;
  importWorld: (serverId: string, sourceFolder: string) => Promise<{ ok: boolean; worldName?: string; worlds?: WorldInfo[]; error?: string }>;
  deleteWorlds: (serverId: string, worldNames: string[]) => Promise<{ ok: boolean; deleted?: string[]; worlds?: WorldInfo[]; error?: string }>;
  createBackup: (serverId: string, worldName?: string) => Promise<BackupInfo & { ok: boolean }>;
  listBackups: (serverId: string) => Promise<BackupInfo[]>;
  onBackupProgress: (cb: (p: BackupProgress) => void) => () => void;
  searchModrinth: (payload: object) => Promise<{ hits: ModrinthHit[]; total_hits: number }>;
  getModrinthVersions: (payload: object) => Promise<ModrinthVersion[]>;
  downloadModrinthAddon: (payload: object) => Promise<{ ok: boolean; fileName?: string; folder?: string; versionNumber?: string; error?: string }>;
  listInstalledAddons: (serverId: string, kind: string) => Promise<InstalledAddon[]>;
  toggleAddon: (serverId: string, kind: string, fileName: string) => Promise<{ ok: boolean; newName?: string; enabled?: boolean; error?: string }>;
  deleteAddon: (serverId: string, kind: string, fileName: string) => Promise<{ ok: boolean; error?: string }>;
  listFiles: (serverId: string, relativePath?: string) => Promise<{ ok: boolean; currentPath?: string; entries: FileEntry[]; error?: string }>;
  sendWebhook: (webhookUrl: string, content: string, username?: string) => Promise<{ ok: boolean; error?: string }>;
};

function getApi(): ElectronAPI {
  return (window as unknown as { electronAPI: ElectronAPI }).electronAPI;
}

export class DesktopAdapter implements ServerBackendAdapter {
  readonly mode = 'desktop' as const;
  readonly supportsNativeFs = true;

  windowMinimize() { return getApi().windowMinimize(); }
  windowToggleMaximize() { return getApi().windowToggleMaximize(); }
  windowClose() { return getApi().windowClose(); }
  windowIsMaximized() { return getApi().windowIsMaximized(); }
  onWindowMaximizedChange(cb: (maximized: boolean) => void) { return getApi().onWindowMaximizedChange(cb); }
  onClosePrompt(cb: (p: { runningCount: number }) => void) { return getApi().onClosePrompt(cb); }
  respondClosePrompt(choice: 'background' | 'stopAndQuit' | 'cancel') { return getApi().respondClosePrompt(choice); }

  getDefaultServersDir() { return getApi().getDefaultServersDir(); }
  pickFolder(title?: string) { return getApi().pickFolder(title); }
  pickFile(options?: { title?: string; filters?: Array<{ name: string; extensions: string[] }> }) { return getApi().pickFile(options); }
  openPath(targetPath: string) { return getApi().openPath(targetPath); }
  openExternal(url: string) { return getApi().openExternal(url); }

  scanServers(rootDir?: string) { return getApi().scanServers(rootDir); }
  createServer(input: CreateServerInput) { return getApi().createServer(input); }
  importServer(folderPath: string) { return getApi().importServer(folderPath); }
  updateProfile(serverId: string, patch: Partial<ServerProfile>) { return getApi().updateProfile(serverId, patch); }
  deleteServer(serverId: string, options?: { deleteFiles?: boolean }) { return getApi().deleteServer(serverId, options); }
  getServerRuntimeState(serverId: string) { return getApi().getServerRuntimeState(serverId); }

  checkJava(javaPath: string, mcVersion: string) { return getApi().checkJava(javaPath, mcVersion); }
  checkPort(port: number) { return getApi().checkPort(port); }
  getNetworkInfo(port?: number) { return getApi().getNetworkInfo(port); }
  upnpAction(payload: { port: number; description?: string; action: 'test' | 'add' | 'delete' }) { return getApi().upnpAction(payload); }

  listServerVersions(software: ServerSoftware) { return getApi().listServerVersions(software); }
  listServerBuilds(software: ServerSoftware, version: string) { return getApi().listServerBuilds(software, version); }
  downloadServerJar(payload: { serverId: string; software: ServerSoftware; version: string; buildId?: string; jarName?: string }) {
    return getApi().downloadServerJar(payload);
  }
  acceptEula(serverId: string) { return getApi().acceptEula(serverId); }
  onDownloadProgress(cb: (p: DownloadProgress) => void) { return getApi().onDownloadProgress(cb); }

  startServer(serverId: string) { return getApi().startServer(serverId); }
  stopServer(serverId: string) { return getApi().stopServer(serverId); }
  restartServer(serverId: string) { return getApi().restartServer(serverId); }
  killServer(serverId: string) { return getApi().killServer(serverId); }
  sendCommand(serverId: string, command: string, preferRcon?: boolean) { return getApi().sendCommand(serverId, command, { preferRcon }); }
  refreshPlayers(serverId: string) { return getApi().refreshPlayers(serverId); }
  pollTelemetry(serverId: string) { return getApi().pollTelemetry(serverId); }

  getInitialLogs(serverId: string) { return getApi().getInitialLogs(serverId); }
  getAnalytics(serverId: string) { return getApi().getAnalytics(serverId); }
  onLogsBatch(cb: (payload: { serverId: string; lines: LogEntry[] }) => void) { return getApi().onLogsBatch(cb); }
  onStateChange(cb: (state: ServerRuntimeState) => void) { return getApi().onStateChange(cb); }
  onTelemetry(cb: (payload: { serverId: string; telemetry: TelemetryDiagnostics; rconConnected: boolean }) => void) { return getApi().onTelemetry(cb); }
  onActivityEvents(cb: (payload: { serverId: string; events: ActivityEvent[] }) => void) { return getApi().onActivityEvents(cb); }

  readProperties(serverId: string) { return getApi().readProperties(serverId); }
  writeProperties(serverId: string, props: ServerProperties) { return getApi().writeProperties(serverId, props); }
  readAccessFiles(serverId: string) { return getApi().readAccessFiles(serverId); }
  writeAccessFile(serverId: string, fileName: 'whitelist.json' | 'ops.json' | 'banned-players.json' | 'banned-ips.json', data: AccessEntry[]) {
    return getApi().writeAccessFile(serverId, fileName, data);
  }

  listWorlds(serverId: string) { return getApi().listWorlds(serverId); }
  getWorldRegions(serverId: string) { return getApi().getWorldRegions(serverId); }
  renderRegionTile(payload: { serverId: string; dimension: 'overworld' | 'nether' | 'the_end'; rx: number; rz: number; force?: boolean }) {
    return getApi().renderRegionTile(payload);
  }
  createWorld(serverId: string, worldName: string) { return getApi().createWorld(serverId, worldName); }
  importWorld(serverId: string, sourceFolder: string) { return getApi().importWorld(serverId, sourceFolder); }
  deleteWorlds(serverId: string, worldNames: string[]) { return getApi().deleteWorlds(serverId, worldNames); }
  createBackup(serverId: string, worldName?: string) { return getApi().createBackup(serverId, worldName); }
  listBackups(serverId: string) { return getApi().listBackups(serverId); }
  onBackupProgress(cb: (p: BackupProgress) => void) { return getApi().onBackupProgress(cb); }

  searchModrinth(payload: { query: string; projectType: 'plugin' | 'mod' | 'datapack'; loader?: string; mcVersion?: string; limit?: number; offset?: number }) {
    return getApi().searchModrinth(payload);
  }
  getModrinthVersions(payload: { projectId: string; loader?: string; mcVersion?: string }) {
    return getApi().getModrinthVersions(payload);
  }
  downloadModrinthAddon(payload: { serverId: string; projectId: string; projectType: 'plugin' | 'mod' | 'datapack'; versionId?: string; allowVersionMismatch?: boolean }) {
    return getApi().downloadModrinthAddon(payload);
  }
  listInstalledAddons(serverId: string, kind: 'plugin' | 'mod' | 'datapack') { return getApi().listInstalledAddons(serverId, kind); }
  toggleAddon(serverId: string, kind: 'plugin' | 'mod' | 'datapack', fileName: string) { return getApi().toggleAddon(serverId, kind, fileName); }
  deleteAddon(serverId: string, kind: 'plugin' | 'mod' | 'datapack', fileName: string) { return getApi().deleteAddon(serverId, kind, fileName); }

  listFiles(serverId: string, relativePath?: string) { return getApi().listFiles(serverId, relativePath); }
  sendWebhook(webhookUrl: string, content: string, username?: string) { return getApi().sendWebhook(webhookUrl, content, username); }
}
