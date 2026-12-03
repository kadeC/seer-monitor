import React, { useEffect, useState } from 'react';
import {
  Activity,
  Battery,
  Cpu,
  Download,
  ExternalLink,
  Fan,
  HardDrive,
  Headphones,
  LayoutGrid,
  Mouse,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Thermometer,
  Wind,
} from 'lucide-react';
import type {
  AccentPresetId,
  AppearanceConfig,
  CoolingConfig,
  LightingConfig,
  LightingMode,
  PumpMode,
  TelemetryHistory,
  TelemetrySnapshot,
  WidgetId,
  WidgetPlacement,
} from '../types/telemetry';
import { DEFAULT_WIDGET_HEIGHTS } from '../services/hudLayout';
import { DEFAULT_WIDGETS } from '../services/storage';
import {
  checkForUpdates,
  downloadAndInstallUpdate,
  getAutostartEnabled,
  getMinimizeToTray,
  setAutostartEnabled,
  setMinimizeToTray,
  type UpdateCheckResult,
} from '../services/systemIntegration';
import { invokeSpawnHudWidget, isTauriRuntime } from '../services/telemetryBridge';
import { FanCurveEditor } from './FanCurveEditor';
import { formatSpeed, formatUptime, thermalColor } from './HudWidgets';
import { RadialGauge } from './RadialGauge';
import { Sparkline } from './Sparkline';

interface ControlCenterProps {
  telemetry: TelemetrySnapshot;
  history: TelemetryHistory;
  cooling: CoolingConfig;
  lighting: LightingConfig;
  widgets: WidgetPlacement[];
  appearance: AppearanceConfig;
  initialTab?: TabId;
  updateTrigger?: number;
  onCoolingChange: (next: CoolingConfig) => void;
  onLightingChange: (next: LightingConfig) => void;
  onWidgetsChange: (next: WidgetPlacement[]) => void;
  onAppearanceChange: (next: AppearanceConfig) => void;
}

export type TabId = 'overview' | 'cooling' | 'devices' | 'studio';

const LIGHT_SWATCHES = ['#5ce1e6', '#e2e8f0', '#fbbf24', '#34d399', '#fb7185', '#38bdf8'];

