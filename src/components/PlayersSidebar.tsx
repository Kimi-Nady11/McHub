import { useEffect, useRef, useState } from 'react';
import {
  Ban,
  ChevronDown,
  Columns3,
  FlaskConical,
  FolderPlus,
  MoreHorizontal,
  RefreshCw,
  Shield,
  Trash2,
  UserMinus,
  Users,
} from 'lucide-react';
import type { IndexedPlayer } from '../types/server';
import { formatPlaytime } from '../utils/format';

interface PlayersSidebarProps {
  onlineNames: string[];
  indexedPlayers: IndexedPlayer[];
  maxPlayers: number;
  serverOnline: boolean;
  onRefresh: () => void;
  onPlayerAction: (player: string, action: 'op' | 'kick' | 'whitelist' | 'ban') => void;
  onSimulateJoin: () => void;
  onSimulateChat: () => void;
  onClearSimulated: () => void;
  hasSimulatedData: boolean;
  onOpenCreateWorld: () => void;
  onOpenDeleteWorlds: () => void;
  onOpenDeleteServer: () => void;
}

export function PlayersSidebar({
  onlineNames,
  indexedPlayers,
  maxPlayers,
  serverOnline,
  onRefresh,
  onPlayerAction,
  onSimulateJoin,
  onSimulateChat,
  onClearSimulated,
  hasSimulatedData,
  onOpenCreateWorld,
  onOpenDeleteWorlds,
  onOpenDeleteServer,
}: PlayersSidebarProps) {
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [showPlaytime, setShowPlaytime] = useState(true);
  const [showStatus, setShowStatus] = useState(true);
  const [detailedMode, setDetailedMode] = useState(false);
  const colRef = useRef<HTMLDivElement>(null);
  const actRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (colRef.current && !colRef.current.contains(e.target as Node)) setColumnsOpen(false);
      if (actRef.current && !actRef.current.contains(e.target as Node)) setActionsOpen(false);
    };
    window.addEventListener('mousedown', onDoc);
    return () => window.removeEventListener('mousedown', onDoc);
  }, []);

  // Merge online RCON names with indexed players
  const byName = new Map<string, IndexedPlayer>();
  for (const p of indexedPlayers) byName.set(p.name, p);
  const rows: IndexedPlayer[] = [];
  for (const name of onlineNames) {
    const existing = byName.get(name);
    rows.push(
      existing
        ? { ...existing, online: true }
        : {
            name,
            uuid: null,
            firstSeen: Date.now(),
            lastSeen: Date.now(),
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
            currentSessionStart: null,
          },
    );
    byName.delete(name);
  }
  if (detailedMode) {
    for (const p of byName.values()) rows.push(p);
  }

  return (
    <aside className="rounded-xl bg-[#161922] border border-[#262b38] flex flex-col min-h-0 overflow-hidden">
      {/* Header */}
      <div className="p-3 border-b border-[#262b38] space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Users className="w-4 h-4 text-[#4f7cff] shrink-0" />
            <h2 className="text-[13px] font-semibold text-white truncate">Connected Players</h2>
          </div>
          <span className="px-2 py-0.5 rounded-md bg-[#11141c] border border-[#262b38] text-[11px] font-mono font-semibold text-slate-200 shrink-0">
            {onlineNames.length} / {maxPlayers}
          </span>
        </div>

        {/* Toolbar */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={onRefresh}
            className="h-7 px-2 rounded-md bg-[#11141c] hover:bg-[#1c2130] border border-[#262b38] text-[11px] text-slate-300 inline-flex items-center gap-1"
            title="Query live RCON player list"
          >
            <RefreshCw className="w-3 h-3" />
          </button>

          <div className="relative" ref={colRef}>
            <button
              type="button"
              onClick={() => setColumnsOpen((o) => !o)}
              className="h-7 px-2 rounded-md bg-[#11141c] hover:bg-[#1c2130] border border-[#262b38] text-[11px] text-slate-300 inline-flex items-center gap-1"
            >
              <Columns3 className="w-3 h-3" />
              Columns
            </button>
            {columnsOpen && (
              <div className="absolute left-0 top-8 z-40 w-44 rounded-lg bg-[#161922] border border-[#262b38] shadow-xl p-2 space-y-1.5 text-xs">
                <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                  <input type="checkbox" checked={showPlaytime} onChange={(e) => setShowPlaytime(e.target.checked)} className="accent-[#4f7cff]" />
                  Show playtime
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                  <input type="checkbox" checked={showStatus} onChange={(e) => setShowStatus(e.target.checked)} className="accent-[#4f7cff]" />
                  Show status dot
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                  <input type="checkbox" checked={detailedMode} onChange={(e) => setDetailedMode(e.target.checked)} className="accent-[#4f7cff]" />
                  Include offline history
                </label>
              </div>
            )}
          </div>

          <div className="relative ml-auto" ref={actRef}>
            <button
              type="button"
              onClick={() => setActionsOpen((o) => !o)}
              className="h-7 px-2 rounded-md bg-[#11141c] hover:bg-[#1c2130] border border-[#262b38] text-[11px] text-slate-200 inline-flex items-center gap-1"
            >
              <MoreHorizontal className="w-3 h-3" />
              Actions...
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>
            {actionsOpen && (
              <div className="absolute right-0 top-8 z-40 w-56 rounded-lg bg-[#161922] border border-[#262b38] shadow-2xl p-1.5 space-y-1 text-xs">
                <div className="px-2 py-1 text-[10px] uppercase tracking-wider font-semibold text-amber-300 flex items-center gap-1">
                  <FlaskConical className="w-3 h-3" />
                  Opt-in QA Simulation
                </div>
                <button
                  type="button"
                  onClick={() => { setActionsOpen(false); onSimulateJoin(); }}
                  className="w-full px-2 py-1.5 rounded text-left hover:bg-amber-500/15 text-amber-200 flex items-center justify-between"
                >
                  <span>Simulate Join</span>
                  <span className="text-[9px] font-bold px-1 rounded bg-amber-500/20">TEST</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setActionsOpen(false); onSimulateChat(); }}
                  className="w-full px-2 py-1.5 rounded text-left hover:bg-amber-500/15 text-amber-200 flex items-center justify-between"
                >
                  <span>Simulate Chat Message</span>
                  <span className="text-[9px] font-bold px-1 rounded bg-amber-500/20">TEST</span>
                </button>
                {hasSimulatedData && (
                  <button
                    type="button"
                    onClick={() => { setActionsOpen(false); onClearSimulated(); }}
                    className="w-full px-2 py-1.5 rounded text-left hover:bg-rose-500/15 text-rose-300 border-t border-[#262b38] mt-1 pt-1.5"
                  >
                    Clear Simulated Test Data
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Player List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5 min-h-0">
        {rows.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 py-6 gap-2">
            <Users className="w-8 h-8 text-slate-600" />
            <div className="text-xs font-medium text-slate-300">
              {serverOnline ? 'No players online' : 'Server is offline'}
            </div>
            <div className="text-[11px] text-slate-500">
              {serverOnline
                ? 'Live players appear here from logs/latest.log and RCON list queries.'
                : 'Start the server to track real connected players.'}
            </div>
          </div>
        ) : (
          rows.map((p) => (
            <div
              key={p.name}
              className={`rounded-lg border px-2.5 py-2 flex flex-col gap-1.5 ${
                p.simulated ? 'bg-amber-500/10 border-amber-500/35' : 'bg-[#11141c] border-[#262b38]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  {showStatus && (
                    <span className={`w-2 h-2 rounded-full shrink-0 ${p.online ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                  )}
                  <span className="text-xs font-semibold text-white truncate">{p.name}</span>
                  {p.simulated && (
                    <span className="px-1 py-0 rounded bg-amber-500/25 text-amber-200 text-[9px] font-bold shrink-0">
                      SIM
                    </span>
                  )}
                </div>
                {showPlaytime && (
                  <span className="text-[10px] font-mono text-slate-400 shrink-0">
                    {formatPlaytime(p.playtimeMinutes)}
                  </span>
                )}
              </div>

              {p.online && !p.simulated && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onPlayerAction(p.name, 'op')}
                    className="h-5 px-1.5 rounded bg-[#1a1f2c] hover:bg-indigo-500/25 text-[10px] text-indigo-300 inline-flex items-center gap-0.5"
                    title="Grant Operator"
                  >
                    <Shield className="w-2.5 h-2.5" /> OP
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayerAction(p.name, 'kick')}
                    className="h-5 px-1.5 rounded bg-[#1a1f2c] hover:bg-amber-500/25 text-[10px] text-amber-300 inline-flex items-center gap-0.5"
                    title="Kick player"
                  >
                    <UserMinus className="w-2.5 h-2.5" /> Kick
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayerAction(p.name, 'ban')}
                    className="h-5 px-1.5 rounded bg-[#1a1f2c] hover:bg-rose-500/25 text-[10px] text-rose-300 inline-flex items-center gap-0.5"
                    title="Ban player"
                  >
                    <Ban className="w-2.5 h-2.5" /> Ban
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Pinned Bottom Action Buttons */}
      <div className="p-2.5 border-t border-[#262b38] bg-[#131620] space-y-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenCreateWorld}
          className="w-full h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          Create/Import a World
        </button>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onOpenDeleteWorlds}
            className="h-8 px-2 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-amber-300 text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors"
          >
            <Trash2 className="w-3 h-3" />
            Delete Worlds...
          </button>
          <button
            type="button"
            onClick={onOpenDeleteServer}
            className="h-8 px-2 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-300 text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors"
          >
            <Trash2 className="w-3 h-3" />
            Delete Server
          </button>
        </div>
      </div>
    </aside>
  );
}
