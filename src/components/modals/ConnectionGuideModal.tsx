import { Globe, Network, Shield, Users, X } from 'lucide-react';
import type { NetworkInfo, ServerProfile } from '../../types/server';
import { DraggableModal } from '../ui/DraggableModal';

interface ConnectionGuideModalProps {
  open: boolean;
  server: ServerProfile;
  network: NetworkInfo | null;
  onClose: () => void;
}

export function ConnectionGuideModal({ open, server, network, onClose }: ConnectionGuideModalProps) {
  if (!open) return null;
  const port = server.runtime.serverPort || server.port || 25565;

  return (
    <DraggableModal>
      <div className="max-w-lg w-full rounded-2xl bg-[#161922] border border-[#262b38] shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#262b38] flex items-center justify-between">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-[#4f7cff]" />
            Get Players Connected
          </h2>
          <button type="button" onClick={onClose} className="w-7 h-7 rounded hover:bg-[#1c2130] flex items-center justify-center text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs text-slate-300 leading-relaxed">
          <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 space-y-1">
            <div className="font-semibold text-white flex items-center gap-1.5">
              <Network className="w-3.5 h-3.5 text-emerald-400" />
              1. Same Wi-Fi / LAN Players
            </div>
            <p className="text-slate-400">
              Share <code className="text-emerald-300 font-mono">{network?.localIp || '127.0.0.1'}:{port}</code>. On this PC itself, you can also join <code className="text-slate-200 font-mono">localhost:{port}</code>.
            </p>
          </div>

          <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 space-y-1">
            <div className="font-semibold text-white flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-indigo-400" />
              2. Friends Over the Internet
            </div>
            <p className="text-slate-400">
              Enable <strong>Open router auto (UPnP)</strong> and click <strong>Test my router</strong>, or manually forward TCP port <code className="text-slate-200 font-mono">{port}</code> to <code className="text-slate-200 font-mono">{network?.localIp || 'your LAN IP'}</code> in your router. Then share <code className="text-indigo-300 font-mono">{server.easyAddress || `${network?.publicIp || 'YOUR_PUBLIC_IP'}:${port}`}</code>.
            </p>
          </div>

          <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 space-y-1">
            <div className="font-semibold text-white flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-amber-400" />
              3. Firewall Check
            </div>
            <p className="text-slate-400">
              Make sure Windows Defender Firewall allows inbound connections for <code className="text-slate-200 font-mono">java.exe</code> on your Private network.
            </p>
          </div>
        </div>
      </div>
    </DraggableModal>
  );
}