export const ControlCenter: React.FC<ControlCenterProps> = ({
  telemetry,
  history,
  cooling,
  lighting,
  widgets,
  appearance,
  initialTab = 'overview',
  updateTrigger = 0,
  onCoolingChange,
  onLightingChange,
  onWidgetsChange,
  onAppearanceChange,
}) => {
  const [tab, setTab] = useState<TabId>(initialTab);
  const [autostart, setAutostart] = useState(false);
  const [minToTray, setMinToTray] = useState(true);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installPct, setInstallPct] = useState<number | null>(null);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);

  useEffect(() => {
    void getAutostartEnabled().then(setAutostart);
    void getMinimizeToTray().then(setMinToTray);
  }, []);

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    const res = await checkForUpdates();
    setUpdateResult(res);
    setCheckingUpdate(false);
  };

  useEffect(() => {
    if (updateTrigger > 0) {
      setTab('studio');
      void handleCheckUpdates();
    }
  }, [updateTrigger]);

  const handleToggleAutostart = async () => {
    const next = await setAutostartEnabled(!autostart);
    setAutostart(next);
  };

  const handleToggleTray = async () => {
    const next = await setMinimizeToTray(!minToTray);
    setMinToTray(next);
  };

  const handleInstallUpdate = async () => {
    setInstallPct(0);
    await downloadAndInstallUpdate((pct) => setInstallPct(pct));
    setInstallPct(null);
  };

  const totalPowerW = telemetry.cpuPowerW + telemetry.gpuPowerW;
  const coolantTemp =
    telemetry.devices.find((d) => d.category === 'cooler')?.tempC ??
    Math.round(telemetry.cpuTempC * 0.56 * 10) / 10;

  const setPumpMode = (mode: PumpMode) => {
    onCoolingChange({ ...cooling, pumpMode: mode });
  };

  const toggleWidget = (id: WidgetId) => {
    onWidgetsChange(widgets.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)));
  };

  const renderDeviceIcon = (cat: string) => {
    switch (cat) {
      case 'cooler':
        return <Thermometer size={16} />;
      case 'memory':
        return <Cpu size={16} />;
      case 'fans':
        return <Fan size={16} />;
      case 'mouse':
        return <Mouse size={16} />;
      case 'headset':
        return <Headphones size={16} />;
      default:
        return <HardDrive size={16} />;
    }
  };

  return (
    <div className="control-center">
      {/* Left Navigation Rail */}
      <aside className="cc-sidebar">
        <nav className="cc-nav" aria-label="Control Center Sections">
          {(
            [
              ['overview', 'Telemetry', Activity],
              ['cooling', 'Cooling & Curves', Wind],
              ['devices', 'Lighting & Devices', Sparkles],
              ['studio', 'HUD Studio', LayoutGrid],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              className={`cc-nav-btn ${tab === id ? 'active' : ''}`}
              onClick={() => setTab(id)}
            >
              <Icon size={16} strokeWidth={1.7} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="cc-sidebar-footer">
          <div className="widget-kicker">Host Summary</div>
          <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--text-primary)' }}>
            {telemetry.hostname}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{telemetry.osName}</div>
          <div
            className="mono"
            style={{
              marginTop: 6,
              paddingTop: 8,
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 11,
              color: 'var(--text-secondary)',
            }}
          >
            <span>UPTIME</span>
            <span style={{ color: 'var(--accent)' }}>{formatUptime(telemetry.uptimeSecs)}</span>
          </div>
        </div>
      </aside>

      {/* Main Content Stage */}
      <main className="cc-main">
        {tab === 'overview' && (
          <>
            <header className="cc-section-head">
              <div>
                <h1 className="cc-title">System Telemetry</h1>
                <p className="cc-subtitle">
                  {telemetry.cpuBrand} · {telemetry.gpuName}
                </p>
              </div>
              <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                Package Draw:{' '}
                <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                  {totalPowerW.toFixed(0)} W
                </span>{' '}
                · Coolant:{' '}
                <span style={{ color: 'var(--accent)', fontWeight: 500 }}>
                  {coolantTemp.toFixed(1)}°C
                </span>
              </div>
            </header>

            {/* 4 Hero Instrument Cards */}
            <div className="cc-grid-4">
              <div className="cc-card" style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <RadialGauge value={telemetry.cpuUsagePct} size={74} label="CPU" />
                <div>
                  <div className="widget-kicker">Processor</div>
                  <div
                    className="display-num"
                    style={{ fontSize: 24, fontWeight: 500, color: thermalColor(telemetry.cpuTempC), marginTop: 4 }}
                  >
                    {telemetry.cpuTempC.toFixed(1)}°C
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                    {telemetry.cpuFreqGhz.toFixed(2)} GHz · {telemetry.cpuPowerW.toFixed(0)}W
                  </div>
                </div>
              </div>

              <div className="cc-card" style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <RadialGauge
                  value={telemetry.gpuUsagePct}
                  size={74}
                  label="GPU"
                  color={thermalColor(telemetry.gpuTempC)}
                />
                <div>
                  <div className="widget-kicker">Graphics</div>
                  <div
                    className="display-num"
                    style={{ fontSize: 24, fontWeight: 500, color: thermalColor(telemetry.gpuTempC), marginTop: 4 }}
                  >
                    {telemetry.gpuTempC.toFixed(1)}°C
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                    {telemetry.gpuFreqMhz} MHz · {telemetry.gpuPowerW.toFixed(0)}W
                  </div>
                </div>
              </div>

              <div className="cc-card" style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <RadialGauge value={telemetry.memUsagePct} size={74} label="RAM" color="#cbd5e1" />
                <div>
                  <div className="widget-kicker">Memory</div>
                  <div className="display-num" style={{ fontSize: 22, fontWeight: 500, marginTop: 4 }}>
                    {telemetry.memUsedGb.toFixed(1)}
                    <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 3 }}>GB</span>
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                    of {telemetry.memTotalGb.toFixed(0)} GB DDR5
                  </div>
                </div>
              </div>

              <div className="cc-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div className="widget-kicker">Network · {telemetry.netInterface}</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 8 }}>
                  <div>
                    <div className="kv-label">Down</div>
                    <div className="mono" style={{ fontSize: 14, color: 'var(--accent)' }}>
                      {formatSpeed(telemetry.netDownKbps)}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="kv-label">Up</div>
                    <div className="mono" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                      {formatSpeed(telemetry.netUpKbps)}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Live Thermal & Utilization Waveform + Processes */}
            <div className="cc-grid-asym">
              <div className="cc-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div className="widget-kicker">Thermal & Load Timeline</div>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                      60-second rolling telemetry buffer
                    </div>
                  </div>
                  <div className="mono" style={{ display: 'flex', gap: 14, fontSize: 11 }}>
                    <span style={{ color: 'var(--accent)' }}>● CPU Temp ({telemetry.cpuTempC.toFixed(0)}°C)</span>
                    <span style={{ color: 'var(--thermal-warm)' }}>● GPU Temp ({telemetry.gpuTempC.toFixed(0)}°C)</span>
                  </div>
                </div>

                <Sparkline
                  height={160}
                  minVal={20}
                  maxVal={95}
                  showGuideLines
                  series={[
                    { data: history.cpuTemp, color: 'var(--accent)', fill: true },
                    { data: history.gpuTemp, color: 'var(--thermal-warm)' },
                  ]}
                />

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: 10,
                    paddingTop: 10,
                    borderTop: '1px solid var(--border-subtle)',
                  }}
                >
                  <div>
                    <div className="kv-label">Active Cooling</div>
                    <div style={{ fontSize: 13, fontWeight: 500, textTransform: 'capitalize' }}>
                      {cooling.activePreset.replace('_', ' ')}
                    </div>
                  </div>
                  <div>
                    <div className="kv-label">Top Radiator</div>
                    <div className="mono" style={{ fontSize: 13 }}>
                      {telemetry.fans[1]?.rpm ?? 0} RPM
                    </div>
                  </div>
                  <div>
                    <div className="kv-label">VRAM Used</div>
                    <div className="mono" style={{ fontSize: 13 }}>
                      {telemetry.gpuVramUsedGb.toFixed(1)} / {telemetry.gpuVramTotalGb.toFixed(0)} GB
                    </div>
                  </div>
                </div>
              </div>

              <div className="cc-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="widget-kicker">Top Processes</div>
                <table className="proc-table">
                  <thead>
                    <tr>
                      <th>Process</th>
                      <th style={{ textAlign: 'right' }}>CPU</th>
                      <th style={{ textAlign: 'right' }}>Memory</th>
                    </tr>
                  </thead>
                  <tbody>
                    {telemetry.topProcesses.map((proc) => (
                      <tr key={proc.pid}>
                        <td style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {proc.name}
                        </td>
                        <td className="mono" style={{ textAlign: 'right', color: 'var(--accent)' }}>
                          {proc.cpuPct.toFixed(1)}%
                        </td>
                        <td className="mono" style={{ textAlign: 'right', color: 'var(--text-secondary)' }}>
                          {proc.memoryMb >= 1024
                            ? `${(proc.memoryMb / 1024).toFixed(1)} GB`
                            : `${proc.memoryMb.toFixed(0)} MB`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {tab === 'cooling' && (
          <>
            <header className="cc-section-head">
              <div>
                <h1 className="cc-title">Cooling & Acoustic Curves</h1>
                <p className="cc-subtitle">
                  Precision PWM fan curves synchronized to live package and liquid temperatures.
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="kv-label">AIO Pump</span>
                {(['quiet', 'balanced', 'extreme'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`preset-btn ${cooling.pumpMode === m ? 'active' : ''}`}
                    style={{ padding: '5px 11px', textTransform: 'capitalize' }}
                    onClick={() => setPumpMode(m)}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </header>

            <div className="cc-card">
              <FanCurveEditor
                cooling={cooling}
                currentTempC={telemetry.cpuTempC}
                onChange={onCoolingChange}
              />
            </div>

            <div className="cc-grid-4">
              {telemetry.fans.map((fan) => (
                <div key={fan.id} className="cc-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="widget-kicker">{fan.sensorSource}</span>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--accent)' }}>
                      {fan.dutyPct}%
                    </span>
                  </div>
                  <div style={{ fontSize: 13.5, fontWeight: 500 }}>{fan.name}</div>
                  <div className="display-num" style={{ fontSize: 26, fontWeight: 500 }}>
                    {fan.rpm}
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 4 }}>RPM</span>
                  </div>
                  <div className="slim-bar-track">
                    <div className="slim-bar-fill" style={{ width: `${fan.dutyPct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {tab === 'devices' && (
          <>
            <header className="cc-section-head">
              <div>
                <h1 className="cc-title">Ambient Lighting & Devices</h1>
                <p className="cc-subtitle">
                  Subtle architectural illumination synced with thermal telemetry and peripheral status.
                </p>
              </div>
              <button
                type="button"
                className={`ghost-btn ${lighting.enabled ? 'active' : ''}`}
                onClick={() => onLightingChange({ ...lighting, enabled: !lighting.enabled })}
              >
                <Sparkles size={14} />
                <span>{lighting.enabled ? 'Lighting Active' : 'Lighting Off'}</span>
              </button>
            </header>

            <div className="cc-grid-asym">
              <div className="cc-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div className="widget-kicker">Connected Hardware Bay</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {telemetry.devices.map((dev) => (
                    <div
                      key={dev.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 14px',
                        borderRadius: 12,
                        background: 'rgba(255,255,255,0.03)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <div
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: 10,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            background: 'rgba(255,255,255,0.05)',
                            color: 'var(--accent)',
                          }}
                        >
                          {renderDeviceIcon(dev.category)}
                        </div>
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 500 }}>{dev.name}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                            {dev.status} · {dev.firmware}
                          </div>
                        </div>
                      </div>

                      <div className="mono" style={{ fontSize: 12, textAlign: 'right' }}>
                        {dev.batteryPct !== null && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--thermal-cool)' }}>
                            <Battery size={14} />
                            {dev.batteryPct}%
                          </span>
                        )}
                        {dev.tempC !== null && (
                          <span style={{ color: 'var(--accent)' }}>{dev.tempC.toFixed(1)}°C</span>
                        )}
                        {dev.batteryPct === null && dev.tempC === null && (
                          <span style={{ color: 'var(--text-secondary)' }}>Synced</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="cc-card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div className="widget-kicker">Illumination Controller</div>

                {/* Live Ambient Preview Strip */}
                <div
                  style={{
                    height: 56,
                    borderRadius: 12,
                    border: '1px solid var(--border-subtle)',
                    background: lighting.enabled
                      ? lighting.mode === 'thermal'
                        ? `linear-gradient(90deg, ${thermalColor(telemetry.cpuTempC)}33, ${lighting.primaryColor}55, ${thermalColor(telemetry.gpuTempC)}33)`
                        : `linear-gradient(90deg, ${lighting.primaryColor}45, ${lighting.secondaryColor}28)`
                      : 'rgba(255,255,255,0.02)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0 16px',
                    transition: 'background 0.4s ease',
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 500 }}>
                    {lighting.enabled ? `${lighting.mode.toUpperCase()} SYNC` : 'STEALTH BLACKOUT'}
                  </span>
                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    {lighting.enabled ? `${lighting.brightness}% Luminance` : '0%'}
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <span className="kv-label">Effect Mode</span>
                  <div className="preset-row">
                    {(
                      [
                        ['thermal', 'Thermal'],
                        ['static', 'Static'],
                        ['breathe', 'Breathe'],
                        ['aurora', 'Drift'],
                      ] as [LightingMode, string][]
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        className={`preset-btn ${lighting.mode === mode ? 'active' : ''}`}
                        onClick={() => onLightingChange({ ...lighting, mode })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <span className="kv-label">Primary Zone Tone</span>
                  <div className="swatch-row">
                    {LIGHT_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        className={`swatch-btn ${lighting.primaryColor === hex ? 'active' : ''}`}
                        style={{ background: hex }}
                        onClick={() => onLightingChange({ ...lighting, primaryColor: hex })}
                      />
                    ))}
                  </div>
                </div>

                <div className="range-row">
                  <div className="range-label">
                    <span>Zone Brightness</span>
                    <span className="mono">{lighting.brightness}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={lighting.brightness}
                    onChange={(e) =>
                      onLightingChange({ ...lighting, brightness: parseInt(e.target.value, 10) })
                    }
                  />
                </div>
              </div>
            </div>
          </>
        )}

        {tab === 'studio' && (
          <>
            <header className="cc-section-head">
              <div>
                <h1 className="cc-title">Rainmeter HUD Studio</h1>
                <p className="cc-subtitle">
                  Configure frosted-glass telemetry skins, transparency, and native desktop overlays.
                </p>
              </div>
              <button
                type="button"
                className="ghost-btn"
                onClick={() => onWidgetsChange(DEFAULT_WIDGETS.map((w) => ({ ...w })))}
              >
                <RotateCcw size={13} />
                <span>Reset Positions</span>
              </button>
            </header>

            <div className="cc-grid-2">
              <div className="cc-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div className="widget-kicker">Glass Materiality & Theme</div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <span className="kv-label">Accent Palette</span>
                  <div className="swatch-row">
                    {(
                      [
                        ['glacier', '#67e8f9'],
                        ['titanium', '#e2e8f0'],
                        ['amber', '#fbbf24'],
                        ['sage', '#6ee7b7'],
                      ] as [AccentPresetId, string][]
                    ).map(([id, hex]) => (
                      <button
                        key={id}
                        type="button"
                        className={`swatch-btn ${appearance.accent === id ? 'active' : ''}`}
                        style={{ background: hex }}
                        title={id}
                        onClick={() => onAppearanceChange({ ...appearance, accent: id })}
                      />
                    ))}
                  </div>
                </div>

                <div className="range-row">
                  <div className="range-label">
                    <span>Surface Opacity</span>
                    <span className="mono">{Math.round(appearance.glassOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={0.85}
                    step={0.01}
                    value={appearance.glassOpacity}
                    onChange={(e) =>
                      onAppearanceChange({ ...appearance, glassOpacity: parseFloat(e.target.value) })
                    }
                  />
                </div>

                <div className="range-row">
                  <div className="range-label">
                    <span>Frosted Blur Radius</span>
                    <span className="mono">{appearance.glassBlur}px</span>
                  </div>
                  <input
                    type="range"
                    min={8}
                    max={36}
                    value={appearance.glassBlur}
                    onChange={(e) =>
                      onAppearanceChange({ ...appearance, glassBlur: parseInt(e.target.value, 10) })
                    }
                  />
                </div>

                <div className="range-row">
                  <div className="range-label">
                    <span>HUD Scale Factor</span>
                    <span className="mono">{Math.round(appearance.widgetScale * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.85}
                    max={1.15}
                    step={0.01}
                    value={appearance.widgetScale}
                    onChange={(e) =>
                      onAppearanceChange({ ...appearance, widgetScale: parseFloat(e.target.value) })
                    }
                  />
                </div>
              </div>

              <div className="cc-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="widget-kicker">Modular HUD Skins</div>
                {widgets.map((w) => (
                  <div
                    key={w.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 500 }}>{w.title}</div>
                      <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                        X:{w.x} · Y:{w.y} · {w.width}px
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className={`preset-btn ${w.visible ? 'active' : ''}`}
                        style={{ padding: '4px 10px' }}
                        onClick={() => toggleWidget(w.id)}
                      >
                        {w.visible ? 'Visible' : 'Hidden'}
                      </button>
                      {isTauriRuntime() && (
                        <button
                          type="button"
                          className="preset-btn"
                          style={{ padding: '4px 9px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          onClick={() => invokeSpawnHudWidget(w.id, w.width, DEFAULT_WIDGET_HEIGHTS[w.id], false)}
                        >
                          <ExternalLink size={11} />
                          <span>Detach</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* System Integration: Autostart, System Tray & Signed Auto-Updater */}
            <div className="cc-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div className="widget-kicker">System Integration &amp; Updates</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                    Run silently in the background with system tray controls and signed over-the-air updates.
                  </div>
                </div>
                <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Seer Monitor v0.1.1
                </span>
              </div>

              <div className="cc-grid-2">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '12px 14px',
                    borderRadius: 12,
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 500 }}>Launch at OS Login</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      Start minimized to system tray on Windows, macOS &amp; Linux
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`preset-btn ${autostart ? 'active' : ''}`}
                    style={{ padding: '5px 12px' }}
                    onClick={handleToggleAutostart}
                  >
                    {autostart ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '12px 14px',
                    borderRadius: 12,
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 500 }}>Minimize to System Tray</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      Keep telemetry &amp; cooling curves active when closing window
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`preset-btn ${minToTray ? 'active' : ''}`}
                    style={{ padding: '5px 12px' }}
                    onClick={handleToggleTray}
                  >
                    {minToTray ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 12,
                  padding: '12px 14px',
                  borderRadius: 12,
                  background: 'rgba(255,255,255,0.025)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  {installPct !== null
                    ? `Downloading signed update… ${installPct}%`
                    : updateResult
                      ? updateResult.message
                      : 'Signed updates delivered via GitHub Releases (latest.json).'}
                </div>

                <div style={{ display: 'flex', gap: 8 }}>
                  {updateResult?.status === 'available' && (
                    <button
                      type="button"
                      className="ghost-btn active"
                      onClick={handleInstallUpdate}
                      disabled={installPct !== null}
                    >
                      <Download size={13} />
                      <span>Install v{updateResult.version}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="ghost-btn"
                    onClick={handleCheckUpdates}
                    disabled={checkingUpdate}
                  >
                    <RefreshCw size={13} />
                    <span>{checkingUpdate ? 'Checking…' : 'Check for Updates'}</span>
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
};
