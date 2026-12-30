import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Flame,
  Gauge,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  AffinityTarget,
  AppAffinityRule,
  CoreTelemetry,
  ProcessAffinityInfo,
  TelemetrySnapshot,
  X3dOptimizerConfig,
} from '../types/telemetry';
import {
  invokeApplyX3dRulesNow,
  invokeListRunningProcesses,
  invokeResetProcessAffinity,
  invokeSetProcessAffinity,
} from '../services/telemetryBridge';
import { thermalColor } from './HudWidgets';

interface RyzenCoreStudioProps {
  telemetry: TelemetrySnapshot;
  x3dOptimizer: X3dOptimizerConfig;
  onX3dOptimizerChange: (next: X3dOptimizerConfig) => void;
}

const TARGET_LABELS: Record<AffinityTarget, string> = {
  vcache_ccd: 'CCD0 · 3D V-Cache',
  freq_ccd: 'CCD1 · Frequency',
  preferred_cores: 'Preferred Cores',
  all_cores: 'All Cores',
  custom: 'Custom Mask',
};

const X3D_BACKGROUND_PRESET_APPS: { name: string; target: AffinityTarget }[] = [
  { name: 'discord.exe', target: 'freq_ccd' },
  { name: 'chrome.exe', target: 'freq_ccd' },
  { name: 'msedge.exe', target: 'freq_ccd' },
  { name: 'firefox.exe', target: 'freq_ccd' },
  { name: 'obs64.exe', target: 'freq_ccd' },
  { name: 'spotify.exe', target: 'freq_ccd' },
  { name: 'steamwebhelper.exe', target: 'freq_ccd' },
];

function profileBadgeLabel(profile: string, isDualCcdX3d: boolean): string {
  switch (profile) {
    case 'vcache_ccd':
      return isDualCcdX3d ? 'CCD0 · V-Cache' : 'V-Cache';
    case 'freq_ccd':
      return isDualCcdX3d ? 'CCD1 · Freq' : 'Secondary';
    case 'preferred_cores':
      return 'Preferred';
    case 'custom':
      return 'Custom';
    case 'all_cores':
      return 'All Cores';
    default:
      return 'OS Managed';
  }
}

function formatClockGhz(mhz: number): string {
  return `${(mhz / 1000).toFixed(2)} GHz`;
}

