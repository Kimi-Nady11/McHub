import { useEffect, useState } from 'react';
import {
  Activity,
  Archive,
  CheckCircle2,
  Cpu,
  FolderOpen,
  HardDrive,
  LayoutGrid,
  Loader2,
  Move,
  Palette,
  RotateCcw,
  Save,
  Settings,
  X,
} from 'lucide-react';
import type { BackupInfo, BackupProgress, JavaCheckResult, ServerProfile } from '../../types/server';
import type { PanelId, ThemePresetId, UiDensity, UiPreferences } from '../../types/ui';
import { ACCENT_SWATCHES, PANEL_META, THEME_PRESETS } from '../../utils/uiTheme';
import { getBackend } from '../../services/backend';
import { formatBytes, formatClock, formatRamGb } from '../../utils/format';
import { DraggableModal } from '../ui/DraggableModal';

export type SettingsSection = 'general' | 'appearance' | 'java' | 'storage' | 'diagnostics';

interface SettingsModalProps {
  open: boolean;
  initialSection?: SettingsSection;
  server: ServerProfile | null;
  backupProgress: BackupProgress | null;
  uiPrefs: UiPreferences;
  onUpdateUiPrefs: (patch: Partial<UiPreferences>) => void;
  onAutoTileWindows: () => void;
  onResetUiPrefs: () => void;
  onClose: () => void;
  onUpdateProfile: (patch: Partial<ServerProfile>) => Promise<void>;
  onNotify: (severity: 'info' | 'warn' | 'error' | 'success', title: string, detail?: string) => void;
}

