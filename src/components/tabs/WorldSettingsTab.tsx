import { useEffect, useState } from 'react';
import { Code2, RotateCcw, Save, Sliders } from 'lucide-react';
import type { ServerProfile, ServerProperties } from '../../types/server';
import { propertiesToText, textToProperties } from '../../utils/format';

interface WorldSettingsTabProps {
  server: ServerProfile;
  onSaveProperties: (props: ServerProperties) => void;
}

type Group = {
  title: string;
  fields: Array<{
    key: keyof ServerProperties & string;
    label: string;
    type: 'text' | 'number' | 'boolean' | 'select';
    options?: string[];
  }>;
};

const GROUPS: Group[] = [
  {
    title: 'Gameplay & Rules',
    fields: [
      { key: 'gamemode', label: 'Default Gamemode', type: 'select', options: ['survival', 'creative', 'adventure', 'spectator'] },
      { key: 'difficulty', label: 'Difficulty', type: 'select', options: ['peaceful', 'easy', 'normal', 'hard'] },
      { key: 'pvp', label: 'PvP Combat', type: 'boolean' },
      { key: 'hardcore', label: 'Hardcore Mode', type: 'boolean' },
      { key: 'allow-flight', label: 'Allow Flight', type: 'boolean' },
      { key: 'enable-command-block', label: 'Command Blocks', type: 'boolean' },
      { key: 'spawn-protection', label: 'Spawn Protection Radius', type: 'number' },
      { key: 'max-players', label: 'Max Players', type: 'number' },
    ],
  },
  {
    title: 'World Generation',
    fields: [
      { key: 'level-name', label: 'Level Folder Name', type: 'text' },
      { key: 'level-seed', label: 'Level Seed', type: 'text' },
      { key: 'level-type', label: 'Level Type', type: 'select', options: ['minecraft:normal', 'minecraft:flat', 'minecraft:large_biomes', 'minecraft:amplified'] },
      { key: 'generate-structures', label: 'Generate Structures', type: 'boolean' },
      { key: 'allow-nether', label: 'Allow Nether', type: 'boolean' },
      { key: 'spawn-animals', label: 'Spawn Animals', type: 'boolean' },
      { key: 'spawn-monsters', label: 'Spawn Monsters', type: 'boolean' },
      { key: 'spawn-npcs', label: 'Spawn Villagers (NPCs)', type: 'boolean' },
    ],
  },
  {
    title: 'Network, Security & Performance',
    fields: [
      { key: 'server-port', label: 'Game Server Port', type: 'number' },
      { key: 'rcon.port', label: 'RCON Port', type: 'number' },
      { key: 'enable-rcon', label: 'Enable RCON', type: 'boolean' },
      { key: 'online-mode', label: 'Online Mode (Mojang Auth)', type: 'boolean' },
      { key: 'view-distance', label: 'View Distance (chunks)', type: 'number' },
      { key: 'simulation-distance', label: 'Simulation Distance', type: 'number' },
      { key: 'network-compression-threshold', label: 'Compression Threshold', type: 'number' },
      { key: 'sync-chunk-writes', label: 'Sync Chunk Writes', type: 'boolean' },
    ],
  },
];

export function WorldSettingsTab({ server, onSaveProperties }: WorldSettingsTabProps) {
  const [draft, setDraft] = useState<ServerProperties>(server.properties);
  const [rawView, setRawView] = useState(false);
  const [rawText, setRawText] = useState(() => propertiesToText(server.properties));

  useEffect(() => {
    setDraft(server.properties);
    setRawText(propertiesToText(server.properties));
  }, [server.id, server.properties]);

  const isDirty = JSON.stringify(draft) !== JSON.stringify(server.properties);

  const setField = (key: string, value: string | boolean) => {
    setDraft((prev) => {
      const next = { ...prev, [key]: value };
      setRawText(propertiesToText(next));
      return next;
    });
  };

  const handleRawChange = (text: string) => {
    setRawText(text);
    setDraft(textToProperties(text, server.properties));
  };

  return (
    <div className="space-y-2.5 h-full flex flex-col min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setRawView(false)}
            className={`h-8 px-3 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 ${
              !rawView ? 'bg-[#4f7cff] border-[#4f7cff] text-white' : 'bg-[#11141c] border-[#262b38] text-slate-400 hover:text-white'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            Visual Editor
          </button>
          <button
            type="button"
            onClick={() => {
              setRawText(propertiesToText(draft));
              setRawView(true);
            }}
            className={`h-8 px-3 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 ${
              rawView ? 'bg-[#4f7cff] border-[#4f7cff] text-white' : 'bg-[#11141c] border-[#262b38] text-slate-400 hover:text-white'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            server.properties
          </button>
          {isDirty && (
            <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-[10px] font-semibold text-amber-300">
              Unsaved changes
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!isDirty}
            onClick={() => {
              setDraft(server.properties);
              setRawText(propertiesToText(server.properties));
            }}
            className="h-8 px-3 rounded-lg bg-[#1c2130] hover:bg-[#273049] disabled:opacity-40 text-xs text-slate-300 inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
          <button
            type="button"
            disabled={!isDirty}
            onClick={() => onSaveProperties(draft)}
            className="h-8 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-[#222838] disabled:text-slate-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            Save Atomically
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto pr-0.5 min-h-0">
        {rawView ? (
          <textarea
            value={rawText}
            onChange={(e) => handleRawChange(e.target.value)}
            spellCheck={false}
            className="w-full h-full min-h-[240px] p-3.5 rounded-lg bg-[#0c0e14] border border-[#262b38] focus:border-[#4f7cff] focus:outline-none font-mono text-[11px] text-slate-200 leading-relaxed resize-none"
          />
        ) : (
          <div className="space-y-3">
            {GROUPS.map((group) => (
              <div key={group.title} className="rounded-lg bg-[#11141c] border border-[#262b38] p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
                  {group.title}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {group.fields.map((field) => {
                    const value = draft[field.key];
                    if (field.type === 'boolean') {
                      return (
                        <div
                          key={field.key}
                          className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#161922] border border-[#262b38]"
                        >
                          <div className="min-w-0">
                            <div className="text-[11px] font-medium text-slate-200 truncate">{field.label}</div>
                            <div className="text-[9px] font-mono text-slate-500 truncate">{field.key}</div>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={Boolean(value)}
                            onClick={() => setField(field.key, !value)}
                            className={`relative w-8 h-[18px] rounded-full transition-colors shrink-0 ${
                              value ? 'bg-emerald-500' : 'bg-[#2b3245]'
                            }`}
                          >
                            <span
                              className={`absolute top-[2px] w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                                value ? 'left-[16px]' : 'left-[2px]'
                              }`}
                            />
                          </button>
                        </div>
                      );
                    }
                    return (
                      <div key={field.key} className="px-2.5 py-2 rounded-lg bg-[#161922] border border-[#262b38] space-y-1">
                        <label className="text-[11px] font-medium text-slate-200 truncate block">{field.label}</label>
                        {field.type === 'select' ? (
                          <select
                            value={String(value ?? '')}
                            onChange={(e) => setField(field.key, e.target.value)}
                            className="w-full h-7 px-2 rounded bg-[#0f1117] border border-[#2a3142] text-[11px] font-mono text-white"
                          >
                            {field.options?.map((opt) => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type={field.type}
                            value={String(value ?? '')}
                            onChange={(e) => setField(field.key, e.target.value)}
                            className="w-full h-7 px-2 rounded bg-[#0f1117] border border-[#2a3142] focus:border-[#4f7cff] focus:outline-none text-[11px] font-mono text-white"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
