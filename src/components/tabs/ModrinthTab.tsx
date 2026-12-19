import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  Package,
  Power,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type { DownloadProgress, InstalledAddon, ModrinthHit, ServerProfile } from '../../types/server';
import { getBackend } from '../../services/backend';
import { formatBytes, softwareRequiresMods, softwareRequiresPlugins } from '../../utils/format';

interface ModrinthTabProps {
  server: ServerProfile;
  kind: 'plugin' | 'datapack';
  activeDownload: DownloadProgress | null;
  onNotify: (severity: 'info' | 'warn' | 'error' | 'success', title: string, detail?: string) => void;
  onAddonsChanged: () => void;
}

export function ModrinthTab({ server, kind, activeDownload, onNotify, onAddonsChanged }: ModrinthTabProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ModrinthHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [installed, setInstalled] = useState<InstalledAddon[]>([]);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [filterByVersion, setFilterByVersion] = useState(true);
  const [installBanner, setInstallBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const backend = getBackend();
  const isPlugin = kind === 'plugin';
  const pluginCompatible = softwareRequiresPlugins(server.software);
  const isModServer = softwareRequiresMods(server.software);
  const effectiveLoader = isPlugin ? (pluginCompatible ? server.software : undefined) : 'datapack';
  const targetFolder = isPlugin ? (pluginCompatible ? 'plugins/' : 'mods/ (incompatible with plugins)') : `${server.activeWorld}/datapacks/`;

  const loadInstalled = useCallback(async () => {
    const list = await backend.listInstalledAddons(server.id, kind);
    setInstalled(list);
  }, [backend, server.id, kind]);

  const runSearch = useCallback(async (qText: string) => {
    setLoading(true);
    setSearchError(null);
    try {
      const data = await backend.searchModrinth({
        query: qText,
        projectType: kind,
        loader: effectiveLoader,
        mcVersion: filterByVersion ? server.version : undefined,
        limit: 18,
      });
      setResults(data.hits || []);
    } catch (err) {
      setSearchError((err as Error).message || 'Failed to query Modrinth API');
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, [backend, kind, effectiveLoader, filterByVersion, server.version]);

  useEffect(() => {
    loadInstalled();
    runSearch('');
  }, [server.id, kind, filterByVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleInstall = async (hit: ModrinthHit) => {
    if (isPlugin && !pluginCompatible) {
      onNotify(
        'error',
        'Incompatible Server Software',
        `Blocked: ${hit.title} is a plugin, but "${server.software}" servers cannot load plugins into plugins/.`,
      );
      return;
    }
    setInstallingId(hit.project_id);
    setInstallBanner(null);
    try {
      const res = await backend.downloadModrinthAddon({
        serverId: server.id,
        projectId: hit.project_id,
        projectType: kind,
        allowVersionMismatch: !filterByVersion,
      });
      if (!res.ok) {
        const msg = res.error || 'Incompatible artifact or download error.';
        setInstallBanner({ kind: 'error', text: msg });
        onNotify('error', 'Download blocked', msg);
      } else {
        const msg = `Installed ${hit.title} (${res.fileName}) → ${res.folder}/`;
        setInstallBanner({ kind: 'success', text: msg });
        onNotify('success', `Installed ${hit.title}`, `Saved ${res.fileName} to ${res.folder}/`);
        await loadInstalled();
        onAddonsChanged();
      }
    } catch (err) {
      const msg = (err as Error).message;
      setInstallBanner({ kind: 'error', text: msg });
      onNotify('error', `Failed installing ${hit.title}`, msg);
    } finally {
      setInstallingId(null);
    }
  };

  const handleToggle = async (item: InstalledAddon) => {
    const res = await backend.toggleAddon(server.id, kind, item.name);
    if (res.ok) {
      await loadInstalled();
      onAddonsChanged();
    } else {
      onNotify('error', 'Toggle failed', res.error);
    }
  };

  const handleDelete = async (item: InstalledAddon) => {
    const res = await backend.deleteAddon(server.id, kind, item.name);
    if (res.ok) {
      await loadInstalled();
      onAddonsChanged();
    } else {
      onNotify('error', 'Delete failed', res.error);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_300px] gap-3 h-full min-h-0">
      {/* Left: Live Modrinth Search */}
      <div className="flex flex-col gap-2 min-h-0">
        {isPlugin && isModServer && (
          <div className="px-3 py-2 rounded-lg bg-amber-500/12 border border-amber-500/35 text-[11px] text-amber-200 flex items-center gap-2 shrink-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              This server uses <strong>{server.software}</strong> (mod loader). Plugin installs into <code className="text-amber-100">plugins/</code> are blocked automatically to prevent crashes.
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && runSearch(query)}
              placeholder={`Search Modrinth ${isPlugin ? 'plugins' : 'datapacks'}...`}
              className="w-full h-8 pl-8 pr-3 rounded-lg bg-[#11141c] border border-[#262b38] focus:border-[#4f7cff] focus:outline-none text-xs text-white"
            />
          </div>
          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={filterByVersion}
              onChange={(e) => setFilterByVersion(e.target.checked)}
              className="accent-[#4f7cff]"
            />
            Match MC {server.version}
          </label>
          <button
            type="button"
            onClick={() => runSearch(query)}
            disabled={loading}
            className="h-8 px-3 rounded-lg bg-[#4f7cff] hover:bg-[#3f6ef0] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            Search
          </button>
        </div>

        {/* Download Progress */}
        {activeDownload && activeDownload.scope === 'modrinth' && activeDownload.status === 'downloading' && (
          <div className="px-3 py-2 rounded-lg bg-[#11141c] border border-[#4f7cff]/40 space-y-1 shrink-0">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-white font-medium truncate">Downloading {activeDownload.fileName} → {activeDownload.folder}/</span>
              <span className="font-mono text-[#9bb4ff]">{activeDownload.percent}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-[#1c2130] overflow-hidden">
              <div className="h-full bg-[#4f7cff] transition-all" style={{ width: `${activeDownload.percent}%` }} />
            </div>
          </div>
        )}

        {installBanner && (
          <div
            className={`px-3 py-2 rounded-lg border text-xs shrink-0 flex items-center justify-between gap-2 ${
              installBanner.kind === 'success'
                ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-200'
                : 'bg-rose-500/12 border-rose-500/35 text-rose-200'
            }`}
          >
            <span className="truncate">{installBanner.text}</span>
            <button
              type="button"
              onClick={() => setInstallBanner(null)}
              className="text-[10px] opacity-75 hover:opacity-100 shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {searchError && (
          <div className="px-3 py-2 rounded-lg bg-rose-500/12 border border-rose-500/35 text-xs text-rose-300 shrink-0">
            {searchError}
          </div>
        )}

        <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-2 pr-0.5 min-h-0 content-start">
          {results.map((hit) => {
            const busy = installingId === hit.project_id;
            return (
              <div key={hit.project_id} className="rounded-lg bg-[#11141c] border border-[#262b38] p-2.5 flex gap-2.5 items-start">
                {hit.icon_url ? (
                  <img src={hit.icon_url} alt="" className="w-10 h-10 rounded-lg object-cover shrink-0 bg-[#1c2130]" />
                ) : (
                  <div className="w-10 h-10 rounded-lg bg-[#1c2130] flex items-center justify-center shrink-0">
                    <Package className="w-5 h-5 text-slate-500" />
                  </div>
                )}
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{hit.title}</div>
                      <div className="text-[10px] text-slate-500 truncate">by {hit.author} · {hit.downloads.toLocaleString()} dl</div>
                    </div>
                    <button
                      type="button"
                      disabled={busy || (isPlugin && !pluginCompatible)}
                      onClick={() => handleInstall(hit)}
                      className="h-6 px-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:bg-[#222838] disabled:text-slate-500 text-white text-[10px] font-semibold inline-flex items-center gap-1 shrink-0"
                    >
                      {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                      Install
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-400 line-clamp-2">{hit.description}</p>
                </div>
              </div>
            );
          })}
          {!loading && results.length === 0 && !searchError && (
            <div className="col-span-full py-10 text-center text-xs text-slate-500">
              No Modrinth results found. Try disabling &ldquo;Match MC {server.version}&rdquo; or broadening your query.
            </div>
          )}
        </div>
      </div>

      {/* Right: Installed Addons */}
      <div className="rounded-lg bg-[#11141c] border border-[#262b38] flex flex-col min-h-0 overflow-hidden">
        <div className="px-3 py-2 border-b border-[#262b38] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white">Installed ({installed.length})</div>
            <div className="text-[10px] font-mono text-slate-500 truncate">{targetFolder}</div>
          </div>
          <button
            type="button"
            onClick={loadInstalled}
            className="w-6 h-6 rounded hover:bg-[#1c2130] flex items-center justify-center text-slate-400 hover:text-white"
            title="Rescan folder"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1.5 min-h-0">
          {installed.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-3 py-6 text-[11px] text-slate-500 gap-1">
              <CheckCircle2 className="w-6 h-6 text-slate-700" />
              No {kind}s installed in {targetFolder} yet.
            </div>
          ) : (
            installed.map((item) => (
              <div key={item.name} className="px-2.5 py-2 rounded-md bg-[#161922] border border-[#202534] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className={`text-[11px] font-medium truncate ${item.enabled ? 'text-white' : 'text-slate-500 line-through'}`}>
                    {item.displayName}
                  </div>
                  <div className="text-[10px] font-mono text-slate-500">{formatBytes(item.sizeBytes)}</div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggle(item)}
                    className={`w-6 h-6 rounded flex items-center justify-center ${
                      item.enabled ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25' : 'bg-[#222838] text-slate-400 hover:text-white'
                    }`}
                    title={item.enabled ? 'Disable' : 'Enable'}
                  >
                    <Power className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(item)}
                    className="w-6 h-6 rounded bg-rose-500/10 hover:bg-rose-500/25 text-rose-300 flex items-center justify-center"
                    title="Delete file"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
