import React from 'react';

interface RadialGaugeProps {
  value: number; // 0..100
  size?: number;
  strokeWidth?: number;
  label?: string;
  unit?: string;
  color?: string;
}

export const RadialGauge: React.FC<RadialGaugeProps> = ({
  value,
  size = 86,
  strokeWidth = 4.5,
  label,
  unit = '%',
  color = 'var(--accent)',
}) => {
  const clamped = Math.max(0, Math.min(100, value));
  const radius = (size - strokeWidth * 2) / 2;
  const cx = size / 2;
  const cy = size / 2;

  // 250-degree sweeping instrument arc (Rainmeter aesthetic)
  const arcFraction = 250 / 360;
  const circumference = 2 * Math.PI * radius;
  const arcLength = circumference * arcFraction;
  const filledLength = arcLength * (clamped / 100);
  const rotation = 145; // starts lower-left, sweeps clockwise to lower-right

  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {/* Outer whisper-thin tick ring */}
        <circle
          cx={cx}
          cy={cy}
          r={radius + strokeWidth * 0.55}
          fill="none"
          stroke="rgba(255,255,255,0.06)"
          strokeWidth={1}
          strokeDasharray="1.5 6.5"
          transform={`rotate(${rotation} ${cx} ${cy})`}
        />
        {/* Track arc */}
        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke="rgba(255, 255, 255, 0.09)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={`${arcLength} ${circumference}`}
          transform={`rotate(${rotation} ${cx} ${cy})`}
        />
        {/* Active arc */}
        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={`${filledLength} ${circumference}`}
          transform={`rotate(${rotation} ${cx} ${cy})`}
          style={{
            transition: 'stroke-dasharray 0.55s cubic-bezier(0.22, 1, 0.36, 1), stroke 0.3s ease',
          }}
        />
      </svg>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          pointerEvents: 'none',
        }}
      >
        <div className="display-num" style={{ fontSize: size * 0.245, fontWeight: 500, lineHeight: 1 }}>
          {Math.round(clamped)}
          <span style={{ fontSize: size * 0.13, color: 'var(--text-muted)', marginLeft: 1 }}>{unit}</span>
        </div>
        {label && (
          <div
            style={{
              marginTop: 3,
              fontSize: 9.5,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
              color: 'var(--text-muted)',
            }}
          >
            {label}
          </div>
        )}
      </div>
    </div>
  );
};
