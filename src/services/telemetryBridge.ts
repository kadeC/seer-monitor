import type {
  AffinityTarget,
  CoolingConfig,
  CoolingPresetId,
  CoreTelemetry,
  CurvePoint,
  EnforceResult,
  LightingConfig,
  ProcessAffinityInfo,
  RyzenTelemetry,
  TelemetrySnapshot,
  X3dOptimizerConfig,
} from '../types/telemetry';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export const PRESET_CURVES: Record<Exclude<CoolingPresetId, 'custom'>, CurvePoint[]> = {
  zero_rpm: [
    { tempC: 25, dutyPct: 0 },
    { tempC: 45, dutyPct: 0 },
    { tempC: 55, dutyPct: 32 },
    { tempC: 70, dutyPct: 62 },
    { tempC: 85, dutyPct: 95 },
  ],
  quiet: [
    { tempC: 25, dutyPct: 20 },
    { tempC: 45, dutyPct: 28 },
    { tempC: 62, dutyPct: 45 },
    { tempC: 75, dutyPct: 68 },
    { tempC: 88, dutyPct: 92 },
  ],
  balanced: [
    { tempC: 25, dutyPct: 28 },
    { tempC: 42, dutyPct: 38 },
    { tempC: 58, dutyPct: 56 },
    { tempC: 72, dutyPct: 78 },
    { tempC: 85, dutyPct: 100 },
  ],
  extreme: [
    { tempC: 25, dutyPct: 45 },
    { tempC: 40, dutyPct: 62 },
    { tempC: 55, dutyPct: 78 },
    { tempC: 70, dutyPct: 94 },
    { tempC: 82, dutyPct: 100 },
  ],
};

