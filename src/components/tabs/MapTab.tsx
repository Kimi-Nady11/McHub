import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Grid,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Trash2,
  User,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PlayerPosition, Waypoint, WorldRegions } from '../../types/server';
import { getBackend } from '../../services/backend';
import { formatBytes, formatRelative, makeId } from '../../utils/format';

interface MapTabProps {
  serverId: string;
  waypoints: Waypoint[];
  playerPositions: PlayerPosition[];
  onlineNames: string[];
  regions: WorldRegions;
  onRefreshMap: () => void;
  onSaveWaypoints: (waypoints: Waypoint[]) => void;
}

const REGION_BLOCKS = 512; // 1 Minecraft .mca region = 32x32 chunks = 512x512 blocks
// Module-level tile cache so switching away from Map and back is instantaneous (0ms)
const tileMemoryCache = new Map<string, string>();

export function MapTab({
  serverId,
  waypoints,
  playerPositions,
  onlineNames,
  regions,
  onRefreshMap,
  onSaveWaypoints,
}: MapTabProps) {
  const backend = useMemo(() => getBackend(), []);
  const [dimension, setDimension] = useState<'overworld' | 'nether' | 'the_end'>('overworld');
  const [center, setCenter] = useState<{ x: number; z: number }>({ x: 0, z: 0 });
  const [pxPerBlock, setPxPerBlock] = useState(0.8);
  const [showGrid, setShowGrid] = useState(false);
  const [cursorCoords, setCursorCoords] = useState<{ x: number; z: number } | null>(null);
  const [name, setName] = useState('');
  const [xInput, setXInput] = useState('0');
  const [zInput, setZInput] = useState('0');

  // Rendered real Minecraft terrain PNG tiles keyed by `${serverId}:${dimension}:${rx},${reg.rz}`
  const [tiles, setTiles] = useState<Record<string, string>>(() => Object.fromEntries(tileMemoryCache.entries()));
  const [renderStatus, setRenderStatus] = useState<{ active: boolean; done: number; total: number }>({
    active: false,
    done: 0,
    total: 0,
  });

  const draggingRef = useRef<{ active: boolean; startClientX: number; startClientY: number; startCenterX: number; startCenterZ: number; moved: boolean }>({
    active: false,
    startClientX: 0,
    startClientY: 0,
    startCenterX: 0,
    startCenterZ: 0,
    moved: false,
  });
  const svgRef = useRef<SVGSVGElement>(null);
  const renderTokenRef = useRef(0);

  const onlineSet = useMemo(() => new Set(onlineNames), [onlineNames]);
  const dimWaypoints = useMemo(() => waypoints.filter((w) => w.dimension === dimension), [waypoints, dimension]);
  const dimRegions = regions[dimension] || [];
  const dimPlayers = useMemo(
    () => playerPositions.filter((p) => p.dimension === dimension),
    [playerPositions, dimension],
  );

  // Render real Anvil .mca terrain tiles sorted closest to viewport center
  const loadTerrainTiles = useCallback(async (force = false) => {
    if (!backend.supportsNativeFs || dimRegions.length === 0) return;
    const token = ++renderTokenRef.current;
    const camRx = center.x / REGION_BLOCKS;
    const camRz = center.z / REGION_BLOCKS;

    const prioritized = [...dimRegions]
      .sort((a, b) => Math.hypot(a.rx + 0.5 - camRx, a.rz + 0.5 - camRz) - Math.hypot(b.rx + 0.5 - camRx, b.rz + 0.5 - camRz))
      .slice(0, 24);

    setRenderStatus({ active: true, done: 0, total: prioritized.length });
    let completed = 0;

    // Render all visible regions IN PARALLEL across Electron's worker_threads pool!
    await Promise.all(
      prioritized.map(async (reg) => {
        const key = `${serverId}:${dimension}:${reg.rx},${reg.rz}`;
        try {
          const res = await backend.renderRegionTile({
            serverId,
            dimension,
            rx: reg.rx,
            rz: reg.rz,
            force,
          });
          if (renderTokenRef.current !== token) return;
          if (res?.dataUrl) {
            tileMemoryCache.set(key, res.dataUrl);
            setTiles((prev) => (prev[key] === res.dataUrl ? prev : { ...prev, [key]: res.dataUrl }));
          }
        } catch {
          // Skip unreadable/locked region cleanly
        } finally {
          if (renderTokenRef.current === token) {
            completed += 1;
            setRenderStatus({ active: completed < prioritized.length, done: completed, total: prioritized.length });
          }
        }
      }),
    );
    if (renderTokenRef.current === token) {
      setRenderStatus({ active: false, done: completed, total: prioritized.length });
    }
  }, [backend, serverId, dimension, dimRegions]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    loadTerrainTiles(false);
    return () => { renderTokenRef.current += 1; };
  }, [serverId, dimension, dimRegions.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const viewW = 1000;
  const viewH = 560;

  const worldToScreen = (wx: number, wz: number) => ({
    sx: viewW / 2 + (wx - center.x) * pxPerBlock,
    sy: viewH / 2 + (wz - center.z) * pxPerBlock,
  });

  const screenToWorld = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, z: 0 };
    const rect = svg.getBoundingClientRect();
    const vx = ((clientX - rect.left) / Math.max(1, rect.width)) * viewW;
    const vy = ((clientY - rect.top) / Math.max(1, rect.height)) * viewH;
    return {
      x: Math.round(center.x + (vx - viewW / 2) / pxPerBlock),
      z: Math.round(center.z + (vy - viewH / 2) / pxPerBlock),
    };
  };

  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    draggingRef.current = {
      active: true,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startCenterX: center.x,
      startCenterZ: center.z,
      moved: false,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    setCursorCoords(screenToWorld(e.clientX, e.clientY));
    const d = draggingRef.current;
    if (!d.active || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const dxPx = ((e.clientX - d.startClientX) / Math.max(1, rect.width)) * viewW;
    const dyPx = ((e.clientY - d.startClientY) / Math.max(1, rect.height)) * viewH;
    if (Math.hypot(dxPx, dyPx) > 4) d.moved = true;
    setCenter({
      x: d.startCenterX - dxPx / pxPerBlock,
      z: d.startCenterZ - dyPx / pxPerBlock,
    });
  };

  const handleMouseUp = (e: React.MouseEvent<SVGSVGElement>) => {
    const d = draggingRef.current;
    if (d.active && !d.moved) {
      const clicked = screenToWorld(e.clientX, e.clientY);
      setXInput(String(clicked.x));
      setZInput(String(clicked.z));
    }
    draggingRef.current.active = false;
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.25 : 0.8;
    setPxPerBlock((prev) => Math.max(0.05, Math.min(8, Number((prev * factor).toFixed(4)))));
  };

  const addWaypoint = () => {
    const clean = name.trim();
    if (!clean) return;
    const wp: Waypoint = {
      id: makeId('wp'),
      name: clean,
      dimension,
      x: Number(xInput) || 0,
      z: Number(zInput) || 0,
      color: dimension === 'nether' ? '#f87171' : dimension === 'the_end' ? '#c084fc' : '#34d399',
    };
    onSaveWaypoints([...waypoints, wp]);
    setName('');
  };

  const spawnPos = worldToScreen(0, 0);
  const gridStepPx = Math.max(32, REGION_BLOCKS * pxPerBlock);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_270px] gap-3 h-full min-h-0">
      <div className="rounded-lg bg-[#0c0e14] border border-[#262b38] flex flex-col overflow-hidden min-h-[240px]">
        {/* Toolbar */}
        <div className="px-3 py-2 border-b border-[#262b38] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1">
            {([
              { id: 'overworld', label: `Overworld (${regions.overworld.length})` },
              { id: 'nether', label: `Nether (${regions.nether.length})` },
              { id: 'the_end', label: `The End (${regions.the_end.length})` },
            ] as const).map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setDimension(d.id)}
                className={`h-6 px-2.5 rounded text-[11px] font-medium transition-colors ${
                  dimension === d.id ? 'bg-[#4f7cff] text-white' : 'bg-[#161922] text-slate-400 hover:text-white'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {renderStatus.active && (
              <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-300 mr-1">
                <Loader2 className="w-3 h-3 animate-spin" />
                Rendering {renderStatus.done}/{renderStatus.total}
              </span>
            )}
            {cursorCoords && (
              <span className="hidden sm:inline font-mono text-[10px] text-slate-400 mr-1">
                X {cursorCoords.x} · Z {cursorCoords.z}
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowGrid((g) => !g)}
              className={`w-6 h-6 rounded flex items-center justify-center ${
                showGrid ? 'bg-[#4f7cff]/25 text-[#9bb4ff]' : 'bg-[#161922] text-slate-400 hover:text-white'
              }`}
              title="Toggle region grid overlay"
            >
              <Grid className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setCenter({ x: 0, z: 0 })}
              className="h-6 px-2 rounded bg-[#161922] hover:bg-[#1c2130] text-[10px] text-slate-300 inline-flex items-center gap-1"
              title="Center on Spawn (0, 0)"
            >
              <Crosshair className="w-3 h-3" /> Spawn
            </button>
            <button
              type="button"
              onClick={() => {
                onRefreshMap();
                loadTerrainTiles(true);
              }}
              className="h-6 px-2 rounded bg-[#161922] hover:bg-[#1c2130] text-[10px] text-slate-300 inline-flex items-center gap-1"
              title="Re-render terrain tiles from disk (.mca)"
            >
              <RefreshCw className="w-3 h-3" />
              <span className="hidden md:inline">Re-render</span>
            </button>
            <button
              type="button"
              onClick={() => setPxPerBlock((v) => Math.max(0.05, Number((v * 0.75).toFixed(4))))}
              className="w-6 h-6 rounded bg-[#161922] hover:bg-[#1c2130] flex items-center justify-center text-slate-300"
              title="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[10px] font-mono text-slate-400 w-10 text-center">{Math.round(pxPerBlock * 100)}%</span>
            <button
              type="button"
              onClick={() => setPxPerBlock((v) => Math.min(8, Number((v * 1.33).toFixed(4))))}
              className="w-6 h-6 rounded bg-[#161922] hover:bg-[#1c2130] flex items-center justify-center text-slate-300"
              title="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Interactive Real Minecraft Terrain Map */}
        <div className="flex-1 relative overflow-hidden cursor-grab active:cursor-grabbing select-none bg-[#0a0d13]">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${viewW} ${viewH}`}
            className="w-full h-full block"
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={() => { draggingRef.current.active = false; setCursorCoords(null); }}
            onWheel={handleWheel}
            style={
              showGrid
                ? {
                    backgroundImage: 'linear-gradient(rgba(148,163,184,0.12) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.12) 1px, transparent 1px)',
                    backgroundSize: `${gridStepPx}px ${gridStepPx}px`,
                  }
                : undefined
            }
          >
            {/* Real Rendered Anvil .mca Terrain Tiles (crisp pixelated blocks) */}
            {dimRegions.map((reg) => {
              const wx = reg.rx * REGION_BLOCKS;
              const wz = reg.rz * REGION_BLOCKS;
              const tl = worldToScreen(wx, wz);
              const sizePx = REGION_BLOCKS * pxPerBlock;
              if (tl.sx + sizePx < 0 || tl.sx > viewW || tl.sy + sizePx < 0 || tl.sy > viewH) return null;

              const tileUrl = tiles[`${serverId}:${dimension}:${reg.rx},${reg.rz}`];
              if (tileUrl) {
                return (
                  <g key={`${reg.rx}.${reg.rz}`}>
                    <image
                      href={tileUrl}
                      x={tl.sx}
                      y={tl.sy}
                      width={sizePx + 0.5}
                      height={sizePx + 0.5}
                      preserveAspectRatio="none"
                      style={{ imageRendering: 'pixelated' }}
                    />
                    {showGrid && (
                      <rect
                        x={tl.sx}
                        y={tl.sy}
                        width={sizePx}
                        height={sizePx}
                        fill="none"
                        stroke="rgba(255,255,255,0.22)"
                        strokeWidth={1}
                      >
                        <title>{`r.${reg.rx}.${reg.rz}.mca (${formatBytes(reg.sizeBytes)})`}</title>
                      </rect>
                    )}
                  </g>
                );
              }
              return (
                <rect
                  key={`${reg.rx}.${reg.rz}`}
                  x={tl.sx}
                  y={tl.sy}
                  width={Math.max(1, sizePx)}
                  height={Math.max(1, sizePx)}
                  fill="rgba(30, 41, 59, 0.35)"
                  stroke="rgba(71, 85, 105, 0.45)"
                  strokeWidth={1}
                >
                  <title>{`r.${reg.rx}.${reg.rz}.mca (${formatBytes(reg.sizeBytes)}) — rendering...`}</title>
                </rect>
              );
            })}

            {/* Spawn Marker (label placed below circle so it never overlaps players standing at spawn) */}
            <g>
              <circle cx={spawnPos.sx} cy={spawnPos.sy} r={6} fill="#4f7cff" stroke="#0c0e14" strokeWidth={2} />
              <rect x={spawnPos.sx - 38} y={spawnPos.sy + 10} width={76} height={17} rx={4} fill="rgba(12,14,20,0.82)" stroke="rgba(79,124,255,0.4)" strokeWidth={1} />
              <text x={spawnPos.sx} y={spawnPos.sy + 22} textAnchor="middle" fill="#bfdbfe" fontSize="10" fontWeight="600">
                Spawn (0, 0)
              </text>
            </g>

            {/* Waypoints */}
            {dimWaypoints.map((wp) => {
              const pos = worldToScreen(wp.x, wp.z);
              return (
                <g key={wp.id}>
                  <rect
                    x={pos.sx - 6}
                    y={pos.sy - 6}
                    width={12}
                    height={12}
                    rx={3}
                    fill={wp.color}
                    stroke="#0c0e14"
                    strokeWidth={2}
                  />
                  <text
                    x={pos.sx + 10}
                    y={pos.sy + 4}
                    fill="#f8fafc"
                    fontSize="12"
                    fontWeight="700"
                    style={{ paintOrder: 'stroke', stroke: '#0c0e14', strokeWidth: '3px' }}
                  >
                    {wp.name}
                  </text>
                </g>
              );
            })}

            {/* Live Player Pins */}
            {dimPlayers.map((p) => {
              const pos = worldToScreen(p.x, p.z);
              const isOnline = onlineSet.has(p.name);
              return (
                <g key={p.name}>
                  <circle
                    cx={pos.sx}
                    cy={pos.sy}
                    r={isOnline ? 11 : 7}
                    fill={isOnline ? '#10b981' : '#64748b'}
                    fillOpacity={isOnline ? 0.3 : 0.25}
                  />
                  <circle
                    cx={pos.sx}
                    cy={pos.sy}
                    r={5.5}
                    fill={isOnline ? '#34d399' : '#cbd5e1'}
                    stroke="#0c0e14"
                    strokeWidth={2}
                  />
                  <text
                    x={pos.sx + 10}
                    y={pos.sy - 4}
                    fill={isOnline ? '#6ee7b7' : '#e2e8f0'}
                    fontSize="12"
                    fontWeight="700"
                    style={{ paintOrder: 'stroke', stroke: '#0c0e14', strokeWidth: '3px' }}
                  >
                    {p.name}
                  </text>
                  <text
                    x={pos.sx + 10}
                    y={pos.sy + 10}
                    fill="#f1f5f9"
                    fontSize="10"
                    fontFamily="monospace"
                    style={{ paintOrder: 'stroke', stroke: '#0c0e14', strokeWidth: '3px' }}
                  >
                    {Math.round(p.x)}, {Math.round(p.y)}, {Math.round(p.z)}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Bottom-left helper */}
          <div className="pointer-events-none absolute bottom-2 left-2 px-2 py-1 rounded bg-black/65 border border-[#262b38] text-[10px] text-slate-300">
            Real Anvil terrain · Drag to pan · Scroll to zoom (up to 800%) · Click to pick coords
            {dimension === 'nether' ? ' · Nether roof skipped' : ''}
          </div>

          {!backend.supportsNativeFs && (
            <div className="pointer-events-none absolute top-2 left-2 px-2.5 py-1 rounded bg-amber-500/20 border border-amber-500/40 text-[10px] text-amber-200">
              Terrain rendering reads local .mca files in the Electron desktop app.
            </div>
          )}
        </div>
      </div>

      {/* Right Sidebar: Live Players + Waypoints */}
      <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 flex flex-col gap-3 min-h-0 overflow-y-auto">
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-white flex items-center gap-1.5">
            <User className="w-3.5 h-3.5 text-emerald-400" />
            Player Pins ({playerPositions.length})
          </div>
          {playerPositions.length === 0 ? (
            <div className="text-[11px] text-slate-500 px-2 py-2 rounded bg-[#161922] border border-[#202534]">
              No tracked coordinates yet. Joins &amp; live RCON polls populate pins here.
            </div>
          ) : (
            <div className="space-y-1">
              {playerPositions.map((p) => {
                const isOnline = onlineSet.has(p.name);
                return (
                  <button
                    key={p.name}
                    type="button"
                    onClick={() => {
                      setDimension(p.dimension);
                      setCenter({ x: p.x, z: p.z });
                      setPxPerBlock(Math.max(pxPerBlock, 1.5));
                    }}
                    className="w-full px-2 py-1.5 rounded bg-[#161922] hover:bg-[#1e2433] border border-[#202534] text-left flex items-center justify-between gap-2 text-[11px]"
                    title="Click to zoom to player"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-semibold text-white truncate">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isOnline ? 'bg-emerald-400' : 'bg-slate-500'}`} />
                        {p.name}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {p.dimension} · {Math.round(p.x)}, {Math.round(p.y)}, {Math.round(p.z)}
                      </div>
                    </div>
                    <span className="text-[9px] text-slate-500 shrink-0">{isOnline ? 'Live' : formatRelative(p.updatedAt)}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="border-t border-[#262b38] pt-3 space-y-2 flex-1 flex flex-col min-h-0">
          <div className="text-xs font-semibold text-white flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-indigo-400" />
            Waypoints ({dimWaypoints.length})
          </div>

          <div className="space-y-1.5">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Waypoint label"
              className="w-full h-7 px-2 rounded bg-[#161922] border border-[#262b38] text-xs text-white focus:border-[#4f7cff] focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="number"
                value={xInput}
                onChange={(e) => setXInput(e.target.value)}
                placeholder="X"
                className="h-7 px-2 rounded bg-[#161922] border border-[#262b38] text-xs font-mono text-white"
              />
              <input
                type="number"
                value={zInput}
                onChange={(e) => setZInput(e.target.value)}
                placeholder="Z"
                className="h-7 px-2 rounded bg-[#161922] border border-[#262b38] text-xs font-mono text-white"
              />
            </div>
            <button
              type="button"
              onClick={addWaypoint}
              className="w-full h-7 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
            >
              <Plus className="w-3 h-3" /> Add Waypoint
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-1 min-h-0">
            {dimWaypoints.length === 0 ? (
              <div className="text-[11px] text-slate-500 text-center py-3">Click map to fill coords, then save.</div>
            ) : (
              dimWaypoints.map((wp) => (
                <div key={wp.id} className="px-2 py-1.5 rounded bg-[#161922] border border-[#202534] flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setCenter({ x: wp.x, z: wp.z })}
                    className="min-w-0 text-left flex-1"
                  >
                    <div className="font-medium text-white truncate">{wp.name}</div>
                    <div className="text-[10px] font-mono text-slate-400">X {wp.x} · Z {wp.z}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSaveWaypoints(waypoints.filter((w) => w.id !== wp.id))}
                    className="text-slate-500 hover:text-rose-400 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
