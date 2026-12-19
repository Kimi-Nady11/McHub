import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Clock,
  Globe2,
  Palette,
  Play,
  Power,
  RotateCw,
  Router,
  Skull,
  SlidersHorizontal,
  Square,
} from 'lucide-react';
import type { ServerProfile } from '../../types/server';
import { formatUptime, parseMotdSegments } from '../../utils/format';

interface ServerControlsCardProps {
  server: ServerProfile;
  onStart: () => void;
  onStop: () => void;
  onRestart: () => void;
  onForceKill: () => void;
  onOpenJarDownloader: () => void;
  onSelectWorld: (worldName: string) => void;
  onUpdateMotd: (motd: string) => void;
  onToggleUpnp: (enabled: boolean) => void;
  onTestRouter: () => void;
  routerTesting: boolean;
  onUpdateEasyAddress: (addr: string) => void;
}

const MC_PALETTE = [
  { code: '&a', hex: '#4ade80', label: 'Green' },
  { code: '&b', hex: '#22d3ee', label: 'Aqua' },
  { code: '&e', hex: '#facc15', label: 'Yellow' },
  { code: '&6', hex: '#f59e0b', label: 'Gold' },
  { code: '&c', hex: '#f87171', label: 'Red' },
  { code: '&d', hex: '#e879f9', label: 'Pink' },
  { code: '&9', hex: '#6366f1', label: 'Blue' },
  { code: '&f', hex: '#f8fafc', label: 'White' },
  { code: '&l', hex: '#e5e9f0', label: 'Bold' },
  { code: '&r', hex: '#94a3b8', label: 'Reset' },
];

