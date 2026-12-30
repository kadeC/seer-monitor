import React, { useEffect, useState } from 'react';
import type {
  ClockFormat,
  CoolingConfig,
  CoolingPresetId,
  TelemetryHistory,
  TelemetrySnapshot,
  WidgetId,
} from '../types/telemetry';
import { PRESET_CURVES } from '../services/telemetryBridge';
import { RadialGauge } from './RadialGauge';
import { Sparkline } from './Sparkline';

export function thermalColor(tempC: number): string {
  if (tempC >= 78) return 'var(--thermal-hot)';
  if (tempC >= 65) return 'var(--thermal-warm)';
  return 'var(--accent)';
}

export function formatSpeed(kbps: number): string {
  if (kbps >= 1024) {
    return `${(kbps / 1024).toFixed(2)} MB/s`;
  }
  return `${kbps.toFixed(0)} KB/s`;
}

export function formatUptime(secs: number): string {
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`;
}

interface WidgetContentProps {
  id: WidgetId;
  telemetry: TelemetrySnapshot;
  history: TelemetryHistory;
  cooling: CoolingConfig;
  clockFormat?: ClockFormat;
  onCoolingChange: (next: CoolingConfig) => void;
}

const ClockWidgetBody: React.FC<{ telemetry: TelemetrySnapshot; clockFormat: ClockFormat }> = ({
  telemetry,
  clockFormat,
}) => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const rawHours = now.getHours();
  const is12h = clockFormat === '12h';
  const period = rawHours >= 12 ? 'PM' : 'AM';
  const displayHour = is12h
    ? String(rawHours % 12 || 12)
    : String(rawHours).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  const dateStr = now.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  return (
    <div>
      <div className="clock-time tabular">
        {displayHour}:{mm}
        <span className="clock-seconds">{ss}</span>
        {is12h && <span className="clock-period">{period}</span>}
      </div>
      <div className="clock-date">{dateStr}</div>
      <div className="clock-meta-row">
        <span>{telemetry.hostname}</span>
        <span>UP {formatUptime(telemetry.uptimeSecs)}</span>
      </div>
    </div>
  );
};

export const HudWidgetBody: React.FC<WidgetContentProps> = ({
  id,
  telemetry,
  history,
  cooling,
  clockFormat = '24h',
  onCoolingChange,
}) => {
  switch (id) {
    case 'clock':
      return <ClockWidgetBody telemetry={telemetry} clockFormat={clockFormat} />;

    case 'cpu': {
      const tColor = thermalColor(telemetry.cpuTempC);
      return (
        <div>
          <div className="metric-split">
            <RadialGauge value={telemetry.cpuUsagePct} label="LOAD" color="var(--accent)" />
            <div className="metric-stats">
              <div className="metric-main-row">
                <div className="metric-temp display-num" style={{ color: tColor }}>
                  {telemetry.cpuTempC.toFixed(0)}°C
                </div>
                <span className="metric-sub">{telemetry.cpuPowerW.toFixed(0)} W</span>
              </div>
              <div className="metric-kv-grid">
                <div className="kv-item">
                  <span className="kv-label">Clock</span>
                  <span className="kv-val">{telemetry.cpuFreqGhz.toFixed(2)} GHz</span>
                </div>
                <div className="kv-item">
                  <span className="kv-label">Cores</span>
                  <span className="kv-val">
                    {telemetry.ryzen
                      ? `${telemetry.ryzen.physicalCores}C / ${telemetry.ryzen.logicalThreads}T`
                      : `${telemetry.cpuCores.length} active`}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div
            className="core-bars"
            style={{
              gridTemplateColumns: `repeat(${Math.min(16, Math.max(4, telemetry.ryzen?.cores.length || telemetry.cpuCores.length))}, 1fr)`,
            }}
            aria-label="Per-core utilization and temperature"
          >
            {(telemetry.ryzen?.cores ?? []).slice(0, 16).map((core) => (
              <div
                key={core.coreIndex}
                className="core-bar-track"
                title={`C${String(core.coreIndex).padStart(2, '0')}${core.rank === 1 ? ' ★' : ''}${core.isVcacheCcd ? ' (CCD0 V-Cache)' : ` (CCD${core.ccd})`}: ${core.usagePct.toFixed(0)}% · ${(core.freqMhz / 1000).toFixed(2)} GHz · ${core.tempC.toFixed(0)}°C`}
              >
                <div
                  className="core-bar-fill"
                  style={{
                    height: `${Math.max(8, Math.min(100, core.usagePct))}%`,
                    background:
                      core.tempC >= 78
                        ? 'var(--thermal-hot)'
                        : core.usagePct > 85
                          ? 'var(--thermal-warm)'
                          : 'var(--accent)',
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      );
    }

    case 'gpu': {
      const tColor = thermalColor(telemetry.gpuTempC);
      const vramPct = (telemetry.gpuVramUsedGb / Math.max(1, telemetry.gpuVramTotalGb)) * 100;
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="metric-split">
            <RadialGauge value={telemetry.gpuUsagePct} label="CORE" color={tColor} />
            <div className="metric-stats">
              <div className="metric-main-row">
                <div className="metric-temp display-num" style={{ color: tColor }}>
                  {telemetry.gpuTempC.toFixed(0)}°C
                </div>
                <span className="metric-sub">{telemetry.gpuPowerW.toFixed(0)} W</span>
              </div>
              <div className="metric-kv-grid">
                <div className="kv-item">
                  <span className="kv-label">Boost</span>
                  <span className="kv-val">{telemetry.gpuFreqMhz} MHz</span>
                </div>
                <div className="kv-item">
                  <span className="kv-label">Shroud</span>
                  <span className="kv-val">
                    {telemetry.fans.find((f) => f.id === 'gpu-fans')?.rpm ?? 0} RPM
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="slim-bar-row">
            <div className="slim-bar-head">
              <span className="kv-label">VRAM Allocation</span>
              <span className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                {telemetry.gpuVramUsedGb.toFixed(1)} / {telemetry.gpuVramTotalGb.toFixed(0)} GB
              </span>
            </div>
            <div className="slim-bar-track">
              <div className="slim-bar-fill" style={{ width: `${Math.min(100, vramPct)}%` }} />
            </div>
          </div>
        </div>
      );
    }

    case 'memory':
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="slim-bar-row">
            <div className="slim-bar-head">
              <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>System Memory</span>
              <span className="mono" style={{ fontSize: 11.5, color: 'var(--accent)' }}>
                {telemetry.memUsedGb.toFixed(1)} / {telemetry.memTotalGb.toFixed(0)} GB
              </span>
            </div>
            <div className="slim-bar-track">
              <div
                className="slim-bar-fill"
                style={{ width: `${Math.min(100, telemetry.memUsagePct)}%` }}
              />
            </div>
          </div>

          <div className="disk-list" role="region" aria-label="Storage drives" tabIndex={0} onPointerDown={(e) => e.stopPropagation()}>
            {telemetry.disks.map((disk) => (
              <div key={disk.mountPoint} className="slim-bar-row">
                <div className="slim-bar-head">
                  <span className="disk-label" title={disk.mountPoint + (disk.name ? " · " + disk.name : "")}>
                    {disk.mountPoint} {disk.name && <span style={{ color: 'var(--text-muted)' }}>· {disk.name}</span>}
                  </span>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    {disk.usagePct.toFixed(0)}%
                  </span>
                </div>
                <div className="slim-bar-track">
                  <div
                    className="slim-bar-fill"
                    style={{
                      width: `${Math.min(100, disk.usagePct)}%`,
                      background: disk.usagePct > 85 ? 'var(--thermal-warm)' : 'rgba(226, 232, 240, 0.72)',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      );

    case 'network':
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <div>
              <div className="kv-label">Downlink</div>
              <div className="mono" style={{ fontSize: 15, color: 'var(--accent)', fontWeight: 500 }}>
                ↓ {formatSpeed(telemetry.netDownKbps)}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="kv-label">Uplink</div>
              <div className="mono" style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
                ↑ {formatSpeed(telemetry.netUpKbps)}
              </div>
            </div>
          </div>

          <Sparkline
            height={54}
            series={[
              { data: history.netDown, color: 'var(--accent)', fill: true },
              { data: history.netUp, color: 'rgba(226, 232, 240, 0.55)', dashed: true },
            ]}
          />
        </div>
      );

    case 'cooling': {
      const pump = telemetry.fans.find((f) => f.id === 'aio-pump');
      const rad = telemetry.fans.find((f) => f.id === 'rad-fans');
      const handlePreset = (preset: Exclude<CoolingPresetId, 'custom'>) => {
        onCoolingChange({
          ...cooling,
          activePreset: preset,
          curve: PRESET_CURVES[preset].map((p) => ({ ...p })),
        });
      };

      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <div className="kv-label">AIO Pump</div>
              <div className="display-num" style={{ fontSize: 20, fontWeight: 500 }}>
                {pump?.rpm ?? 2280}{' '}
                <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>RPM</span>
              </div>
            </div>
            <div>
              <div className="kv-label">Radiator ×3</div>
              <div className="display-num" style={{ fontSize: 20, fontWeight: 500, color: 'var(--accent)' }}>
                {rad?.rpm ?? 1120}{' '}
                <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>RPM</span>
              </div>
            </div>
          </div>

          <div className="preset-row">
            {(
              [
                ['zero_rpm', 'Zero'],
                ['quiet', 'Quiet'],
                ['balanced', 'Bal'],
                ['extreme', 'Max'],
              ] as const
            ).map(([presetId, label]) => (
              <button
                key={presetId}
                type="button"
                className={`preset-btn ${cooling.activePreset === presetId ? 'active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handlePreset(presetId);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      );
    }
  }
};
