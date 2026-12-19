import { useState } from 'react';
import { Ban, Plus, Shield, Trash2, UserCheck } from 'lucide-react';
import type { AccessEntry, AccessFiles } from '../../types/server';

interface AccessControlTabProps {
  access: AccessFiles;
  whitelistEnabled: boolean;
  onToggleWhitelist: (enabled: boolean) => void;
  onSaveFile: (fileName: 'whitelist.json' | 'ops.json' | 'banned-players.json' | 'banned-ips.json', entries: AccessEntry[]) => void;
}

type SectionKey = 'whitelist' | 'ops' | 'bannedPlayers' | 'bannedIps';

const FILE_MAP: Record<SectionKey, 'whitelist.json' | 'ops.json' | 'banned-players.json' | 'banned-ips.json'> = {
  whitelist: 'whitelist.json',
  ops: 'ops.json',
  bannedPlayers: 'banned-players.json',
  bannedIps: 'banned-ips.json',
};

export function AccessControlTab({ access, whitelistEnabled, onToggleWhitelist, onSaveFile }: AccessControlTabProps) {
  const [section, setSection] = useState<SectionKey>('whitelist');
  const [valueInput, setValueInput] = useState('');
  const [reasonInput, setReasonInput] = useState('');

  const items = access[section] || [];

  const handleAdd = () => {
    const val = valueInput.trim();
    if (!val) return;
    let entry: AccessEntry;
    if (section === 'whitelist') {
      entry = { uuid: crypto.randomUUID ? crypto.randomUUID() : `offline-${Date.now()}`, name: val };
    } else if (section === 'ops') {
      entry = { uuid: crypto.randomUUID ? crypto.randomUUID() : `offline-${Date.now()}`, name: val, level: 4, bypassesPlayerLimit: false };
    } else if (section === 'bannedPlayers') {
      entry = {
        uuid: crypto.randomUUID ? crypto.randomUUID() : `offline-${Date.now()}`,
        name: val,
        created: new Date().toISOString(),
        source: 'Mc Hub',
        expires: 'forever',
        reason: reasonInput.trim() || 'Banned by operator',
      };
    } else {
      entry = {
        ip: val,
        created: new Date().toISOString(),
        source: 'Mc Hub',
        expires: 'forever',
        reason: reasonInput.trim() || 'IP banned by operator',
      };
    }
    onSaveFile(FILE_MAP[section], [...items, entry]);
    setValueInput('');
    setReasonInput('');
  };

  const handleRemove = (idx: number) => {
    const next = items.filter((_, i) => i !== idx);
    onSaveFile(FILE_MAP[section], next);
  };

  return (
    <div className="h-full flex flex-col gap-2.5 min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          {([
            { key: 'whitelist', label: `Whitelist (${access.whitelist.length})`, icon: UserCheck },
            { key: 'ops', label: `OPs (${access.ops.length})`, icon: Shield },
            { key: 'bannedPlayers', label: `Banned (${access.bannedPlayers.length})`, icon: Ban },
            { key: 'bannedIps', label: `Banned IPs (${access.bannedIps.length})`, icon: Ban },
          ] as const).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setSection(key)}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-medium border inline-flex items-center gap-1.5 ${
                section === key
                  ? 'bg-[#4f7cff] border-[#4f7cff] text-white'
                  : 'bg-[#11141c] border-[#262b38] text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="w-3 h-3" />
              {label}
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
          <span>Enforce Whitelist</span>
          <button
            type="button"
            role="switch"
            aria-checked={whitelistEnabled}
            onClick={() => onToggleWhitelist(!whitelistEnabled)}
            className={`relative w-8 h-[18px] rounded-full transition-colors ${whitelistEnabled ? 'bg-emerald-500' : 'bg-[#2b3245]'}`}
          >
            <span className={`absolute top-[2px] w-3.5 h-3.5 rounded-full bg-white transition-transform ${whitelistEnabled ? 'left-[16px]' : 'left-[2px]'}`} />
          </button>
        </label>
      </div>

      {/* Add bar */}
      <div className="flex flex-wrap gap-1.5 shrink-0">
        <input
          type="text"
          value={valueInput}
          onChange={(e) => setValueInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
          placeholder={section === 'bannedIps' ? 'IP address (e.g. 203.0.113.10)' : 'Minecraft username'}
          className="flex-1 min-w-[180px] h-8 px-2.5 rounded-lg bg-[#11141c] border border-[#262b38] focus:border-[#4f7cff] focus:outline-none text-xs text-white"
        />
        {(section === 'bannedPlayers' || section === 'bannedIps') && (
          <input
            type="text"
            value={reasonInput}
            onChange={(e) => setReasonInput(e.target.value)}
            placeholder="Reason (optional)"
            className="flex-1 min-w-[160px] h-8 px-2.5 rounded-lg bg-[#11141c] border border-[#262b38] focus:border-[#4f7cff] focus:outline-none text-xs text-white"
          />
        )}
        <button
          type="button"
          onClick={handleAdd}
          className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5" />
          Add to {FILE_MAP[section]}
        </button>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto rounded-lg bg-[#11141c] border border-[#262b38] divide-y divide-[#202534] min-h-0">
        {items.length === 0 ? (
          <div className="h-full flex items-center justify-center p-6 text-xs text-slate-500">
            {FILE_MAP[section]} is empty. Changes are written atomically via <code className="mx-1 text-slate-400">.tmp + rename</code>.
          </div>
        ) : (
          items.map((item, idx) => (
            <div key={`${item.name || item.ip}-${idx}`} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="font-semibold text-white truncate">{item.name || item.ip}</div>
                <div className="text-[10px] font-mono text-slate-500 truncate">
                  {section === 'ops' ? `Level ${item.level ?? 4}` : item.reason || item.uuid || ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleRemove(idx)}
                className="h-7 px-2 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-[11px] inline-flex items-center gap-1 shrink-0"
              >
                <Trash2 className="w-3 h-3" />
                Remove
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
