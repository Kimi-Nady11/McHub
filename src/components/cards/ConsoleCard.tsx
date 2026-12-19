import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Filter,
  FolderOpen,
  Network,
  Search,
  Send,
  Settings2,
  Terminal,
  Trash2,
  Webhook,
} from 'lucide-react';
import type { LogEntry } from '../../types/server';
import { formatClock, isBackgroundNoiseLog } from '../../utils/format';

export const MAX_CONSOLE_LINES = 800;

interface ConsoleCardProps {
  logs: LogEntry[];
  onClearLogs: () => void;
  onSendCommand: (command: string) => void;
  onOpenSideModal: (tool: 'webhook' | 'files' | 'ports' | 'logSettings') => void;
  serverOnline: boolean;
}

const QUICK_COMMANDS = [
  'list',
  'tps',
  'save-all flush',
  'say ',
  'time set day',
  'weather clear',
  'whitelist list',
  'op ',
  'kick ',
  'help',
];

export function ConsoleCard({
  logs,
  onClearLogs,
  onSendCommand,
  onOpenSideModal,
  serverOnline,
}: ConsoleCardProps) {
  const [command, setCommand] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [search, setSearch] = useState('');
  const [hideNoise, setHideNoise] = useState(true);
  const [autoScroll, setAutoScroll] = useState(true);
  const viewportRef = useRef<HTMLDivElement>(null);

  const { visibleLogs, hiddenCount } = useMemo(() => {
    const q = search.trim().toLowerCase();
    let hidden = 0;
    const out: LogEntry[] = [];
    for (const line of logs) {
      if (hideNoise && isBackgroundNoiseLog(line.raw || line.message)) {
        hidden += 1;
        continue;
      }
      if (q && !`${line.source} ${line.message} ${line.raw}`.toLowerCase().includes(q)) {
        continue;
      }
      out.push(line);
    }
    return { visibleLogs: out, hiddenCount: hidden };
  }, [logs, hideNoise, search]);

  useEffect(() => {
    if (autoScroll && viewportRef.current) {
      viewportRef.current.scrollTop = viewportRef.current.scrollHeight;
    }
  }, [visibleLogs.length, autoScroll]);

  const handleSubmit = () => {
    const trimmed = command.trim();
    if (!trimmed) return;
    setHistory((prev) => [trimmed, ...prev.filter((c) => c !== trimmed)].slice(0, 40));
    setHistoryIdx(-1);
    onSendCommand(trimmed);
    setCommand('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleSubmit();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length === 0) return;
      const next = Math.min(history.length - 1, historyIdx + 1);
      setHistoryIdx(next);
      setCommand(history[next]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        setCommand('');
        return;
      }
      const next = historyIdx - 1;
      setHistoryIdx(next);
      setCommand(history[next]);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const prefix = command.toLowerCase();
      if (!prefix) return;
      const hit = QUICK_COMMANDS.find((c) => c.startsWith(prefix) && c !== command);
      if (hit) setCommand(hit);
    }
  };

  return (
    <section className="rounded-xl bg-[#161922] border border-[#262b38] overflow-hidden flex min-w-0">
      {/* Mini left icon sidebar */}
      <aside className="w-9 bg-[#11141c] border-r border-[#262b38] flex flex-col items-center py-2 gap-1.5 shrink-0">
        <button
          type="button"
          className="w-7 h-7 rounded-md bg-[#4f7cff]/20 text-[#9bb4ff] flex items-center justify-center"
          title="Live Console & Logs"
        >
          <Terminal className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onClearLogs}
          className="w-7 h-7 rounded-md hover:bg-[#1c2130] text-slate-400 hover:text-rose-300 flex items-center justify-center"
          title="Clear console view (keeps logs/latest.log)"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onOpenSideModal('logSettings')}
          className="w-7 h-7 rounded-md hover:bg-[#1c2130] text-slate-400 hover:text-white flex items-center justify-center"
          title="Log settings"
        >
          <Settings2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onOpenSideModal('webhook')}
          className="w-7 h-7 rounded-md hover:bg-[#1c2130] text-slate-400 hover:text-indigo-300 flex items-center justify-center"
          title="Discord Webhook Relay"
        >
          <Webhook className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onOpenSideModal('files')}
          className="w-7 h-7 rounded-md hover:bg-[#1c2130] text-slate-400 hover:text-amber-300 flex items-center justify-center"
          title="Server File Browser"
        >
          <FolderOpen className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onOpenSideModal('ports')}
          className="w-7 h-7 rounded-md hover:bg-[#1c2130] text-slate-400 hover:text-emerald-300 flex items-center justify-center"
          title="Network Ports & Bindings"
        >
          <Network className="w-3.5 h-3.5" />
        </button>
      </aside>

      {/* Main Console Column */}
      <div className="flex-1 flex flex-col min-w-0 p-3 gap-2">
        {/* Non-overlapping flex header */}
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-[13px] font-semibold text-white truncate">Console &amp; Live Logs</h2>
            <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap shrink-0">
              {logs.length}/{MAX_CONSOLE_LINES} lines
              {hiddenCount > 0 && hideNoise ? ` · ${hiddenCount} hidden` : ''}
            </span>
          </div>

          <div className="flex items-center gap-1.5 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => setHideNoise((h) => !h)}
              className={`h-6 px-2 rounded text-[10px] font-medium border inline-flex items-center gap-1 whitespace-nowrap ${
                hideNoise
                  ? 'bg-[#4f7cff]/15 border-[#4f7cff]/40 text-[#9bb4ff]'
                  : 'bg-[#11141c] border-[#262b38] text-slate-400 hover:text-white'
              }`}
              title="Toggle background chunk/spam noise filter"
            >
              <Filter className="w-3 h-3 shrink-0" />
              {hideNoise ? 'Noise filtered' : 'All lines'}
            </button>

            <div className="relative flex items-center">
              <Search className="w-3 h-3 text-slate-500 absolute left-2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter..."
                className="w-24 sm:w-28 h-6 pl-6 pr-2 rounded bg-[#11141c] border border-[#262b38] focus:border-[#4f7cff] focus:outline-none text-[10px] text-slate-200 placeholder:text-slate-600"
              />
            </div>
          </div>
        </div>

        {/* Scrollable log viewer */}
        <div
          ref={viewportRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 36;
            setAutoScroll(atBottom);
          }}
          className="flex-1 min-h-[120px] max-h-[168px] overflow-y-auto overflow-x-auto rounded-lg bg-[#0c0e14] border border-[#202534] p-2 font-mono text-[10.5px] leading-[1.45] space-y-0.5 select-text"
        >
          {visibleLogs.length === 0 ? (
            <div className="h-full flex items-center justify-center text-slate-500 text-[11px] font-sans">
              {serverOnline
                ? 'Waiting for server log output...'
                : 'Server is offline. Start the server to stream real stdout/stderr & logs/latest.log.'}
            </div>
          ) : (
            visibleLogs.map((line) => {
              const lvl = String(line.level || 'INFO').toUpperCase();
              const msgColor =
                line.simulated
                  ? 'text-amber-200'
                  : lvl === 'ERROR' || lvl === 'FATAL' || line.stream === 'stderr'
                    ? 'text-rose-300'
                    : lvl === 'WARN'
                      ? 'text-amber-300'
                      : line.message.startsWith('[Mc Hub]')
                        ? 'text-emerald-300'
                        : line.message.startsWith('[RCON]')
                          ? 'text-indigo-300'
                          : 'text-slate-300';
              return (
                <div key={line.id} className="whitespace-pre-wrap break-all">
                  <span className="text-slate-600 mr-1.5">[{formatClock(line.ts)}]</span>
                  {line.simulated && (
                    <span className="px-1 py-0 mr-1.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold">
                      SIM
                    </span>
                  )}
                  <span className={`mr-1.5 ${lvl === 'ERROR' ? 'text-rose-400' : lvl === 'WARN' ? 'text-amber-400' : 'text-sky-400/80'}`}>
                    [{lvl}]
                  </span>
                  <span className={msgColor}>{line.message}</span>
                </div>
              );
            })
          )}
        </div>

        {/* Command Input */}
        <div className="flex items-center gap-1.5">
          <div className="flex-1 flex items-center h-8 rounded-lg bg-[#11141c] border border-[#262b38] focus-within:border-[#4f7cff] px-2.5 gap-1.5 min-w-0">
            <span className="text-xs font-mono text-emerald-400 select-none">&gt;</span>
            <input
              type="text"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Enter RCON / console command (Tab completes)..."
              className="flex-1 bg-transparent text-xs font-mono text-white placeholder:text-slate-600 focus:outline-none min-w-0"
            />
          </div>
          <button
            type="button"
            onClick={handleSubmit}
            className="h-8 px-3 rounded-lg bg-[#4f7cff] hover:bg-[#3f6ef0] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
          >
            <Send className="w-3 h-3" />
            Send
          </button>
        </div>
      </div>
    </section>
  );
}
