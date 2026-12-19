import { useRef, useState } from 'react';
import { GripHorizontal } from 'lucide-react';

interface DraggableModalProps {
  children: React.ReactNode;
  className?: string;
  backdropClassName?: string;
}

/**
 * Reusable moveable modal wrapper.
 * Grab anywhere on the top modal header (excluding buttons/inputs) to drag the modal freely.
 */
export function DraggableModal({ children, className = '', backdropClassName = 'bg-black/65 backdrop-blur-[3px]' }: DraggableModalProps) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    // Allow dragging from the top drag strip or modal header area, but never steal clicks from controls
    if (target.closest('button, input, select, textarea, a, label, [role="switch"]')) return;
    const handle = target.closest('[data-modal-drag-handle]');
    if (!handle) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const maxDx = Math.max(120, window.innerWidth / 2 - 80);
    const maxDy = Math.max(80, window.innerHeight / 2 - 60);
    const nx = Math.max(-maxDx, Math.min(maxDx, dragRef.current.origX + (e.clientX - dragRef.current.startX)));
    const ny = Math.max(-maxDy, Math.min(maxDy, dragRef.current.origY + (e.clientY - dragRef.current.startY)));
    setOffset({ x: nx, y: ny });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  return (
    <div className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${backdropClassName}`}>
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
        className={`relative flex flex-col items-stretch w-full max-w-full ${className}`}
      >
        {/* Subtle centered top drag grip pill so every modal is obviously moveable */}
        <div
          data-modal-drag-handle="true"
          onDoubleClick={() => setOffset({ x: 0, y: 0 })}
          title="Drag to move window (double-click to re-center)"
          className="mx-auto mb-1 px-3 py-0.5 rounded-full bg-[#1c2130]/90 border border-[#343c50] text-slate-400 hover:text-white cursor-grab active:cursor-grabbing select-none inline-flex items-center gap-1 shadow-lg"
        >
          <GripHorizontal className="w-3.5 h-3.5" />
          <span className="text-[9px] uppercase tracking-wider font-semibold">Move</span>
        </div>
        <div className="flex justify-center w-full">{children}</div>
      </div>
    </div>
  );
}
