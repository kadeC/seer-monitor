import type {
  AppearanceConfig,
  CoolingConfig,
  LightingConfig,
  WidgetPlacement,
  X3dOptimizerConfig,
} from '../types/telemetry';
import { DEFAULT_THEME_TOKENS, LEGACY_ACCENT_HEX } from './themes';
import { PRESET_CURVES } from './telemetryBridge';

const STORAGE_KEY = 'seer_monitor_state_v1';

export interface PersistedState {
  widgets: WidgetPlacement[];
  appearance: AppearanceConfig;
  cooling: CoolingConfig;
  lighting: LightingConfig;
  x3dOptimizer: X3dOptimizerConfig;
}

export const DEFAULT_X3D_OPTIMIZER: X3dOptimizerConfig = {
  autoEnforce: false,
  rules: [],
};

export const DEFAULT_WIDGETS: WidgetPlacement[] = [
  { id: 'clock', title: 'Chronometer & Uptime', visible: true, x: 116, y: 127, width: 320 },
  { id: 'cpu', title: 'CPU & Thermal Core', visible: true, x: 460, y: 127, width: 320 },
  { id: 'gpu', title: 'GPU & VRAM Telemetry', visible: true, x: 804, y: 127, width: 320 },
  { id: 'memory', title: 'Memory & Storage', visible: true, x: 116, y: 357, width: 320 },
  { id: 'network', title: 'Network Waveform', visible: true, x: 460, y: 357, width: 320 },
  { id: 'cooling', title: 'Cooling Profile Pill', visible: true, x: 804, y: 357, width: 320 },
];

export const DEFAULT_APPEARANCE: AppearanceConfig = {
  accent: 'glacier',
  themeId: 'obsidian',
  theme: { ...DEFAULT_THEME_TOKENS },
  savedThemes: [],
  clockFormat: '24h',
  glassOpacity: 0.56,
  glassBlur: 22,
  widgetScale: 1,
  snapToGrid: true,
  locked: false,
  centerLayout: true,
  wallpaper: 'alpine',
};

export const DEFAULT_COOLING: CoolingConfig = {
  activePreset: 'balanced',
  curve: PRESET_CURVES.balanced,
  pumpMode: 'balanced',
};

export const DEFAULT_LIGHTING: LightingConfig = {
  enabled: true,
  mode: 'thermal',
  primaryColor: '#5ce1e6',
  secondaryColor: '#38bdf8',
  brightness: 72,
  syncAll: true,
};

function hydrateAppearance(raw?: Partial<AppearanceConfig>): AppearanceConfig {
  if (!raw) {
    return {
      ...DEFAULT_APPEARANCE,
      theme: { ...DEFAULT_THEME_TOKENS },
      savedThemes: [],
    };
  }

  const legacyAccent =
    raw.accent && raw.accent !== 'custom' && raw.accent in LEGACY_ACCENT_HEX
      ? LEGACY_ACCENT_HEX[raw.accent]
      : DEFAULT_THEME_TOKENS.accent;

  const theme = {
    ...DEFAULT_THEME_TOKENS,
    accent: legacyAccent,
    ...(raw.theme ?? {}),
  };

  return {
    ...DEFAULT_APPEARANCE,
    ...raw,
    theme,
    savedThemes: Array.isArray(raw.savedThemes) ? raw.savedThemes : [],
    clockFormat: raw.clockFormat === '12h' ? '12h' : '24h',
    centerLayout: typeof raw.centerLayout === 'boolean' ? raw.centerLayout : true,
  };
}

function hydrateX3dOptimizer(raw?: Partial<X3dOptimizerConfig>): X3dOptimizerConfig {
  if (!raw) {
    return { ...DEFAULT_X3D_OPTIMIZER, rules: [] };
  }
  return {
    autoEnforce: Boolean(raw.autoEnforce),
    rules: Array.isArray(raw.rules) ? raw.rules : [],
  };
}

export function loadPersistedState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        widgets: DEFAULT_WIDGETS,
        appearance: hydrateAppearance(),
        cooling: DEFAULT_COOLING,
        lighting: DEFAULT_LIGHTING,
        x3dOptimizer: hydrateX3dOptimizer(),
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      widgets:
        Array.isArray(parsed.widgets) && parsed.widgets.length === DEFAULT_WIDGETS.length
          ? parsed.widgets
          : DEFAULT_WIDGETS,
      appearance: hydrateAppearance(parsed.appearance),
      cooling: { ...DEFAULT_COOLING, ...(parsed.cooling ?? {}) },
      lighting: { ...DEFAULT_LIGHTING, ...(parsed.lighting ?? {}) },
      x3dOptimizer: hydrateX3dOptimizer(parsed.x3dOptimizer),
    };
  } catch {
    return {
      widgets: DEFAULT_WIDGETS,
      appearance: hydrateAppearance(),
      cooling: DEFAULT_COOLING,
      lighting: DEFAULT_LIGHTING,
      x3dOptimizer: hydrateX3dOptimizer(),
    };
  }
}

export function savePersistedState(state: PersistedState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}
