import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  FileSearch,
  Globe,
  GripVertical,
  LayoutGrid,
  Map as MapIcon,
  Network,
  Package,
  Puzzle,
  Settings2,
  Shield,
  Trophy,
} from 'lucide-react';
import type {
  AccessEntry,
  AccessFiles,
  ActivityEvent,
  AnalyticsSnapshot,
  AppNotification,
  BackupProgress,
  ChartPoint,
  CreateServerInput,
  DownloadProgress,
  IndexedPlayer,
  LogEntry,
  NetworkInfo,
  ServerProfile,
  ServerProperties,
  Waypoint,
  WorkspaceTab,
  WorldRegions,
} from './types/server';
import type { FloatingWindowState, PanelId, UiPreferences } from './types/ui';
import {
  applyUiThemeVars,
  createAutoTiledWindows,
  getDefaultUiPreferences,
  loadUiPreferences,
  PANEL_META,
  saveUiPreferences,
} from './utils/uiTheme';
import { FloatingPanel } from './components/ui/FloatingPanel';
import { getBackend } from './services/backend';
import { formatClock, makeId } from './utils/format';
import { TopBar } from './components/TopBar';
import { ServerInfoCard } from './components/cards/ServerInfoCard';
import { ServerControlsCard } from './components/cards/ServerControlsCard';
import { ConsoleCard, MAX_CONSOLE_LINES } from './components/cards/ConsoleCard';
import { PlayersSidebar } from './components/PlayersSidebar';
import { ActivityChatTab } from './components/tabs/ActivityChatTab';
import { ScoreboardTab } from './components/tabs/ScoreboardTab';
import { EngagementTab } from './components/tabs/EngagementTab';
import { RelationshipsTab } from './components/tabs/RelationshipsTab';
import { AccessControlTab } from './components/tabs/AccessControlTab';
import { InvestigateTab } from './components/tabs/InvestigateTab';
import { MapTab } from './components/tabs/MapTab';
import { ModrinthTab } from './components/tabs/ModrinthTab';
import { WorldSettingsTab } from './components/tabs/WorldSettingsTab';
import { MainMenu } from './components/modals/MainMenu';
import { AddServerModal } from './components/modals/AddServerModal';
import { JarDownloaderModal } from './components/modals/JarDownloaderModal';
import { SettingsModal, type SettingsSection } from './components/modals/SettingsModal';
import { CreateWorldModal, DeleteServerModal, DeleteWorldsModal } from './components/modals/WorldModals';
import { ConsoleSideModals } from './components/modals/ConsoleSideModals';
import { ConnectionGuideModal } from './components/modals/ConnectionGuideModal';
import { CloseConfirmModal } from './components/modals/CloseConfirmModal';

const WORKSPACE_TABS: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'activity', label: 'Activity & Chat', icon: Activity },
  { id: 'scoreboard', label: 'Scoreboard', icon: Trophy },
  { id: 'engagement', label: 'Player Engagement', icon: BarChart3 },
  { id: 'relationships', label: 'Player Relationships', icon: Network },
  { id: 'access', label: 'Access Control', icon: Shield },
  { id: 'investigate', label: 'Investigate', icon: FileSearch },
  { id: 'map', label: 'Map', icon: MapIcon },
  { id: 'plugins', label: 'modrinth Plugins', icon: Puzzle },
  { id: 'datapacks', label: 'modrinth Datapacks', icon: Package },
  { id: 'settings', label: 'World Settings', icon: Settings2 },
];