export function interpolateDuty(tempC: number, curve: CurvePoint[]): number {
  if (!curve.length) return 40;
  const sorted = [...curve].sort((a, b) => a.tempC - b.tempC);
  if (tempC <= sorted[0].tempC) return clamp(sorted[0].dutyPct, 0, 100);
  const last = sorted[sorted.length - 1];
  if (tempC >= last.tempC) return clamp(last.dutyPct, 0, 100);

  for (let i = 0; i < sorted.length - 1; i++) {
    const p0 = sorted[i];
    const p1 = sorted[i + 1];
    if (tempC >= p0.tempC && tempC <= p1.tempC) {
      const span = Math.max(0.01, p1.tempC - p0.tempC);
      const t = (tempC - p0.tempC) / span;
      return clamp(p0.dutyPct + t * (p1.dutyPct - p0.dutyPct), 0, 100);
    }
  }
  return 40;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * High-fidelity physics-inspired telemetry simulator for browser preview mode.
 * Correlates CPU/GPU load -> thermal inertia -> fan curve response -> wattage.
 */
class TelemetrySimulator {
  private tick = 0;
  private cpuUsage = 24;
  private cpuTemp = 44;
  private gpuUsage = 18;
  private gpuTemp = 41;
  private memUsage = 46;
  private netDown = 1840;
  private netUp = 310;
  private stressBurst = 0;

  triggerWorkloadSpike() {
    this.stressBurst = 12;
  }

  sample(cooling: CoolingConfig): TelemetrySnapshot {
    this.tick += 1;

    // Gentle organic workload waves + optional burst
    if (this.stressBurst > 0) {
      this.stressBurst -= 1;
    }

    const targetCpu =
      this.stressBurst > 0
        ? 72 + Math.sin(this.tick * 0.7) * 14
        : 22 + Math.sin(this.tick * 0.19) * 12 + Math.cos(this.tick * 0.43) * 6 + (Math.random() - 0.45) * 8;

    const targetGpu =
      this.stressBurst > 0
        ? 84 + Math.cos(this.tick * 0.5) * 10
        : 18 + Math.sin(this.tick * 0.14 + 1.2) * 14 + (Math.random() - 0.48) * 7;

    this.cpuUsage = clamp(this.cpuUsage + (targetCpu - this.cpuUsage) * 0.35, 4, 98);
    this.gpuUsage = clamp(this.gpuUsage + (targetGpu - this.gpuUsage) * 0.28, 3, 99);

    // Compute current fan cooling efficacy from active curve
    const cpuDuty = interpolateDuty(this.cpuTemp, cooling.curve);
    const gpuDuty = interpolateDuty(this.gpuTemp, cooling.curve);
    const coolingOffset = (cpuDuty - 45) * 0.14;
    const gpuCoolingOffset = (gpuDuty - 45) * 0.12;

    const eqCpuTemp = 33 + this.cpuUsage * 0.52 - coolingOffset;
    const eqGpuTemp = 34 + this.gpuUsage * 0.44 - gpuCoolingOffset;

    // Thermal inertia
    this.cpuTemp = clamp(this.cpuTemp + (eqCpuTemp - this.cpuTemp) * 0.22, 26, 94);
    this.gpuTemp = clamp(this.gpuTemp + (eqGpuTemp - this.gpuTemp) * 0.18, 28, 89);

    this.memUsage = clamp(this.memUsage + (Math.random() - 0.5) * 0.6 + (this.stressBurst > 0 ? 0.8 : -0.1), 38, 76);

    const spikeDown = Math.random() > 0.84 ? Math.random() * 14500 : 0;
    const targetDown = 950 + Math.sin(this.tick * 0.31) * 750 + spikeDown + Math.random() * 600;
    const targetUp = 180 + Math.cos(this.tick * 0.27) * 120 + (Math.random() > 0.88 ? 2200 : 0) + Math.random() * 140;
    this.netDown = Math.max(24, this.netDown + (targetDown - this.netDown) * 0.42);
    this.netUp = Math.max(12, this.netUp + (targetUp - this.netUp) * 0.42);

    const cpuCores = Array.from({ length: 16 }, (_, idx) => {
      const wave = Math.sin(this.tick * 0.45 + idx * 0.72) * 18;
      const bias = idx < 8 ? 10 : -8;
      return round1(clamp(this.cpuUsage + wave + bias + (Math.random() - 0.5) * 9, 1.5, 100));
    });

    const cores: CoreTelemetry[] = cpuCores.map((usagePct, coreIndex) => {
      const ccd = coreIndex < 8 ? 0 : 1;
      const ord = coreIndex % 8;
      const isVcacheCcd = ccd === 0;
      const rank = ord === 0 ? 1 : ord === 1 ? 2 : 3;
      const state: CoreTelemetry['state'] =
        usagePct < 4 ? 'sleep' : usagePct < 16 ? 'idle' : usagePct > 55 ? 'boost' : 'active';
      const maxBoost = isVcacheCcd ? 5350 : 5700;
      const freqMhz = Math.round(
        state === 'sleep'
          ? 2400 + (coreIndex % 3) * 80
          : 3450 + Math.pow(usagePct / 100, 0.58) * (maxBoost - 3450)
      );
      const baseTemp = isVcacheCcd ? this.cpuTemp + 1.4 : this.cpuTemp - 2.6;
      const tempC = round1(clamp(baseTemp + (usagePct - this.cpuUsage) * 0.16, 28, 92));
      const voltageV =
        Math.round(
          (state === 'sleep'
            ? 0.79
            : state === 'boost'
              ? (isVcacheCcd ? 1.19 : 1.28) + (usagePct / 100) * 0.08
              : 1.04 + (usagePct / 100) * 0.15) * 1000
        ) / 1000;

      return {
        coreIndex,
        ccd,
        isVcacheCcd,
        isPreferred: rank <= 2 || isVcacheCcd,
        rank,
        usagePct,
        freqMhz,
        tempC,
        voltageV,
        state,
        logicalIds: [coreIndex * 2, coreIndex * 2 + 1],
      };
    });

    const ccd0Cores = cores.filter((c) => c.ccd === 0);
    const ccd1Cores = cores.filter((c) => c.ccd === 1);
    const ccd0Temp = round1(ccd0Cores.reduce((s, c) => s + c.tempC, 0) / ccd0Cores.length);
    const ccd1Temp = round1(ccd1Cores.reduce((s, c) => s + c.tempC, 0) / ccd1Cores.length);
    const peakSpeedMhz = Math.max(...cores.map((c) => c.freqMhz));
    const avgEffectiveMhz = Math.round(cores.reduce((s, c) => s + c.freqMhz, 0) / cores.length);
    const cpuPowerW = round1(28 + this.cpuUsage * 1.42);
    const coreVoltageV = Math.max(...cores.map((c) => c.voltageV));
    const tdcA = round1(clamp((cpuPowerW / Math.max(0.9, coreVoltageV)) * 0.72, 12, 120));
    const edcA = round1(clamp(tdcA * (1.3 + (this.cpuUsage / 100) * 0.22), 20, 180));

    const ryzen: RyzenTelemetry = {
      cpuBrand: 'AMD Ryzen 9 9950X3D · 16-Core',
      isAmdRyzen: true,
      isX3d: true,
      isDualCcdX3d: true,
      physicalCores: 16,
      logicalThreads: 32,
      ccdCount: 2,
      vcacheCcd: 0,
      freqCcd: 1,
      vcacheLogicalIds: Array.from({ length: 16 }, (_, i) => i),
      freqLogicalIds: Array.from({ length: 16 }, (_, i) => i + 16),
      preferredLogicalIds: Array.from({ length: 16 }, (_, i) => i),
      peakSpeedMhz,
      avgEffectiveMhz,
      tctlTempC: round1(this.cpuTemp),
      tdieTempC: round1((ccd0Temp + ccd1Temp) / 2),
      ccdTempsC: [ccd0Temp, ccd1Temp],
      thermalLimitC: 95,
      pptW: cpuPowerW,
      pptLimitW: 200,
      tdcA,
      tdcLimitA: 120,
      edcA,
      edcLimitA: 180,
      coreVoltageV,
      socVoltageV: 1.195,
      fclkMhz: 2000,
      uclkMhz: 3000,
      mclkMhz: 3000,
      l3CacheMb: 128,
      affinitySupported: true,
      cores,
    };

    const pumpDuty = cooling.pumpMode === 'quiet' ? 65 : cooling.pumpMode === 'extreme' ? 95 : 80;
    const memTotalGb = 64.0;
    const memUsedGb = round1((this.memUsage / 100) * memTotalGb);

    return {
      timestampMs: Date.now(),
      source: 'simulated',
      hostname: 'SEER-WS01',
      osName: 'Windows 11 Pro · 24H2',
      uptimeSecs: 14820 + this.tick,

      cpuBrand: ryzen.cpuBrand,
      cpuUsagePct: round1(this.cpuUsage),
      cpuFreqGhz: Math.round((avgEffectiveMhz / 1000) * 100) / 100,
      cpuTempC: round1(this.cpuTemp),
      cpuPowerW,
      cpuCores,

      gpuName: 'NVIDIA GeForce RTX 4090',
      gpuUsagePct: round1(this.gpuUsage),
      gpuTempC: round1(this.gpuTemp),
      gpuFreqMhz: Math.round(1410 + (this.gpuUsage / 100) * 1365),
      gpuVramUsedGb: round1(3.4 + (this.gpuUsage / 100) * 11.2),
      gpuVramTotalGb: 24.0,
      gpuPowerW: round1(26 + this.gpuUsage * 3.65),

      memUsedGb,
      memTotalGb,
      memUsagePct: round1(this.memUsage),
      swapUsedGb: 1.4,
      swapTotalGb: 16.0,

      netDownKbps: round1(this.netDown),
      netUpKbps: round1(this.netUp),
      netInterface: '2.5GbE LAN',

      disks: [
        { name: 'Samsung 990 PRO', mountPoint: 'C:/', usedGb: 842.4, totalGb: 2000.0, usagePct: 42.1 },
        { name: 'WD Black SN850X', mountPoint: 'D:/', usedGb: 1380.2, totalGb: 2000.0, usagePct: 69.0 },
      ],

      fans: [
        {
          id: 'aio-pump',
          name: 'AIO Liquid Pump',
          rpm: Math.round((pumpDuty / 100) * 2850),
          dutyPct: Math.round(pumpDuty),
          maxRpm: 2850,
          sensorSource: 'Coolant / CPU Pkg',
        },
        {
          id: 'rad-fans',
          name: 'Top Radiator ×3',
          rpm: Math.round((cpuDuty / 100) * 2100),
          dutyPct: Math.round(cpuDuty),
          maxRpm: 2100,
          sensorSource: 'CPU Package',
        },
        {
          id: 'intake-fans',
          name: 'Front Intake ×3',
          rpm: Math.round((clamp(cpuDuty * 0.88, 0, 100) / 100) * 1800),
          dutyPct: Math.round(clamp(cpuDuty * 0.88, 0, 100)),
          maxRpm: 1800,
          sensorSource: 'System / CPU',
        },
        {
          id: 'gpu-fans',
          name: 'GPU Vapor Shroud',
          rpm: Math.round((gpuDuty / 100) * 2600),
          dutyPct: Math.round(gpuDuty),
          maxRpm: 2600,
          sensorSource: 'GPU Core',
        },
      ],

      devices: [
        {
          id: 'aio-360',
          name: 'Seer Link H150i LCD',
          category: 'cooler',
          status: 'Active · Coolant Sync',
          batteryPct: null,
          tempC: round1(clamp(this.cpuTemp * 0.56, 26, 44)),
          firmware: 'v2.4.18',
        },
        {
          id: 'ram-ddr5',
          name: 'Dominator Titanium DDR5',
          category: 'memory',
          status: 'EXPO 6400 MT/s · 64 GB',
          batteryPct: null,
          tempC: round1(33.5 + this.memUsage * 0.08),
          firmware: 'v1.1.4',
        },
        {
          id: 'fan-hub',
          name: 'Commander Core XT',
          category: 'fans',
          status: '4 PWM Channels Linked',
          batteryPct: null,
          tempC: null,
          firmware: 'v1.8.0',
        },
        {
          id: 'mouse-wireless',
          name: 'Darkstar Wireless',
          category: 'mouse',
          status: '2.4 GHz · 2000 Hz Polling',
          batteryPct: 84,
          tempC: null,
          firmware: 'v5.2.9',
        },
        {
          id: 'headset-wireless',
          name: 'Virtuoso Pro Carbon',
          category: 'headset',
          status: 'Slipstream · 24-bit Audio',
          batteryPct: 67,
          tempC: null,
          firmware: 'v3.0.12',
        },
      ],

      topProcesses: [
        { pid: 4128, name: this.stressBurst > 0 ? 'Cyberpunk2077.exe' : 'cs2.exe', cpuPct: round1(this.cpuUsage * 0.42), memoryMb: 6420 },
        { pid: 9012, name: 'Code.exe', cpuPct: round1(this.cpuUsage * 0.16), memoryMb: 2840 },
        { pid: 2210, name: 'obs64.exe', cpuPct: round1(this.cpuUsage * 0.11), memoryMb: 1180 },
        { pid: 1804, name: 'chrome.exe', cpuPct: round1(this.cpuUsage * 0.09), memoryMb: 3410 },
        { pid: 1420, name: 'Discord.exe', cpuPct: 2.1, memoryMb: 620 },
        { pid: 660, name: 'seer-monitor.exe', cpuPct: 0.4, memoryMb: 42 },
      ],
      ryzen,
    };
  }
}

export const simulator = new TelemetrySimulator();

// Browser preview simulated affinity map
const simProcessAffinity = new Map<number, AffinityTarget>([
  [4128, 'vcache_ccd'],
  [2210, 'freq_ccd'],
  [1804, 'freq_ccd'],
  [1420, 'freq_ccd'],
]);

export async function invokeListRunningProcesses(
  fallbackProcesses?: { pid: number; name: string; cpuPct: number; memoryMb: number }[]
): Promise<ProcessAffinityInfo[]> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<ProcessAffinityInfo[]>('list_running_processes');
    } catch (err) {
      console.warn('Tauri list_running_processes failed:', err);
    }
  }
  const source = fallbackProcesses ?? [
    { pid: 4128, name: 'cs2.exe', cpuPct: 18.4, memoryMb: 6420 },
    { pid: 9012, name: 'Code.exe', cpuPct: 5.2, memoryMb: 2840 },
    { pid: 2210, name: 'obs64.exe', cpuPct: 4.1, memoryMb: 1180 },
    { pid: 1804, name: 'chrome.exe', cpuPct: 3.6, memoryMb: 3410 },
    { pid: 1420, name: 'Discord.exe', cpuPct: 1.8, memoryMb: 620 },
    { pid: 660, name: 'seer-monitor.exe', cpuPct: 0.4, memoryMb: 42 },
  ];
  return source.map((p) => ({
    ...p,
    affinityMask: null,
    assignedProfile: simProcessAffinity.get(p.pid) ?? 'all_cores',
  }));
}

