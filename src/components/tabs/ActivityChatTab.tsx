import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { MessageSquare, Send, TrendingUp } from 'lucide-react';
import type { ActivityEvent, ChartPoint, ServerProfile, Timeframe } from '../../types/server';
import { formatClock, timeframeToMs } from '../../utils/format';

interface ActivityChatTabProps {
  server: ServerProfile;
  events: ActivityEvent[];
  chartPoints: ChartPoint[];
  onSendChat: (message: string) => void;
}

const TIMEFRAMES: Timeframe[] = ['1H', '6H', '24H', '7D', '30D', 'All'];
type MetricKey = 'online' | 'peakOnline' | 'tps' | 'ramMb';

export function ActivityChatTab({ server, events, chartPoints, onSendChat }: ActivityChatTabProps) {
  const [filter, setFilter] = useState<'all' | 'chat' | 'players' | 'system' | 'sim'>('all');
  const [chatInput, setChatInput] = useState('');
  const [timeframe, setTimeframe] = useState<Timeframe>('1H');
  const [metric, setMetric] = useState<MetricKey>('online');

  const filteredEvents = useMemo(() => {
    const out = events.filter((ev) => {
      if (filter === 'all') return true;
      if (filter === 'sim') return Boolean(ev.simulated);
      if (filter === 'chat') return ev.type === 'chat';
      if (filter === 'players') return ev.type === 'join' || ev.type === 'leave' || ev.type === 'advancement' || ev.type === 'death';
      return ev.type === 'server' || ev.type === 'command' || ev.type === 'warn' || ev.type === 'error';
    });
    return out.slice(-150).reverse();
  }, [events, filter]);

  const sessionStart = server.runtime.sessionStartedAt;
  const scopedPoints = useMemo(() => {
    const now = Date.now();
    const span = timeframeToMs(timeframe);
    const minTs = timeframe === 'All' ? (sessionStart || 0) : Math.max(sessionStart || 0, now - span);
    return chartPoints.filter((p) => p.ts >= minTs);
  }, [chartPoints, timeframe, sessionStart]);

  const peakOnline = useMemo(() => {
    if (scopedPoints.length === 0) return 0;
    return Math.max(...scopedPoints.map((p) => p.peakOnline));
  }, [scopedPoints]);

  const metricColor =
    metric === 'online' ? '#4f7cff' : metric === 'peakOnline' ? '#10b981' : metric === 'tps' ? '#22d3ee' : '#f59e0b';

  const handleChat = () => {
    const msg = chatInput.trim();
    if (!msg) return;
    onSendChat(msg);
    setChatInput('');
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(300px,0.95fr)_minmax(0,1.45fr)] gap-3 h-full min-h-0">
      {/* Left: Activity & Chat Timeline */}
      <div className="rounded-lg bg-[#11141c] border border-[#262b38] flex flex-col min-h-0 overflow-hidden">
        <div className="px-3 py-2 border-b border-[#262b38] flex flex-wrap items-center justify-between gap-1.5 shrink-0">
          <div className="flex items-center gap-1.5">
            <MessageSquare className="w-3.5 h-3.5 text-[#4f7cff]" />
            <span className="text-xs font-semibold text-white">Timeline &amp; Chat</span>
          </div>
          <div className="flex items-center gap-1 flex-wrap">
            {(['all', 'chat', 'players', 'system', 'sim'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`px-2 py-0.5 rounded text-[10px] font-medium capitalize transition-colors ${
                  filter === k ? 'bg-[#4f7cff] text-white' : 'bg-[#161922] text-slate-400 hover:text-white'
                }`}
              >
                {k === 'sim' ? 'Simulated' : k}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5 min-h-[180px]">
          {filteredEvents.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8 gap-1.5">
              <MessageSquare className="w-7 h-7 text-slate-700" />
              <div className="text-xs font-medium text-slate-400">No recorded events yet</div>
              <div className="text-[11px] text-slate-500 max-w-[260px]">
                Joins, leaves, chat, advancements, and warnings parsed from <code className="text-slate-400">logs/latest.log</code> appear here live.
              </div>
            </div>
          ) : (
            filteredEvents.map((ev) => (
              <div
                key={ev.id}
                className={`px-2.5 py-1.5 rounded-md border text-[11px] flex items-start gap-2 ${
                  ev.simulated
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-100'
                    : ev.type === 'error'
                      ? 'bg-rose-500/10 border-rose-500/25 text-rose-200'
                      : ev.type === 'warn'
                        ? 'bg-amber-500/5 border-amber-500/20 text-amber-200'
                        : 'bg-[#161922] border-[#222836] text-slate-200'
                }`}
              >
                <span className="text-[10px] font-mono text-slate-500 shrink-0 mt-0.5">{formatClock(ev.ts)}</span>
                <div className="min-w-0 flex-1 break-words">
                  {ev.simulated && (
                    <span className="px-1 mr-1.5 rounded bg-amber-500/25 text-amber-200 text-[9px] font-bold">
                      SIM
                    </span>
                  )}
                  {ev.type === 'chat' && ev.player ? (
                    <>
                      <span className="font-semibold text-indigo-300">&lt;{ev.player}&gt;</span> {ev.message}
                    </>
                  ) : (
                    <>
                      {ev.player && <span className="font-semibold text-emerald-300 mr-1">{ev.player}</span>}
                      <span>{ev.type === 'join' || ev.type === 'leave' ? ev.message.replace(ev.player || '', '').trim() : ev.message}</span>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="p-2 border-t border-[#262b38] flex gap-1.5 shrink-0">
          <input
            type="text"
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleChat()}
            placeholder="Broadcast chat via /say..."
            className="flex-1 h-8 px-2.5 rounded-lg bg-[#161922] border border-[#262b38] focus:border-[#4f7cff] focus:outline-none text-xs text-white placeholder:text-slate-600"
          />
          <button
            type="button"
            onClick={handleChat}
            className="h-8 px-3 rounded-lg bg-[#4f7cff] hover:bg-[#3f6ef0] text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
          >
            <Send className="w-3 h-3" />
            Send
          </button>
        </div>
      </div>

      {/* Right: Live Session Metrics Chart (strictly from sessionStartedAt) */}
      <div className="flex flex-col gap-2.5 min-h-0">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 shrink-0">
          <div className="rounded-lg bg-[#11141c] border border-[#262b38] px-3 py-2">
            <div className="text-[10px] text-slate-500 uppercase tracking-wider">Online Now</div>
            <div className="text-lg font-mono font-bold text-white">{server.runtime.onlinePlayers.length}</div>
          </div>
          <div className="rounded-lg bg-[#11141c] border border-[#262b38] px-3 py-2">
            <div className="text-[10px] text-slate-500 uppercase tracking-wider">Peak Online</div>
            <div className="text-lg font-mono font-bold text-emerald-400">{peakOnline}</div>
          </div>
          <div className="rounded-lg bg-[#11141c] border border-[#262b38] px-3 py-2">
            <div className="text-[10px] text-slate-500 uppercase tracking-wider">Session Start</div>
            <div className="text-xs font-mono font-semibold text-slate-200 mt-1">{sessionStart ? formatClock(sessionStart) : 'Not started'}</div>
          </div>
          <div className="rounded-lg bg-[#11141c] border border-[#262b38] px-3 py-2">
            <div className="text-[10px] text-slate-500 uppercase tracking-wider">Recorded Pts</div>
            <div className="text-lg font-mono font-bold text-indigo-300">{scopedPoints.length}</div>
          </div>
        </div>

        <div className="flex-1 rounded-lg bg-[#11141c] border border-[#262b38] p-3 flex flex-col gap-2 min-h-[220px]">
          <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1 flex-wrap">
              {([
                { key: 'online', label: 'Online' },
                { key: 'peakOnline', label: 'Peak Online' },
                { key: 'tps', label: 'TPS' },
                { key: 'ramMb', label: 'RAM (MB)' },
              ] as const).map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setMetric(m.key)}
                  className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${
                    metric === m.key
                      ? 'bg-[#1c2130] border-[#4f7cff] text-white'
                      : 'bg-transparent border-[#262b38] text-slate-400 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                    timeframe === tf ? 'bg-[#4f7cff] text-white' : 'bg-[#161922] text-slate-400 hover:text-white'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-[160px]">
            {scopedPoints.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-1.5">
                <TrendingUp className="w-8 h-8 text-slate-700" />
                <div className="text-xs font-medium text-slate-400">
                  {sessionStart ? 'Collecting live telemetry from session start...' : 'Waiting for server launch'}
                </div>
                <div className="text-[11px] text-slate-500 max-w-sm">
                  Charts initialize at <code className="text-slate-400">sessionStartedAt</code> with zero pre-seeded historical data.
                </div>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={scopedPoints} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="mchubMetricGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={metricColor} stopOpacity={0.35} />
                      <stop offset="95%" stopColor={metricColor} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#202534" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" stroke="#64748b" fontSize={10} tickLine={false} axisLine={false} />
                  <YAxis stroke="#64748b" fontSize={10} tickLine={false} axisLine={false} allowDecimals={metric === 'tps'} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#161922',
                      border: '1px solid #262b38',
                      borderRadius: '8px',
                      fontSize: '11px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey={metric}
                    stroke={metricColor}
                    strokeWidth={2}
                    fill="url(#mchubMetricGrad)"
                    isAnimationActive={false}
                    connectNulls
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
