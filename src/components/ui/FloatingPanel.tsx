import { useRef } from 'react';
import { GripHorizontal, Maximize2, Minimize2, Minus, EyeOff } from 'lucide-react';
import type { FloatingWindowState, PanelId } from '../../types/ui';

interface FloatingPanelProps {
  id: PanelId;
  title: string;
  minW: number;
  minH: number;
  state: FloatingWindowState;
  snapToGrid: boolean;
  boundsRef: React.RefObject<HTMLDivElement | null>;
  onFocus: (id: PanelId) => void;
  onChange: (id: PanelId, patch: Partial<FloatingWindowState>) => void;
  onHide: (id: PanelId) => void;
  children: React.ReactNode;
}

const GRID = 12;

export function FloatingPanel({
  id,
  title,
  minW,
  minH,
  state,
  snapToGrid,
  boundsRef,
  onFocus,
  onChange,
  onHide,
  children,
}: FloatingPanelProps) {
  const dragRef = useRef<{
    mode: 'move' | 'resize' | null;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  }>({ mode: null, startX: 0, startY: 0, origX: 0, origY: 0, origW: 0, origH: 0 });

  const snap = (v: number) => (snapToGrid ? Math.round(v / GRID) * GRID : Math.round(v));

  const startDrag = (mode: 'move' | 'resize', e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || state.maximized) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    onFocus(id);
    dragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origX: state.x,
      origY: state.y,
      origW: state.w,
      origH: state.h,
    };
  };

  const handleMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d.mode) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    const rect = boundsRef.current?.getBoundingClientRect();
    const maxW = rect ? Math.max(minW, rect.width - 8) : 1800;
    const maxH = rect ? Math.max(minH, rect.height - 8) : 1200;

    if (d.mode === 'move') {
      const nx = Math.max(0, Math.min(maxW - 120, snap(d.origX + dx)));
      const ny = Math.max(0, Math.min(maxH - 36, snap(d.origY + dy)));
      onChange(id, { x: nx, y: ny });
    } else if (d.mode === 'resize') {
      const nw = Math.max(minW, Math.min(maxW - state.x, snap(d.origW + dx)));
      const nh = Math.max(minH, Math.min(maxH - state.y, snap(d.origH + dy)));
      onChange(id, { w: nw, h: nh });
    }
  };

  const handleUp = () => {
    dragRef.current.mode = null;
  };

  const style: React.CSSProperties = state.maximized
    ? { left: 8, top: 8, right: 8, bottom: 8, zIndex: state.z + 20 }
    : {
        left: state.x,
        top: state.y,
        width: state.w,
        height: state.minimized ? 30 : state.h,
        zIndex: state.z,
      };

  return (
    <div
      style={style}
      onMouseDown={() => onFocus(id)}
      className="floating-mc-window absolute flex flex-col overflow-hidden shadow-2xl border transition-[box-shadow,border-color]"
    >
      {/* Window Drag Bar */}
      <div
        onPointerDown={(e) => startDrag('move', e)}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        onDoubleClick={() => onChange(id, { maximized: !state.maximized, minimized: false })}
        className="h-[30px] px-2.5 flex items-center justify-between gap-2 shrink-0 select-none cursor-grab active:cursor-grabbing border-b"
        style={{ backgroundColor: 'var(--ui-bar-bg)', borderColor: 'var(--ui-border)' }}
        title="Drag to move · Double-click to maximize/restore"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <GripHorizontal className="w-3.5 h-3.5 opacity-60 shrink-0" style={{ color: 'var(--ui-accent)' }} />
          <span className="text-[11px] font-semibold tracking-wide truncate" style={{ color: 'var(--ui-text)' }}>
            {title}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onChange(id, { minimized: !state.minimized, maximized: false })}
            className="w-5 h-5 rounded hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-white"
            title={state.minimized ? 'Expand panel' : 'Collapse panel'}
          >
            <Minus className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => onChange(id, { maximized: !state.maximized, minimized: false })}
            className="w-5 h-5 rounded hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-white"
            title={state.maximized ? 'Restore size' : 'Maximize inside workspace'}
          >
            {state.maximized ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
          </button>
          <button
            type="button"
            onClick={() => onHide(id)}
            className="w-5 h-5 rounded hover:bg-rose-500/25 flex items-center justify-center text-slate-400 hover:text-rose-300"
            title="Hide panel (re-enable in Settings → Appearance & UI)"
          >
            <EyeOff className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Body */}
      {!state.minimized && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden floating-panel-body">
          {children}
        </div>
      )}

      {/* Corner Resize Handle */}
      {!state.minimized && !state.maximized && (
        <div
          onPointerDown={(e) => startDrag('resize', e)}
          onPointerMove={handleMove}
          onPointerUp={handleUp}
          onPointerCancel={handleUp}
          title="Drag corner to resize"
          className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize z-10 flex items-end justify-end p-0.5 text-slate-500 hover:text-white"
        >
          <svg viewBox="0 0 12 12" className="w-2.5 h-2.5">
            <path d="M11 3L3 11M11 7L7 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </div>
      )}
    </div>
  );
}