export async function invokeSetProcessAffinity(
  pid: number,
  target: AffinityTarget,
  customLogicalIds?: number[]
): Promise<{ ok: boolean; error?: string }> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('set_process_affinity', {
        pid,
        target,
        customLogicalIds: customLogicalIds ?? null,
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
  simProcessAffinity.set(pid, target);
  return { ok: true };
}

export async function invokeResetProcessAffinity(
  pid: number
): Promise<{ ok: boolean; error?: string }> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('reset_process_affinity', { pid });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
  simProcessAffinity.set(pid, 'all_cores');
  return { ok: true };
}

export async function invokeUpdateX3dOptimizer(
  config: X3dOptimizerConfig
): Promise<EnforceResult> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<EnforceResult>('update_x3d_optimizer_config', { config });
    } catch (err) {
      return {
        appliedCount: 0,
        matchedCount: 0,
        errors: [err instanceof Error ? err.message : String(err)],
      };
    }
  }
  return { appliedCount: 0, matchedCount: 0, errors: [] };
}

export async function invokeApplyX3dRulesNow(): Promise<EnforceResult> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<EnforceResult>('apply_x3d_rules_now');
    } catch (err) {
      return {
        appliedCount: 0,
        matchedCount: 0,
        errors: [err instanceof Error ? err.message : String(err)],
      };
    }
  }
  return { appliedCount: 0, matchedCount: 0, errors: [] };
}

