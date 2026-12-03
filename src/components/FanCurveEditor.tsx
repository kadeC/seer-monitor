import React, { useRef, useState } from 'react';
import type { CoolingConfig, CoolingPresetId, CurvePoint } from '../types/telemetry';
import { interpolateDuty, PRESET_CURVES } from '../services/telemetryBridge';

interface FanCurveEditorProps {
  cooling: CoolingConfig;
  currentTempC: number;
  onChange: (next: CoolingConfig) => void;
}

const MIN_TEMP = 20;
const MAX_TEMP = 95;

export const FanCurveEditor: React.FC<FanCurveEditorProps> = ({
  cooling,
  currentTempC,
  onChange,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);

  const width = 560;
  const height = 240;
  const pad = { top: 18, right: 20, bottom: 32, left: 42 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const tempToX = (t: number) => pad.left + ((t - MIN_TEMP) / (MAX_TEMP - MIN_TEMP)) * plotW;
  const dutyToY = (d: number) => pad.top + (1 - d / 100) * plotH;
  const xToTemp = (x: number) => MIN_TEMP + ((x - pad.left) / plotW) * (MAX_TEMP - MIN_TEMP);
  const yToDuty = (y: number) => (1 - (y - pad.top) / plotH) * 100;

  const sortedPoints = [...cooling.curve].sort((a, b) => a.tempC - b.tempC);
  const currentDuty = interpolateDuty(currentTempC, sortedPoints);
  const liveX = tempToX(Math.max(MIN_TEMP, Math.min(MAX_TEMP, currentTempC)));
  const liveY = dutyToY(currentDuty);

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingIdx === null || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = width / rect.width;
    const scaleY = height / rect.height;
    const svgX = (e.clientX - rect.left) * scaleX;
    const svgY = (e.clientY - rect.top) * scaleY;

    const prevTemp = draggingIdx > 0 ? sortedPoints[draggingIdx - 1].tempC + 4 : MIN_TEMP + 2;
    const nextTemp =
      draggingIdx < sortedPoints.length - 1 ? sortedPoints[draggingIdx + 1].tempC - 4 : MAX_TEMP - 2;

    const clampedTemp = Math.round(Math.max(prevTemp, Math.min(nextTemp, xToTemp(svgX))));
    const clampedDuty = Math.round(Math.max(0, Math.min(100, yToDuty(svgY))));

    const updated: CurvePoint[] = sortedPoints.map((pt, idx) =>
      idx === draggingIdx ? { tempC: clampedTemp, dutyPct: clampedDuty } : pt
    );

    onChange({
      ...cooling,
      activePreset: 'custom',
      curve: updated,
    });
  };

  const applyPreset = (preset: Exclude<CoolingPresetId, 'custom'>) => {
    onChange({
      ...cooling,
      activePreset: preset,
      curve: PRESET_CURVES[preset].map((p) => ({ ...p })),
    });
  };

  const polylineCoords = sortedPoints.map((p) => `${tempToX(p.tempC)},${dutyToY(p.dutyPct)}`).join(' ');
  const areaCoords = `${tempToX(MIN_TEMP)},${dutyToY(sortedPoints[0]?.dutyPct ?? 0)} ${polylineCoords} ${tempToX(MAX_TEMP)},${dutyToY(sortedPoints[sortedPoints.length - 1]?.dutyPct ?? 100)} ${tempToX(MAX_TEMP)},${pad.top + plotH} ${tempToX(MIN_TEMP)},${pad.top + plotH}`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div className="preset-row" style={{ width: 'auto', display: 'flex', gap: 6 }}>
          {(
            [
              ['zero_rpm', 'Zero RPM'],
              ['quiet', 'Quiet'],
              ['balanced', 'Balanced'],
              ['extreme', 'Extreme'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`preset-btn ${cooling.activePreset === id ? 'active' : ''}`}
              style={{ padding: '6px 12px' }}
              onClick={() => applyPreset(id)}
            >
              {label}
            </button>
          ))}
          {cooling.activePreset === 'custom' && (
            <span
              className="preset-btn active"
              style={{ padding: '6px 12px', cursor: 'default' }}
            >
              Custom
            </span>
          )}
        </div>

        <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
          Operating Point:{' '}
          <span style={{ color: 'var(--text-primary)' }}>{currentTempC.toFixed(1)}°C</span>
          {' → '}
          <span style={{ color: 'var(--accent)' }}>{Math.round(currentDuty)}% PWM</span>
        </div>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        style={{
          width: '100%',
          height: 'auto',
          display: 'block',
          touchAction: 'none',
          cursor: draggingIdx !== null ? 'grabbing' : 'default',
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={() => setDraggingIdx(null)}
        onPointerLeave={() => setDraggingIdx(null)}
      >
        <defs>
          <linearGradient id="fanCurveFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {/* Subtle reference lines */}
        {[0, 25, 50, 75, 100].map((duty) => {
          const y = dutyToY(duty);
          return (
            <g key={duty}>
              <line
                x1={pad.left}
                y1={y}
                x2={width - pad.right}
                y2={y}
                stroke="rgba(255,255,255,0.06)"
                strokeDasharray={duty === 0 ? undefined : '3 5'}
              />
              <text
                x={pad.left - 8}
                y={y + 3.5}
                textAnchor="end"
                fill="rgba(148,163,184,0.65)"
                fontSize="10"
                fontFamily="var(--font-mono)"
              >
                {duty}%
              </text>
            </g>
          );
        })}

        {[20, 35, 50, 65, 80, 95].map((temp) => {
          const x = tempToX(temp);
          return (
            <g key={temp}>
              <line
                x1={x}
                y1={pad.top}
                x2={x}
                y2={pad.top + plotH}
                stroke="rgba(255,255,255,0.045)"
              />
              <text
                x={x}
                y={height - 10}
                textAnchor="middle"
                fill="rgba(148,163,184,0.65)"
                fontSize="10"
                fontFamily="var(--font-mono)"
              >
                {temp}°C
              </text>
            </g>
          );
        })}

        {/* Curve fill & stroke */}
        <polygon points={areaCoords} fill="url(#fanCurveFill)" />
        <polyline
          points={`${tempToX(MIN_TEMP)},${dutyToY(sortedPoints[0]?.dutyPct ?? 0)} ${polylineCoords} ${tempToX(MAX_TEMP)},${dutyToY(sortedPoints[sortedPoints.length - 1]?.dutyPct ?? 100)}`}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={2}
          strokeLinejoin="round"
        />

        {/* Live sensor crosshair */}
        <line
          x1={liveX}
          y1={pad.top}
          x2={liveX}
          y2={pad.top + plotH}
          stroke="rgba(255,255,255,0.2)"
          strokeDasharray="2 3"
        />
        <circle cx={liveX} cy={liveY} r={8} fill="var(--accent)" opacity={0.18} />
        <circle cx={liveX} cy={liveY} r={3.5} fill="#ffffff" />

        {/* Interactive Draggable Control Nodes */}
        {sortedPoints.map((pt, idx) => {
          const cx = tempToX(pt.tempC);
          const cy = dutyToY(pt.dutyPct);
          const active = draggingIdx === idx;
          return (
            <g
              key={idx}
              style={{ cursor: 'grab' }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId);
                setDraggingIdx(idx);
              }}
            >
              <circle cx={cx} cy={cy} r={14} fill="transparent" />
              <circle
                cx={cx}
                cy={cy}
                r={active ? 6.5 : 5}
                fill="#0b0f16"
                stroke="var(--accent)"
                strokeWidth={2.2}
              />
              {active && (
                <text
                  x={cx}
                  y={cy - 12}
                  textAnchor="middle"
                  fill="#f8fafc"
                  fontSize="10.5"
                  fontFamily="var(--font-mono)"
                >
                  {pt.tempC}°C · {pt.dutyPct}%
                </text>
              )}
            </g>
          );
        })}
      </svg>

      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
        Drag any curve node to customize PWM response. Changes sync instantaneously to the cooling controller.
      </div>
    </div>
  );
};
