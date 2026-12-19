import { useState } from 'react';
import { FolderOpen, FolderPlus, Trash2, X } from 'lucide-react';
import type { ServerProfile } from '../../types/server';
import { getBackend } from '../../services/backend';
import { DraggableModal } from '../ui/DraggableModal';

interface CreateWorldModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string) => Promise<void>;
  onImport: (sourceFolder: string) => Promise<void>;
}

export function CreateWorldModal({ open, onClose, onCreate, onImport }: CreateWorldModalProps) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const backend = getBackend();

  if (!open) return null;

  return (
    <DraggableModal>
      <div className="max-w-md w-full rounded-2xl bg-[#161922] border border-[#262b38] shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#262b38] flex items-center justify-between">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <FolderPlus className="w-4 h-4 text-emerald-400" />
            Create or Import World
          </h2>
          <button type="button" onClick={onClose} className="w-7 h-7 rounded hover:bg-[#1c2130] flex items-center justify-center text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="space-y-1.5">
            <label className="text-slate-300 font-medium">New World Folder Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="world_season2"
              className="w-full h-8 px-2.5 rounded-lg bg-[#11141c] border border-[#262b38] font-mono text-white focus:border-[#4f7cff] focus:outline-none"
            />
            <button
              type="button"
              disabled={!name.trim() || busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onCreate(name.trim());
                  setName('');
                  onClose();
                } finally {
                  setBusy(false);
                }
              }}
              className="w-full h-8 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold"
            >
              Create &amp; Switch Active World
            </button>
          </div>

          <div className="border-t border-[#262b38] pt-3 space-y-2">
            <div className="text-slate-400">Or copy an existing local world folder into this server:</div>
            <button
              type="button"
              disabled={!backend.supportsNativeFs || busy}
              onClick={async () => {
                const picked = await backend.pickFolder('Select World Folder (containing level.dat)');
                if (!picked) return;
                setBusy(true);
                try {
                  await onImport(picked);
                  onClose();
                } finally {
                  setBusy(false);
                }
              }}
              className="w-full h-8 rounded-lg bg-[#1c2130] hover:bg-[#273049] disabled:opacity-40 text-slate-200 font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Import World Folder...
            </button>
          </div>
        </div>
      </div>
    </DraggableModal>
  );
}

interface DeleteWorldsModalProps {
  open: boolean;
  server: ServerProfile;
  onClose: () => void;
  onConfirm: (worldNames: string[]) => Promise<void>;
}

export function DeleteWorldsModal({ open, server, onClose, onConfirm }: DeleteWorldsModalProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const toggle = (name: string) => {
    setSelected((prev) => (prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]));
  };

  return (
    <DraggableModal>
      <div className="max-w-md w-full rounded-2xl bg-[#161922] border border-[#262b38] shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#262b38] flex items-center justify-between">
          <h2 className="text-sm font-bold text-amber-300 flex items-center gap-2">
            <Trash2 className="w-4 h-4" />
            Delete Worlds
          </h2>
          <button type="button" onClick={onClose} className="w-7 h-7 rounded hover:bg-[#1c2130] flex items-center justify-center text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs">
          {server.runtime.status === 'online' ? (
            <div className="rounded-lg bg-amber-500/15 border border-amber-500/35 p-3 text-amber-200">
              Stop the server before deleting world folders to prevent corruption.
            </div>
          ) : server.worlds.length === 0 ? (
            <div className="text-slate-400">No world folders detected in {server.serverDir}.</div>
          ) : (
            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              {server.worlds.map((w) => (
                <label
                  key={w.name}
                  className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#11141c] border border-[#262b38] cursor-pointer"
                >
                  <span className="flex items-center gap-2 text-slate-200 font-mono">
                    <input
                      type="checkbox"
                      checked={selected.includes(w.name)}
                      onChange={() => toggle(w.name)}
                      className="accent-amber-500"
                    />
                    {w.name}
                  </span>
                  {w.name === server.activeWorld && (
                    <span className="text-[10px] px-1.5 rounded bg-emerald-500/15 text-emerald-300">Active</span>
                  )}
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#262b38] flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-8 px-3 rounded-lg bg-[#1c2130] text-xs text-slate-200">Cancel</button>
          <button
            type="button"
            disabled={selected.length === 0 || server.runtime.status === 'online' || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm(selected);
                setSelected([]);
                onClose();
              } finally {
                setBusy(false);
              }
            }}
            className="h-8 px-4 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-xs font-semibold"
          >
            Delete Selected ({selected.length})
          </button>
        </div>
      </div>
    </DraggableModal>
  );
}

interface DeleteServerModalProps {
  open: boolean;
  server: ServerProfile;
  onClose: () => void;
  onConfirm: (deleteFiles: boolean) => Promise<void>;
}

export function DeleteServerModal({ open, server, onClose, onConfirm }: DeleteServerModalProps) {
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const canConfirm = !deleteFiles || confirmText.trim() === server.name;

  return (
    <DraggableModal>
      <div className="max-w-md w-full rounded-2xl bg-[#161922] border border-rose-500/40 shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#262b38] flex items-center justify-between">
          <h2 className="text-sm font-bold text-rose-400 flex items-center gap-2">
            <Trash2 className="w-4 h-4" />
            Delete Server &ldquo;{server.name}&rdquo;
          </h2>
          <button type="button" onClick={onClose} className="w-7 h-7 rounded hover:bg-[#1c2130] flex items-center justify-center text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs">
          <p className="text-slate-300">
            This stops the server if running and removes it from Mc Hub. By default, your world &amp; files on disk are kept safe.
          </p>
          <label className="flex items-start gap-2 rounded-lg bg-rose-500/10 border border-rose-500/30 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={deleteFiles}
              onChange={(e) => setDeleteFiles(e.target.checked)}
              className="mt-0.5 accent-rose-500"
            />
            <span className="text-rose-200">
              Also permanently delete <code className="font-mono text-rose-100 break-all">{server.serverDir}</code> from disk.
            </span>
          </label>
          {deleteFiles && (
            <div className="space-y-1">
              <label className="text-slate-400">Type <strong className="text-white">{server.name}</strong> to confirm permanent deletion:</label>
              <input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                className="w-full h-8 px-2.5 rounded-lg bg-[#11141c] border border-rose-500/40 text-white"
              />
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#262b38] flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-8 px-3 rounded-lg bg-[#1c2130] text-xs text-slate-200">Cancel</button>
          <button
            type="button"
            disabled={!canConfirm || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm(deleteFiles);
                setDeleteFiles(false);
                setConfirmText('');
                onClose();
              } finally {
                setBusy(false);
              }
            }}
            className="h-8 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-semibold"
          >
            {deleteFiles ? 'Delete Permanently' : 'Remove From List'}
          </button>
        </div>
      </div>
    </DraggableModal>
  );
}
