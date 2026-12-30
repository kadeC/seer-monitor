import { useEffect, useMemo, useRef, useState } from 'react';
import { Layers, Maximize2, Minus, SlidersHorizontal, X } from 'lucide-react';
import type {
  AppearanceConfig,
  CoolingConfig,
  LightingConfig,
  TelemetryHistory,
  TelemetrySnapshot,
  WidgetId,
  WidgetPlacement,
  X3dOptimizerConfig,
} from './types/telemetry';
import { loadPersistedState, savePersistedState } from './services/storage';
import { applyThemeToRoot } from './services/themes';
import {
  invokeUpdateCooling,
  invokeUpdateLighting,
  invokeUpdateX3dOptimizer,
  isTauriRuntime,
  simulator,
  subscribeTelemetry,
} from './services/telemetryBridge';
import { ControlCenter } from './components/ControlCenter';
import { DesktopHudCanvas } from './components/DesktopHudCanvas';
import { StandaloneWidgetView } from './components/StandaloneWidgetView';

const HISTORY_LEN = 48;
const VALID_WIDGETS: WidgetId[] = ['clock', 'cpu', 'gpu', 'memory', 'network', 'cooling'];

function getStandaloneWidgetParam(): WidgetId | null {
  const params = new URLSearchParams(window.location.search);
  const w = params.get('widget') as WidgetId | null;
  return w && VALID_WIDGETS.includes(w) ? w : null;
}

function appendSeries(prev: number[], next: number): number[] {
  const arr = [...prev, next];
  return arr.length > HISTORY_LEN ? arr.slice(arr.length - HISTORY_LEN) : arr;
}

