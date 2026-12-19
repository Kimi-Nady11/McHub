import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Clock } from 'lucide-react';
import type { PlayerSession } from '../../types/server';
import { formatClock, formatPlaytime } from '../../utils/format';

interface EngagementTabProps {
  sessions: PlayerSession[];
  hourlyActivity: Array<{ hour: number; count: number }>;
}

export function EngagementTab({ sessions, hourlyActivity }: EngagementTabProps) {
  const hasHeatmap = hourlyActivity.some((h) => h.count > 0);
  const maxHeat = Math.max(1, ...hourlyActivity.map((h) => h.count));

  if (sessions.length === 0 && !hasHeatmap) {
    return (
      <div className="h-full rounded-lg bg-[#11141c] border border-[#262b38] flex flex-col items-center justify-center text-center p-6 gap-2">
        <Clock className="w-8 h-8 text-slate-700" />
        <div className="text-xs font-medium text-slate-300">Waiting for player session data</div>
        <div className="text-[11px] text-slate-500 max-w-md">
          Session durations and the 24-hour activity heatmap are calculated strictly from recorded join/leave and chat timestamps — never pre-populated fakes.
        </div>
      </div>
    );
  }

  const chartData = sessions.slice(-16).map((s, i) => ({
    label: `${s.player} #${i + 1}`,
    minutes: Math.max(1, Math.round(s.durationMs / 60000)),
  }));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 h-full min-h-0">
      <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 flex flex-col gap-2 min-h-[200px]">
        <div className="text-xs font-semibold text-white">Recent Session Durations (min)</div>
        <div className="flex-1 min-h-[140px]">
          {chartData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-slate-500">No completed sessions yet.</div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="#202534" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" stroke="#64748b" fontSize={10} tickLine={false} axisLine={false} />
                <YAxis stroke="#64748b" fontSize={10} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={{ backgroundColor: '#161922', border: '1px solid #262b38', borderRadius: 8, fontSize: 11 }} />
                <Bar dataKey="minutes" fill="#10b981" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 flex flex-col gap-3 min-h-0 overflow-y-auto">
        <div className="text-xs font-semibold text-white">24-Hour Peak Activity Heatmap</div>
        <div className="grid grid-cols-12 gap-1">
          {hourlyActivity.map((h) => {
            const alpha = h.count === 0 ? 0.08 : 0.2 + (h.count / maxHeat) * 0.8;
            return (
              <div
                key={h.hour}
                className="aspect-square rounded flex flex-col items-center justify-center text-[9px] font-mono border border-[#262b38]"
                style={{ backgroundColor: `rgba(79, 124, 255, ${alpha.toFixed(2)})` }}
                title={`${String(h.hour).padStart(2, '0')}:00 — ${h.count} events`}
              >
                <span className="text-slate-200">{h.hour}</span>
                {h.count > 0 && <span className="text-[8px] text-white/90">{h.count}</span>}
              </div>
            );
          })}
        </div>

        <div className="space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Latest Sessions</div>
          {sessions.slice(-8).reverse().map((s, i) => (
            <div key={`${s.player}-${s.startAt}-${i}`} className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-[#161922] border border-[#202534]">
              <span className="font-medium text-white">{s.player}</span>
              <span className="font-mono text-slate-400">
                {formatClock(s.startAt)} → {s.active ? 'now' : formatClock(s.endAt)} ({formatPlaytime(s.durationMs / 60000)})
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
