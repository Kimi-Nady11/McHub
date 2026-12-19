import { FolderOpen, FolderSearch, Plus, RefreshCw, Server, X } from 'lucide-react';
import type { ServerProfile } from '../../types/server';
import { DraggableModal } from '../ui/DraggableModal';

interface MainMenuProps {
  open?: boolean;
  inline?: boolean;
  serversRoot: string;
  servers: ServerProfile[];
  scanning: boolean;
  onClose?: () => void;
  onScanFolder: (chooseNewFolder?: boolean) => void;
  onSelectServer: (id: string) => void;
  onAddServer: () => void;
  onImportFolder: () => void;
}

export function MainMenu({
  open = true,
  inline = false,
  serversRoot,
  servers,
  scanning,
  onClose,
  onScanFolder,
  onSelectServer,
  onAddServer,
  onImportFolder,
}: MainMenuProps) {
  if (!open) return null;

  const content = (
    <div className={`${inline ? 'max-w-3xl w-full mx-auto' : 'max-w-2xl w-full'} rounded-2xl bg-[#161922] border border-[#262b38] shadow-2xl overflow-hidden`}>
      <div className="px-5 py-4 border-b border-[#262b38] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-indigo-600 flex items-center justify-center shrink-0">
            <Server className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-white truncate">Mc Hub Server Manager</h2>
            <p className="text-[11px] text-slate-400 truncate">
              Authoritative profiles loaded from <code className="text-slate-300">uni-profile.json</code> — 100% free &amp; unlocked.
            </p>
          </div>
        </div>
        {!inline && onClose && (
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-lg hover:bg-[#1c2130] flex items-center justify-center text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="p-5 space-y-4">
        {/* Root path & Scan folder */}
        <div className="rounded-xl bg-[#11141c] border border-[#262b38] p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Servers Directory</div>
            <div className="text-xs font-mono text-slate-200 truncate" title={serversRoot}>{serversRoot || 'Documents\\Minecraft Servers'}</div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={scanning}
              onClick={() => onScanFolder(false)}
              className="h-8 px-3 rounded-lg bg-[#4f7cff] hover:bg-[#3f6ef0] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
              Scan folder for servers
            </button>
            <button
              type="button"
              onClick={() => onScanFolder(true)}
              className="h-8 px-2.5 rounded-lg bg-[#1c2130] hover:bg-[#273049] text-slate-200 text-xs inline-flex items-center gap-1"
              title="Choose a different servers root folder"
            >
              <FolderSearch className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Server Cards */}
        <div className="space-y-2 max-h-[300px] overflow-y-auto pr-0.5">
          {servers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#2f374b] bg-[#11141c]/60 py-10 px-4 text-center space-y-2">
              <Server className="w-9 h-9 text-slate-600 mx-auto" />
              <div className="text-sm font-semibold text-white">No servers discovered yet</div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Create a new server (for example <code className="text-slate-200">uni</code>), import an existing Minecraft server folder, or scan your <code className="text-slate-200">Documents\Minecraft Servers</code> directory for <code className="text-slate-200">uni-profile.json</code> files.
              </p>
            </div>
          ) : (
            servers.map((srv) => (
              <button
                key={srv.id}
                type="button"
                onClick={() => {
                  onSelectServer(srv.id);
                  onClose?.();
                }}
                className="w-full rounded-xl bg-[#11141c] hover:bg-[#1a1f2d] border border-[#262b38] hover:border-[#4f7cff]/50 p-3 flex items-center justify-between gap-3 text-left transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        srv.runtime.status === 'online'
                          ? 'bg-emerald-400'
                          : srv.runtime.status === 'starting' || srv.runtime.status === 'stopping'
                            ? 'bg-amber-400'
                            : 'bg-slate-500'
                      }`}
                    />
                    <span className="text-sm font-semibold text-white truncate">{srv.name}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#1c2130] text-slate-300 capitalize">
                      {srv.software} {srv.version}
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-slate-500 truncate mt-1">{srv.serverDir}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-mono text-slate-200">:{srv.port}</div>
                  <div className="text-[10px] text-slate-500">{srv.jarExists ? srv.jarName : 'JAR missing'}</div>
                </div>
              </button>
            ))
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={onAddServer}
            className="flex-1 min-w-[180px] h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Create New Server
          </button>
          <button
            type="button"
            onClick={onImportFolder}
            className="h-9 px-4 rounded-lg bg-[#1c2130] hover:bg-[#273049] border border-[#2d3548] text-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <FolderOpen className="w-4 h-4" />
            Import Existing Folder
          </button>
        </div>
      </div>
    </div>
  );

  if (inline) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 overflow-y-auto">
        {content}
      </div>
    );
  }

  return (
    <DraggableModal>
      {content}
    </DraggableModal>
  );
}
