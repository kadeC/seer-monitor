import React from 'react';
import { X } from 'lucide-react';
import type {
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
  onCoolingChange: (next: CoolingConfig) => void;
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
  onCoolingChange,
}) => {
  return (
    <div className="standalone-widget-shell">
      <div className="glass-panel" data-tauri-drag-region>
        <div className="widget-header" data-tauri-drag-region>
          <span className="widget-kicker" data-tauri-drag-region>
            {TITLES[widgetId]}
          </span>
          <button
            type="button"
            className="widget-icon-btn"
            title="Close desktop widget"
            onClick={() => invokeCloseHudWidget(widgetId)}
          >
            <X size={12} />
          </button>
        </div>

        <HudWidgetBody
          id={widgetId}
          telemetry={telemetry}
          history={history}
          cooling={cooling}
          onCoolingChange={onCoolingChange}
        />
      </div>
    </div>
  );
};
