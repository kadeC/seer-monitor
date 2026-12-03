import React, { useId } from 'react';

interface SparklineSeries {
  data: number[];
  color: string;
  fill?: boolean;
  dashed?: boolean;
}

interface SparklineProps {
  series: SparklineSeries[];
  height?: number;
  maxVal?: number;
  minVal?: number;
  showGuideLines?: boolean;
}

function buildSmoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx.toFixed(1)} ${p0.y.toFixed(1)}, ${cx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export const Sparkline: React.FC<SparklineProps> = ({
  series,
  height = 52,
  maxVal,
  minVal = 0,
  showGuideLines = false,
}) => {
  const uid = useId().replace(/:/g, '');
  const width = 320;
  const padY = 4;

  const allValues = series.flatMap((s) => s.data);
  const computedMax = maxVal ?? Math.max(10, ...allValues) * 1.12;
  const span = Math.max(1, computedMax - minVal);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      style={{ width: '100%', height, display: 'block', overflow: 'visible' }}
    >
      <defs>
        {series.map((s, idx) => (
          <linearGradient key={idx} id={`grad-${uid}-${idx}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={s.color} stopOpacity="0.24" />
            <stop offset="100%" stopColor={s.color} stopOpacity="0.0" />
          </linearGradient>
        ))}
      </defs>

      {showGuideLines && (
        <g stroke="rgba(255,255,255,0.06)" strokeWidth="1">
          <line x1={0} y1={padY} x2={width} y2={padY} strokeDasharray="3 4" />
          <line x1={0} y1={height / 2} x2={width} y2={height / 2} strokeDasharray="3 4" />
          <line x1={0} y1={height - padY} x2={width} y2={height - padY} />
        </g>
      )}

      {series.map((s, idx) => {
        if (s.data.length < 2) return null;
        const pts = s.data.map((v, i) => {
          const x = (i / (s.data.length - 1)) * width;
          const norm = Math.max(0, Math.min(1, (v - minVal) / span));
          const y = height - padY - norm * (height - padY * 2);
          return { x, y };
        });
        const linePath = buildSmoothPath(pts);
        const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;

        return (
          <g key={idx}>
            {s.fill && <path d={areaPath} fill={`url(#grad-${uid}-${idx})`} />}
            <path
              d={linePath}
              fill="none"
              stroke={s.color}
              strokeWidth={1.75}
              strokeLinecap="round"
              strokeDasharray={s.dashed ? '4 3' : undefined}
              vectorEffect="non-scaling-stroke"
            />
          </g>
        );
      })}
    </svg>
  );
};
