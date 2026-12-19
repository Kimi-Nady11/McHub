import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  ChevronDown,
  Cpu,
  FolderSearch,
  HardDrive,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Minus,
  Move,
  Palette,
  Plus,
  Radio,
  Server,
  Settings,
  X,
} from 'lucide-react';
import type { AppNotification, ServerProfile } from '../types/server';
import type { LayoutMode } from '../types/ui';
import { formatBytes, formatClock, formatRamGb } from '../utils/format';

interface TopBarProps {
  mode: 'desktop' | 'web-test';
  servers: ServerProfile[];
  activeServer: ServerProfile | null;
  layoutMode: LayoutMode;
  onToggleLayoutMode: () => void;
  onSelectServer: (id: string) => void;
  onOpenMainMenu: () => void;
  onOpenAddServer: () => void;
  onOpenSettings: (section?: 'general' | 'appearance' | 'java' | 'storage' | 'diagnostics') => void;
  notifications: AppNotification[];
  onClearNotifications: () => void;
  isMaximized: boolean;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onClose: () => void;
  hasSimulatedData: boolean;
}

function StatusDot({ status }: { status: string }) {
  const cls =
    status === 'online'
      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
      : status === 'starting' || status === 'stopping'
        ? 'bg-amber-400 animate-pulse'
        : status === 'crashed'
          ? 'bg-rose-500'
          : 'bg-slate-500';
  return <span className={`inline-block w-2 h-2 rounded-full shrink-0 ${cls}`} />;
}