export async function invokeUpdateCooling(config: CoolingConfig): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('update_cooling_config', { config });
  } catch (err) {
    console.warn('Tauri update_cooling_config fallback:', err);
  }
}

export async function invokeUpdateLighting(config: LightingConfig): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('update_lighting_config', { config });
  } catch (err) {
    console.warn('Tauri update_lighting_config fallback:', err);
  }
}

export async function invokeSpawnHudWidget(
  widgetId: string,
  width: number,
  height: number,
  alwaysOnTop = false
): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('spawn_hud_widget', { widgetId, width, height, alwaysOnTop });
    return true;
  } catch (err) {
    console.warn('Tauri spawn_hud_widget failed:', err);
    return false;
  }
}

export async function invokeCloseHudWidget(widgetId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('close_hud_widget', { widgetId });
  } catch (err) {
    console.warn('Tauri close_hud_widget failed:', err);
  }
}

export async function subscribeTelemetry(
  getCooling: () => CoolingConfig,
  onSnapshot: (snap: TelemetrySnapshot) => void
): Promise<() => void> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const { listen } = await import('@tauri-apps/api/event');

      const initial = await invoke<TelemetrySnapshot>('get_telemetry');
      onSnapshot(initial);

      const unlisten = await listen<TelemetrySnapshot>('telemetry-update', (event) => {
        onSnapshot(event.payload);
      });
      return () => {
        unlisten();
      };
    } catch (err) {
      console.warn('Falling back to simulator:', err);
    }
  }

  // Immediate first sample + 1Hz interval
  onSnapshot(simulator.sample(getCooling()));
  const timer = window.setInterval(() => {
    onSnapshot(simulator.sample(getCooling()));
  }, 1000);

  return () => window.clearInterval(timer);
}