function emptyAnalytics(): AnalyticsSnapshot {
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

function emptyRegions(): WorldRegions {
  return { overworld: [], nether: [], the_end: [] };
}

export default function App() {
  const backend = useMemo(() => getBackend(), []);

  const [serversRoot, setServersRoot] = useState('');
  const [servers, setServers] = useState<ServerProfile[]>([]);
  const [activeServerId, setActiveServerId] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('activity');
  const [logsByServer, setLogsByServer] = useState<Record<string, LogEntry[]>>({});
  const [analyticsByServer, setAnalyticsByServer] = useState<Record<string, AnalyticsSnapshot>>({});
  const [chartByServer, setChartByServer] = useState<Record<string, ChartPoint[]>>({});
  const [accessByServer, setAccessByServer] = useState<Record<string, AccessFiles>>({});
  const [addonCountByServer, setAddonCountByServer] = useState<Record<string, number>>({});
  const [regionsByServer, setRegionsByServer] = useState<Record<string, WorldRegions>>({});
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [routerTesting, setRouterTesting] = useState(false);

  // Explicit opt-in QA simulation state (kept strictly separate & clearly badged)
  const [simEventsByServer, setSimEventsByServer] = useState<Record<string, ActivityEvent[]>>({});
  const [simPlayersByServer, setSimPlayersByServer] = useState<Record<string, IndexedPlayer[]>>({});

  // UI & Modals
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [isMaximized, setIsMaximized] = useState(false);
  const [mainMenuOpen, setMainMenuOpen] = useState(false);
  const [addServerOpen, setAddServerOpen] = useState(false);
  const [jarModalOpen, setJarModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('general');
  const [createWorldOpen, setCreateWorldOpen] = useState(false);
  const [deleteWorldsOpen, setDeleteWorldsOpen] = useState(false);
  const [deleteServerOpen, setDeleteServerOpen] = useState(false);
  const [connectGuideOpen, setConnectGuideOpen] = useState(false);
  const [consoleTool, setConsoleTool] = useState<'webhook' | 'files' | 'ports' | 'logSettings' | null>(null);
  const [closePromptCount, setClosePromptCount] = useState<number | null>(null);

  const [downloadProgress, setDownloadProgress] = useState<DownloadProgress | null>(null);
  const [backupProgress, setBackupProgress] = useState<BackupProgress | null>(null);

  // UI Theme Customization & Moveable Windows State
  const [uiPrefs, setUiPrefs] = useState<UiPreferences>(() => loadUiPreferences());
  const [draggedPanelId, setDraggedPanelId] = useState<PanelId | null>(null);
  const [dropTargetId, setDropTargetId] = useState<PanelId | null>(null);
  const floatingBoundsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    applyUiThemeVars(uiPrefs);
    saveUiPreferences(uiPrefs);
  }, [uiPrefs]);

  const updateUiPrefs = useCallback((patch: Partial<UiPreferences>) => {
    setUiPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleAutoTileWindows = useCallback(() => {
    const rect = floatingBoundsRef.current?.getBoundingClientRect();
    const w = rect ? Math.round(rect.width) : window.innerWidth;
    const h = rect ? Math.round(rect.height) : window.innerHeight - 90;
    setUiPrefs((prev) => ({
      ...prev,
      visiblePanels: { info: true, controls: true, console: true, players: true, workspace: true },
      floatingWindows: createAutoTiledWindows(w, h),
    }));
  }, []);

  const handleResetUiPrefs = useCallback(() => {
    setUiPrefs(getDefaultUiPreferences());
  }, []);

  const focusFloatingWindow = useCallback((id: PanelId) => {
    setUiPrefs((prev) => {
      const maxZ = Math.max(...Object.values(prev.floatingWindows).map((w) => w.z || 1));
      if (prev.floatingWindows[id].z === maxZ) return prev;
      return {
        ...prev,
        floatingWindows: {
          ...prev.floatingWindows,
          [id]: { ...prev.floatingWindows[id], z: maxZ + 1 },
        },
      };
    });
  }, []);

  const updateFloatingWindow = useCallback((id: PanelId, patch: Partial<FloatingWindowState>) => {
    setUiPrefs((prev) => ({
      ...prev,
      floatingWindows: {
        ...prev.floatingWindows,
        [id]: { ...prev.floatingWindows[id], ...patch },
      },
    }));
  }, []);

  const swapDockedPanels = useCallback((fromId: PanelId, toId: PanelId) => {
    if (fromId === toId) return;
    setUiPrefs((prev) => {
      const inTopFrom = prev.topRowOrder.includes(fromId);
      const inTopTo = prev.topRowOrder.includes(toId);
      const top = [...prev.topRowOrder];
      const bot = [...prev.bottomRowOrder];
      if (inTopFrom && inTopTo) {
        const i = top.indexOf(fromId);
        const j = top.indexOf(toId);
        [top[i], top[j]] = [top[j], top[i]];
      } else if (!inTopFrom && !inTopTo) {
        const i = bot.indexOf(fromId);
        const j = bot.indexOf(toId);
        [bot[i], bot[j]] = [bot[j], bot[i]];
      } else if (inTopFrom && !inTopTo) {
        const i = top.indexOf(fromId);
        const j = bot.indexOf(toId);
        top[i] = toId;
        bot[j] = fromId;
      } else {
        const i = bot.indexOf(fromId);
        const j = top.indexOf(toId);
        bot[i] = toId;
        top[j] = fromId;
      }
      return { ...prev, topRowOrder: top, bottomRowOrder: bot };
    });
  }, []);

  const notify = useCallback((severity: AppNotification['severity'], title: string, detail?: string) => {
    setNotifications((prev) => [{ id: makeId('ntf'), ts: Date.now(), severity, title, detail }, ...prev].slice(0, 40));
  }, []);

  const activeServer = useMemo(
    () => servers.find((s) => s.id === activeServerId) || null,
    [servers, activeServerId],
  );

  const refreshServers = useCallback(async (overrideRoot?: string) => {
    setScanning(true);
    try {
      const res = await backend.scanServers(overrideRoot);
      setServersRoot(res.serversRoot);
      setServers(res.servers);
      setActiveServerId((cur) => {
        if (cur && res.servers.some((s) => s.id === cur)) return cur;
        return res.servers[0]?.id || null;
      });
    } finally {
      setScanning(false);
    }
  }, [backend]);

  const loadServerData = useCallback(async (server: ServerProfile) => {
    const [initLogs, analytics, access, plugins, datapacks, regions] = await Promise.all([
      backend.getInitialLogs(server.id),
      backend.getAnalytics(server.id),
      backend.readAccessFiles(server.id),
      backend.listInstalledAddons(server.id, 'plugin'),
      backend.listInstalledAddons(server.id, 'datapack'),
      backend.getWorldRegions(server.id),
    ]);
    setLogsByServer((prev) => ({ ...prev, [server.id]: initLogs.slice(-MAX_CONSOLE_LINES) }));
    if (analytics) setAnalyticsByServer((prev) => ({ ...prev, [server.id]: analytics }));
    setAccessByServer((prev) => ({ ...prev, [server.id]: access }));
    setAddonCountByServer((prev) => ({ ...prev, [server.id]: plugins.length + datapacks.length }));
    setRegionsByServer((prev) => ({ ...prev, [server.id]: regions }));
  }, [backend]);

  const refreshAnalyticsAndRegions = useCallback(async (serverId: string) => {
    const [snap, regions] = await Promise.all([
      backend.getAnalytics(serverId),
      backend.getWorldRegions(serverId),
    ]);
    if (snap) setAnalyticsByServer((prev) => ({ ...prev, [serverId]: snap }));
    setRegionsByServer((prev) => ({ ...prev, [serverId]: regions }));
  }, [backend]);

  const refreshNetwork = useCallback(async (port?: number) => {
    try {
      const info = await backend.getNetworkInfo(port);
      setNetwork(info);
    } catch {
      // non-fatal
    }
  }, [backend]);

  // Initial startup scan & event subscriptions
  useEffect(() => {
    refreshServers();
    refreshNetwork(25565);
    backend.windowIsMaximized().then(setIsMaximized).catch(() => {});

    const unsubs = [
      backend.onWindowMaximizedChange(setIsMaximized),
      backend.onClosePrompt(({ runningCount }) => setClosePromptCount(runningCount)),
      backend.onDownloadProgress((p) => setDownloadProgress(p)),
      backend.onBackupProgress((p) => setBackupProgress(p)),
      backend.onLogsBatch(({ serverId, lines }) => {
        setLogsByServer((prev) => {
          const next = [...(prev[serverId] || []), ...lines];
          // Hard memory cap: keep latest 800 lines in memory while logs/latest.log holds full history
          return { ...prev, [serverId]: next.length > MAX_CONSOLE_LINES ? next.slice(-MAX_CONSOLE_LINES) : next };
        });
      }),
      backend.onStateChange((state) => {
        setServers((prev) =>
          prev.map((s) =>
            s.id === state.serverId
              ? {
                  ...s,
                  jarExists: state.jarExists,
                  eulaAccepted: state.eulaAccepted,
                  activeWorld: state.activeWorld,
                  runtime: state,
                }
              : s,
          ),
        );
        // Reset session chart strictly when server starts a fresh session
        if (state.status === 'starting' && state.sessionStartedAt) {
          setChartByServer((prev) => ({
            ...prev,
            [state.serverId]: [
              {
                ts: state.sessionStartedAt!,
                label: formatClock(state.sessionStartedAt!),
                online: 0,
                peakOnline: 0,
                tps: null,
                ramMb: 0,
              },
            ],
          }));
        }
      }),
      backend.onTelemetry(({ serverId, telemetry, rconConnected }) => {
        setServers((prev) => {
          const target = prev.find((s) => s.id === serverId);
          if (target && target.runtime.sessionStartedAt) {
            const online = target.runtime.onlinePlayers.length;
            const ramMb = telemetry.ok ? Math.round(telemetry.rssBytes / (1024 * 1024)) : 0;
            const ts = telemetry.lastPollAt || Date.now();
            setChartByServer((cPrev) => {
              const arr = cPrev[serverId] || [];
              const prevPeak = arr.length > 0 ? arr[arr.length - 1].peakOnline : 0;
              const nextArr: ChartPoint[] = [
                ...arr,
                {
                  ts,
                  label: formatClock(ts),
                  online,
                  peakOnline: Math.max(prevPeak, online),
                  tps: target.runtime.tps,
                  ramMb,
                },
              ];
              return { ...cPrev, [serverId]: nextArr.slice(-240) };
            });
          }
          return prev.map((s) =>
            s.id === serverId
              ? { ...s, runtime: { ...s.runtime, telemetry, rconConnected } }
              : s,
          );
        });
      }),
      backend.onActivityEvents(({ serverId, events }) => {
        setAnalyticsByServer((prev) => {
          const cur = prev[serverId] || emptyAnalytics();
          return { ...prev, [serverId]: { ...cur, events: [...cur.events, ...events].slice(-600) } };
        });
        backend.getAnalytics(serverId).then((snap) => {
          if (snap) setAnalyticsByServer((prev) => ({ ...prev, [serverId]: snap }));
        });
      }),
    ];

    return () => {
      for (const fn of unsubs) fn();
    };
  }, [backend, refreshServers, refreshNetwork]);

  useEffect(() => {
    if (!activeServer) return;
    loadServerData(activeServer);
    refreshNetwork(activeServer.port);
  }, [activeServer?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep scoreboard playtime, sessions, advancements, deaths, and map player pins live every 10s
  useEffect(() => {
    if (!activeServer) return;
    const isActive = activeServer.runtime.status === 'online' || activeServer.runtime.status === 'starting';
    if (!isActive && activeTab !== 'map' && activeTab !== 'scoreboard') return;
    refreshAnalyticsAndRegions(activeServer.id);
    if (!isActive) return;
    const t = setInterval(() => {
      refreshAnalyticsAndRegions(activeServer.id);
    }, 10000);
    return () => clearInterval(t);
  }, [activeServer?.id, activeServer?.runtime.status, activeTab, refreshAnalyticsAndRegions]);

  // Handlers
  const handleScanFolder = async (chooseNew = false) => {
    let dir: string | undefined;
    if (chooseNew) {
      const picked = await backend.pickFolder('Select Minecraft Servers Directory');
      if (!picked) return;
      dir = picked;
    }
    await refreshServers(dir);
    notify('info', 'Scanned servers directory', dir || serversRoot);
  };

  const handleCreateServer = async (input: CreateServerInput) => {
    const res = await backend.createServer(input);
    if (!res.ok || !res.server) {
      notify('error', 'Failed creating server', res.error);
      return;
    }
    const created = res.server;
    setServers((prev) => [...prev, created]);
    setActiveServerId(created.id);
    setMainMenuOpen(false);
    notify('success', `Created "${created.name}"`, 'Saved uni-profile.json. Download the server JAR to launch.');
    setJarModalOpen(true);
  };

  const handleImportServer = async () => {
    const picked = await backend.pickFolder('Select Existing Minecraft Server Folder');
    if (!picked) return;
    const res = await backend.importServer(picked);
    if (!res.ok || !res.server) {
      notify('error', 'Import failed', res.error);
      return;
    }
    const imported = res.server;
    setServers((prev) => {
      const exists = prev.some((s) => s.id === imported.id);
      return exists ? prev.map((s) => (s.id === imported.id ? imported : s)) : [...prev, imported];
    });
    setActiveServerId(imported.id);
    setMainMenuOpen(false);
    notify('success', `Imported "${imported.name}"`, imported.serverDir);
  };

  const handleUpdateProfile = async (patch: Partial<ServerProfile>) => {
    if (!activeServer) return;
    const res = await backend.updateProfile(activeServer.id, patch);
    if (res.ok && res.server) {
      setServers((prev) => prev.map((s) => (s.id === res.server!.id ? res.server! : s)));
    } else {
      notify('error', 'Failed updating profile', res.error);
    }
  };

  const handleSaveProperties = async (props: ServerProperties) => {
    if (!activeServer) return;
    const res = await backend.writeProperties(activeServer.id, props);
    if (res.ok && res.server) {
      setServers((prev) => prev.map((s) => (s.id === res.server!.id ? res.server! : s)));
      notify('success', 'Saved server.properties', 'Written atomically via .tmp + rename.');
    } else {
      notify('error', 'Failed saving server.properties', res.error);
    }
  };

  const handleStart = async () => {
    if (!activeServer) return;
    const res = await backend.startServer(activeServer.id);
    if (!res.ok) {
      if (res.code === 'JAR_MISSING' || res.code === 'EULA_REQUIRED') {
        notify('warn', res.code === 'JAR_MISSING' ? 'Server JAR missing' : 'EULA acceptance required', res.error);
        setJarModalOpen(true);
      } else {
        notify('error', 'Failed to start server', res.error);
      }
      return;
    }
    if (res.javaWarning) {
      notify('warn', 'Java Version Warning', res.javaWarning);
    } else {
      notify('success', `Starting "${activeServer.name}"`, res.pid ? `Process PID ${res.pid}` : undefined);
    }
  };

  const handleStop = async () => {
    if (!activeServer) return;
    const res = await backend.stopServer(activeServer.id);
    if (res.ok) {
      notify('info', res.forced ? `Force-stopped "${activeServer.name}"` : `Stopped "${activeServer.name}" gracefully`);
    } else {
      notify('error', 'Failed stopping server', res.error);
    }
  };

  const handleRestart = async () => {
    if (!activeServer) return;
    notify('info', `Restarting "${activeServer.name}"...`);
    const res = await backend.restartServer(activeServer.id);
    if (!res.ok) notify('error', 'Restart failed', res.error);
  };

  const handleSendCommand = async (cmd: string) => {
    if (!activeServer) return;
    const res = await backend.sendCommand(activeServer.id, cmd);
    if (!res.ok) {
      notify('warn', 'Command not delivered', res.error);
    }
  };

  const handleTestRouter = async () => {
    if (!activeServer) return;
    setRouterTesting(true);
    try {
      const res = await backend.upnpAction({
        port: activeServer.runtime.serverPort || activeServer.port,
        description: `Mc Hub - ${activeServer.name}`,
        action: 'test',
      });
      notify(res.ok ? 'success' : 'warn', res.ok ? 'UPnP Router Ready' : 'UPnP Diagnostic', res.message);
    } finally {
      setRouterTesting(false);
    }
  };

  // Explicit opt-in QA simulation helpers (always labeled TEST / SIMULATED)
  const handleSimulateJoin = () => {
    if (!activeServer) return;
    const now = Date.now();
    const simName = `QA_Tester_${(simPlayersByServer[activeServer.id]?.length || 0) + 1}`;
    const simEv: ActivityEvent = {
      id: makeId('sim'),
      ts: now,
      type: 'join',
      player: simName,
      message: `${simName} joined the game`,
      simulated: true,
    };
    const simPlayer: IndexedPlayer = {
      name: simName,
      uuid: null,
      firstSeen: now,
      lastSeen: now,
      totalPlaytimeMs: 0,
      playtimeMinutes: 0,
      sessions: 1,
      joins: 1,
      leaves: 0,
      chatCount: 0,
      advancements: 0,
      deaths: 0,
      commands: 0,
      blocksMined: 0,
      blocksPlaced: 0,
      mobKills: 0,
      playerKills: 0,
      online: true,
      currentSessionStart: now,
      simulated: true,
    };
    setSimPlayersByServer((prev) => ({ ...prev, [activeServer.id]: [...(prev[activeServer.id] || []), simPlayer] }));
    setSimEventsByServer((prev) => ({ ...prev, [activeServer.id]: [...(prev[activeServer.id] || []), simEv] }));
    setLogsByServer((prev) => ({
      ...prev,
      [activeServer.id]: [
        ...(prev[activeServer.id] || []),
        {
          id: makeId('simlog'),
          ts: now,
          level: 'INFO',
          source: 'SIM',
          message: `[TEST/SIMULATED] ${simName} joined the game`,
          raw: `[TEST/SIMULATED] ${simName} joined the game`,
          stream: 'system' as const,
          simulated: true,
        },
      ].slice(-MAX_CONSOLE_LINES),
    }));
  };

  const handleSimulateChat = () => {
    if (!activeServer) return;
    const now = Date.now();
    const pool = simPlayersByServer[activeServer.id] || [];
    const speaker = pool[pool.length - 1]?.name || 'QA_Tester_1';
    const simEv: ActivityEvent = {
      id: makeId('sim'),
      ts: now,
      type: 'chat',
      player: speaker,
      message: 'Sample QA test chat message (not from live server).',
      simulated: true,
    };
    setSimEventsByServer((prev) => ({ ...prev, [activeServer.id]: [...(prev[activeServer.id] || []), simEv] }));
    setLogsByServer((prev) => ({
      ...prev,
      [activeServer.id]: [
        ...(prev[activeServer.id] || []),
        {
          id: makeId('simlog'),
          ts: now,
          level: 'INFO',
          source: 'SIM',
          message: `<${speaker}> ${simEv.message}`,
          raw: `[TEST/SIMULATED] <${speaker}> ${simEv.message}`,
          stream: 'system' as const,
          simulated: true,
        },
      ].slice(-MAX_CONSOLE_LINES),
    }));
  };

  const handleClearSimulated = () => {
    if (!activeServer) return;
    setSimPlayersByServer((prev) => ({ ...prev, [activeServer.id]: [] }));
    setSimEventsByServer((prev) => ({ ...prev, [activeServer.id]: [] }));
    setLogsByServer((prev) => ({
      ...prev,
      [activeServer.id]: (prev[activeServer.id] || []).filter((l) => !l.simulated),
    }));
  };

  const activeLogs = activeServer ? (logsByServer[activeServer.id] || []) : [];
  const activeAnalytics = activeServer ? (analyticsByServer[activeServer.id] || emptyAnalytics()) : emptyAnalytics();
  const activeSimEvents = activeServer ? (simEventsByServer[activeServer.id] || []) : [];
  const activeSimPlayers = activeServer ? (simPlayersByServer[activeServer.id] || []) : [];
  const hasSimulatedData = activeSimEvents.length > 0 || activeSimPlayers.length > 0 || activeLogs.some((l) => l.simulated);

  const mergedEvents = useMemo(
    () => [...activeAnalytics.events, ...activeSimEvents].sort((a, b) => a.ts - b.ts),
    [activeAnalytics.events, activeSimEvents],
  );
  const mergedPlayers = useMemo(
    () => [...activeAnalytics.players, ...activeSimPlayers],
    [activeAnalytics.players, activeSimPlayers],
  );
  const activeAccess: AccessFiles = activeServer
    ? (accessByServer[activeServer.id] || { whitelist: [], ops: [], bannedPlayers: [], bannedIps: [] })
    : { whitelist: [], ops: [], bannedPlayers: [], bannedIps: [] };

  const renderPanelContent = (panelId: PanelId) => {
    if (!activeServer) return null;
    if (panelId === 'info') {
      return (
        <ServerInfoCard
          server={activeServer}
          network={network}
          onRefreshNetwork={() => refreshNetwork(activeServer.runtime.serverPort)}
          onOpenConnectGuide={() => setConnectGuideOpen(true)}
          onOpenJarDownloader={() => setJarModalOpen(true)}
          pluginCount={addonCountByServer[activeServer.id] || 0}
        />
      );
    }
    if (panelId === 'controls') {
      return (
        <ServerControlsCard
          server={activeServer}
          onStart={handleStart}
          onStop={handleStop}
          onRestart={handleRestart}
          onForceKill={() => backend.killServer(activeServer.id).then(() => notify('warn', 'Force-killed server process tree'))}
          onOpenJarDownloader={() => setJarModalOpen(true)}
          onSelectWorld={(w) => handleSaveProperties({ ...activeServer.properties, 'level-name': w })}
          onUpdateMotd={(motd) => handleSaveProperties({ ...activeServer.properties, motd })}
          onToggleUpnp={(upnpEnabled) => handleUpdateProfile({ upnpEnabled })}
          onTestRouter={handleTestRouter}
          routerTesting={routerTesting}
          onUpdateEasyAddress={(easyAddress) => handleUpdateProfile({ easyAddress })}
        />
      );
    }
    if (panelId === 'console') {
      return (
        <ConsoleCard
          logs={activeLogs}
          onClearLogs={() => setLogsByServer((prev) => ({ ...prev, [activeServer.id]: [] }))}
          onSendCommand={handleSendCommand}
          onOpenSideModal={(tool) => setConsoleTool(tool)}
          serverOnline={activeServer.runtime.status === 'online' || activeServer.runtime.status === 'starting'}
        />
      );
    }
    if (panelId === 'players') {
      return (
        <PlayersSidebar
          onlineNames={activeServer.runtime.onlinePlayers}
          indexedPlayers={mergedPlayers}
          maxPlayers={activeServer.runtime.maxPlayers || Number(activeServer.properties['max-players'] || 20)}
          serverOnline={activeServer.runtime.status === 'online'}
          onRefresh={() => backend.refreshPlayers(activeServer.id).then((r) => !r.ok && r.error && notify('warn', 'Player refresh', r.error))}
          onPlayerAction={(player, action) => {
            if (action === 'op') handleSendCommand(`op ${player}`);
            else if (action === 'kick') handleSendCommand(`kick ${player} Kicked via Mc Hub`);
            else if (action === 'whitelist') handleSendCommand(`whitelist add ${player}`);
            else if (action === 'ban') handleSendCommand(`ban ${player} Banned via Mc Hub`);
          }}
          onSimulateJoin={handleSimulateJoin}
          onSimulateChat={handleSimulateChat}
          onClearSimulated={handleClearSimulated}
          hasSimulatedData={hasSimulatedData}
          onOpenCreateWorld={() => setCreateWorldOpen(true)}
          onOpenDeleteWorlds={() => setDeleteWorldsOpen(true)}
          onOpenDeleteServer={() => setDeleteServerOpen(true)}
        />
      );
    }
    return (
      <section className="rounded-xl bg-[#161922] border border-[#262b38] flex flex-col min-h-0 overflow-hidden">
        <div className="px-2.5 pt-2 border-b border-[#262b38] flex items-center gap-1 overflow-x-auto shrink-0">
          {WORKSPACE_TABS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`h-8 px-2.5 rounded-t-lg text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  active
                    ? 'bg-[#1c2130] text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/5'
                }`}
                style={active ? { borderColor: 'var(--ui-accent)' } : undefined}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                {label}
              </button>
            );
          })}
        </div>

        <div className="flex-1 p-3 min-h-0 overflow-hidden">
          {activeTab === 'activity' && (
            <ActivityChatTab
              server={activeServer}
              events={mergedEvents}
              chartPoints={chartByServer[activeServer.id] || []}
              onSendChat={(msg) => handleSendCommand(`say ${msg}`)}
            />
          )}
          {activeTab === 'scoreboard' && <ScoreboardTab players={mergedPlayers} />}
          {activeTab === 'engagement' && (
            <EngagementTab
              sessions={activeAnalytics.sessions}
              hourlyActivity={activeAnalytics.hourlyActivity}
            />
          )}
          {activeTab === 'relationships' && (
            <RelationshipsTab
              players={mergedPlayers}
              relationships={activeAnalytics.relationships}
            />
          )}
          {activeTab === 'access' && (
            <AccessControlTab
              access={activeAccess}
              whitelistEnabled={Boolean(activeServer.properties['white-list'])}
              onToggleWhitelist={(enabled) =>
                handleSaveProperties({ ...activeServer.properties, 'white-list': enabled, 'enforce-whitelist': enabled })
              }
              onSaveFile={async (fileName, entries: AccessEntry[]) => {
                const res = await backend.writeAccessFile(activeServer.id, fileName, entries);
                if (res.ok) {
                  const updated = await backend.readAccessFiles(activeServer.id);
                  setAccessByServer((prev) => ({ ...prev, [activeServer.id]: updated }));
                  notify('success', `Updated ${fileName}`, 'Written atomically via .tmp + rename.');
                } else {
                  notify('error', `Failed saving ${fileName}`, res.error);
                }
              }}
            />
          )}
          {activeTab === 'investigate' && <InvestigateTab events={mergedEvents} />}
          {activeTab === 'map' && (
            <MapTab
              serverId={activeServer.id}
              waypoints={activeServer.waypoints || []}
              playerPositions={activeAnalytics.playerPositions || []}
              onlineNames={activeServer.runtime.onlinePlayers}
              regions={regionsByServer[activeServer.id] || emptyRegions()}
              onRefreshMap={() => refreshAnalyticsAndRegions(activeServer.id)}
              onSaveWaypoints={(waypoints: Waypoint[]) => handleUpdateProfile({ waypoints })}
            />
          )}
          {activeTab === 'plugins' && (
            <ModrinthTab
              server={activeServer}
              kind="plugin"
              activeDownload={downloadProgress}
              onNotify={notify}
              onAddonsChanged={() => loadServerData(activeServer)}
            />
          )}
          {activeTab === 'datapacks' && (
            <ModrinthTab
              server={activeServer}
              kind="datapack"
              activeDownload={downloadProgress}
              onNotify={notify}
              onAddonsChanged={() => loadServerData(activeServer)}
            />
          )}
          {activeTab === 'settings' && (
            <WorldSettingsTab server={activeServer} onSaveProperties={handleSaveProperties} />
          )}
        </div>
      </section>
    );
  };

  const renderDockedSlot = (panelId: PanelId, extraClass = '') => (
    <div
      key={panelId}
      onDragOver={(e) => {
        if (!draggedPanelId || draggedPanelId === panelId) return;
        e.preventDefault();
        setDropTargetId(panelId);
      }}
      onDragLeave={() => {
        if (dropTargetId === panelId) setDropTargetId(null);
      }}
      onDrop={(e) => {
        e.preventDefault();
        const from = (e.dataTransfer.getData('text/plain') || draggedPanelId) as PanelId;
        if (from && from !== panelId) swapDockedPanels(from, panelId);
        setDraggedPanelId(null);
        setDropTargetId(null);
      }}
      className={`group relative flex flex-col min-w-0 min-h-0 rounded-xl transition-all ${extraClass} ${
        dropTargetId === panelId ? 'docked-drop-target' : ''
      } ${draggedPanelId === panelId ? 'opacity-65' : ''}`}
    >
      {/* Dedicated draggable grip badge — never hijacks text selection or Map panning */}
      <div
        draggable
        onDragStart={(e) => {
          setDraggedPanelId(panelId);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', panelId);
        }}
        onDragEnd={() => {
          setDraggedPanelId(null);
          setDropTargetId(null);
        }}
        title={`Drag to swap "${PANEL_META[panelId].title}" with another panel`}
        className="opacity-35 group-hover:opacity-100 transition-opacity absolute top-1.5 right-1.5 z-20 px-1.5 py-0.5 rounded bg-black/70 border border-white/15 text-slate-300 hover:text-white cursor-grab active:cursor-grabbing inline-flex items-center gap-0.5 text-[9px] font-semibold select-none"
      >
        <GripVertical className="w-3 h-3" style={{ color: 'var(--ui-accent)' }} />
        Drag
      </div>
      <div className="flex-1 min-h-0 flex flex-col [&>section]:flex-1 [&>aside]:flex-1">
        {renderPanelContent(panelId)}
      </div>
    </div>
  );

  const visibleTop = uiPrefs.topRowOrder.filter((id) => uiPrefs.visiblePanels[id]);
  const visibleBottom = uiPrefs.bottomRowOrder.filter((id) => uiPrefs.visiblePanels[id]);
  const allVisiblePanels = (Object.keys(PANEL_META) as PanelId[]).filter((id) => uiPrefs.visiblePanels[id]);

  return (
    <div className="h-screen w-screen bg-[#0f1117] text-[#e5e9f0] flex flex-col overflow-hidden">
      <TopBar
        mode={backend.mode}
        servers={servers}
        activeServer={activeServer}
        layoutMode={uiPrefs.layoutMode}
        onToggleLayoutMode={() =>
          updateUiPrefs({ layoutMode: uiPrefs.layoutMode === 'floating' ? 'docked' : 'floating' })
        }
        onSelectServer={(id) => setActiveServerId(id)}
        onOpenMainMenu={() => setMainMenuOpen(true)}
        onOpenAddServer={() => setAddServerOpen(true)}
        onOpenSettings={(sec = 'general') => {
          setSettingsSection(sec);
          setSettingsOpen(true);
        }}
        notifications={notifications}
        onClearNotifications={() => setNotifications([])}
        isMaximized={isMaximized}
        onMinimize={() => backend.windowMinimize()}
        onToggleMaximize={() => backend.windowToggleMaximize().then(setIsMaximized)}
        onClose={() => backend.windowClose()}
        hasSimulatedData={hasSimulatedData}
      />

      {!activeServer ? (
        <MainMenu
          inline
          serversRoot={serversRoot}
          servers={servers}
          scanning={scanning}
          onScanFolder={handleScanFolder}
          onSelectServer={(id) => setActiveServerId(id)}
          onAddServer={() => setAddServerOpen(true)}
          onImportFolder={handleImportServer}
        />
      ) : uiPrefs.layoutMode === 'floating' ? (
        <main ref={floatingBoundsRef} className="flex-1 relative min-h-0 overflow-hidden">
          {allVisiblePanels.map((pid) => (
            <FloatingPanel
              key={pid}
              id={pid}
              title={PANEL_META[pid].title}
              minW={PANEL_META[pid].minW}
              minH={PANEL_META[pid].minH}
              state={uiPrefs.floatingWindows[pid]}
              snapToGrid={uiPrefs.snapToGrid}
              boundsRef={floatingBoundsRef}
              onFocus={focusFloatingWindow}
              onChange={updateFloatingWindow}
              onHide={(id) =>
                updateUiPrefs({ visiblePanels: { ...uiPrefs.visiblePanels, [id]: false } })
              }
            >
              {renderPanelContent(pid)}
            </FloatingPanel>
          ))}

          {/* Floating quick layout toolbar */}
          <div className="fixed bottom-8 right-3 z-[90] rounded-full bg-[#12151e]/95 border border-[#262b38] shadow-2xl px-2 py-1 flex items-center gap-1.5 text-[10px] backdrop-blur-md">
            <button
              type="button"
              onClick={handleAutoTileWindows}
              className="h-6 px-2.5 rounded-full bg-[#1c2130] hover:bg-white/10 text-slate-200 font-semibold"
              title="Neatly arrange & restore all 5 windows"
            >
              Auto-Tile
            </button>
            <button
              type="button"
              onClick={() => updateUiPrefs({ snapToGrid: !uiPrefs.snapToGrid })}
              className={`h-6 px-2.5 rounded-full font-medium border ${
                uiPrefs.snapToGrid ? 'text-white border-[#4f7cff]' : 'bg-transparent border-[#262b38] text-slate-400'
              }`}
              style={uiPrefs.snapToGrid ? { backgroundColor: 'var(--ui-accent-soft)' } : undefined}
            >
              Snap 12px
            </button>
            <button
              type="button"
              onClick={() => updateUiPrefs({ layoutMode: 'docked' })}
              className="h-6 px-2.5 rounded-full bg-[#4f7cff] hover:brightness-110 text-white font-semibold inline-flex items-center gap-1"
            >
              <LayoutGrid className="w-3 h-3" /> Docked
            </button>
          </div>
        </main>
      ) : (
        <main className="mc-dashboard-shell flex-1 p-3 flex flex-col gap-3 min-h-0 overflow-hidden">
          {visibleTop.length > 0 && (
            <div
              className="grid grid-cols-1 gap-3 shrink-0"
              style={{
                gridTemplateColumns:
                  visibleTop.length === 1
                    ? 'minmax(0, 1fr)'
                    : visibleTop.length === 2
                      ? 'repeat(2, minmax(0, 1fr))'
                      : `repeat(${visibleTop.length}, minmax(0, 1fr))`,
                gap: 'var(--ui-gap)',
              }}
            >
              {visibleTop.map((pid) => renderDockedSlot(pid))}
            </div>
          )}

          {visibleBottom.length > 0 && (
            <div
              className="flex-1 grid grid-cols-1 min-h-0 overflow-hidden"
              style={{
                gridTemplateColumns:
                  visibleBottom.length === 1
                    ? 'minmax(0, 1fr)'
                    : visibleBottom[0] === 'players'
                      ? '275px minmax(0, 1fr)'
                      : visibleBottom[1] === 'players'
                        ? 'minmax(0, 1fr) 275px'
                        : `repeat(${visibleBottom.length}, minmax(0, 1fr))`,
                gap: 'var(--ui-gap)',
              }}
            >
              {visibleBottom.map((pid) => renderDockedSlot(pid))}
            </div>
          )}
        </main>
      )}

      {/* Footer status strip */}
      <footer className="h-6 bg-[#11141c] border-t border-[#262b38] px-3 flex items-center justify-between text-[10px] text-slate-500 shrink-0 select-none">
        <div className="flex items-center gap-3 truncate">
          <span className="inline-flex items-center gap-1 text-emerald-400/90">
            <Globe className="w-3 h-3" /> 100% Free &amp; Unlocked
          </span>
          {activeServer && <span className="font-mono truncate">{activeServer.serverDir}</span>}
        </div>
        <div className="font-mono shrink-0">
          Adapter: {backend.mode === 'desktop' ? 'Electron Desktop IPC' : 'Web Test Mode'}
        </div>
      </footer>

      {/* Modals */}
      <MainMenu
        open={mainMenuOpen}
        serversRoot={serversRoot}
        servers={servers}
        scanning={scanning}
        onClose={() => setMainMenuOpen(false)}
        onScanFolder={handleScanFolder}
        onSelectServer={(id) => setActiveServerId(id)}
        onAddServer={() => {
          setMainMenuOpen(false);
          setAddServerOpen(true);
        }}
        onImportFolder={handleImportServer}
      />

      <AddServerModal
        open={addServerOpen}
        defaultParentDir={serversRoot}
        onClose={() => setAddServerOpen(false)}
        onCreate={handleCreateServer}
      />

      {activeServer && (
        <>
          <JarDownloaderModal
            open={jarModalOpen}
            server={activeServer}
            downloadProgress={downloadProgress}
            onClose={() => setJarModalOpen(false)}
            onUpdated={(updated) => setServers((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))}
            onNotify={notify}
          />
          <CreateWorldModal
            open={createWorldOpen}
            onClose={() => setCreateWorldOpen(false)}
            onCreate={async (worldName) => {
              const res = await backend.createWorld(activeServer.id, worldName);
              if (res.ok) {
                notify('success', `Created world "${worldName}"`);
                await refreshServers();
              } else {
                notify('error', 'Failed creating world', res.error);
              }
            }}
            onImport={async (sourceFolder) => {
              const res = await backend.importWorld(activeServer.id, sourceFolder);
              if (res.ok) {
                notify('success', `Imported world "${res.worldName}"`);
                await refreshServers();
              } else {
                notify('error', 'World import failed', res.error);
              }
            }}
          />
          <DeleteWorldsModal
            open={deleteWorldsOpen}
            server={activeServer}
            onClose={() => setDeleteWorldsOpen(false)}
            onConfirm={async (names) => {
              const res = await backend.deleteWorlds(activeServer.id, names);
              if (res.ok) {
                notify('success', `Deleted ${res.deleted?.length || 0} world(s)`);
                await refreshServers();
              } else {
                notify('error', 'Delete worlds failed', res.error);
              }
            }}
          />
          <DeleteServerModal
            open={deleteServerOpen}
            server={activeServer}
            onClose={() => setDeleteServerOpen(false)}
            onConfirm={async (deleteFiles) => {
              const res = await backend.deleteServer(activeServer.id, { deleteFiles });
              if (res.ok) {
                notify('info', `Removed "${activeServer.name}"`);
                await refreshServers();
              } else {
                notify('error', 'Delete server failed', res.error);
              }
            }}
          />
          <ConsoleSideModals
            tool={consoleTool}
            server={activeServer}
            network={network}
            onClose={() => setConsoleTool(null)}
            onUpdateProfile={handleUpdateProfile}
            onNotify={notify}
          />
          <ConnectionGuideModal
            open={connectGuideOpen}
            server={activeServer}
            network={network}
            onClose={() => setConnectGuideOpen(false)}
          />
        </>
      )}

      <SettingsModal
        open={settingsOpen}
        initialSection={settingsSection}
        server={activeServer}
        backupProgress={backupProgress}
        uiPrefs={uiPrefs}
        onUpdateUiPrefs={updateUiPrefs}
        onAutoTileWindows={handleAutoTileWindows}
        onResetUiPrefs={handleResetUiPrefs}
        onClose={() => setSettingsOpen(false)}
        onUpdateProfile={handleUpdateProfile}
        onNotify={notify}
      />

      <CloseConfirmModal
        open={closePromptCount !== null}
        runningCount={closePromptCount || 0}
        onChoose={(choice) => {
          setClosePromptCount(null);
          backend.respondClosePrompt(choice);
        }}
      />
    </div>
  );
}
