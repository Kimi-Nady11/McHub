import { useState } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  Copy,
  Download,
  Globe,
  Info,
  Network,
  Package,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { NetworkInfo, ServerProfile } from '../../types/server';
import { copyToClipboard } from '../../utils/format';

interface ServerInfoCardProps {
  server: ServerProfile;
  network: NetworkInfo | null;
  onRefreshNetwork: () => void;
  onOpenConnectGuide: () => void;
  onOpenJarDownloader: () => void;
  pluginCount: number;
}

export function ServerInfoCard({
  server,
  network,
  onRefreshNetwork,
  onOpenConnectGuide,
  onOpenJarDownloader,
  pluginCount,
}: ServerInfoCardProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const rt = server.runtime;
  const port = rt.serverPort || server.port || 25565;
  const localAddr = `${network?.localIp || '127.0.0.1'}${port === 25565 ? '' : `:${port}`}`;
  const publicAddr = network?.publicIp
    ? `${network.publicIp}${port === 25565 ? '' : `:${port}`}`
    : (server.easyAddress || 'Lookup unavailable');

  const handleCopy = async (key: string, value: string) => {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
    }
  };

  const tpsVal = rt.status === 'online' ? rt.tps : null;
  const tpsColor =
    tpsVal === null
      ? 'text-slate-400'
      : tpsVal >= 19
        ? 'text-emerald-400'
        : tpsVal >= 16
          ? 'text-amber-300'
          : 'text-rose-400';

  const statusLabel =
    rt.status === 'online'
      ? 'Online'
      : rt.status === 'starting'
        ? 'Starting'
        : rt.status === 'stopping'
          ? 'Stopping'
          : rt.status === 'crashed'
            ? 'Crashed'
            : 'Offline';

  return (
    <section className="rounded-xl bg-[#161922] border border-[#262b38] p-3.5 flex flex-col justify-between gap-2.5 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Info className="w-4 h-4 text-[#4f7cff] shrink-0" />
          <h2 className="text-[13px] font-semibold text-white truncate">Server Information</h2>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${
            rt.status === 'online'
              ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
              : rt.status === 'starting' || rt.status === 'stopping'
                ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                : rt.status === 'crashed'
                  ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                  : 'bg-[#11141c] border-[#262b38] text-slate-400'
          }`}
        >
          {statusLabel}
        </span>
      </div>

      {/* Software / version / TPS row */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-[#11141c] border border-[#262b38] px-2.5 py-2 flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 font-medium">Software</div>
            <div className="text-xs font-semibold text-white truncate capitalize">
              {server.version} · {server.software}
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenJarDownloader}
            className="w-6 h-6 rounded bg-[#1c2130] hover:bg-[#273049] flex items-center justify-center text-slate-300 shrink-0"
            title="Change version or download server JAR"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="rounded-lg bg-[#11141c] border border-[#262b38] px-2.5 py-2 flex items-center justify-between gap-2">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500 font-medium">TPS (Live)</div>
            <div className={`text-sm font-mono font-bold leading-tight ${tpsColor}`}>
              {tpsVal !== null ? tpsVal.toFixed(1) : '—'}
              {rt.mspt !== null && rt.status === 'online' && (
                <span className="text-[10px] font-normal text-slate-400 ml-1">{rt.mspt.toFixed(1)}ms</span>
              )}
            </div>
          </div>
          <Activity className={`w-4 h-4 ${tpsColor} shrink-0`} />
        </div>
      </div>

      {/* Missing JAR or EULA alert banner */}
      {(!rt.jarExists || !rt.eulaAccepted) && (
        <button
          type="button"
          onClick={onOpenJarDownloader}
          className="w-full px-2.5 py-1.5 rounded-lg bg-amber-500/12 hover:bg-amber-500/20 border border-amber-500/35 text-left flex items-center justify-between gap-2 transition-colors"
        >
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-200 truncate">
            <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            {!rt.jarExists ? `Missing ${server.jarName} — click to download` : 'Minecraft EULA not accepted yet'}
          </span>
          <span className="text-[10px] font-semibold text-amber-300 shrink-0">Setup →</span>
        </button>
      )}

      {/* Copyable Local & Internet IPs */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#11141c] border border-[#262b38]">
          <div className="min-w-0">
            <div className="text-[10px] text-slate-500 flex items-center gap-1">
              <Network className="w-3 h-3 text-emerald-400" />
              For Local Players
            </div>
            <div className="text-xs font-mono text-slate-200 truncate">{localAddr}</div>
          </div>
          <button
            type="button"
            onClick={() => handleCopy('local', localAddr)}
            className="h-6 px-2 rounded bg-[#1c2130] hover:bg-[#283148] text-[10px] font-medium text-slate-200 inline-flex items-center gap-1 shrink-0"
          >
            {copiedKey === 'local' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            {copiedKey === 'local' ? 'Copied' : 'Copy'}
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#11141c] border border-[#262b38]">
          <div className="min-w-0">
            <div className="text-[10px] text-slate-500 flex items-center gap-1">
              <Globe className="w-3 h-3 text-indigo-400" />
              For Internet Players
            </div>
            <div className="text-xs font-mono text-slate-200 truncate">{publicAddr}</div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onRefreshNetwork}
              className="h-6 px-1.5 rounded bg-[#1c2130] hover:bg-[#283148] text-[10px] text-slate-400 hover:text-white"
              title="Refresh public IP"
            >
              ↻
            </button>
            <button
              type="button"
              disabled={!network?.publicIp && !server.easyAddress}
              onClick={() => handleCopy('public', publicAddr)}
              className="h-6 px-2 rounded bg-[#1c2130] hover:bg-[#283148] disabled:opacity-40 text-[10px] font-medium text-slate-200 inline-flex items-center gap-1"
            >
              {copiedKey === 'public' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              {copiedKey === 'public' ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      </div>

      {/* Footer row: Get Players Connected + Client Modpack / Addons */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <button
          type="button"
          onClick={onOpenConnectGuide}
          className="h-7 px-2.5 rounded-lg bg-[#4f7cff]/15 hover:bg-[#4f7cff]/25 border border-[#4f7cff]/35 text-[11px] font-semibold text-[#9bb4ff] inline-flex items-center gap-1.5 shrink-0 transition-colors"
        >
          <Users className="w-3.5 h-3.5" />
          Get Players Connected
        </button>

        <div className="flex items-center gap-2 text-[11px] text-slate-400 min-w-0">
          <span className="inline-flex items-center gap-1 truncate" title="Installed plugins/mods/datapacks count">
            <Package className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            {pluginCount} addons
          </span>
          <span className="inline-flex items-center gap-1 text-emerald-400/90 shrink-0" title="All features unlocked & free">
            <ShieldCheck className="w-3.5 h-3.5" />
          </span>
        </div>
      </div>
    </section>
  );
}
