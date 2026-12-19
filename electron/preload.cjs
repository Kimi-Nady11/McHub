'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  platform: process.platform,

  // Window & Tray lifecycle
  windowMinimize: () => ipcRenderer.invoke('window:minimize'),
  windowToggleMaximize: () => ipcRenderer.invoke('window:toggleMaximize'),
  windowClose: () => ipcRenderer.invoke('window:close'),
  windowIsMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  onWindowMaximizedChange: (cb) => subscribe('window:maximized', cb),
  onClosePrompt: (cb) => subscribe('app:closePrompt', cb),
  respondClosePrompt: (choice) => ipcRenderer.invoke('app:closeChoice', choice),

  // App paths & dialogs
  getDefaultServersDir: () => ipcRenderer.invoke('app:getDefaultServersDir'),
  pickFolder: (title) => ipcRenderer.invoke('dialog:pickFolder', title),
  pickFile: (options) => ipcRenderer.invoke('dialog:pickFile', options),
  openPath: (targetPath) => ipcRenderer.invoke('shell:openPath', targetPath),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),

  // Server profiles (disk is source of truth via uni-profile.json)
  scanServers: (rootDir) => ipcRenderer.invoke('servers:scan', rootDir),
  createServer: (payload) => ipcRenderer.invoke('servers:create', payload),
  importServer: (folderPath) => ipcRenderer.invoke('servers:import', folderPath),
  updateProfile: (serverId, patch) => ipcRenderer.invoke('servers:updateProfile', serverId, patch),
  deleteServer: (serverId, options) => ipcRenderer.invoke('servers:delete', serverId, options),
  getServerRuntimeState: (serverId) => ipcRenderer.invoke('servers:getState', serverId),

  // Java & Network checks
  checkJava: (javaPath, mcVersion) => ipcRenderer.invoke('java:check', javaPath, mcVersion),
  checkPort: (port) => ipcRenderer.invoke('network:checkPort', port),
  getNetworkInfo: (port) => ipcRenderer.invoke('network:info', port),
  upnpAction: (payload) => ipcRenderer.invoke('network:upnp', payload),

  // Official JAR downloader & EULA
  listServerVersions: (software) => ipcRenderer.invoke('jar:listVersions', software),
  listServerBuilds: (software, version) => ipcRenderer.invoke('jar:listBuilds', software, version),
  downloadServerJar: (payload) => ipcRenderer.invoke('jar:download', payload),
  acceptEula: (serverId) => ipcRenderer.invoke('server:acceptEula', serverId),
  onDownloadProgress: (cb) => subscribe('download:progress', cb),

  // Process lifecycle & commands
  startServer: (serverId) => ipcRenderer.invoke('server:start', serverId),
  stopServer: (serverId) => ipcRenderer.invoke('server:stop', serverId),
  restartServer: (serverId) => ipcRenderer.invoke('server:restart', serverId),
  killServer: (serverId) => ipcRenderer.invoke('server:kill', serverId),
  sendCommand: (serverId, command, options) => ipcRenderer.invoke('server:sendCommand', serverId, command, options),
  refreshPlayers: (serverId) => ipcRenderer.invoke('server:refreshPlayers', serverId),
  pollTelemetry: (serverId) => ipcRenderer.invoke('server:pollTelemetry', serverId),

  // Batched logs & events
  getInitialLogs: (serverId) => ipcRenderer.invoke('server:getInitialLogs', serverId),
  getAnalytics: (serverId) => ipcRenderer.invoke('server:getAnalytics', serverId),
  onLogsBatch: (cb) => subscribe('server:logsBatch', cb),
  onStateChange: (cb) => subscribe('server:stateChange', cb),
  onTelemetry: (cb) => subscribe('server:telemetry', cb),
  onActivityEvents: (cb) => subscribe('server:activityEvents', cb),

  // Atomic config & player files
  readProperties: (serverId) => ipcRenderer.invoke('config:readProperties', serverId),
  writeProperties: (serverId, props) => ipcRenderer.invoke('config:writeProperties', serverId, props),
  readAccessFiles: (serverId) => ipcRenderer.invoke('config:readAccessFiles', serverId),
  writeAccessFile: (serverId, fileName, data) => ipcRenderer.invoke('config:writeAccessFile', serverId, fileName, data),

  // World management & backups
  listWorlds: (serverId) => ipcRenderer.invoke('worlds:list', serverId),
  getWorldRegions: (serverId) => ipcRenderer.invoke('worlds:regions', serverId),
  renderRegionTile: (payload) => ipcRenderer.invoke('worlds:renderRegionTile', payload),
  createWorld: (serverId, worldName) => ipcRenderer.invoke('worlds:create', serverId, worldName),
  importWorld: (serverId, sourceFolder) => ipcRenderer.invoke('worlds:import', serverId, sourceFolder),
  deleteWorlds: (serverId, worldNames) => ipcRenderer.invoke('worlds:delete', serverId, worldNames),
  createBackup: (serverId, worldName) => ipcRenderer.invoke('backup:create', serverId, worldName),
  listBackups: (serverId) => ipcRenderer.invoke('backup:list', serverId),
  onBackupProgress: (cb) => subscribe('backup:progress', cb),

  // Modrinth search, validated streaming install & addon manager
  searchModrinth: (payload) => ipcRenderer.invoke('modrinth:search', payload),
  getModrinthVersions: (payload) => ipcRenderer.invoke('modrinth:versions', payload),
  downloadModrinthAddon: (payload) => ipcRenderer.invoke('modrinth:download', payload),
  listInstalledAddons: (serverId, kind) => ipcRenderer.invoke('addons:list', serverId, kind),
  toggleAddon: (serverId, kind, fileName) => ipcRenderer.invoke('addons:toggle', serverId, kind, fileName),
  deleteAddon: (serverId, kind, fileName) => ipcRenderer.invoke('addons:delete', serverId, kind, fileName),

  // File browser & Discord webhook
  listFiles: (serverId, relativePath) => ipcRenderer.invoke('files:list', serverId, relativePath),
  sendWebhook: (webhookUrl, content, username) => ipcRenderer.invoke('webhook:send', webhookUrl, content, username),
});
