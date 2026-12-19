import type { FloatingWindowState, PanelId, ThemePresetId, ThemeTokens, UiPreferences } from '../types/ui';

export const UI_PREFS_STORAGE_KEY = 'mchub_ui_prefs_v1';

export const THEME_PRESETS: Record<ThemePresetId, ThemeTokens> = {
  midnight: {
    id: 'midnight',
    label: 'Midnight Slate',
    swatch: '#161922',
    rootBg: '#0f1117',
    barBg: '#12151e',
    cardBg: '#161922',
    insetBg: '#11141c',
    elevatedBg: '#1c2130',
    border: '#262b38',
    borderStrong: '#343c50',
    text: '#e5e9f0',
    muted: '#94a3b8',
  },
  obsidian: {
    id: 'obsidian',
    label: 'Obsidian OLED',
    swatch: '#090b0f',
    rootBg: '#050609',
    barBg: '#0b0d12',
    cardBg: '#0e1118',
    insetBg: '#090b10',
    elevatedBg: '#151923',
    border: '#1f2430',
    borderStrong: '#2e3547',
    text: '#eef2f6',
    muted: '#8c99ad',
  },
  crimson: {
    id: 'crimson',
    label: 'Nether Crimson',
    swatch: '#24131a',
    rootBg: '#130c10',
    barBg: '#191015',
    cardBg: '#1e1319',
    insetBg: '#160e13',
    elevatedBg: '#2a1a22',
    border: '#3a2430',
    borderStrong: '#523244',
    text: '#f3e9ed',
    muted: '#b096a1',
  },
  ocean: {
    id: 'ocean',
    label: 'Deep Ocean',
    swatch: '#0f1e2e',
    rootBg: '#081018',
    barBg: '#0c1622',
    cardBg: '#101d2b',
    insetBg: '#0b1520',
    elevatedBg: '#17283b',
    border: '#20364f',
    borderStrong: '#2f4e70',
    text: '#e6eff8',
    muted: '#8aa5bf',
  },
  emerald: {
    id: 'emerald',
    label: 'Overworld Pine',
    swatch: '#10201a',
    rootBg: '#09120e',
    barBg: '#0d1914',
    cardBg: '#12211b',
    insetBg: '#0d1813',
    elevatedBg: '#192e25',
    border: '#223d31',
    borderStrong: '#305746',
    text: '#e7f2ec',
    muted: '#8eb09f',
  },
};

export const ACCENT_SWATCHES = [
  { id: 'indigo', label: 'Indigo', hex: '#4f7cff' },
  { id: 'emerald', label: 'Emerald', hex: '#10b981' },
  { id: 'cyan', label: 'Cyan', hex: '#06b6d4' },
  { id: 'violet', label: 'Violet', hex: '#8b5cf6' },
  { id: 'amber', label: 'Amber', hex: '#f59e0b' },
  { id: 'rose', label: 'Rose', hex: '#f43f5e' },
];

export const PANEL_META: Record<PanelId, { title: string; minW: number; minH: number }> = {
  info: { title: 'Server Information', minW: 300, minH: 200 },
  controls: { title: 'Server Controls', minW: 300, minH: 220 },
  console: { title: 'Console & Live Logs', minW: 340, minH: 220 },
  players: { title: 'Connected Players', minW: 240, minH: 260 },
  workspace: { title: 'Workspace Tabs', minW: 480, minH: 300 },
};

export function createAutoTiledWindows(viewportW = 1400, viewportH = 780): Record<PanelId, FloatingWindowState> {
  const pad = 12;
  const usableW = Math.max(960, viewportW - pad * 2);
  const usableH = Math.max(580, viewportH - pad * 2);
  const topH = Math.max(248, Math.round(usableH * 0.37));
  const botH = Math.max(300, usableH - topH - pad);
  const topCardW = Math.floor((usableW - pad * 2) / 3);
  const playersW = Math.max(255, Math.min(310, Math.round(usableW * 0.21)));

  return {
    info: { x: pad, y: pad, w: topCardW, h: topH, z: 1 },
    controls: { x: pad + topCardW + pad, y: pad, w: topCardW, h: topH, z: 2 },
    console: { x: pad + (topCardW + pad) * 2, y: pad, w: usableW - (topCardW + pad) * 2, h: topH, z: 3 },
    players: { x: pad, y: pad + topH + pad, w: playersW, h: botH, z: 4 },
    workspace: { x: pad + playersW + pad, y: pad + topH + pad, w: usableW - playersW - pad, h: botH, z: 5 },
  };
}

