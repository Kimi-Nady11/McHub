import { useEffect, useState } from 'react';
import { CheckCircle2, Download, ExternalLink, Loader2, ShieldCheck, X } from 'lucide-react';
import type { DownloadProgress, ServerBuildItem, ServerProfile, ServerSoftware, ServerVersionItem } from '../../types/server';
import { getBackend } from '../../services/backend';
import { formatBytes } from '../../utils/format';
import { DraggableModal } from '../ui/DraggableModal';

interface JarDownloaderModalProps {
  open: boolean;
  server: ServerProfile;
  downloadProgress: DownloadProgress | null;
  onClose: () => void;
  onUpdated: (server: ServerProfile) => void;
  onNotify: (severity: 'info' | 'warn' | 'error' | 'success', title: string, detail?: string) => void;
}

export function JarDownloaderModal({
  open,
  server,
  downloadProgress,
  onClose,
  onUpdated,
  onNotify,
}: JarDownloaderModalProps) {
  const [software, setSoftware] = useState<ServerSoftware>(server.software);
  const [versions, setVersions] = useState<ServerVersionItem[]>([]);
  const [version, setVersion] = useState(server.version);
  const [builds, setBuilds] = useState<ServerBuildItem[]>([]);
  const [buildId, setBuildId] = useState('');
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [loadingBuilds, setLoadingBuilds] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [eulaChecked, setEulaChecked] = useState(server.eulaAccepted);
  const [error, setError] = useState<string | null>(null);

  const backend = getBackend();

  useEffect(() => {
    if (!open) return;
    setSoftware(server.software);
    setVersion(server.version);
    setEulaChecked(server.eulaAccepted);
    setError(null);
  }, [open, server.id, server.software, server.version, server.eulaAccepted]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoadingVersions(true);
    setError(null);
    backend.listServerVersions(software)
      .then((list) => {
        if (!active) return;
        setVersions(list);
        if (list.length > 0 && !list.some((v) => v.id === version)) {
          setVersion(list[0].id);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(`Failed loading ${software} versions: ${(err as Error).message}`);
      })
      .finally(() => active && setLoadingVersions(false));
    return () => { active = false; };
  }, [open, software]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || !version) return;
    let active = true;
    setLoadingBuilds(true);
    backend.listServerBuilds(software, version)
      .then((list) => {
        if (!active) return;
        setBuilds(list);
        const stable = list.find((b) => b.channel === 'STABLE') || list[0];
        setBuildId(stable ? stable.id : '');
      })
      .catch((err) => {
        if (!active) return;
        setBuilds([]);
        setError(`Failed loading builds for ${software} ${version}: ${(err as Error).message}`);
      })
      .finally(() => active && setLoadingBuilds(false));
    return () => { active = false; };
  }, [open, software, version]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;

  const activeProgress =
    downloadProgress && downloadProgress.scope === 'jar' && downloadProgress.serverId === server.id
      ? downloadProgress
      : null;

  const selectedBuild = builds.find((b) => b.id === buildId) || builds[0];

  const handleAcceptEulaAndDownload = async () => {
    if (!eulaChecked) {
      setError('Please review and check the Minecraft EULA acceptance box first.');
      return;
    }
    setError(null);
    setDownloading(true);
    try {
      await backend.acceptEula(server.id);
      if (!server.jarExists || selectedBuild) {
        const res = await backend.downloadServerJar({
          serverId: server.id,
          software,
          version,
          buildId: selectedBuild?.id,
          jarName: `${software}.jar`,
        });
        if (!res.ok) {
          throw new Error(res.error || 'Download failed');
        }
        if (res.server) onUpdated(res.server);
        onNotify(
          'success',
          `Downloaded ${software} ${version}`,
          `${res.fileName}${res.verified ? ' · checksum verified' : ''} · EULA accepted`,
        );
      }
      onClose();
    } catch (err) {
      setError((err as Error).message || 'Download failed');
      onNotify('error', 'Server JAR download failed', (err as Error).message);
    } finally {
      setDownloading(false);
    }
  };

  const handleAcceptEulaOnly = async () => {
    if (!eulaChecked) return;
    await backend.acceptEula(server.id);
    onUpdated({ ...server, eulaAccepted: true, runtime: { ...server.runtime, eulaAccepted: true } });
    onNotify('success', 'Minecraft EULA accepted', 'Saved eula.txt atomically.');
    if (server.jarExists) onClose();
  };

  return (
    <DraggableModal>
      <div className="max-w-lg w-full rounded-2xl bg-[#161922] border border-[#262b38] shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#262b38] flex items-center justify-between">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Download className="w-4 h-4 text-emerald-400" />
            Version Selector &amp; Official JAR Downloader
          </h2>
          <button type="button" onClick={onClose} className="w-7 h-7 rounded hover:bg-[#1c2130] flex items-center justify-center text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-slate-400 font-medium">Software</label>
              <select
                value={software}
                onChange={(e) => setSoftware(e.target.value as ServerSoftware)}
                className="w-full h-8 px-2.5 rounded-lg bg-[#11141c] border border-[#262b38] text-white"
              >
                <option value="paper">Paper (fill.papermc.io/v3)</option>
                <option value="purpur">Purpur (api.purpurmc.org)</option>
                <option value="fabric">Fabric (meta.fabricmc.net)</option>
                <option value="vanilla">Vanilla (Mojang Official)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-slate-400 font-medium flex items-center gap-1">
                Minecraft Version {loadingVersions && <Loader2 className="w-3 h-3 animate-spin" />}
              </label>
              <select
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                disabled={loadingVersions || versions.length === 0}
                className="w-full h-8 px-2.5 rounded-lg bg-[#11141c] border border-[#262b38] font-mono text-white"
              >
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>{v.id}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-slate-400 font-medium flex items-center gap-1">
              Build {loadingBuilds && <Loader2 className="w-3 h-3 animate-spin" />}
            </label>
            <select
              value={buildId}
              onChange={(e) => setBuildId(e.target.value)}
              disabled={loadingBuilds || builds.length === 0}
              className="w-full h-8 px-2.5 rounded-lg bg-[#11141c] border border-[#262b38] font-mono text-white"
            >
              {builds.map((b) => (
                <option key={b.id} value={b.id}>
                  #{b.id} ({b.channel}) — {b.fileName}
                </option>
              ))}
            </select>
            {selectedBuild?.checksum && (
              <div className="text-[10px] font-mono text-emerald-400/90 flex items-center gap-1">
                <ShieldCheck className="w-3 h-3" />
                Will verify {selectedBuild.checksum.algo.toUpperCase()}: {selectedBuild.checksum.value.slice(0, 16)}...
              </div>
            )}
          </div>

          {/* Explicit EULA acceptance */}
          <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 space-y-2">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={eulaChecked}
                onChange={(e) => setEulaChecked(e.target.checked)}
                className="mt-0.5 accent-emerald-500"
              />
              <span className="text-[11px] text-slate-300 leading-relaxed">
                I have read and agree to the{' '}
                <button
                  type="button"
                  onClick={() => backend.openExternal('https://aka.ms/MinecraftEULA')}
                  className="text-[#6d94ff] hover:underline inline-flex items-center gap-0.5"
                >
                  Minecraft End User License Agreement (EULA)
                  <ExternalLink className="w-2.5 h-2.5" />
                </button>
                . Mc Hub will write <code className="text-slate-200">eula=true</code> into <code className="text-slate-200">eula.txt</code> atomically.
              </span>
            </label>
          </div>

          {/* Progress */}
          {(downloading || (activeProgress && activeProgress.status === 'downloading')) && (
            <div className="rounded-lg bg-[#11141c] border border-[#4f7cff]/40 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-white font-medium">
                  {activeProgress?.fileName || `Downloading ${software}.jar`}...
                </span>
                <span className="font-mono text-[#9bb4ff]">
                  {activeProgress ? `${activeProgress.percent}% (${formatBytes(activeProgress.bytesDownloaded)}${activeProgress.totalBytes ? ` / ${formatBytes(activeProgress.totalBytes)}` : ''})` : 'Starting...'}
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#1c2130] overflow-hidden">
                <div className="h-full bg-emerald-500 transition-all" style={{ width: `${activeProgress?.percent || 5}%` }} />
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-lg bg-rose-500/15 border border-rose-500/35 px-3 py-2 text-[11px] text-rose-200">
              {error}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#262b38] flex items-center justify-between gap-2">
          {server.jarExists && !server.eulaAccepted ? (
            <button
              type="button"
              disabled={!eulaChecked}
              onClick={handleAcceptEulaOnly}
              className="h-8 px-3 rounded-lg bg-[#1c2130] hover:bg-[#273049] disabled:opacity-40 text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Accept EULA Only
            </button>
          ) : (
            <div />
          )}
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="h-8 px-3 rounded-lg bg-[#1c2130] hover:bg-[#273049] text-xs text-slate-200">
              Cancel
            </button>
            <button
              type="button"
              disabled={downloading || !eulaChecked || loadingVersions || loadingBuilds || builds.length === 0}
              onClick={handleAcceptEulaAndDownload}
              className="h-8 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              Download &amp; Verify JAR
            </button>
          </div>
        </div>
      </div>
    </DraggableModal>
  );
}