export function ServerControlsCard({
  server,
  onStart,
  onStop,
  onRestart,
  onForceKill,
  onOpenJarDownloader,
  onSelectWorld,
  onUpdateMotd,
  onToggleUpnp,
  onTestRouter,
  routerTesting,
  onUpdateEasyAddress,
}: ServerControlsCardProps) {
  const [uptimeSec, setUptimeSec] = useState(0);
  const [motdDraft, setMotdDraft] = useState(server.properties.motd || '');
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const [easyDraft, setEasyDraft] = useState(server.easyAddress || '');
  const [menuOpen, setMenuOpen] = useState<'start' | 'restart' | 'stop' | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const rt = server.runtime;
  const isRunning = rt.status === 'online' || rt.status === 'starting';
  const isBusy = rt.status === 'starting' || rt.status === 'stopping';

  useEffect(() => {
    setMotdDraft(server.properties.motd || '');
  }, [server.id, server.properties.motd]);

  useEffect(() => {
    setEasyDraft(server.easyAddress || '');
  }, [server.id, server.easyAddress]);

  useEffect(() => {
    if (!rt.sessionStartedAt || (rt.status !== 'online' && rt.status !== 'starting')) {
      setUptimeSec(0);
      return;
    }
    const tick = () => setUptimeSec(Math.max(0, Math.floor((Date.now() - rt.sessionStartedAt!) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [rt.sessionStartedAt, rt.status]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(null);
    };
    window.addEventListener('mousedown', onDoc);
    return () => window.removeEventListener('mousedown', onDoc);
  }, []);

  const motdSegments = parseMotdSegments(motdDraft);
  const worldNames = server.worlds.length > 0
    ? server.worlds.map((w) => w.name)
    : [server.properties['level-name'] || server.activeWorld || 'world'];
  if (!worldNames.includes(server.activeWorld) && server.activeWorld) {
    worldNames.unshift(server.activeWorld);
  }

  return (
    <section className="rounded-xl bg-[#161922] border border-[#262b38] p-3.5 flex flex-col justify-between gap-2.5 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <SlidersHorizontal className="w-4 h-4 text-emerald-400 shrink-0" />
          <h2 className="text-[13px] font-semibold text-white truncate">Server Controls</h2>
        </div>
        <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-300 bg-[#11141c] border border-[#262b38] px-2 py-0.5 rounded-md shrink-0">
          <Clock className="w-3 h-3 text-slate-400" />
          {formatUptime(uptimeSec)}
        </div>
      </div>

      {/* World selector & Power controls */}
      <div className="grid grid-cols-[1fr_auto] gap-2 items-center">
        <select
          value={server.properties['level-name'] || server.activeWorld || 'world'}
          disabled={isRunning}
          onChange={(e) => onSelectWorld(e.target.value)}
          className="h-8 px-2.5 rounded-lg bg-[#11141c] border border-[#262b38] text-xs font-medium text-white focus:border-[#4f7cff] focus:outline-none disabled:opacity-60 min-w-0"
          title={isRunning ? 'Stop the server to switch worlds' : 'Select active world folder'}
        >
          {worldNames.map((w) => (
            <option key={w} value={w}>World: {w}</option>
          ))}
        </select>
        <span className="text-[10px] font-mono text-slate-500">:{rt.serverPort}</span>
      </div>

      {/* Start / Restart / Stop split buttons */}
      <div className="grid grid-cols-3 gap-1.5" ref={menuRef}>
        {/* Start */}
        <div className="relative flex">
          <button
            type="button"
            disabled={isRunning || rt.status === 'stopping'}
            onClick={onStart}
            className="flex-1 h-8 px-2 rounded-l-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-900/40 disabled:text-emerald-200/40 text-white text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Start
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen((m) => (m === 'start' ? null : 'start'))}
            className="w-5 h-8 rounded-r-lg bg-emerald-700 hover:bg-emerald-600 border-l border-emerald-500/40 text-white flex items-center justify-center"
            title="More start options"
          >
            <ChevronDown className="w-3 h-3" />
          </button>
          {menuOpen === 'start' && (
            <div className="absolute left-0 top-9 z-40 w-48 rounded-lg bg-[#161922] border border-[#262b38] shadow-xl p-1 text-xs">
              <button
                type="button"
                onClick={() => { setMenuOpen(null); onStart(); }}
                disabled={isRunning}
                className="w-full px-2 py-1.5 rounded text-left hover:bg-[#1c2130] disabled:opacity-40 text-slate-200"
              >
                Normal Launch
              </button>
              <button
                type="button"
                onClick={() => { setMenuOpen(null); onOpenJarDownloader(); }}
                className="w-full px-2 py-1.5 rounded text-left hover:bg-[#1c2130] text-slate-200"
              >
                Version Selector &amp; JAR...
              </button>
            </div>
          )}
        </div>

        {/* Restart */}
        <div className="relative flex">
          <button
            type="button"
            disabled={!isRunning || isBusy}
            onClick={onRestart}
            className="flex-1 h-8 px-2 rounded-l-lg bg-amber-600 hover:bg-amber-500 disabled:bg-amber-900/35 disabled:text-amber-200/40 text-white text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors"
          >
            <RotateCw className="w-3.5 h-3.5" />
            Restart
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen((m) => (m === 'restart' ? null : 'restart'))}
            className="w-5 h-8 rounded-r-lg bg-amber-700 hover:bg-amber-600 border-l border-amber-500/40 text-white flex items-center justify-center"
            title="More restart options"
          >
            <ChevronDown className="w-3 h-3" />
          </button>
          {menuOpen === 'restart' && (
            <div className="absolute left-0 top-9 z-40 w-44 rounded-lg bg-[#161922] border border-[#262b38] shadow-xl p-1 text-xs">
              <button
                type="button"
                disabled={!isRunning}
                onClick={() => { setMenuOpen(null); onRestart(); }}
                className="w-full px-2 py-1.5 rounded text-left hover:bg-[#1c2130] disabled:opacity-40 text-slate-200"
              >
                Graceful Restart
              </button>
            </div>
          )}
        </div>

        {/* Stop */}
        <div className="relative flex">
          <button
            type="button"
            disabled={!isRunning && rt.status !== 'stopping'}
            onClick={onStop}
            className="flex-1 h-8 px-2 rounded-l-lg bg-rose-600 hover:bg-rose-500 disabled:bg-rose-900/35 disabled:text-rose-200/40 text-white text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors"
          >
            <Square className="w-3 h-3 fill-current" />
            Stop
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen((m) => (m === 'stop' ? null : 'stop'))}
            className="w-5 h-8 rounded-r-lg bg-rose-700 hover:bg-rose-600 border-l border-rose-500/40 text-white flex items-center justify-center"
            title="Stop & force kill options"
          >
            <ChevronDown className="w-3 h-3" />
          </button>
          {menuOpen === 'stop' && (
            <div className="absolute right-0 top-9 z-40 w-48 rounded-lg bg-[#161922] border border-[#262b38] shadow-xl p-1 text-xs">
              <button
                type="button"
                disabled={!isRunning}
                onClick={() => { setMenuOpen(null); onStop(); }}
                className="w-full px-2 py-1.5 rounded text-left hover:bg-[#1c2130] disabled:opacity-40 text-slate-200 inline-flex items-center gap-1.5"
              >
                <Power className="w-3.5 h-3.5 text-amber-300" />
                Graceful Stop (15s)
              </button>
              <button
                type="button"
                disabled={!isRunning && rt.status !== 'stopping'}
                onClick={() => { setMenuOpen(null); onForceKill(); }}
                className="w-full px-2 py-1.5 rounded text-left hover:bg-rose-500/20 disabled:opacity-40 text-rose-300 inline-flex items-center gap-1.5"
              >
                <Skull className="w-3.5 h-3.5" />
                Force Kill Process Tree
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Editable MOTD with color picker + preview */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-slate-400 font-medium">MOTD (Message of the Day)</span>
          <button
            type="button"
            onClick={() => setColorPickerOpen((o) => !o)}
            className="text-[#6d94ff] hover:text-[#9bb4ff] inline-flex items-center gap-1"
          >
            <Palette className="w-3 h-3" />
            Colors
          </button>
        </div>
        <div className="flex gap-1.5">
          <input
            type="text"
            value={motdDraft}
            onChange={(e) => setMotdDraft(e.target.value)}
            onBlur={() => {
              if (motdDraft !== (server.properties.motd || '')) onUpdateMotd(motdDraft);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onUpdateMotd(motdDraft);
            }}
            placeholder="&aWelcome to &bMy Server"
            className="flex-1 h-7 px-2 rounded-md bg-[#11141c] border border-[#262b38] focus:border-[#4f7cff] focus:outline-none text-[11px] font-mono text-slate-200 min-w-0"
          />
        </div>
        {colorPickerOpen && (
          <div className="flex flex-wrap gap-1 p-1.5 rounded-md bg-[#11141c] border border-[#262b38]">
            {MC_PALETTE.map((c) => (
              <button
                key={c.code}
                type="button"
                onClick={() => {
                  const next = `${motdDraft}${c.code}`;
                  setMotdDraft(next);
                  onUpdateMotd(next);
                }}
                className="px-1.5 py-0.5 rounded bg-[#1a1f2c] hover:bg-[#252c3f] text-[10px] font-mono border border-[#262b38]"
                style={{ color: c.hex }}
                title={c.label}
              >
                {c.code}
              </button>
            ))}
          </div>
        )}
        <div className="px-2 py-1 rounded bg-[#0c0e14] border border-[#202534] text-[11px] font-mono truncate">
          {motdSegments.length === 0 ? (
            <span className="text-slate-600">MOTD preview</span>
          ) : (
            motdSegments.map((seg, idx) => (
              <span
                key={idx}
                style={{
                  color: seg.color,
                  fontWeight: seg.bold ? 700 : 400,
                  fontStyle: seg.italic ? 'italic' : 'normal',
                  textDecoration: [seg.underline ? 'underline' : '', seg.strikethrough ? 'line-through' : ''].filter(Boolean).join(' ') || 'none',
                }}
              >
                {seg.text}
              </span>
            ))
          )}
        </div>
      </div>

      {/* UPnP toggle + Easy Address */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
        <div className="rounded-lg bg-[#11141c] border border-[#262b38] px-2.5 py-1.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-medium text-slate-300 flex items-center gap-1 truncate">
              <Router className="w-3 h-3 text-emerald-400 shrink-0" />
              Open router auto
            </div>
            <button
              type="button"
              onClick={onTestRouter}
              disabled={routerTesting}
              className="text-[10px] text-[#6d94ff] hover:underline disabled:opacity-50"
            >
              {routerTesting ? 'Testing UPnP...' : 'Test my router'}
            </button>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={server.upnpEnabled}
            onClick={() => onToggleUpnp(!server.upnpEnabled)}
            className={`relative w-8 h-[18px] rounded-full transition-colors shrink-0 ${
              server.upnpEnabled ? 'bg-emerald-500' : 'bg-[#2b3245]'
            }`}
          >
            <span
              className={`absolute top-[2px] w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                server.upnpEnabled ? 'left-[16px]' : 'left-[2px]'
              }`}
            />
          </button>
        </div>

        <div className="rounded-lg bg-[#11141c] border border-[#262b38] px-2.5 py-1.5 space-y-0.5 min-w-0">
          <div className="text-[10px] font-medium text-slate-400 flex items-center gap-1 truncate">
            <Globe2 className="w-3 h-3 text-indigo-400 shrink-0" />
            Easy Address (Free)
          </div>
          <input
            type="text"
            value={easyDraft}
            onChange={(e) => setEasyDraft(e.target.value)}
            onBlur={() => {
              if (easyDraft !== (server.easyAddress || '')) onUpdateEasyAddress(easyDraft.trim());
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onUpdateEasyAddress(easyDraft.trim());
            }}
            placeholder="play.example.com"
            className="w-full bg-transparent text-[11px] font-mono text-slate-200 placeholder:text-slate-600 focus:outline-none"
          />
        </div>
      </div>
    </section>
  );
}