export function TopBar({
  mode,
  servers,
  activeServer,
  layoutMode,
  onToggleLayoutMode,
  onSelectServer,
  onOpenMainMenu,
  onOpenAddServer,
  onOpenSettings,
  notifications,
  onClearNotifications,
  isMaximized,
  onMinimize,
  onToggleMaximize,
  onClose,
  hasSimulatedData,
}: TopBarProps) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) setSwitcherOpen(false);
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setNotifOpen(false);
    };
    window.addEventListener('mousedown', onDocClick);
    return () => window.removeEventListener('mousedown', onDocClick);
  }, []);

  const rt = activeServer?.runtime;
  const tele = rt?.telemetry;
  const isRunning = rt?.status === 'online' || rt?.status === 'starting' || rt?.status === 'stopping';
  const cpuText = isRunning && tele?.ok ? `${tele.cpuPercent.toFixed(1)}%` : '—';
  const ramLiveText = isRunning && tele?.ok ? formatBytes(tele.rssBytes) : '—';
  const ramMaxText = activeServer?.jvm?.maxRam || '4G';
  const rconPort = rt?.rconPort || activeServer?.rconPort || 25700;
  const warnCount = notifications.filter((n) => n.severity === 'warn' || n.severity === 'error').length;

  return (
    <header className="h-11 bg-[#12151e] border-b border-[#262b38] flex items-center justify-between px-3 gap-2 shrink-0 select-none app-drag relative z-30">
      {/* Subtle accent hairline glow along top edge */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] opacity-65"
        style={{ background: 'linear-gradient(90deg, transparent, var(--ui-accent), #10b981, transparent)' }}
      />

      {/* Left: Brand + Server switcher + Add */}
      <div className="flex items-center gap-2 min-w-0 app-no-drag">
        <button
          type="button"
          onClick={onOpenMainMenu}
          className="flex items-center gap-2 pr-2 py-1 rounded-md hover:bg-white/5 transition-colors shrink-0"
          title="Server Manager & Folder Scanner"
        >
          <span
            className="w-6 h-6 rounded-md flex items-center justify-center shadow-lg"
            style={{ background: 'linear-gradient(135deg, #10b981, var(--ui-accent))' }}
          >
            <Server className="w-3.5 h-3.5 text-white" />
          </span>
          <span className="text-[13px] font-bold tracking-tight text-white">Mc Hub</span>
        </button>

        <div className="h-4 w-px bg-[#262b38] shrink-0" />

        {/* Server Switcher */}
        <div className="relative" ref={switcherRef}>
          <button
            type="button"
            onClick={() => setSwitcherOpen((o) => !o)}
            className="h-7 px-2.5 rounded-md bg-[#161922] hover:bg-[#1c2130] border border-[#262b38] flex items-center gap-2 text-xs font-medium text-slate-200 max-w-[190px] transition-colors"
          >
            {activeServer ? (
              <>
                <StatusDot status={activeServer.runtime.status} />
                <span className="truncate">{activeServer.name}</span>
              </>
            ) : (
              <span className="text-slate-400">No server selected</span>
            )}
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </button>

          {switcherOpen && (
            <div className="absolute left-0 top-8 z-50 w-64 rounded-lg bg-[#161922] border border-[#262b38] shadow-2xl p-1.5 space-y-1">
              <div className="px-2 py-1 text-[10px] uppercase tracking-wider font-semibold text-slate-400 flex items-center justify-between">
                <span>Servers ({servers.length})</span>
                <button
                  type="button"
                  onClick={() => {
                    setSwitcherOpen(false);
                    onOpenMainMenu();
                  }}
                  className="hover:underline normal-case inline-flex items-center gap-1"
                  style={{ color: 'var(--ui-accent)' }}
                >
                  <FolderSearch className="w-3 h-3" />
                  Scan
                </button>
              </div>
              {servers.length === 0 ? (
                <div className="px-2 py-3 text-xs text-slate-500 text-center">No servers yet. Create or scan a folder.</div>
              ) : (
                servers.map((srv) => (
                  <button
                    key={srv.id}
                    type="button"
                    onClick={() => {
                      onSelectServer(srv.id);
                      setSwitcherOpen(false);
                    }}
                    className={`w-full px-2 py-1.5 rounded-md flex items-center justify-between gap-2 text-left text-xs transition-colors ${
                      srv.id === activeServer?.id ? 'text-white border' : 'hover:bg-[#1c2130] text-slate-300'
                    }`}
                    style={
                      srv.id === activeServer?.id
                        ? { backgroundColor: 'var(--ui-accent-soft)', borderColor: 'var(--ui-accent-ring)' }
                        : undefined
                    }
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <StatusDot status={srv.runtime.status} />
                      <div className="min-w-0">
                        <div className="font-medium truncate">{srv.name}</div>
                        <div className="text-[10px] text-slate-500 truncate capitalize">
                          {srv.software} {srv.version} · :{srv.port}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {srv.runtime.onlinePlayers.length}/{srv.runtime.maxPlayers}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenAddServer}
          className="h-7 px-2.5 rounded-md bg-[#4f7cff] hover:brightness-110 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0 transition-all shadow-sm"
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Add Server</span>
        </button>

        {mode === 'web-test' && (
          <span className="hidden xl:inline-flex items-center px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-semibold text-amber-300 shrink-0">
            WEB TEST
          </span>
        )}
        {hasSimulatedData && (
          <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-[10px] font-bold text-amber-200 shrink-0">
            TEST / SIMULATED
          </span>
        )}
      </div>

      {/* Right: Telemetry pills + Layout toggle + Theme + Notifications + Settings + Window Controls */}
      <div className="flex items-center gap-1.5 shrink-0 app-no-drag">
        {activeServer && (
          <button
            type="button"
            onClick={() => onOpenSettings('diagnostics')}
            className="hidden xl:flex items-center gap-2 h-7 px-2.5 rounded-md bg-[#11141c] hover:bg-[#1c2130] border border-[#262b38] text-[11px] font-mono transition-colors"
            title={
              tele?.ok
                ? `PID ${tele.pid ?? '—'} (${tele.isJavaProcess ? 'java' : tele.processName}) · RSS ${formatRamGb(tele.rssBytes)} · Polled ${formatClock(tele.lastPollAt)}`
                : 'Click for live process & memory diagnostics'
            }
          >
            <span className="inline-flex items-center gap-1 text-slate-300">
              <Cpu className="w-3 h-3" style={{ color: 'var(--ui-accent)' }} />
              {cpuText}
            </span>
            <span className="text-[#262b38]">|</span>
            <span className="inline-flex items-center gap-1 text-slate-300">
              <HardDrive className="w-3 h-3 text-emerald-400" />
              {ramLiveText}
              <span className="text-slate-500">/ {ramMaxText}</span>
            </span>
            <span className="text-[#262b38]">|</span>
            <span className={`inline-flex items-center gap-1 ${rt?.rconConnected ? 'text-emerald-300' : 'text-slate-400'}`}>
              <Radio className="w-3 h-3" />
              RCON :{rconPort}
            </span>
          </button>
        )}

        {/* Quick Toggle: Docked Grid vs Moveable Floating Windows */}
        {activeServer && (
          <button
            type="button"
            onClick={onToggleLayoutMode}
            className={`h-7 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 transition-all ${
              layoutMode === 'floating'
                ? 'text-white shadow-sm'
                : 'bg-[#11141c] hover:bg-[#1c2130] border-[#262b38] text-slate-300'
            }`}
            style={
              layoutMode === 'floating'
                ? { backgroundColor: 'var(--ui-accent-soft)', borderColor: 'var(--ui-accent)' }
                : undefined
            }
            title={
              layoutMode === 'floating'
                ? 'Switch back to docked reorderable grid'
                : 'Switch to freeform moveable & resizable windows'
            }
          >
            {layoutMode === 'floating' ? <Move className="w-3.5 h-3.5" /> : <LayoutGrid className="w-3.5 h-3.5" />}
            <span className="hidden md:inline">{layoutMode === 'floating' ? 'Floating' : 'Windows'}</span>
          </button>
        )}

        {/* Quick Customize UI button */}
        <button
          type="button"
          onClick={() => onOpenSettings('appearance')}
          className="w-7 h-7 rounded-md hover:bg-[#1c2130] border border-transparent hover:border-[#262b38] flex items-center justify-center text-slate-300 transition-colors"
          title="Customize UI, Theme & Window Layout"
        >
          <Palette className="w-3.5 h-3.5" style={{ color: 'var(--ui-accent)' }} />
        </button>

        {/* Notifications */}
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => setNotifOpen((o) => !o)}
            className="relative w-7 h-7 rounded-md hover:bg-[#1c2130] border border-transparent hover:border-[#262b38] flex items-center justify-center text-slate-300"
            title="Notifications & Warnings"
          >
            {warnCount > 0 ? <AlertTriangle className="w-3.5 h-3.5 text-amber-400" /> : <Bell className="w-3.5 h-3.5" />}
            {notifications.length > 0 && (
              <span
                className={`absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full text-[9px] font-bold flex items-center justify-center ${
                  warnCount > 0 ? 'bg-amber-500 text-black' : 'bg-[#4f7cff] text-white'
                }`}
              >
                {notifications.length > 9 ? '9+' : notifications.length}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 top-8 z-50 w-80 rounded-lg bg-[#161922] border border-[#262b38] shadow-2xl overflow-hidden">
              <div className="px-3 py-2 border-b border-[#262b38] flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Notifications</span>
                {notifications.length > 0 && (
                  <button type="button" onClick={onClearNotifications} className="text-[11px] text-slate-400 hover:text-white">
                    Clear all
                  </button>
                )}
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-[#202534]">
                {notifications.length === 0 ? (
                  <div className="px-3 py-6 text-xs text-slate-500 text-center">No alerts or warnings.</div>
                ) : (
                  notifications.map((n) => (
                    <div key={n.id} className="px-3 py-2 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-semibold ${
                            n.severity === 'error'
                              ? 'text-rose-400'
                              : n.severity === 'warn'
                                ? 'text-amber-300'
                                : n.severity === 'success'
                                  ? 'text-emerald-300'
                                  : 'text-slate-200'
                          }`}
                        >
                          {n.title}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500 shrink-0">{formatClock(n.ts)}</span>
                      </div>
                      {n.detail && <div className="text-[11px] text-slate-400 break-words">{n.detail}</div>}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => onOpenSettings('general')}
          className="w-7 h-7 rounded-md hover:bg-[#1c2130] border border-transparent hover:border-[#262b38] flex items-center justify-center text-slate-300"
          title="Settings, Appearance, Java & JVM, Storage & Backup"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>

        {mode === 'desktop' && (
          <>
            <div className="h-4 w-px bg-[#262b38] mx-0.5" />
            <button type="button" onClick={onMinimize} className="w-7 h-7 rounded hover:bg-[#1c2130] flex items-center justify-center text-slate-300" title="Minimize">
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={onToggleMaximize} className="w-7 h-7 rounded hover:bg-[#1c2130] flex items-center justify-center text-slate-300" title={isMaximized ? 'Restore' : 'Maximize'}>
              {isMaximized ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
            </button>
            <button type="button" onClick={onClose} className="w-7 h-7 rounded hover:bg-rose-600/80 hover:text-white flex items-center justify-center text-slate-300 transition-colors" title="Close">
              <X className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>
    </header>
  );
}