export function SettingsModal({
  open,
  initialSection = 'general',
  server,
  backupProgress,
  uiPrefs,
  onUpdateUiPrefs,
  onAutoTileWindows,
  onResetUiPrefs,
  onClose,
  onUpdateProfile,
  onNotify,
}: SettingsModalProps) {
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [javaPath, setJavaPath] = useState(server?.jvm.javaPath || 'java');
  const [minRam, setMinRam] = useState(server?.jvm.minRam || '2G');
  const [maxRam, setMaxRam] = useState(server?.jvm.maxRam || '4G');
  const [extraJvmArgs, setExtraJvmArgs] = useState(server?.jvm.extraJvmArgs || '');
  const [jarName, setJarName] = useState(server?.jarName || 'paper.jar');
  const [javaCheck, setJavaCheck] = useState<JavaCheckResult | null>(null);
  const [checkingJava, setCheckingJava] = useState(false);
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [backingUp, setBackingUp] = useState(false);

  const backend = getBackend();

  useEffect(() => {
    if (!open) return;
    setSection(initialSection);
    if (server) {
      setJavaPath(server.jvm.javaPath || 'java');
      setMinRam(server.jvm.minRam || '2G');
      setMaxRam(server.jvm.maxRam || '4G');
      setExtraJvmArgs(server.jvm.extraJvmArgs || '');
      setJarName(server.jarName || 'paper.jar');
      backend.listBackups(server.id).then(setBackups).catch(() => setBackups([]));
    }
  }, [open, initialSection, server?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;

  const handleCheckJava = async () => {
    setCheckingJava(true);
    try {
      const res = await backend.checkJava(javaPath, server?.version || '1.21.4');
      setJavaCheck(res);
    } finally {
      setCheckingJava(false);
    }
  };

  const handleSaveJvm = async () => {
    if (!server) return;
    await onUpdateProfile({
      jarName: jarName.trim() || server.jarName,
      jvm: {
        javaPath: javaPath.trim() || 'java',
        minRam: minRam.trim() || '2G',
        maxRam: maxRam.trim() || '4G',
        extraJvmArgs: extraJvmArgs.trim(),
      },
    });
    onNotify('success', 'Saved JVM configuration', 'Updated uni-profile.json atomically.');
  };

  const handleCreateBackup = async () => {
    if (!server) return;
    setBackingUp(true);
    try {
      const res = await backend.createBackup(server.id, server.activeWorld);
      onNotify('success', 'World backup complete', `Saved ${res.name} (${formatBytes(res.sizeBytes)})`);
      const list = await backend.listBackups(server.id);
      setBackups(list);
    } catch (err) {
      onNotify('error', 'Backup failed', (err as Error).message);
    } finally {
      setBackingUp(false);
    }
  };

  const tele = server?.runtime.telemetry;

  return (
    <DraggableModal>
      <div className="max-w-3xl w-full h-[580px] max-h-[86vh] rounded-2xl bg-[#161922] border border-[#262b38] shadow-2xl flex flex-col overflow-hidden">
        <div
          data-modal-drag-handle="true"
          className="px-5 py-3.5 border-b border-[#262b38] flex items-center justify-between shrink-0 cursor-grab active:cursor-grabbing select-none"
        >
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Settings className="w-4 h-4" style={{ color: 'var(--ui-accent)' }} />
            Settings {server ? `— ${server.name}` : ''}
          </h2>
          <button type="button" onClick={onClose} className="w-7 h-7 rounded hover:bg-[#1c2130] flex items-center justify-center text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 flex min-h-0">
          <nav className="w-48 bg-[#11141c] border-r border-[#262b38] p-2 space-y-1 shrink-0 text-xs">
            {([
              { id: 'appearance', label: 'Appearance & UI', icon: Palette },
              { id: 'general', label: 'General', icon: Settings },
              { id: 'java', label: 'Java & JVM', icon: Cpu },
              { id: 'storage', label: 'Storage & Backup', icon: HardDrive },
              { id: 'diagnostics', label: 'Diagnostics', icon: Activity },
            ] as const).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                className={`w-full h-8 px-2.5 rounded-lg flex items-center gap-2 text-left transition-colors ${
                  section === id ? 'text-white font-semibold border' : 'text-slate-400 hover:text-white hover:bg-[#1c2130]'
                }`}
                style={
                  section === id
                    ? { backgroundColor: 'var(--ui-accent-soft)', borderColor: 'var(--ui-accent-ring)' }
                    : undefined
                }
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </nav>

          <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
            {section === 'appearance' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-white">Customize UI &amp; Moveable Windows</h3>
                    <p className="text-[11px] text-slate-400">Changes save automatically across restarts.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onResetUiPrefs();
                      onNotify('info', 'UI & layout reset to defaults');
                    }}
                    className="h-7 px-2.5 rounded-lg bg-[#1c2130] hover:bg-white/10 text-[11px] text-slate-200 inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset Defaults
                  </button>
                </div>

                {/* Theme Presets */}
                <div className="space-y-1.5">
                  <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">Theme Preset</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {(Object.keys(THEME_PRESETS) as ThemePresetId[]).map((tid) => {
                      const t = THEME_PRESETS[tid];
                      const active = uiPrefs.theme === tid;
                      return (
                        <button
                          key={tid}
                          type="button"
                          onClick={() => onUpdateUiPrefs({ theme: tid })}
                          className={`p-2 rounded-lg border flex items-center gap-2 text-left transition-all ${
                            active ? 'text-white' : 'bg-[#11141c] border-[#262b38] text-slate-300 hover:bg-[#1c2130]'
                          }`}
                          style={
                            active
                              ? { backgroundColor: 'var(--ui-accent-soft)', borderColor: 'var(--ui-accent)' }
                              : undefined
                          }
                        >
                          <span
                            className="w-6 h-6 rounded-md border shrink-0"
                            style={{ backgroundColor: t.swatch, borderColor: t.borderStrong }}
                          />
                          <span className="font-medium text-[11px] truncate">{t.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Accent Color */}
                <div className="space-y-1.5">
                  <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">Accent Color</div>
                  <div className="flex flex-wrap items-center gap-2">
                    {ACCENT_SWATCHES.map((sw) => (
                      <button
                        key={sw.id}
                        type="button"
                        onClick={() => onUpdateUiPrefs({ accent: sw.hex })}
                        className={`h-7 px-2.5 rounded-full border inline-flex items-center gap-1.5 text-[11px] transition-all ${
                          uiPrefs.accent.toLowerCase() === sw.hex.toLowerCase()
                            ? 'bg-white/10 border-white/60 text-white font-semibold'
                            : 'bg-[#11141c] border-[#262b38] text-slate-300 hover:bg-[#1c2130]'
                        }`}
                      >
                        <span className="w-3 h-3 rounded-full" style={{ backgroundColor: sw.hex }} />
                        {sw.label}
                      </button>
                    ))}
                    <label className="h-7 px-2 rounded-full bg-[#11141c] border border-[#262b38] inline-flex items-center gap-1.5 cursor-pointer text-[11px] text-slate-300">
                      <input
                        type="color"
                        value={uiPrefs.accent}
                        onChange={(e) => onUpdateUiPrefs({ accent: e.target.value })}
                        className="w-4 h-4 bg-transparent border-0 p-0 cursor-pointer"
                      />
                      Custom
                    </label>
                  </div>
                </div>

                {/* Window Layout Mode */}
                <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 space-y-2.5">
                  <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">Window Layout Mode</div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onUpdateUiPrefs({ layoutMode: 'docked' })}
                      className={`p-2.5 rounded-lg border text-left space-y-0.5 ${
                        uiPrefs.layoutMode === 'docked' ? 'text-white' : 'bg-[#161922] border-[#262b38] text-slate-300'
                      }`}
                      style={uiPrefs.layoutMode === 'docked' ? { backgroundColor: 'var(--ui-accent-soft)', borderColor: 'var(--ui-accent)' } : undefined}
                    >
                      <div className="font-semibold flex items-center gap-1.5"><LayoutGrid className="w-3.5 h-3.5" /> Docked Grid</div>
                      <div className="text-[10px] text-slate-400">Drag panel headers to swap &amp; reorder cleanly</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateUiPrefs({ layoutMode: 'floating' })}
                      className={`p-2.5 rounded-lg border text-left space-y-0.5 ${
                        uiPrefs.layoutMode === 'floating' ? 'text-white' : 'bg-[#161922] border-[#262b38] text-slate-300'
                      }`}
                      style={uiPrefs.layoutMode === 'floating' ? { backgroundColor: 'var(--ui-accent-soft)', borderColor: 'var(--ui-accent)' } : undefined}
                    >
                      <div className="font-semibold flex items-center gap-1.5"><Move className="w-3.5 h-3.5" /> Moveable Windows</div>
                      <div className="text-[10px] text-slate-400">Free-drag, resize, collapse, maximize &amp; z-stack</div>
                    </button>
                  </div>

                  {uiPrefs.layoutMode === 'floating' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={uiPrefs.snapToGrid}
                          onChange={(e) => onUpdateUiPrefs({ snapToGrid: e.target.checked })}
                          className="accent-[#4f7cff]"
                        />
                        Snap windows to 12px grid
                      </label>
                      <button
                        type="button"
                        onClick={onAutoTileWindows}
                        className="h-7 px-3 rounded-lg bg-[#1c2130] hover:bg-white/10 text-[11px] font-semibold text-white"
                      >
                        Auto-Tile All Windows
                      </button>
                    </div>
                  )}
                </div>

                {/* Density, Radius, Scale & Glass */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 space-y-2">
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">Spacing Density</div>
                    <div className="grid grid-cols-3 gap-1">
                      {(['compact', 'comfortable', 'spacious'] as UiDensity[]).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => onUpdateUiPrefs({ density: d })}
                          className={`h-7 rounded text-[11px] capitalize font-medium border ${
                            uiPrefs.density === d ? 'bg-[#4f7cff] border-[#4f7cff] text-white' : 'bg-[#161922] border-[#262b38] text-slate-400 hover:text-white'
                          }`}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-white">Frosted Glass Cards</div>
                      <div className="text-[10px] text-slate-400">Subtle blur on cards &amp; floating windows</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={uiPrefs.glassCards}
                      onClick={() => onUpdateUiPrefs({ glassCards: !uiPrefs.glassCards })}
                      className={`relative w-8 h-[18px] rounded-full transition-colors shrink-0 ${uiPrefs.glassCards ? 'bg-emerald-500' : 'bg-[#2b3245]'}`}
                    >
                      <span className={`absolute top-[2px] w-3.5 h-3.5 rounded-full bg-white transition-transform ${uiPrefs.glassCards ? 'left-[16px]' : 'left-[2px]'}`} />
                    </button>
                  </div>

                  <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 space-y-1.5">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-400">Card Corner Radius</span>
                      <span className="font-mono text-white">{uiPrefs.radiusPx}px</span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={18}
                      value={uiPrefs.radiusPx}
                      onChange={(e) => onUpdateUiPrefs({ radiusPx: Number(e.target.value) })}
                      className="w-full accent-[#4f7cff]"
                    />
                  </div>

                  <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 space-y-1.5">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-400">UI Font Scale</span>
                      <span className="font-mono text-white">{uiPrefs.fontScale}%</span>
                    </div>
                    <input
                      type="range"
                      min={90}
                      max={112}
                      value={uiPrefs.fontScale}
                      onChange={(e) => onUpdateUiPrefs({ fontScale: Number(e.target.value) })}
                      className="w-full accent-[#4f7cff]"
                    />
                  </div>
                </div>

                {/* Panel Visibility */}
                <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 space-y-2">
                  <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">Visible Windows / Panels</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {(Object.keys(PANEL_META) as PanelId[]).map((pid) => (
                      <label key={pid} className="flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={uiPrefs.visiblePanels[pid]}
                          onChange={(e) =>
                            onUpdateUiPrefs({
                              visiblePanels: { ...uiPrefs.visiblePanels, [pid]: e.target.checked },
                            })
                          }
                          className="accent-[#4f7cff]"
                        />
                        {PANEL_META[pid].title}
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {section !== 'appearance' && !server && (
              <div className="text-slate-400">Select or create a server to configure JVM, backups, and diagnostics.</div>
            )}

            {server && section === 'general' && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-white">Server Profile</h3>
                <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3 space-y-2">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Server ID</span>
                    <span className="font-mono text-slate-200">{server.id}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Software</span>
                    <span className="capitalize text-slate-200">{server.software} {server.version}</span>
                  </div>
                  <div className="flex justify-between gap-2 items-center">
                    <span className="text-slate-400">Profile File</span>
                    <span className="font-mono text-[11px] text-slate-300 truncate">{server.serverDir}\uni-profile.json</span>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => backend.openPath(server.serverDir)}
                    className="h-8 px-3 rounded-lg bg-[#1c2130] hover:bg-white/10 text-slate-200 inline-flex items-center gap-1.5"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Open Server Folder
                  </button>
                </div>
                <div className="text-[11px] text-emerald-300/90 flex items-center gap-1.5 pt-2">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  100% Free &amp; Open-Source — zero subscriptions, paywalls, or locked features.
                </div>
              </div>
            )}

            {server && section === 'java' && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-white">Java Runtime &amp; JVM Arguments</h3>
                <div className="space-y-1">
                  <label className="text-slate-400">Java Path</label>
                  <div className="flex gap-1.5">
                    <input type="text" value={javaPath} onChange={(e) => setJavaPath(e.target.value)} className="flex-1 h-8 px-2.5 rounded-lg bg-[#11141c] border border-[#262b38] font-mono text-white" />
                    <button type="button" onClick={handleCheckJava} disabled={checkingJava} className="h-8 px-3 rounded-lg bg-[#1c2130] hover:bg-white/10 text-slate-200 shrink-0">
                      {checkingJava ? 'Checking...' : 'Check java -version'}
                    </button>
                  </div>
                </div>
                {javaCheck && (
                  <div className={`rounded-lg border px-3 py-2 text-[11px] ${javaCheck.ok ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-200' : 'bg-amber-500/12 border-amber-500/35 text-amber-200'}`}>
                    {javaCheck.ok
                      ? `Java ${javaCheck.major} (${javaCheck.versionString}) — compatible with MC ${server.version} (requires ${javaCheck.requiredMajor}+).`
                      : javaCheck.warning}
                  </div>
                )}
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-slate-400">Min RAM (-Xms)</label>
                    <input type="text" value={minRam} onChange={(e) => setMinRam(e.target.value)} className="w-full h-8 px-2.5 rounded-lg bg-[#11141c] border border-[#262b38] font-mono text-white" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-slate-400">Max RAM (-Xmx)</label>
                    <input type="text" value={maxRam} onChange={(e) => setMaxRam(e.target.value)} className="w-full h-8 px-2.5 rounded-lg bg-[#11141c] border border-[#262b38] font-mono text-white" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-slate-400">JAR Filename</label>
                    <input type="text" value={jarName} onChange={(e) => setJarName(e.target.value)} className="w-full h-8 px-2.5 rounded-lg bg-[#11141c] border border-[#262b38] font-mono text-white" />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-slate-400">Extra JVM Args</label>
                  <textarea rows={3} value={extraJvmArgs} onChange={(e) => setExtraJvmArgs(e.target.value)} placeholder="-XX:+UseG1GC -XX:+ParallelRefProcEnabled" className="w-full p-2.5 rounded-lg bg-[#11141c] border border-[#262b38] font-mono text-[11px] text-white" />
                </div>
                <button type="button" onClick={handleSaveJvm} className="h-8 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1.5">
                  <Save className="w-3.5 h-3.5" /> Save to uni-profile.json
                </button>
              </div>
            )}

            {server && section === 'storage' && (
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-white">Storage &amp; One-Click World Backup</h3>
                  <p className="text-[11px] text-slate-400">
                    Sends <code className="text-slate-300">save-off</code> &amp; <code className="text-slate-300">save-all flush</code> if running, archives <code className="text-slate-300">{server.activeWorld}/</code> to <code className="text-slate-300">backups/</code>, then runs <code className="text-slate-300">save-on</code>.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" disabled={backingUp} onClick={handleCreateBackup} className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold inline-flex items-center gap-1.5">
                    {backingUp ? <Loader2 className="w-4 h-4 animate-spin" /> : <Archive className="w-4 h-4" />}
                    {backingUp ? 'Backing up...' : `Backup "${server.activeWorld}" (.zip)`}
                  </button>
                  <button type="button" onClick={() => backend.openPath(`${server.serverDir}\\backups`)} className="h-9 px-3 rounded-lg bg-[#1c2130] hover:bg-white/10 text-slate-200 inline-flex items-center gap-1.5">
                    <FolderOpen className="w-3.5 h-3.5" /> Open backups/
                  </button>
                </div>
                {backupProgress && backupProgress.serverId === server.id && backupProgress.status !== 'complete' && (
                  <div className="rounded-lg bg-[#11141c] border border-[#4f7cff]/40 px-3 py-2 text-[11px] text-indigo-200">{backupProgress.message}</div>
                )}
                <div className="space-y-1.5">
                  <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">Existing Archives ({backups.length})</div>
                  {backups.length === 0 ? (
                    <div className="rounded-lg bg-[#11141c] border border-[#262b38] py-6 text-center text-slate-500">No backup archives yet.</div>
                  ) : (
                    <div className="rounded-lg bg-[#11141c] border border-[#262b38] divide-y divide-[#202534]">
                      {backups.map((b) => (
                        <div key={b.name} className="px-3 py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-mono text-[11px] text-white truncate">{b.name}</div>
                            <div className="text-[10px] text-slate-500">{new Date(b.createdAt).toLocaleString()}</div>
                          </div>
                          <span className="font-mono text-[11px] text-emerald-300 shrink-0">{formatBytes(b.sizeBytes)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {server && section === 'diagnostics' && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-white">Live Process &amp; Memory Diagnostics</h3>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3">
                    <div className="text-[10px] uppercase text-slate-500">Tracked Java PID</div>
                    <div className="text-base font-mono font-bold text-white">{tele?.pid ?? '—'}</div>
                    <div className="text-[10px] text-slate-500">Wrapper PID: {tele?.wrapperPid ?? '—'} · {tele?.isJavaProcess ? 'Verified Java process' : (tele?.processName || 'Offline')}</div>
                  </div>
                  <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3">
                    <div className="text-[10px] uppercase text-slate-500">Last Telemetry Poll</div>
                    <div className="text-base font-mono font-bold text-white">{formatClock(tele?.lastPollAt)}</div>
                    <div className="text-[10px] text-slate-500">CPU: {tele?.ok ? `${tele.cpuPercent.toFixed(1)}%` : '—'}</div>
                  </div>
                  <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3">
                    <div className="text-[10px] uppercase text-slate-500">Live Working Set (RSS)</div>
                    <div className="text-base font-mono font-bold text-emerald-400">{tele?.ok ? formatRamGb(tele.rssBytes) : '—'}</div>
                    <div className="text-[10px] font-mono text-slate-500">Raw bytes: {tele?.rssBytes?.toLocaleString() ?? 0}</div>
                  </div>
                  <div className="rounded-lg bg-[#11141c] border border-[#262b38] p-3">
                    <div className="text-[10px] uppercase text-slate-500">Allocated Max Heap (-Xmx)</div>
                    <div className="text-base font-mono font-bold text-indigo-300">{server.jvm.maxRam}</div>
                    <div className="text-[10px] font-mono text-slate-500">RCON: {server.runtime.rconConnected ? `Connected (:${server.runtime.rconPort})` : `Offline (:${server.runtime.rconPort})`}</div>
                  </div>
                </div>
                {tele?.error && (
                  <div className="rounded-lg bg-amber-500/12 border border-amber-500/35 px-3 py-2 text-[11px] text-amber-200">{tele.error}</div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </DraggableModal>
  );
}
