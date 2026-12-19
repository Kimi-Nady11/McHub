export type ServerSoftware = 'paper' | 'purpur' | 'fabric' | 'vanilla' | 'spigot' | 'forge' | 'neoforge';

export type ServerStatus = 'offline' | 'starting' | 'online' | 'stopping' | 'crashed';

export type Timeframe = '1H' | '6H' | '24H' | '7D' | '30D' | 'All';

export type WorkspaceTab =
  | 'activity'
  | 'scoreboard'
  | 'engagement'
  | 'relationships'
  | 'access'
  | 'investigate'
  | 'map'
  | 'plugins'
  | 'datapacks'
  | 'settings';

export interface JvmConfig {
  javaPath: string;
  minRam: string;
  maxRam: string;
  extraJvmArgs: string;
}

export interface ServerProperties {
  'server-port': string;
  'rcon.port': string;
  'rcon.password': string;
  'enable-rcon': boolean;
  'max-players': string;
  'level-name': string;
  'level-seed': string;
  'level-type': string;
  gamemode: string;
  difficulty: string;
  motd: string;
  pvp: boolean;
  hardcore: boolean;
  'allow-flight': boolean;
  'allow-nether': boolean;
  'enable-command-block': boolean;
  'spawn-protection': string;
  'generate-structures': boolean;
  'spawn-animals': boolean;
  'spawn-monsters': boolean;
  'spawn-npcs': boolean;
  'online-mode': boolean;
  'white-list': boolean;
  'enforce-whitelist': boolean;
  'view-distance': string;
  'simulation-distance': string;
  'network-compression-threshold': string;
  'sync-chunk-writes': boolean;
  [key: string]: string | boolean;
}

export interface Waypoint {
  id: string;
  name: string;
  dimension: 'overworld' | 'nether' | 'the_end';
  x: number;
  z: number;
  color: string;
}

export interface WorldInfo {
  name: string;
  path: string;
  hasLevelDat: boolean;
  modifiedAt: number;
}

export interface TelemetryDiagnostics {
  ok: boolean;
  pid: number | null;
  wrapperPid: number | null;
  isJavaProcess: boolean;
  processName: string;
  cpuPercent: number;
  rssBytes: number;
  privateBytes: number;
  rssGb: number;
  allocatedMaxBytes: number;
  lastPollAt: number;
  error?: string;
}

export interface ServerRuntimeState {
  serverId: string;
  status: ServerStatus;
  wrapperPid: number | null;
  javaPid: number | null;
  sessionStartedAt: number | null;
  lastExitCode: number | null;
  lastError: string | null;
  telemetry: TelemetryDiagnostics | null;
  onlinePlayers: string[];
  tps: number | null;
  mspt: number | null;
  rconConnected: boolean;
  jarExists: boolean;
  eulaAccepted: boolean;
  serverPort: number;
  rconPort: number;
  rconEnabled: boolean;
  maxPlayers: number;
  activeWorld: string;
}

export interface ServerProfile {
  id: string;
  name: string;
  software: ServerSoftware;
  version: string;
  jarName: string;
  serverDir: string;
  port: number;
  rconPort: number;
  easyAddress: string;
  upnpEnabled: boolean;
  discordWebhookUrl: string;
  activeWorld: string;
  createdAt: number;
  lastStartedAt: number | null;
  jvm: JvmConfig;
  waypoints: Waypoint[];
  // Enriched runtime/disk fields
  jarExists: boolean;
  eulaAccepted: boolean;
  properties: ServerProperties;
  worlds: WorldInfo[];
  runtime: ServerRuntimeState;
}

export interface LogEntry {
  id: string;
  ts: number;
  level: string;
  source: string;
  message: string;
  raw: string;
  stream: 'stdout' | 'stderr' | 'system';
  simulated: boolean;
}

export interface ActivityEvent {
  id: string;
  ts: number;
  type: 'join' | 'leave' | 'chat' | 'advancement' | 'death' | 'command' | 'server' | 'warn' | 'error';
  player?: string;
  message: string;
  level?: string;
  source?: string;
  simulated?: boolean;
}

export interface IndexedPlayer {
  name: string;
  uuid: string | null;
  firstSeen: number;
  lastSeen: number;
  totalPlaytimeMs: number;
  playtimeMinutes: number;
  sessions: number;
  joins: number;
  leaves: number;
  chatCount: number;
  advancements: number;
  deaths: number;
  commands: number;
  blocksMined: number;
  blocksPlaced: number;
  mobKills: number;
  playerKills: number;
  online: boolean;
  currentSessionStart: number | null;
  simulated?: boolean;
}

export interface PlayerSession {
  player: string;
  startAt: number;
  endAt: number;
  durationMs: number;
  active?: boolean;
}

export interface RelationshipPair {
  source: string;
  target: string;
  overlapMinutes: number;
  encounters: number;
}

