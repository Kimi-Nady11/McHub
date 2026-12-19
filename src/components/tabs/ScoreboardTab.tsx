import { useMemo, useState } from 'react';
import { ArrowUpDown, Download, Trophy } from 'lucide-react';
import type { IndexedPlayer } from '../../types/server';
import { formatPlaytime, formatRelative } from '../../utils/format';

interface ScoreboardTabProps {
  players: IndexedPlayer[];
}

type SortKey =
  | 'playtimeMinutes'
  | 'sessions'
  | 'blocksMined'
  | 'blocksPlaced'
  | 'mobKills'
  | 'playerKills'
  | 'deaths'
  | 'advancements'
  | 'chatCount';

export function ScoreboardTab({ players }: ScoreboardTabProps) {
  const [sortKey, setSortKey] = useState<SortKey>('playtimeMinutes');
  const [desc, setDesc] = useState(true);

  const sorted = useMemo(() => {
    return [...players].sort((a, b) => {
      const diff = (a[sortKey] || 0) - (b[sortKey] || 0);
      return desc ? -diff : diff;
    });
  }, [players, sortKey, desc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setDesc((d) => !d);
    else {
      setSortKey(key);
      setDesc(true);
    }
  };

  const exportCsv = () => {
    const headers = [
      'Player',
      'Status',
      'PlaytimeMin',
      'Sessions',
      'BlocksMined',
      'BlocksPlaced',
      'MobsKilled',
      'Kills',
      'Deaths',
      'Advancements',
      'Chat',
      'Simulated',
    ];
    const rows = sorted.map((p) => [
      p.name,
      p.online ? 'online' : 'offline',
      p.playtimeMinutes,
      p.sessions,
      p.blocksMined || 0,
      p.blocksPlaced || 0,
      p.mobKills || 0,
      p.playerKills || 0,
      p.deaths || 0,
      p.advancements || 0,
      p.chatCount || 0,
      p.simulated ? 'yes' : 'no',
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mchub-scoreboard.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full flex flex-col gap-2.5 min-h-0">
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <Trophy className="w-4 h-4 text-amber-400" />
          <h3 className="text-xs font-semibold text-white">Scoreboard (Live Logs + World Stats)</h3>
        </div>
        <button
          type="button"
          disabled={sorted.length === 0}
          onClick={exportCsv}
          className="h-7 px-2.5 rounded-lg bg-[#11141c] hover:bg-[#1c2130] border border-[#262b38] disabled:opacity-40 text-[11px] font-medium text-slate-200 inline-flex items-center gap-1.5"
        >
          <Download className="w-3 h-3" />
          Export CSV
        </button>
      </div>

      {sorted.length === 0 ? (
        <div className="flex-1 rounded-lg bg-[#11141c] border border-[#262b38] flex flex-col items-center justify-center text-center p-6 gap-2">
          <Trophy className="w-8 h-8 text-slate-700" />
          <div className="text-xs font-medium text-slate-300">No player records indexed yet</div>
          <div className="text-[11px] text-slate-500 max-w-md">
            Stats sync from <code className="text-slate-400">world/players/stats/</code> (MC 26.x), <code className="text-slate-400">world/stats/</code>, and live <code className="text-slate-400">logs/latest.log</code>.
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-auto rounded-lg bg-[#11141c] border border-[#262b38]">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="sticky top-0 bg-[#161922] border-b border-[#262b38] text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-2.5 py-2">#</th>
                <th className="px-2.5 py-2">Player</th>
                {([
                  ['playtimeMinutes', 'Playtime'],
                  ['sessions', 'Sessions'],
                  ['blocksMined', 'Mined'],
                  ['blocksPlaced', 'Placed'],
                  ['mobKills', 'Mobs Killed'],
                  ['playerKills', 'Kills'],
                  ['deaths', 'Deaths'],
                  ['advancements', 'Advancements'],
                  ['chatCount', 'Chat'],
                ] as const).map(([key, label]) => (
                  <th key={key} className="px-2.5 py-2">
                    <button
                      type="button"
                      onClick={() => toggleSort(key)}
                      className={`inline-flex items-center gap-1 hover:text-white ${sortKey === key ? 'text-white' : ''}`}
                    >
                      {label}
                      <ArrowUpDown className="w-3 h-3 opacity-60" />
                    </button>
                  </th>
                ))}
                <th className="px-2.5 py-2">Last Seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#202534]">
              {sorted.map((p, idx) => (
                <tr key={p.name} className="hover:bg-[#161922]">
                  <td className="px-2.5 py-2 font-mono text-slate-500">{idx + 1}</td>
                  <td className="px-2.5 py-2 font-semibold text-white">
                    <span className="inline-flex items-center gap-1.5">
                      <span className={`w-1.5 h-1.5 rounded-full ${p.online ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                      {p.name}
                      {p.simulated && <span className="px-1 rounded bg-amber-500/25 text-amber-200 text-[9px]">SIM</span>}
                    </span>
                  </td>
                  <td className="px-2.5 py-2 font-mono text-emerald-300">{formatPlaytime(p.playtimeMinutes)}</td>
                  <td className="px-2.5 py-2 font-mono text-slate-300">{p.sessions}</td>
                  <td className="px-2.5 py-2 font-mono text-sky-300">{(p.blocksMined || 0).toLocaleString()}</td>
                  <td className="px-2.5 py-2 font-mono text-teal-300">{(p.blocksPlaced || 0).toLocaleString()}</td>
                  <td className="px-2.5 py-2 font-mono text-orange-300">{(p.mobKills || 0).toLocaleString()}</td>
                  <td className="px-2.5 py-2 font-mono text-rose-300">{(p.playerKills || 0).toLocaleString()}</td>
                  <td className="px-2.5 py-2 font-mono text-rose-400">{(p.deaths || 0).toLocaleString()}</td>
                  <td className="px-2.5 py-2 font-mono text-amber-300">{(p.advancements || 0).toLocaleString()}</td>
                  <td className="px-2.5 py-2 font-mono text-indigo-300">{(p.chatCount || 0).toLocaleString()}</td>
                  <td className="px-2.5 py-2 text-slate-400">{p.online ? 'Online' : formatRelative(p.lastSeen)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
