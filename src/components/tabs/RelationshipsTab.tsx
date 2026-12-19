import { useMemo } from 'react';
import { Network } from 'lucide-react';
import type { IndexedPlayer, RelationshipPair } from '../../types/server';

interface RelationshipsTabProps {
  players: IndexedPlayer[];
  relationships: RelationshipPair[];
}

export function RelationshipsTab({ players, relationships }: RelationshipsTabProps) {
  const layout = useMemo(() => {
    const names = Array.from(new Set(relationships.flatMap((r) => [r.source, r.target])));
    const cx = 260;
    const cy = 120;
    const radius = Math.min(92, Math.max(46, names.length * 14));
    const nodes = names.map((name, idx) => {
      const angle = (idx / Math.max(1, names.length)) * Math.PI * 2 - Math.PI / 2;
      return {
        name,
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
        online: players.some((p) => p.name === name && p.online),
      };
    });
    const byName = new Map(nodes.map((n) => [n.name, n]));
    return { nodes, byName };
  }, [players, relationships]);

  if (relationships.length === 0) {
    return (
      <div className="h-full rounded-lg bg-[#11141c] border border-[#262b38] flex flex-col items-center justify-center text-center p-6 gap-2">
        <Network className="w-8 h-8 text-slate-700" />
        <div className="text-xs font-medium text-slate-300">No overlapping co-play sessions yet</div>
        <div className="text-[11px] text-slate-500 max-w-md">
          When two or more players are online at the same time, Mc Hub automatically maps their real co-play network here.
        </div>
      </div>
    );
  }

  const maxOverlap = Math.max(1, ...relationships.map((r) => r.overlapMinutes));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_0.8fr] gap-3 h-full min-h-0">
      <div className="rounded-lg bg-[#0c0e14] border border-[#262b38] flex items-center justify-center p-2 min-h-[200px]">
        <svg viewBox="0 0 520 240" className="w-full h-full max-h-[250px]">
          {relationships.map((edge) => {
            const a = layout.byName.get(edge.source);
            const b = layout.byName.get(edge.target);
            if (!a || !b) return null;
            const sw = 1.5 + (edge.overlapMinutes / maxOverlap) * 4;
            return (
              <line
                key={`${edge.source}-${edge.target}`}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke="#4f7cff"
                strokeOpacity={0.55}
                strokeWidth={sw}
              />
            );
          })}
          {layout.nodes.map((node) => (
            <g key={node.name}>
              <circle
                cx={node.x}
                cy={node.y}
                r={18}
                fill="#161922"
                stroke={node.online ? '#10b981' : '#4f7cff'}
                strokeWidth={2}
              />
              <text x={node.x} y={node.y + 4} textAnchor="middle" fill="#e5e9f0" fontSize="9" fontWeight="600">
                {node.name.slice(0, 8)}
              </text>
            </g>
          ))}
        </svg>
      </div>

      <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 overflow-y-auto space-y-1.5">
        <div className="text-xs font-semibold text-white mb-2">Shared Sessions</div>
        {relationships.map((r) => (
          <div key={`${r.source}-${r.target}`} className="flex items-center justify-between px-2.5 py-2 rounded bg-[#161922] border border-[#202534] text-xs">
            <span className="text-slate-200 font-medium">
              {r.source} <span className="text-slate-500">↔</span> {r.target}
            </span>
            <span className="font-mono text-emerald-300 text-[11px]">
              {r.overlapMinutes}m ({r.encounters}×)
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