export function getDefaultUiPreferences(): UiPreferences {
  return {
    theme: 'midnight',
    accent: '#4f7cff',
    density: 'comfortable',
    radiusPx: 12,
    fontScale: 100,
    glassCards: false,
    snapToGrid: true,
    layoutMode: 'docked',
    topRowOrder: ['info', 'controls', 'console'],
    bottomRowOrder: ['players', 'workspace'],
    visiblePanels: {
      info: true,
      controls: true,
      console: true,
      players: true,
      workspace: true,
    },
    floatingWindows: createAutoTiledWindows(
      typeof window !== 'undefined' ? window.innerWidth : 1440,
      typeof window !== 'undefined' ? window.innerHeight - 80 : 780,
    ),
  };
}

export function loadUiPreferences(): UiPreferences {
  const defaults = getDefaultUiPreferences();
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(UI_PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<UiPreferences>;
    return {
      ...defaults,
      ...parsed,
      topRowOrder: Array.isArray(parsed.topRowOrder) && parsed.topRowOrder.length > 0 ? parsed.topRowOrder : defaults.topRowOrder,
      bottomRowOrder: Array.isArray(parsed.bottomRowOrder) && parsed.bottomRowOrder.length > 0 ? parsed.bottomRowOrder : defaults.bottomRowOrder,
      visiblePanels: { ...defaults.visiblePanels, ...(parsed.visiblePanels || {}) },
      floatingWindows: {
        info: { ...defaults.floatingWindows.info, ...(parsed.floatingWindows?.info || {}) },
        controls: { ...defaults.floatingWindows.controls, ...(parsed.floatingWindows?.controls || {}) },
        console: { ...defaults.floatingWindows.console, ...(parsed.floatingWindows?.console || {}) },
        players: { ...defaults.floatingWindows.players, ...(parsed.floatingWindows?.players || {}) },
        workspace: { ...defaults.floatingWindows.workspace, ...(parsed.floatingWindows?.workspace || {}) },
      },
    };
  } catch {
    return defaults;
  }
}

export function saveUiPreferences(prefs: UiPreferences) {
  try {
    localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota
  }
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(22, 25, 34, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function applyUiThemeVars(prefs: UiPreferences) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const tokens = THEME_PRESETS[prefs.theme] || THEME_PRESETS.midnight;

  const pad = prefs.density === 'compact' ? '8px' : prefs.density === 'spacious' ? '16px' : '12px';
  const gap = prefs.density === 'compact' ? '8px' : prefs.density === 'spacious' ? '16px' : '12px';
  const cardBg = prefs.glassCards ? hexToRgba(tokens.cardBg, 0.78) : tokens.cardBg;

  root.style.setProperty('--ui-root-bg', tokens.rootBg);
  root.style.setProperty('--ui-bar-bg', tokens.barBg);
  root.style.setProperty('--ui-card-bg', cardBg);
  root.style.setProperty('--ui-card-solid', tokens.cardBg);
  root.style.setProperty('--ui-inset-bg', tokens.insetBg);
  root.style.setProperty('--ui-elevated-bg', tokens.elevatedBg);
  root.style.setProperty('--ui-border', tokens.border);
  root.style.setProperty('--ui-border-strong', tokens.borderStrong);
  root.style.setProperty('--ui-text', tokens.text);
  root.style.setProperty('--ui-muted', tokens.muted);
  root.style.setProperty('--ui-accent', prefs.accent || '#4f7cff');
  root.style.setProperty('--ui-accent-soft', hexToRgba(prefs.accent || '#4f7cff', 0.16));
  root.style.setProperty('--ui-accent-ring', hexToRgba(prefs.accent || '#4f7cff', 0.42));
  root.style.setProperty('--ui-radius', `${Math.max(4, Math.min(20, prefs.radiusPx))}px`);
  root.style.setProperty('--ui-gap', gap);
  root.style.setProperty('--ui-pad', pad);
  root.style.setProperty('--ui-font-scale', `${Math.max(85, Math.min(115, prefs.fontScale))}%`);
  root.style.fontSize = `${Math.round((16 * Math.max(85, Math.min(115, prefs.fontScale))) / 100)}px`;
  root.dataset.uiGlass = prefs.glassCards ? 'true' : 'false';
  root.dataset.uiDensity = prefs.density;
}