export function App() {
  const standaloneWidget = useMemo(() => getStandaloneWidgetParam(), []);
  const initial = useMemo(() => loadPersistedState(), []);

  const [mode, setMode] = useState<'hud' | 'control'>('hud');
  const [updateTrigger, setUpdateTrigger] = useState(0);
  const [widgets, setWidgets] = useState<WidgetPlacement[]>(initial.widgets);
  const [appearance, setAppearance] = useState<AppearanceConfig>(initial.appearance);
  const [cooling, setCooling] = useState<CoolingConfig>(initial.cooling);
  const [lighting, setLighting] = useState<LightingConfig>(initial.lighting);
  const [x3dOptimizer, setX3dOptimizer] = useState<X3dOptimizerConfig>(initial.x3dOptimizer);

  const coolingRef = useRef(cooling);
  coolingRef.current = cooling;
  const lastRemoteAppearanceRef = useRef<string | null>(null);

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(() =>
    simulator.sample(initial.cooling)
  );
  const [history, setHistory] = useState<TelemetryHistory>(() => {
    const seed = simulator.sample(initial.cooling);
    return {
      cpuUsage: Array(24).fill(seed.cpuUsagePct),
      cpuTemp: Array(24).fill(seed.cpuTempC),
      gpuUsage: Array(24).fill(seed.gpuUsagePct),
      gpuTemp: Array(24).fill(seed.gpuTempC),
      netDown: Array(24).fill(seed.netDownKbps),
      netUp: Array(24).fill(seed.netUpKbps),
      memUsage: Array(24).fill(seed.memUsagePct),
    };
  });

  // Sync full customizable theme & glass CSS tokens to document root
  useEffect(() => {
    applyThemeToRoot(appearance);
  }, [appearance]);

  // Push persisted X3D optimizer rules to native backend on startup
  useEffect(() => {
    if (standaloneWidget) return;
    void invokeUpdateX3dOptimizer(initial.x3dOptimizer);
  }, [initial.x3dOptimizer, standaloneWidget]);

  // Persist changes locally (skip overwriting main layout from standalone overlays unless appearance changed)
  useEffect(() => {
    if (standaloneWidget) {
      const current = loadPersistedState();
      savePersistedState({ ...current, appearance });
      return;
    }
    savePersistedState({ widgets, appearance, cooling, lighting, x3dOptimizer });
  }, [widgets, appearance, cooling, lighting, x3dOptimizer, standaloneWidget]);

  // Broadcast appearance changes to other open Tauri windows (e.g. detached overlays)
  const updateAppearance = (next: AppearanceConfig) => {
    setAppearance(next);
    if (isTauriRuntime()) {
      const serialized = JSON.stringify(next);
      lastRemoteAppearanceRef.current = serialized;
      void import('@tauri-apps/api/event').then(({ emit }) =>
        emit('appearance-updated', next)
      );
    }
  };

  // Subscribe to native Tauri Rust 1Hz telemetry stream or browser physics simulator
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let mounted = true;

    subscribeTelemetry(
      () => coolingRef.current,
      (snap) => {
        if (!mounted) return;
        setTelemetry(snap);
        setHistory((prev) => ({
          cpuUsage: appendSeries(prev.cpuUsage, snap.cpuUsagePct),
          cpuTemp: appendSeries(prev.cpuTemp, snap.cpuTempC),
          gpuUsage: appendSeries(prev.gpuUsage, snap.gpuUsagePct),
          gpuTemp: appendSeries(prev.gpuTemp, snap.gpuTempC),
          netDown: appendSeries(prev.netDown, snap.netDownKbps),
          netUp: appendSeries(prev.netUp, snap.netUpKbps),
          memUsage: appendSeries(prev.memUsage, snap.memUsagePct),
        }));
      }
    ).then((unsub) => {
      cleanup = unsub;
    });

    return () => {
      mounted = false;
      cleanup?.();
    };
  }, []);

  // Sync appearance across windows via localStorage storage events
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== 'seer_monitor_state_v1') return;
      const reloaded = loadPersistedState();
      setAppearance(reloaded.appearance);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Listen for OS System Tray events and cross-window theme/clock sync
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlistenCooling: (() => void) | undefined;
    let unlistenUpdates: (() => void) | undefined;
    let unlistenAppearance: (() => void) | undefined;

    void import('@tauri-apps/api/event').then(async ({ listen }) => {
      unlistenCooling = await listen<CoolingConfig>('cooling-updated', (e) => {
        setCooling(e.payload);
      });
      unlistenUpdates = await listen('tray-check-updates', () => {
        setMode('control');
        setUpdateTrigger((n) => n + 1);
      });
      unlistenAppearance = await listen<AppearanceConfig>('appearance-updated', (e) => {
        const serialized = JSON.stringify(e.payload);
        if (serialized === lastRemoteAppearanceRef.current) return;
        lastRemoteAppearanceRef.current = serialized;
        setAppearance(e.payload);
      });
    });

    return () => {
      unlistenCooling?.();
      unlistenUpdates?.();
      unlistenAppearance?.();
    };
  }, []);

  const handleCoolingChange = (next: CoolingConfig) => {
    setCooling(next);
    void invokeUpdateCooling(next);
  };

  const handleLightingChange = (next: LightingConfig) => {
    setLighting(next);
    void invokeUpdateLighting(next);
  };

  const handleToggleClockFormat = () => {
    updateAppearance({
      ...appearance,
      clockFormat: appearance.clockFormat === '24h' ? '12h' : '24h',
    });
  };

  const handleWindowControl = async (action: 'min' | 'max' | 'close') => {
    if (!isTauriRuntime()) return;
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const win = getCurrentWindow();
    if (action === 'min') await win.minimize();
    if (action === 'max') await win.toggleMaximize();
    if (action === 'close') await win.close();
  };

  if (standaloneWidget) {
    return (
      <StandaloneWidgetView
        widgetId={standaloneWidget}
        telemetry={telemetry}
        history={history}
        cooling={cooling}
        clockFormat={appearance.clockFormat}
        onCoolingChange={handleCoolingChange}
        onToggleClockFormat={handleToggleClockFormat}
      />
    );
  }

  return (
    <div className="app-shell">
      {/* Wallpaper Preview Layer */}
      <div className={`wallpaper-layer wallpaper-${appearance.wallpaper}`} />

      {/* Minimalist Frameless Titlebar */}
      <header className="titlebar" data-tauri-drag-region>
        <div className="brand-group" data-tauri-drag-region>
          <div className="brand-mark" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <path
                d="M2.5 12C5.2 7.3 8.4 5.5 12 5.5C15.6 5.5 18.8 7.3 21.5 12C18.8 16.7 15.6 18.5 12 18.5C8.4 18.5 5.2 16.7 2.5 12Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <circle cx="12" cy="12" r="3.2" stroke="currentColor" strokeWidth="1.5" />
              <circle cx="12" cy="12" r="1.2" fill="currentColor" />
            </svg>
          </div>
          <span className="brand-title">SEER MONITOR</span>
          <span className="source-tag">
            {telemetry.source === 'native' ? 'LIVE SENSORS' : 'SIMULATED PREVIEW'}
          </span>
        </div>

        {/* Mode Switcher: Rainmeter Desktop HUD vs iCUE Control Center */}
        <div className="mode-switcher" role="tablist" aria-label="Workspace Mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'hud'}
            className={`mode-btn ${mode === 'hud' ? 'active' : ''}`}
            onClick={() => setMode('hud')}
          >
            <Layers size={13} />
            <span>Desktop HUD</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'control'}
            className={`mode-btn ${mode === 'control' ? 'active' : ''}`}
            onClick={() => setMode('control')}
          >
            <SlidersHorizontal size={13} />
            <span>Control Center</span>
          </button>
        </div>

        {/* Live Telemetry Summary + Native Window Controls */}
        <div className="titlebar-actions">
          <div
            className="mono"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              fontSize: 11.5,
              color: 'var(--text-secondary)',
            }}
          >
            <span>
              CPU <strong style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{telemetry.cpuTempC.toFixed(0)}°C</strong>
            </span>
            <span>
              GPU <strong style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{telemetry.gpuTempC.toFixed(0)}°C</strong>
            </span>
          </div>

          {isTauriRuntime() && (
            <div className="win-controls">
              <button
                type="button"
                className="win-ctrl-btn"
                aria-label="Minimize"
                onClick={() => handleWindowControl('min')}
              >
                <Minus size={13} />
              </button>
              <button
                type="button"
                className="win-ctrl-btn"
                aria-label="Maximize"
                onClick={() => handleWindowControl('max')}
              >
                <Maximize2 size={12} />
              </button>
              <button
                type="button"
                className="win-ctrl-btn close"
                aria-label="Minimize to Tray / Close"
                onClick={() => handleWindowControl('close')}
              >
                <X size={13} />
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Active Workspace View */}
      {mode === 'hud' ? (
        <DesktopHudCanvas
          widgets={widgets}
          appearance={appearance}
          telemetry={telemetry}
          history={history}
          cooling={cooling}
          onWidgetsChange={setWidgets}
          onAppearanceChange={updateAppearance}
          onCoolingChange={handleCoolingChange}
        />
      ) : (
        <ControlCenter
          telemetry={telemetry}
          history={history}
          cooling={cooling}
          lighting={lighting}
          widgets={widgets}
          appearance={appearance}
          x3dOptimizer={x3dOptimizer}
          updateTrigger={updateTrigger}
          onCoolingChange={handleCoolingChange}
          onLightingChange={handleLightingChange}
          onWidgetsChange={setWidgets}
          onAppearanceChange={updateAppearance}
          onX3dOptimizerChange={(next) => {
            setX3dOptimizer(next);
            void invokeUpdateX3dOptimizer(next);
          }}
        />
      )}
    </div>
  );
}

export default App;
