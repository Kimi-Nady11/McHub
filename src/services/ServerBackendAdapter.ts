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

export interface ServerBackendAdapter {
  readonly mode: 'desktop' | 'web-test';
  readonly supportsNativeFs: boolean;

  // Window & close lifecycle
  windowMinimize(): Promise<void>;
  windowToggleMaximize(): Promise<boolean>;
  windowClose(): Promise<void>;
  windowIsMaximized(): Promise<boolean>;
  onWindowMaximizedChange(cb: (maximized: boolean) => void): () => void;
  onClosePrompt(cb: (payload: { runningCount: number }) => void): () => void;
  respondClosePrompt(choice: 'background' | 'stopAndQuit' | 'cancel'): Promise<void>;

  // Paths & dialogs
  getDefaultServersDir(): Promise<string>;
  pickFolder(title?: string): Promise<string | null>;
  pickFile(options?: { title?: string; filters?: Array<{ name: string; extensions: string[] }> }): Promise<string | null>;
  openPath(targetPath: string): Promise<{ ok: boolean; error?: string | null }>;
  openExternal(url: string): Promise<{ ok: boolean; error?: string | null }>;

  // Profiles & disk source-of-truth scan
  scanServers(rootDir?: string): Promise<{ serversRoot: string; servers: ServerProfile[] }>;
  createServer(input: CreateServerInput): Promise<{ ok: boolean; server?: ServerProfile; error?: string }>;
  importServer(folderPath: string): Promise<{ ok: boolean; server?: ServerProfile; error?: string }>;
  updateProfile(serverId: string, patch: Partial<ServerProfile>): Promise<{ ok: boolean; server?: ServerProfile; error?: string }>;
  deleteServer(serverId: string, options?: { deleteFiles?: boolean }): Promise<{ ok: boolean; error?: string }>;
  getServerRuntimeState(serverId: string): Promise<ServerRuntimeState | null>;

  // Checks & network
  checkJava(javaPath: string, mcVersion: string): Promise<JavaCheckResult>;
  checkPort(port: number): Promise<PortCheckResult>;
  getNetworkInfo(port?: number): Promise<NetworkInfo>;
  upnpAction(payload: { port: number; description?: string; action: 'test' | 'add' | 'delete' }): Promise<UpnpResult>;

  // Official JAR downloader & EULA
  listServerVersions(software: ServerSoftware): Promise<ServerVersionItem[]>;
  listServerBuilds(software: ServerSoftware, version: string): Promise<ServerBuildItem[]>;
  downloadServerJar(payload: {
    serverId: string;
    software: ServerSoftware;
    version: string;
    buildId?: string;
    jarName?: string;
  }): Promise<{ ok: boolean; fileName?: string; server?: ServerProfile; verified?: boolean; error?: string }>;
  acceptEula(serverId: string): Promise<{ ok: boolean; error?: string }>;
  onDownloadProgress(cb: (p: DownloadProgress) => void): () => void;

  // Lifecycle & commands
  startServer(serverId: string): Promise<StartResult>;
  stopServer(serverId: string): Promise<{ ok: boolean; forced?: boolean; error?: string }>;
  restartServer(serverId: string): Promise<StartResult>;
  killServer(serverId: string): Promise<{ ok: boolean }>;
  sendCommand(serverId: string, command: string, preferRcon?: boolean): Promise<{ ok: boolean; via?: string; response?: string; error?: string }>;
  refreshPlayers(serverId: string): Promise<{ ok: boolean; players: string[]; error?: string | null }>;
  pollTelemetry(serverId: string): Promise<TelemetryDiagnostics | null>;

  // Logs & indexed analytics
  getInitialLogs(serverId: string): Promise<LogEntry[]>;
  getAnalytics(serverId: string): Promise<AnalyticsSnapshot | null>;
  onLogsBatch(cb: (payload: { serverId: string; lines: LogEntry[] }) => void): () => void;
  onStateChange(cb: (state: ServerRuntimeState) => void): () => void;
  onTelemetry(cb: (payload: { serverId: string; telemetry: TelemetryDiagnostics; rconConnected: boolean }) => void): () => void;
  onActivityEvents(cb: (payload: { serverId: string; events: ActivityEvent[] }) => void): () => void;

  // Atomic config & access files
  readProperties(serverId: string): Promise<ServerProperties>;
  writeProperties(serverId: string, props: ServerProperties): Promise<{ ok: boolean; server?: ServerProfile; error?: string }>;
  readAccessFiles(serverId: string): Promise<AccessFiles>;
  writeAccessFile(serverId: string, fileName: 'whitelist.json' | 'ops.json' | 'banned-players.json' | 'banned-ips.json', data: AccessEntry[]): Promise<{ ok: boolean; error?: string }>;

  // Worlds & backups
  listWorlds(serverId: string): Promise<WorldInfo[]>;
  getWorldRegions(serverId: string): Promise<WorldRegions>;
  renderRegionTile(payload: { serverId: string; dimension: 'overworld' | 'nether' | 'the_end'; rx: number; rz: number; force?: boolean }): Promise<RenderedMapTile | null>;
  createWorld(serverId: string, worldName: string): Promise<{ ok: boolean; worlds?: WorldInfo[]; activeWorld?: string; error?: string }>;
  importWorld(serverId: string, sourceFolder: string): Promise<{ ok: boolean; worldName?: string; worlds?: WorldInfo[]; error?: string }>;
  deleteWorlds(serverId: string, worldNames: string[]): Promise<{ ok: boolean; deleted?: string[]; worlds?: WorldInfo[]; error?: string }>;
  createBackup(serverId: string, worldName?: string): Promise<BackupInfo & { ok: boolean }>;
  listBackups(serverId: string): Promise<BackupInfo[]>;
  onBackupProgress(cb: (p: BackupProgress) => void): () => void;

  // Modrinth & installed addons
  searchModrinth(payload: { query: string; projectType: 'plugin' | 'mod' | 'datapack'; loader?: string; mcVersion?: string; limit?: number; offset?: number }): Promise<{ hits: ModrinthHit[]; total_hits: number }>;
  getModrinthVersions(payload: { projectId: string; loader?: string; mcVersion?: string }): Promise<ModrinthVersion[]>;
  downloadModrinthAddon(payload: {
    serverId: string;
    projectId: string;
    projectType: 'plugin' | 'mod' | 'datapack';
    versionId?: string;
    allowVersionMismatch?: boolean;
  }): Promise<{ ok: boolean; fileName?: string; folder?: string; versionNumber?: string; error?: string }>;
  listInstalledAddons(serverId: string, kind: 'plugin' | 'mod' | 'datapack'): Promise<InstalledAddon[]>;
  toggleAddon(serverId: string, kind: 'plugin' | 'mod' | 'datapack', fileName: string): Promise<{ ok: boolean; newName?: string; enabled?: boolean; error?: string }>;
  deleteAddon(serverId: string, kind: 'plugin' | 'mod' | 'datapack', fileName: string): Promise<{ ok: boolean; error?: string }>;

  // File browser & Discord webhook
  listFiles(serverId: string, relativePath?: string): Promise<{ ok: boolean; currentPath?: string; entries: FileEntry[]; error?: string }>;
  sendWebhook(webhookUrl: string, content: string, username?: string): Promise<{ ok: boolean; error?: string }>;
}
