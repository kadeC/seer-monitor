export interface CurvePoint {
  tempC: number;
  dutyPct: number;
}

export type CoolingPresetId = 'zero_rpm' | 'quiet' | 'balanced' | 'extreme' | 'custom';
export type PumpMode = 'quiet' | 'balanced' | 'extreme';

export interface CoolingConfig {
  activePreset: CoolingPresetId;
  curve: CurvePoint[];
  pumpMode: PumpMode;
}

export interface FanChannelReading {
  id: string;
  name: string;
  rpm: number;
  dutyPct: number;
  maxRpm: number;
  sensorSource: string;
}

export type LightingMode = 'static' | 'breathe' | 'thermal' | 'aurora';

export interface LightingConfig {
  enabled: boolean;
  mode: LightingMode;
  primaryColor: string;
  secondaryColor: string;
  brightness: number;
  syncAll: boolean;
}

export interface PeripheralDevice {
  id: string;
  name: string;
  category: 'cooler' | 'memory' | 'fans' | 'mouse' | 'headset';
  status: string;
  batteryPct: number | null;
  tempC: number | null;
  firmware: string;
}

export interface ProcessMetric {
  pid: number;
  name: string;
  cpuPct: number;
  memoryMb: number;
}

export interface DiskMetric {
  name: string;
  mountPoint: string;
  usedGb: number;
  totalGb: number;
  usagePct: number;
}

export interface TelemetrySnapshot {
  timestampMs: number;
  source: 'native' | 'simulated';
  hostname: string;
  osName: string;
  uptimeSecs: number;

  cpuBrand: string;
  cpuUsagePct: number;
  cpuFreqGhz: number;
  cpuTempC: number;
  cpuPowerW: number;
  cpuCores: number[];

  gpuName: string;
  gpuUsagePct: number;
  gpuTempC: number;
  gpuFreqMhz: number;
  gpuVramUsedGb: number;
  gpuVramTotalGb: number;
  gpuPowerW: number;

  memUsedGb: number;
  memTotalGb: number;
  memUsagePct: number;
  swapUsedGb: number;
  swapTotalGb: number;

  netDownKbps: number;
  netUpKbps: number;
  netInterface: string;

  disks: DiskMetric[];
  fans: FanChannelReading[];
  devices: PeripheralDevice[];
  topProcesses: ProcessMetric[];
}

export interface TelemetryHistory {
  cpuUsage: number[];
  cpuTemp: number[];
  gpuUsage: number[];
  gpuTemp: number[];
  netDown: number[];
  netUp: number[];
  memUsage: number[];
}

export type WidgetId = 'clock' | 'cpu' | 'gpu' | 'memory' | 'network' | 'cooling';

export interface WidgetPlacement {
  id: WidgetId;
  title: string;
  visible: boolean;
  x: number;
  y: number;
  width: number;
  poppedOut?: boolean;
}

export type AccentPresetId = 'glacier' | 'titanium' | 'amber' | 'sage' | 'custom';
export type WallpaperPresetId = 'theme' | 'alpine' | 'obsidian' | 'slate';
export type ClockFormat = '24h' | '12h';
export type ThemeSurfaceMode = 'dark' | 'light';

export interface ThemeTokens {
  accent: string;
  surface: string;
  background: string;
  surfaceMode: ThemeSurfaceMode;
  borderRadius: number; // 6 to 24 px
  borderIntensity: number; // 0 to 100 %
}

export interface ThemePreset {
  id: string;
  name: string;
  wallpaper: WallpaperPresetId;
  glassOpacity: number;
  glassBlur: number;
  tokens: ThemeTokens;
  builtin?: boolean;
}

export interface AppearanceConfig {
  accent: AccentPresetId;
  themeId: string;
  theme: ThemeTokens;
  savedThemes: ThemePreset[];
  clockFormat: ClockFormat;
  glassOpacity: number; // 0.25 to 0.90
  glassBlur: number; // 8 to 36 px
  widgetScale: number; // 0.85 to 1.15
  snapToGrid: boolean;
  locked: boolean;
  centerLayout: boolean;
  wallpaper: WallpaperPresetId;
}
