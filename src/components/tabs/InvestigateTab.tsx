import { useMemo, useState } from 'react';
import { FileSearch, Search } from 'lucide-react';
import type { ActivityEvent } from '../../types/server';
import { formatClock } from '../../utils/format';

interface InvestigateTabProps {
  events: ActivityEvent[];
}

export function InvestigateTab({ events }: InvestigateTabProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | 'command' | 'warn' | 'error' | 'death'>('all');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events
      .filter((ev) => {
        if (category !== 'all' && ev.type !== category) return false;
        if (category === 'all' && !['command', 'warn', 'error', 'death', 'server'].includes(ev.type)) return false;
        if (q && !`${ev.player || ''} ${ev.message} ${ev.source || ''}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .slice(-200)
      .reverse();
  }, [events, query, category]);

  return (
    <div className="h-full flex flex-col gap-2.5 min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(['all', 'command', 'warn', 'error', 'death'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setCategory(k)}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-medium capitalize border ${
                category === k
                  ? 'bg-[#4f7cff] border-[#4f7cff] text-white'
                  : 'bg-[#11141c] border-[#262b38] text-slate-400 hover:text-white'
              }`}
            >
              {k === 'all' ? 'All Audit' : k}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search player, command, error..."
            className="h-7 w-56 pl-8 pr-2.5 rounded-lg bg-[#11141c] border border-[#262b38] focus:border-[#4f7cff] focus:outline-none text-xs text-white"
          />
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="flex-1 rounded-lg bg-[#11141c] border border-[#262b38] flex flex-col items-center justify-center text-center p-6 gap-2">
          <FileSearch className="w-8 h-8 text-slate-700" />
          <div className="text-xs font-medium text-slate-300">No matching audit entries</div>
          <div className="text-[11px] text-slate-500 max-w-md">
            Issued commands, warnings, errors, and player deaths parsed from <code className="text-slate-400">logs/latest.log</code> appear here.
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto rounded-lg bg-[#11141c] border border-[#262b38] divide-y divide-[#202534] min-h-0">
          {rows.map((ev) => (
            <div key={ev.id} className="px-3 py-2 flex items-start gap-2.5 text-xs">
              <span className="text-[10px] font-mono text-slate-500 shrink-0 mt-0.5">{formatClock(ev.ts)}</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase shrink-0 ${
                  ev.type === 'error'
                    ? 'bg-rose-500/20 text-rose-300'
                    : ev.type === 'warn'
                      ? 'bg-amber-500/20 text-amber-300'
                      : ev.type === 'command'
                        ? 'bg-indigo-500/20 text-indigo-300'
                        : 'bg-slate-500/20 text-slate-300'
                }`}
              >
                {ev.type}
              </span>
              <div className="min-w-0 flex-1 break-words font-mono text-[11px] text-slate-200">
                {ev.player && <span className="text-emerald-300 font-semibold mr-1.5">{ev.player}:</span>}
                {ev.message}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
