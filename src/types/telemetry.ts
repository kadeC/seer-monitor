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

export type AccentPresetId = 'glacier' | 'titanium' | 'amber' | 'sage';
export type WallpaperPresetId = 'alpine' | 'obsidian' | 'slate';

export interface AppearanceConfig {
  accent: AccentPresetId;
  glassOpacity: number; // 0.25 to 0.85
  glassBlur: number; // 8 to 36 px
  widgetScale: number; // 0.85 to 1.15
  snapToGrid: boolean;
  locked: boolean;
  wallpaper: WallpaperPresetId;
}
