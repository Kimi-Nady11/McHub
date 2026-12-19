import { useState } from 'react';
import { FolderOpen, Plus, X } from 'lucide-react';
import type { CreateServerInput, ServerSoftware } from '../../types/server';
import { getBackend } from '../../services/backend';
import { DraggableModal } from '../ui/DraggableModal';

interface AddServerModalProps {
  open: boolean;
  defaultParentDir: string;
  onClose: () => void;
  onCreate: (input: CreateServerInput) => Promise<void>;
}

const SOFTWARES: Array<{ id: ServerSoftware; label: string; hint: string }> = [
  { id: 'paper', label: 'Paper', hint: 'Fast plugins server (recommended)' },
  { id: 'purpur', label: 'Purpur', hint: 'Paper fork with extra gameplay config' },
  { id: 'fabric', label: 'Fabric', hint: 'Lightweight mod loader' },
  { id: 'vanilla', label: 'Vanilla', hint: 'Official Mojang server JAR' },
];

export function AddServerModal({ open, defaultParentDir, onClose, onCreate }: AddServerModalProps) {
  const [name, setName] = useState('uni');
  const [software, setSoftware] = useState<ServerSoftware>('paper');
  const [version, setVersion] = useState('1.21.4');
  const [port, setPort] = useState('25565');
  const [rconPort, setRconPort] = useState('25700');
  const [minRam, setMinRam] = useState('2G');
  const [maxRam, setMaxRam] = useState('4G');
  const [javaPath, setJavaPath] = useState('java');
  const [parentDir, setParentDir] = useState(defaultParentDir);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const backend = getBackend();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onCreate({
        name: name.trim(),
        software,
        version: version.trim() || '1.21.4',
        jarName: `${software}.jar`,
        port: Number(port) || 25565,
        rconPort: Number(rconPort) || 25700,
        parentDir: backend.supportsNativeFs && parentDir ? parentDir : undefined,
        activeWorld: 'world',
        jvm: {
          javaPath: javaPath.trim() || 'java',
          minRam: minRam.trim() || '2G',
          maxRam: maxRam.trim() || '4G',
          extraJvmArgs: '',
        },
      });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <DraggableModal>
      <form onSubmit={handleSubmit} className="max-w-lg w-full rounded-2xl bg-[#161922] border border-[#262b38] shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#262b38] flex items-center justify-between">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-emerald-400" />
            Create New Server
          </h2>
          <button type="button" onClick={onClose} className="w-7 h-7 rounded hover:bg-[#1c2130] flex items-center justify-center text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-slate-400 font-medium">Server Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="uni"
                className="w-full h-8 px-2.5 rounded-lg bg-[#11141c] border border-[#262b38] text-white focus:border-[#4f7cff] focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-slate-400 font-medium">Minecraft Version</label>
              <input
                type="text"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="1.21.4"
                className="w-full h-8 px-2.5 rounded-lg bg-[#11141c] border border-[#262b38] font-mono text-white focus:border-[#4f7cff] focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-slate-400 font-medium">Server Software</label>
            <div className="grid grid-cols-2 gap-2">
              {SOFTWARES.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  onClick={() => setSoftware(sw.id)}
                  className={`p-2 rounded-lg border text-left transition-colors ${
                    software === sw.id
                      ? 'bg-[#4f7cff]/15 border-[#4f7cff] text-white'
                      : 'bg-[#11141c] border-[#262b38] text-slate-300 hover:bg-[#1c2130]'
                  }`}
                >
                  <div className="font-semibold">{sw.label}</div>
                  <div className="text-[10px] text-slate-400">{sw.hint}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2">
            <div className="space-y-1">
              <label className="text-slate-400 font-medium">Port</label>
              <input type="number" value={port} onChange={(e) => setPort(e.target.value)} className="w-full h-8 px-2 rounded-lg bg-[#11141c] border border-[#262b38] font-mono text-white" />
            </div>
            <div className="space-y-1">
              <label className="text-slate-400 font-medium">RCON Port</label>
              <input type="number" value={rconPort} onChange={(e) => setRconPort(e.target.value)} className="w-full h-8 px-2 rounded-lg bg-[#11141c] border border-[#262b38] font-mono text-white" />
            </div>
            <div className="space-y-1">
              <label className="text-slate-400 font-medium">Min RAM</label>
              <input type="text" value={minRam} onChange={(e) => setMinRam(e.target.value)} className="w-full h-8 px-2 rounded-lg bg-[#11141c] border border-[#262b38] font-mono text-white" />
            </div>
            <div className="space-y-1">
              <label className="text-slate-400 font-medium">Max RAM</label>
              <input type="text" value={maxRam} onChange={(e) => setMaxRam(e.target.value)} className="w-full h-8 px-2 rounded-lg bg-[#11141c] border border-[#262b38] font-mono text-white" />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-slate-400 font-medium">Java Executable Path</label>
            <input
              type="text"
              value={javaPath}
              onChange={(e) => setJavaPath(e.target.value)}
              placeholder="java"
              className="w-full h-8 px-2.5 rounded-lg bg-[#11141c] border border-[#262b38] font-mono text-white"
            />
          </div>

          {backend.supportsNativeFs && (
            <div className="space-y-1">
              <label className="text-slate-400 font-medium">Parent Directory</label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={parentDir}
                  onChange={(e) => setParentDir(e.target.value)}
                  className="flex-1 h-8 px-2.5 rounded-lg bg-[#11141c] border border-[#262b38] font-mono text-[11px] text-slate-200"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const picked = await backend.pickFolder('Select Servers Root Folder');
                    if (picked) setParentDir(picked);
                  }}
                  className="h-8 px-2.5 rounded-lg bg-[#1c2130] hover:bg-[#273049] text-slate-200"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          <p className="text-[11px] text-slate-500">
            Saves authoritative <code className="text-slate-300">uni-profile.json</code> to disk. Next, use the Version Selector &amp; JAR Downloader to fetch the official server JAR.
          </p>
        </div>

        <div className="px-5 py-3 border-t border-[#262b38] flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-8 px-3 rounded-lg bg-[#1c2130] hover:bg-[#273049] text-xs text-slate-200">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !name.trim()}
            className="h-8 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold"
          >
            {busy ? 'Creating...' : 'Create Server'}
          </button>
        </div>
      </form>
    </DraggableModal>
  );
}