export interface PlayerPosition {
  name: string;
  dimension: 'overworld' | 'nether' | 'the_end';
  x: number;
  y: number;
  z: number;
  updatedAt: number;
}

export interface WorldRegionTile {
  rx: number;
  rz: number;
  sizeBytes: number;
}

export interface WorldRegions {
  overworld: WorldRegionTile[];
  nether: WorldRegionTile[];
  the_end: WorldRegionTile[];
}

export interface RenderedMapTile {
  rx: number;
  rz: number;
  dimension: 'overworld' | 'nether' | 'the_end';
  dataUrl: string;
  cached: boolean;
}

export interface AnalyticsSnapshot {
  lastUpdatedAt: number | null;
  lastTps: number | null;
  lastMspt: number | null;
  events: ActivityEvent[];
  players: IndexedPlayer[];
  playerPositions: PlayerPosition[];
  sessions: PlayerSession[];
  hourlyActivity: Array<{ hour: number; count: number }>;
  relationships: RelationshipPair[];
  onlineHistory: Array<{ ts: number; online: number }>;
  tpsHistory: Array<{ ts: number; tps: number }>;
}

export interface ChartPoint {
  ts: number;
  label: string;
  online: number;
  peakOnline: number;
  tps: number | null;
  ramMb: number;
  simulated?: boolean;
}

export interface AccessEntry {
  uuid?: string;
  name?: string;
  ip?: string;
  level?: number;
  bypassesPlayerLimit?: boolean;
  created?: string;
  source?: string;
  expires?: string;
  reason?: string;
}

export interface AccessFiles {
  whitelist: AccessEntry[];
  ops: AccessEntry[];
  bannedPlayers: AccessEntry[];
  bannedIps: AccessEntry[];
}

export interface JavaCheckResult {
  ok: boolean;
  found: boolean;
  javaPath: string;
  major: number | null;
  versionString: string | null;
  requiredMajor: number;
  warning: string | null;
}

export interface PortCheckResult {
  free: boolean;
  port: number;
  error?: string;
}

export interface NetworkInfo {
  localIp: string;
  localIps: Array<{ iface: string; address: string }>;
  publicIp: string | null;
  publicIpError: string | null;
  portCheck: PortCheckResult | null;
}

export interface UpnpResult {
  ok: boolean;
  status: string;
  message: string;
  localIp: string;
  port: number;
}

export interface ServerVersionItem {
  id: string;
  type: string;
}

export interface ServerBuildItem {
  id: string;
  channel: string;
  fileName: string;
  url: string;
  checksum: { algo: string; value: string } | null;
  size?: number;
  time?: string | null;
}

export interface DownloadProgress {
  scope: 'jar' | 'modrinth';
  serverId: string;
  projectId?: string;
  fileName?: string;
  folder?: string;
  status: 'starting' | 'downloading' | 'complete' | 'error';
  bytesDownloaded: number;
  totalBytes: number;
  percent: number;
  speedBps: number;
  verified?: boolean;
  error?: string;
}

export interface BackupProgress {
  serverId: string;
  fileName?: string;
  worldName?: string;
  status: 'flushing' | 'archiving' | 'complete' | 'error';
  message: string;
  entriesProcessed?: number;
  bytesWritten?: number;
}

export interface BackupInfo {
  name: string;
  path: string;
  sizeBytes: number;
  createdAt: number;
}

export interface ModrinthHit {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  downloads: number;
  follows: number;
  icon_url?: string;
  categories: string[];
  versions: string[];
  project_type: string;
  date_modified: string;
}

export interface ModrinthVersion {
  id: string;
  name: string;
  version_number: string;
  loaders: string[];
  game_versions: string[];
  date_published: string;
  files: Array<{
    url: string;
    filename: string;
    primary: boolean;
    size: number;
    hashes?: { sha512?: string; sha1?: string };
  }>;
}

export interface InstalledAddon {
  name: string;
  displayName: string;
  enabled: boolean;
  sizeBytes: number;
  modifiedAt: number;
}

export interface FileEntry {
  name: string;
  isDirectory: boolean;
  sizeBytes: number;
  modifiedAt: number;
  relativePath: string;
}

export interface CreateServerInput {
  name: string;
  software: ServerSoftware;
  version: string;
  jarName?: string;
  port: number;
  rconPort?: number;
  parentDir?: string;
  activeWorld?: string;
  jvm: JvmConfig;
}

export interface StartResult {
  ok: boolean;
  code?: 'NOT_FOUND' | 'ALREADY_RUNNING' | 'JAR_MISSING' | 'EULA_REQUIRED' | 'JAVA_MISSING' | 'PORT_IN_USE' | 'SPAWN_FAILED';
  error?: string;
  pid?: number;
  javaWarning?: string | null;
  javaCheck?: JavaCheckResult;
}

export interface AppNotification {
  id: string;
  ts: number;
  severity: 'info' | 'warn' | 'error' | 'success';
  title: string;
  detail?: string;
}
