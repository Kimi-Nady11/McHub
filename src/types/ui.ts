export type ThemePresetId = 'midnight' | 'obsidian' | 'crimson' | 'ocean' | 'emerald';

export type UiDensity = 'compact' | 'comfortable' | 'spacious';

export type LayoutMode = 'docked' | 'floating';

export type PanelId = 'info' | 'controls' | 'console' | 'players' | 'workspace';

export interface FloatingWindowState {
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  minimized?: boolean;
  maximized?: boolean;
}

export interface UiPreferences {
  theme: ThemePresetId;
  accent: string;
  density: UiDensity;
  radiusPx: number;
  fontScale: number;
  glassCards: boolean;
  snapToGrid: boolean;
  layoutMode: LayoutMode;
  topRowOrder: PanelId[];
  bottomRowOrder: PanelId[];
  visiblePanels: Record<PanelId, boolean>;
  floatingWindows: Record<PanelId, FloatingWindowState>;
}

export interface ThemeTokens {
  id: ThemePresetId;
  label: string;
  swatch: string;
  rootBg: string;
  barBg: string;
  cardBg: string;
  insetBg: string;
  elevatedBg: string;
  border: string;
  borderStrong: string;
  text: string;
  muted: string;
}
