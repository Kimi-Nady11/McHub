import { useEffect, useState } from 'react';
import {
  ArrowUp,
  FileText,
  Folder,
  FolderOpen,
  Network,
  Send,
  Settings2,
  Webhook,
  X,
} from 'lucide-react';
import type { FileEntry, NetworkInfo, ServerProfile } from '../../types/server';
import { getBackend } from '../../services/backend';
import { formatBytes } from '../../utils/format';
import { DraggableModal } from '../ui/DraggableModal';

interface ConsoleSideModalProps {
  tool: 'webhook' | 'files' | 'ports' | 'logSettings' | null;
  server: ServerProfile;
  network: NetworkInfo | null;
  onClose: () => void;
  onUpdateProfile: (patch: Partial<ServerProfile>) => Promise<void>;
  onNotify: (severity: 'info' | 'warn' | 'error' | 'success', title: string, detail?: string) => void;
}

export function ConsoleSideModals({ tool, server, network, onClose, onUpdateProfile, onNotify }: ConsoleSideModalProps) {
  const [webhookUrl, setWebhookUrl] = useState(server.discordWebhookUrl || '');
  const [sending, setSending] = useState(false);
  const [currentPath, setCurrentPath] = useState('');
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const backend = getBackend();

  useEffect(() => {
    setWebhookUrl(server.discordWebhookUrl || '');
  }, [server.id, server.discordWebhookUrl]);

  useEffect(() => {
    if (tool !== 'files') return;
    backend.listFiles(server.id, currentPath).then((res) => {
      if (res.ok) {
        setEntries(res.entries);
        setFileError(null);
      } else {
        setEntries([]);
        setFileError(res.error || 'Unable to list files');
      }
    });
  }, [tool, server.id, currentPath]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!tool) return null;

  const title =
    tool === 'webhook'
      ? 'Discord Webhook Relay'
      : tool === 'files'
        ? 'Server File Browser'
        : tool === 'ports'
          ? 'Network Ports & Bindings'
          : 'Console Log Settings';

  return (
    <DraggableModal>
      <div className="max-w-lg w-full rounded-2xl bg-[#161922] border border-[#262b38] shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#262b38] flex items-center justify-between">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            {tool === 'webhook' && <Webhook className="w-4 h-4 text-indigo-400" />}
            {tool === 'files' && <FolderOpen className="w-4 h-4 text-amber-400" />}
            {tool === 'ports' && <Network className="w-4 h-4 text-emerald-400" />}
            {tool === 'logSettings' && <Settings2 className="w-4 h-4 text-slate-300" />}
            {title}
          </h2>
          <button type="button" onClick={onClose} className="w-7 h-7 rounded hover:bg-[#1c2130] flex items-center justify-center text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 text-xs space-y-3">
          {tool === 'webhook' && (
            <>
              <div className="space-y-1">
                <label className="text-slate-400">Discord Webhook URL</label>
                <input
                  type="url"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://discord.com/api/webhooks/..."
                  className="w-full h-8 px-2.5 rounded-lg bg-[#11141c] border border-[#262b38] font-mono text-[11px] text-white"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onUpdateProfile({ discordWebhookUrl: webhookUrl.trim() });
                    onNotify('success', 'Saved webhook URL');
                  }}
                  className="h-8 px-3 rounded-lg bg-[#4f7cff] hover:bg-[#3f6ef0] text-white font-semibold"
                >
                  Save Webhook
                </button>
                <button
                  type="button"
                  disabled={!webhookUrl.trim() || sending}
                  onClick={async () => {
                    setSending(true);
                    try {
                      const res = await backend.sendWebhook(
                        webhookUrl.trim(),
                        `Test relay from **Mc Hub** (${server.name} · ${server.software} ${server.version})`,
                      );
                      if (res.ok) onNotify('success', 'Discord webhook test delivered');
                      else onNotify('error', 'Webhook failed', res.error);
                    } finally {
                      setSending(false);
                    }
                  }}
                  className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold inline-flex items-center gap-1"
                >
                  <Send className="w-3 h-3" /> Send Test
                </button>
              </div>
            </>
          )}

          {tool === 'files' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="font-mono text-[11px] text-slate-400 truncate">
                  /{currentPath || ''}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {currentPath && (
                    <button
                      type="button"
                      onClick={() => {
                        const parts = currentPath.split(/[\\/]/).filter(Boolean);
                        parts.pop();
                        setCurrentPath(parts.join('/'));
                      }}
                      className="h-7 px-2 rounded bg-[#1c2130] hover:bg-[#273049] text-slate-200 inline-flex items-center gap-1"
                    >
                      <ArrowUp className="w-3 h-3" /> Up
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => backend.openPath(server.serverDir)}
                    className="h-7 px-2 rounded bg-[#1c2130] hover:bg-[#273049] text-slate-200"
                  >
                    Open Explorer
                  </button>
                </div>
              </div>

              {fileError ? (
                <div className="text-amber-300 text-[11px]">{fileError}</div>
              ) : (
                <div className="max-h-72 overflow-y-auto rounded-lg bg-[#11141c] border border-[#262b38] divide-y divide-[#202534]">
                  {entries.map((ent) => (
                    <button
                      key={ent.relativePath}
                      type="button"
                      onClick={() => ent.isDirectory && setCurrentPath(ent.relativePath)}
                      className="w-full px-3 py-2 flex items-center justify-between gap-2 hover:bg-[#1a1f2c] text-left"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {ent.isDirectory ? <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" /> : <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                        <span className="truncate font-mono text-[11px] text-slate-200">{ent.name}</span>
                      </span>
                      <span className="font-mono text-[10px] text-slate-500 shrink-0">
                        {ent.isDirectory ? 'DIR' : formatBytes(ent.sizeBytes)}
                      </span>
                    </button>
                  ))}
                  {entries.length === 0 && <div className="p-4 text-center text-slate-500">Empty directory.</div>}
                </div>
              )}
            </div>
          )}

          {tool === 'ports' && (
            <div className="space-y-2">
              <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 flex justify-between">
                <span className="text-slate-400">Game Server Port (TCP/UDP)</span>
                <span className="font-mono text-emerald-300">{server.runtime.serverPort}</span>
              </div>
              <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 flex justify-between">
                <span className="text-slate-400">RCON Port (TCP localhost)</span>
                <span className="font-mono text-indigo-300">{server.runtime.rconPort}</span>
              </div>
              <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 flex justify-between">
                <span className="text-slate-400">Detected LAN IPv4</span>
                <span className="font-mono text-slate-200">{network?.localIp || '127.0.0.1'}</span>
              </div>
              <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 flex justify-between">
                <span className="text-slate-400">Detected Public IPv4</span>
                <span className="font-mono text-slate-200">{network?.publicIp || 'Unavailable'}</span>
              </div>
            </div>
          )}

          {tool === 'logSettings' && (
            <div className="space-y-2 text-slate-300 leading-relaxed">
              <p>
                Console output is batched over Electron IPC every <strong>120 ms</strong> and capped in memory to the latest <strong>800 lines</strong> to keep the UI smooth.
              </p>
              <p className="text-slate-400">
                Full server history is preserved untouched on disk inside <code className="text-slate-200">{server.serverDir}\logs\latest.log</code>.
              </p>
            </div>
          )}
        </div>
      </div>
    </DraggableModal>
  );
}
