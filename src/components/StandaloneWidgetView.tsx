import React from 'react';
import { X } from 'lucide-react';
import type {
  ClockFormat,
  CoolingConfig,
  TelemetryHistory,
  TelemetrySnapshot,
  WidgetId,
} from '../types/telemetry';
import { invokeCloseHudWidget } from '../services/telemetryBridge';
import { HudWidgetBody } from './HudWidgets';

interface StandaloneWidgetViewProps {
  widgetId: WidgetId;
  telemetry: TelemetrySnapshot;
  history: TelemetryHistory;
  cooling: CoolingConfig;
  clockFormat: ClockFormat;
  onCoolingChange: (next: CoolingConfig) => void;
  onToggleClockFormat: () => void;
}

const TITLES: Record<WidgetId, string> = {
  clock: 'Chronometer & Uptime',
  cpu: 'CPU & Thermal Core',
  gpu: 'GPU & VRAM Telemetry',
  memory: 'Memory & Storage',
  network: 'Network Waveform',
  cooling: 'Cooling Profile Pill',
};

export const StandaloneWidgetView: React.FC<StandaloneWidgetViewProps> = ({
  widgetId,
  telemetry,
  history,
  cooling,
  clockFormat,
  onCoolingChange,
  onToggleClockFormat,
}) => {
  return (
    <div className="standalone-widget-shell">
      <div className="glass-panel" data-tauri-drag-region>
        <div className="widget-header" data-tauri-drag-region>
          <span className="widget-kicker" data-tauri-drag-region>
            {TITLES[widgetId]}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {widgetId === 'clock' && (
              <button
                type="button"
                className="widget-icon-btn mono"
                style={{ width: 'auto', padding: '0 6px', fontSize: 9.5, letterSpacing: '0.04em' }}
                title={`Switch to ${clockFormat === '24h' ? '12-hour' : '24-hour'} clock`}
                onClick={onToggleClockFormat}
              >
                {clockFormat === '24h' ? '24H' : '12H'}
              </button>
            )}
            <button
              type="button"
              className="widget-icon-btn"
              title="Close desktop widget"
              onClick={() => invokeCloseHudWidget(widgetId)}
            >
              <X size={12} />
            </button>
          </div>
        </div>

        <HudWidgetBody
          id={widgetId}
          telemetry={telemetry}
          history={history}
          cooling={cooling}
          clockFormat={clockFormat}
          onCoolingChange={onCoolingChange}
        />
      </div>
    </div>
  );
};