export const RyzenCoreStudio: React.FC<RyzenCoreStudioProps> = ({
  telemetry,
  x3dOptimizer,
  onX3dOptimizerChange,
}) => {
  const { ryzen } = telemetry;
  const [processes, setProcesses] = useState<ProcessAffinityInfo[]>([]);
  const [loadingProcs, setLoadingProcs] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [newRuleName, setNewRuleName] = useState('');
  const [newRuleTarget, setNewRuleTarget] = useState<AffinityTarget>('vcache_ccd');
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'warn';
    text: string;
  } | null>(null);

  const flashStatus = useCallback((tone: 'ok' | 'warn', text: string) => {
    setStatusMessage({ tone, text });
  }, []);

  const refreshProcesses = useCallback(async () => {
    setLoadingProcs(true);
    const list = await invokeListRunningProcesses(telemetry.topProcesses);
    setProcesses(list);
    setLoadingProcs(false);
  }, [telemetry.topProcesses]);

  useEffect(() => {
    let active = true;
    void invokeListRunningProcesses(telemetry.topProcesses).then((list) => {
      if (active) setProcesses(list);
    });
    const timer = window.setInterval(() => {
      void invokeListRunningProcesses(telemetry.topProcesses).then((list) => {
        if (active) setProcesses(list);
      });
    }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [telemetry.topProcesses]);

  const ccdGroups = useMemo(() => {
    const map = new Map<number, CoreTelemetry[]>();
    for (const core of ryzen.cores) {
      const list = map.get(core.ccd) ?? [];
      list.push(core);
      map.set(core.ccd, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a - b);
  }, [ryzen.cores]);

  const filteredProcesses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return processes;
    return processes.filter(
      (p) => p.name.toLowerCase().includes(q) || String(p.pid).includes(q)
    );
  }, [processes, searchQuery]);

  const handlePinProcess = async (proc: ProcessAffinityInfo, target: AffinityTarget) => {
    const res =
      target === 'all_cores'
        ? await invokeResetProcessAffinity(proc.pid)
        : await invokeSetProcessAffinity(proc.pid, target);
    if (res.ok) {
      flashStatus(
        'ok',
        `Pinned ${proc.name} (PID ${proc.pid}) → ${profileBadgeLabel(target, ryzen.isDualCcdX3d)}`
      );
      await refreshProcesses();
    } else {
      flashStatus('warn', res.error ?? `Failed to update affinity for ${proc.name}`);
    }
  };

  const handleAddRule = (processName: string, target: AffinityTarget) => {
    const clean = processName.trim();
    if (!clean) return;
    const exists = x3dOptimizer.rules.find(
      (r) => r.processName.toLowerCase() === clean.toLowerCase()
    );
    let nextRules: AppAffinityRule[];
    if (exists) {
      nextRules = x3dOptimizer.rules.map((r) =>
        r.id === exists.id ? { ...r, target, enabled: true } : r
      );
    } else {
      nextRules = [
        ...x3dOptimizer.rules,
        {
          id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          processName: clean,
          target,
          enabled: true,
        },
      ];
    }
    onX3dOptimizerChange({ ...x3dOptimizer, rules: nextRules });
    flashStatus(
      'ok',
      `Saved rule: ${clean} → ${profileBadgeLabel(target, ryzen.isDualCcdX3d)}`
    );
  };

  const handleLoadGamingPreset = () => {
    const existingNames = new Set(
      x3dOptimizer.rules.map((r) => r.processName.toLowerCase())
    );
    const additions: AppAffinityRule[] = X3D_BACKGROUND_PRESET_APPS.filter(
      (item) => !existingNames.has(item.name.toLowerCase())
    ).map((item, idx) => ({
      id: `preset-${Date.now()}-${idx}`,
      processName: item.name,
      target: item.target,
      enabled: true,
    }));

    const nextConfig: X3dOptimizerConfig = {
      autoEnforce: true,
      rules: [...x3dOptimizer.rules, ...additions],
    };
    onX3dOptimizerChange(nextConfig);
    flashStatus(
      'ok',
      additions.length > 0
        ? `Added ${additions.length} background offload rules to CCD1 & enabled Auto-Enforce`
        : 'X3D Gaming Preset rules already present; Auto-Enforce enabled'
    );
  };

  const handleApplyRulesNow = async () => {
    const res = await invokeApplyX3dRulesNow();
    if (res.errors.length > 0) {
      flashStatus(
        'warn',
        `Applied to ${res.appliedCount}/${res.matchedCount} matching processes · ${res.errors[0]}`
      );
    } else if (res.matchedCount === 0) {
      flashStatus('ok', 'No currently running processes matched your enabled rules');
    } else {
      flashStatus(
        'ok',
        `Optimized ${res.appliedCount} process(es) (${res.matchedCount} matched rules)`
      );
    }
    await refreshProcesses();
  };

  const pptPct = Math.min(100, (ryzen.pptW / Math.max(1, ryzen.pptLimitW)) * 100);
  const tdcPct = Math.min(100, (ryzen.tdcA / Math.max(1, ryzen.tdcLimitA)) * 100);
  const edcPct = Math.min(100, (ryzen.edcA / Math.max(1, ryzen.edcLimitA)) * 100);
  const headroomC = Math.max(0, ryzen.thermalLimitC - ryzen.tctlTempC);

  return (
    <>
      <header className="cc-section-head" style={{ flexWrap: 'wrap' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 className="cc-title">Ryzen Master &amp; X3D Core Optimizer</h1>
            {ryzen.isX3d && (
              <span className="ryzen-badge vcache">
                <Sparkles size={11} />
                {ryzen.isDualCcdX3d ? 'DUAL-CCD 3D V-CACHE' : '3D V-CACHE'}
              </span>
            )}
            <span className="ryzen-badge neutral">
              {ryzen.physicalCores}C / {ryzen.logicalThreads}T · {ryzen.l3CacheMb} MB L3
            </span>
          </div>
          <p className="cc-subtitle">
            {ryzen.cpuBrand} — Per-core clocks, thermals, PPT/TDC/EDC limits, and X3D preferred-core pinning.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span
            className={`ryzen-badge ${x3dOptimizer.autoEnforce ? 'vcache' : 'neutral'}`}
            style={{ padding: '5px 10px' }}
          >
            <Zap size={11} />
            {x3dOptimizer.autoEnforce
              ? `Auto-Optimize ON (${x3dOptimizer.rules.filter((r) => r.enabled).length})`
              : 'Auto-Optimize OFF'}
          </span>
        </div>
      </header>

      {/* Ryzen Master Top KPI Strip */}
      <div className="cc-grid-4">
        <div className="cc-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="widget-kicker">Peak / Effective</span>
            <Gauge size={13} style={{ color: 'var(--accent)' }} />
          </div>
          <div className="display-num" style={{ fontSize: 24, fontWeight: 500, color: 'var(--accent)' }}>
            {formatClockGhz(ryzen.peakSpeedMhz)}
          </div>
          <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            Avg Effective {formatClockGhz(ryzen.avgEffectiveMhz)}
          </div>
        </div>

        <div className="cc-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="widget-kicker">Tctl / Die Temp</span>
            <Flame size={13} style={{ color: thermalColor(ryzen.tctlTempC) }} />
          </div>
          <div
            className="display-num"
            style={{ fontSize: 24, fontWeight: 500, color: thermalColor(ryzen.tctlTempC) }}
          >
            {ryzen.tctlTempC.toFixed(1)}°C
          </div>
          <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            Tdie {ryzen.tdieTempC.toFixed(1)}°C · +{headroomC.toFixed(0)}°C to {ryzen.thermalLimitC}°C
          </div>
        </div>

        <div className="cc-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="widget-kicker">Core / SoC Voltage</span>
            <Zap size={13} style={{ color: 'var(--text-secondary)' }} />
          </div>
          <div className="display-num" style={{ fontSize: 24, fontWeight: 500 }}>
            {ryzen.coreVoltageV.toFixed(3)} V
          </div>
          <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            VDDCR_SoC {ryzen.socVoltageV.toFixed(3)} V
          </div>
        </div>

        <div className="cc-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="widget-kicker">Fabric &amp; Memory</span>
            <Cpu size={13} style={{ color: 'var(--text-secondary)' }} />
          </div>
          <div className="display-num" style={{ fontSize: 20, fontWeight: 500 }}>
            {ryzen.fclkMhz} <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>MHz FCLK</span>
          </div>
          <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            UCLK {ryzen.uclkMhz} · MCLK {ryzen.mclkMhz} MHz
          </div>
        </div>
      </div>

      {/* Ryzen Master Power Limit Gauges (PPT / TDC / EDC) */}
      <div className="cc-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <span className="widget-kicker">Package Power &amp; Current Telemetry (PPT · TDC · EDC)</span>
          <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'flex', gap: 14 }}>
            {ryzen.ccdTempsC.map((temp, idx) => (
              <span key={idx}>
                CCD{idx}
                {ryzen.vcacheCcd === idx ? ' (V-Cache)' : ryzen.freqCcd === idx ? ' (Freq)' : ''}:{' '}
                <strong style={{ color: thermalColor(temp) }}>{temp.toFixed(1)}°C</strong>
              </span>
            ))}
          </div>
        </div>

        <div className="ryzen-limits-grid">
          <div className="slim-bar-row">
            <div className="slim-bar-head">
              <span className="kv-label">PPT · Package Power</span>
              <span className="mono" style={{ fontSize: 11.5 }}>
                {ryzen.pptW.toFixed(0)} / {ryzen.pptLimitW.toFixed(0)} W ({Math.round(pptPct)}%)
              </span>
            </div>
            <div className="slim-bar-track" style={{ height: 6 }}>
              <div
                className="slim-bar-fill"
                style={{
                  width: `${pptPct}%`,
                  background: pptPct > 85 ? 'var(--thermal-hot)' : pptPct > 65 ? 'var(--thermal-warm)' : 'var(--accent)',
                }}
              />
            </div>
          </div>

          <div className="slim-bar-row">
            <div className="slim-bar-head">
              <span className="kv-label">TDC · Thermal Current</span>
              <span className="mono" style={{ fontSize: 11.5 }}>
                {ryzen.tdcA.toFixed(0)} / {ryzen.tdcLimitA.toFixed(0)} A ({Math.round(tdcPct)}%)
              </span>
            </div>
            <div className="slim-bar-track" style={{ height: 6 }}>
              <div
                className="slim-bar-fill"
                style={{
                  width: `${tdcPct}%`,
                  background: tdcPct > 85 ? 'var(--thermal-hot)' : tdcPct > 65 ? 'var(--thermal-warm)' : 'var(--accent)',
                }}
              />
            </div>
          </div>

          <div className="slim-bar-row">
            <div className="slim-bar-head">
              <span className="kv-label">EDC · Peak Current</span>
              <span className="mono" style={{ fontSize: 11.5 }}>
                {ryzen.edcA.toFixed(0)} / {ryzen.edcLimitA.toFixed(0)} A ({Math.round(edcPct)}%)
              </span>
            </div>
            <div className="slim-bar-track" style={{ height: 6 }}>
              <div
                className="slim-bar-fill"
                style={{
                  width: `${edcPct}%`,
                  background: edcPct > 85 ? 'var(--thermal-hot)' : edcPct > 65 ? 'var(--thermal-warm)' : 'var(--accent)',
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Individual Core Telemetry Matrix (Grouped by CCD0 / CCD1) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {ccdGroups.map(([ccdIdx, ccdCores]) => {
          const isVcache = ryzen.vcacheCcd === ccdIdx;
          const isFreq = ryzen.freqCcd === ccdIdx;
          const ccdTemp = ryzen.ccdTempsC[ccdIdx] ?? ryzen.tctlTempC;
          const ccdPeakMhz = Math.max(...ccdCores.map((c) => c.freqMhz));
          const threads = ccdCores.flatMap((c) => c.logicalIds);
          const threadRange =
            threads.length > 0
              ? `T${Math.min(...threads)}–T${Math.max(...threads)}`
              : '';

          return (
            <div key={ccdIdx} className="cc-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="widget-kicker">CCD {ccdIdx}</span>
                  {isVcache && (
                    <span className="ryzen-badge vcache">
                      3D V-Cache Die · Preferred Gaming
                    </span>
                  )}
                  {isFreq && (
                    <span className="ryzen-badge freq">
                      High-Frequency Die · Background &amp; Productivity
                    </span>
                  )}
                  {!isVcache && !isFreq && (
                    <span className="ryzen-badge neutral">Primary Core Complex</span>
                  )}
                </div>

                <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'flex', gap: 12 }}>
                  <span>{ccdCores.length} Cores ({threadRange})</span>
                  <span>Peak {formatClockGhz(ccdPeakMhz)}</span>
                  <span style={{ color: thermalColor(ccdTemp) }}>{ccdTemp.toFixed(1)}°C</span>
                </div>
              </div>

              <div className="core-matrix-grid">
                {ccdCores.map((core) => {
                  const tColor = thermalColor(core.tempC);
                  return (
                    <div
                      key={core.coreIndex}
                      className={`core-tile ${core.state === 'boost' ? 'boosting' : ''} ${
                        core.isVcacheCcd ? 'vcache-core' : ''
                      }`}
                    >
                      <div className="core-tile-head">
                        <span className="mono" style={{ fontSize: 11.5, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          C{String(core.coreIndex).padStart(2, '0')}
                          {core.rank === 1 && (
                            <span title="Fastest preferred core on CCD (Gold Star)" style={{ color: '#fbbf24', display: 'inline-flex' }}>
                              <Star size={11} fill="#fbbf24" />
                            </span>
                          )}
                          {core.rank === 2 && (
                            <span title="Second-fastest preferred core on CCD (Silver)" style={{ color: '#cbd5e1', display: 'inline-flex' }}>
                              <Star size={10} fill="#cbd5e1" />
                            </span>
                          )}
                        </span>
                        <span className={`core-state-pill ${core.state}`}>
                          {core.state.toUpperCase()}
                        </span>
                      </div>

                      <div className="core-tile-metrics">
                        <span className="display-num" style={{ fontSize: 17, fontWeight: 500, color: tColor }}>
                          {core.tempC.toFixed(0)}°C
                        </span>
                        <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-primary)' }}>
                          {formatClockGhz(core.freqMhz)}
                        </span>
                      </div>

                      <div className="slim-bar-track" style={{ height: 4 }}>
                        <div
                          className="slim-bar-fill"
                          style={{
                            width: `${Math.min(100, core.usagePct)}%`,
                            background:
                              core.usagePct > 85
                                ? 'var(--thermal-warm)'
                                : core.isVcacheCcd
                                  ? 'var(--accent)'
                                  : 'var(--accent-strong)',
                          }}
                        />
                      </div>

                      <div className="core-tile-foot mono">
                        <span>{core.usagePct.toFixed(0)}%</span>
                        <span>{core.voltageV.toFixed(2)}V</span>
                        <span>T{core.logicalIds.join(',')}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Ryzen X3D Preferred-Core Application Optimizer */}
      <div className="cc-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="widget-kicker">Ryzen X3D Core Affinity Optimizer</span>
              <span className={`ryzen-badge ${ryzen.affinitySupported ? 'vcache' : 'neutral'}`}>
                {ryzen.affinitySupported ? 'Native OS Affinity Ready' : 'Windows & Linux Native'}
              </span>
            </div>
            <p className="cc-subtitle" style={{ marginTop: 4 }}>
              Pin games to <strong>CCD0 (3D V-Cache)</strong> for lower frame latency and offload browsers, Discord, and OBS to{' '}
              <strong>CCD1 (High-Frequency)</strong> so background threads stay off your V-Cache die.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`ghost-btn ${x3dOptimizer.autoEnforce ? 'active' : ''}`}
              onClick={() =>
                onX3dOptimizerChange({
                  ...x3dOptimizer,
                  autoEnforce: !x3dOptimizer.autoEnforce,
                })
              }
            >
              <Zap size={12} />
              <span>{x3dOptimizer.autoEnforce ? 'Auto-Enforce: ON' : 'Auto-Enforce: OFF'}</span>
            </button>
            <button
              type="button"
              className="ghost-btn"
              onClick={handleLoadGamingPreset}
            >
              <Sparkles size={12} />
              <span>Load X3D Gaming Preset</span>
            </button>
            <button
              type="button"
              className="ghost-btn"
              onClick={() => void handleApplyRulesNow()}
            >
              <Play size={12} />
              <span>Apply Now</span>
            </button>
          </div>
        </div>

        {statusMessage && (
          <div className={`ryzen-status-banner ${statusMessage.tone}`}>
            {statusMessage.tone === 'ok' ? <CheckCircle2 size={14} /> : <ShieldAlert size={14} />}
            <span>{statusMessage.text}</span>
          </div>
        )}

        <div className="cc-grid-2">
          {/* Left: Persistent Auto-Enforce Rules */}
          <div className="ryzen-subpanel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="kv-label">Persistent Core Pinning Rules</span>
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                {x3dOptimizer.rules.length} rule{x3dOptimizer.rules.length === 1 ? '' : 's'}
              </span>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <input
                type="text"
                className="theme-name-input"
                placeholder="Executable (e.g. cs2.exe, Cyberpunk2077.exe)…"
                value={newRuleName}
                onChange={(e) => setNewRuleName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newRuleName.trim()) {
                    handleAddRule(newRuleName, newRuleTarget);
                    setNewRuleName('');
                  }
                }}
              />
              <select
                className="ryzen-select"
                value={newRuleTarget}
                onChange={(e) => setNewRuleTarget(e.target.value as AffinityTarget)}
              >
                <option value="vcache_ccd">{TARGET_LABELS.vcache_ccd}</option>
                <option value="freq_ccd">{TARGET_LABELS.freq_ccd}</option>
                <option value="preferred_cores">{TARGET_LABELS.preferred_cores}</option>
                <option value="all_cores">{TARGET_LABELS.all_cores}</option>
              </select>
              <button
                type="button"
                className="ghost-btn active"
                disabled={!newRuleName.trim()}
                onClick={() => {
                  handleAddRule(newRuleName, newRuleTarget);
                  setNewRuleName('');
                }}
              >
                <Plus size={12} />
                <span>Add</span>
              </button>
            </div>

            <div className="ryzen-scroll-list">
              {x3dOptimizer.rules.length === 0 ? (
                <div style={{ padding: '18px 8px', textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
                  No rules yet. Click <strong>Load X3D Gaming Preset</strong> or add a game / app above.
                </div>
              ) : (
                x3dOptimizer.rules.map((rule) => (
                  <div key={rule.id} className="ryzen-rule-row">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="mono" style={{ fontSize: 12, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {rule.processName}
                      </div>
                    </div>

                    <select
                      className="ryzen-select compact"
                      value={rule.target}
                      onChange={(e) =>
                        onX3dOptimizerChange({
                          ...x3dOptimizer,
                          rules: x3dOptimizer.rules.map((r) =>
                            r.id === rule.id
                              ? { ...r, target: e.target.value as AffinityTarget }
                              : r
                          ),
                        })
                      }
                    >
                      <option value="vcache_ccd">CCD0 · V-Cache</option>
                      <option value="freq_ccd">CCD1 · Freq</option>
                      <option value="preferred_cores">Preferred</option>
                      <option value="all_cores">All Cores</option>
                    </select>

                    <button
                      type="button"
                      className={`preset-btn ${rule.enabled ? 'active' : ''}`}
                      style={{ padding: '3px 8px', fontSize: 10.5 }}
                      onClick={() =>
                        onX3dOptimizerChange({
                          ...x3dOptimizer,
                          rules: x3dOptimizer.rules.map((r) =>
                            r.id === rule.id ? { ...r, enabled: !r.enabled } : r
                          ),
                        })
                      }
                    >
                      {rule.enabled ? 'On' : 'Off'}
                    </button>

                    <button
                      type="button"
                      className="widget-icon-btn"
                      title={`Remove rule for ${rule.processName}`}
                      onClick={() =>
                        onX3dOptimizerChange({
                          ...x3dOptimizer,
                          rules: x3dOptimizer.rules.filter((r) => r.id !== rule.id),
                        })
                      }
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Right: Live Running Processes with One-Click Core Pinning */}
          <div className="ryzen-subpanel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span className="kv-label">Running Applications (Live Pinning)</span>
              <button
                type="button"
                className="widget-icon-btn"
                title="Refresh running processes"
                onClick={() => void refreshProcesses()}
              >
                <RefreshCw size={11} className={loadingProcs ? 'spin' : ''} />
              </button>
            </div>

            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search size={12} style={{ position: 'absolute', left: 10, color: 'var(--text-muted)', pointerEvents: 'none' }} />
              <input
                type="text"
                className="theme-name-input"
                style={{ paddingLeft: 28 }}
                placeholder="Filter running processes by name or PID…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="ryzen-scroll-list">
              {filteredProcesses.slice(0, 24).map((proc) => (
                <div key={proc.pid} className="ryzen-proc-row">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span
                        className="mono"
                        title={`${proc.name} (PID ${proc.pid})`}
                        style={{
                          fontSize: 11.5,
                          fontWeight: 500,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {proc.name}
                      </span>
                      <span className={`ryzen-profile-pill ${proc.assignedProfile}`}>
                        {profileBadgeLabel(proc.assignedProfile, ryzen.isDualCcdX3d)}
                      </span>
                    </div>
                    <div className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                      PID {proc.pid} · {proc.cpuPct.toFixed(1)}% CPU · {Math.round(proc.memoryMb)} MB
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                    <button
                      type="button"
                      className={`preset-btn ${proc.assignedProfile === 'vcache_ccd' ? 'active' : ''}`}
                      style={{ padding: '3px 7px', fontSize: 10 }}
                      title="Pin to CCD0 3D V-Cache cores (best for games)"
                      onClick={() => void handlePinProcess(proc, 'vcache_ccd')}
                    >
                      V-Cache
                    </button>
                    <button
                      type="button"
                      className={`preset-btn ${proc.assignedProfile === 'freq_ccd' ? 'active' : ''}`}
                      style={{ padding: '3px 7px', fontSize: 10 }}
                      title="Pin to CCD1 High-Frequency cores (best for background apps)"
                      onClick={() => void handlePinProcess(proc, 'freq_ccd')}
                    >
                      Freq
                    </button>
                    <button
                      type="button"
                      className="preset-btn"
                      style={{ padding: '3px 6px', fontSize: 10 }}
                      title="Reset affinity to all CPU cores"
                      onClick={() => void handlePinProcess(proc, 'all_cores')}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      className="widget-icon-btn"
                      title={`Save persistent rule for ${proc.name}`}
                      onClick={() =>
                        handleAddRule(
                          proc.name,
                          proc.assignedProfile === 'freq_ccd' ? 'freq_ccd' : 'vcache_ccd'
                        )
                      }
                    >
                      <Plus size={11} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
