import { AlertTriangle, Minimize2, Power } from 'lucide-react';

interface CloseConfirmModalProps {
  open: boolean;
  runningCount: number;
  onChoose: (choice: 'background' | 'stopAndQuit' | 'cancel') => void;
}

export function CloseConfirmModal({ open, runningCount, onChoose }: CloseConfirmModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="max-w-md w-full rounded-2xl bg-[#161922] border border-amber-500/40 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#262b38] flex items-center gap-2.5">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
          <h2 className="text-sm font-bold text-white">
            {runningCount} Minecraft {runningCount === 1 ? 'Server is' : 'Servers are'} Still Running
          </h2>
        </div>

        <div className="p-5 space-y-3 text-xs text-slate-300">
          <p>
            Closing directly can interrupt world saves. Choose whether to keep running in the system tray or gracefully stop all servers (up to 15s grace window).
          </p>

          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={() => onChoose('background')}
              className="w-full h-9 px-3 rounded-lg bg-[#4f7cff] hover:bg-[#3f6ef0] text-white font-semibold inline-flex items-center justify-center gap-2"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              Keep running in background
            </button>
            <button
              type="button"
              onClick={() => onChoose('stopAndQuit')}
              className="w-full h-9 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold inline-flex items-center justify-center gap-2"
            >
              <Power className="w-3.5 h-3.5" />
              Gracefully stop servers and quit
            </button>
            <button
              type="button"
              onClick={() => onChoose('cancel')}
              className="w-full h-8 px-3 rounded-lg bg-[#1c2130] hover:bg-[#273049] text-slate-300 font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
