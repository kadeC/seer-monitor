import type {
  AppearanceConfig,
  CoolingConfig,
  LightingConfig,
  WidgetPlacement,
} from '../types/telemetry';
import { PRESET_CURVES } from './telemetryBridge';

const STORAGE_KEY = 'seer_monitor_state_v1';

export interface PersistedState {
  widgets: WidgetPlacement[];
  appearance: AppearanceConfig;
  cooling: CoolingConfig;
  lighting: LightingConfig;
}

export const DEFAULT_WIDGETS: WidgetPlacement[] = [
  { id: 'clock', title: 'Chronometer & Uptime', visible: true, x: 44, y: 36, width: 320 },
  { id: 'cpu', title: 'CPU & Thermal Core', visible: true, x: 44, y: 228, width: 320 },
  { id: 'gpu', title: 'GPU & VRAM Telemetry', visible: true, x: 392, y: 228, width: 320 },
  { id: 'memory', title: 'Memory & Storage', visible: true, x: 44, y: 468, width: 320 },
  { id: 'network', title: 'Network Waveform', visible: true, x: 392, y: 468, width: 320 },
  { id: 'cooling', title: 'Cooling Profile Pill', visible: true, x: 392, y: 36, width: 320 },
];

export const DEFAULT_APPEARANCE: AppearanceConfig = {
  accent: 'glacier',
  glassOpacity: 0.56,
  glassBlur: 22,
  widgetScale: 1,
  snapToGrid: true,
  locked: false,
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

export function loadPersistedState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        widgets: DEFAULT_WIDGETS,
        appearance: DEFAULT_APPEARANCE,
        cooling: DEFAULT_COOLING,
        lighting: DEFAULT_LIGHTING,
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      widgets: Array.isArray(parsed.widgets) && parsed.widgets.length === DEFAULT_WIDGETS.length
        ? parsed.widgets
        : DEFAULT_WIDGETS,
      appearance: { ...DEFAULT_APPEARANCE, ...(parsed.appearance ?? {}) },
      cooling: { ...DEFAULT_COOLING, ...(parsed.cooling ?? {}) },
      lighting: { ...DEFAULT_LIGHTING, ...(parsed.lighting ?? {}) },
    };
  } catch {
    return {
      widgets: DEFAULT_WIDGETS,
      appearance: DEFAULT_APPEARANCE,
      cooling: DEFAULT_COOLING,
      lighting: DEFAULT_LIGHTING,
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
