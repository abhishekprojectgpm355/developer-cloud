'use client';

import * as React from 'react';
import { formatMetricStat } from '@/lib/format-labels';

export interface MetricPoint {
  collectedAt: string;
  value: number;
  isUnavailable: boolean;
}

export function MetricChart({
  series,
  unit,
  height = 180,
}: {
  series: MetricPoint[];
  unit: string | null;
  height?: number;
}) {
  const valid = series.filter((p) => !p.isUnavailable);
  if (series.length === 0 || valid.length === 0) {
    return (
      <div className="flex h-40 items-center justify-center rounded-md border border-dashed text-xs text-muted-foreground">
        No measured samples available for this time range. Missing or unavailable points are not interpolated.
      </div>
    );
  }

  const width = 640;
  const padX = 36;
  const padY = 18;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const minVal = Math.min(...valid.map((p) => p.value));
  const maxVal = Math.max(...valid.map((p) => p.value));
  const span = maxVal - minVal || 1;

  // Build disconnected polyline segments whenever an unavailable gap occurs
  const segments: string[] = [];
  let currentSeg: string[] = [];
  series.forEach((pt, idx) => {
    const x = padX + (series.length === 1 ? innerW / 2 : (idx / (series.length - 1)) * innerW);
    if (pt.isUnavailable) {
      if (currentSeg.length > 0) {
        segments.push(currentSeg.join(' '));
        currentSeg = [];
      }
    } else {
      const y = padY + innerH - ((pt.value - minVal) / span) * innerH;
      currentSeg.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
  });
  if (currentSeg.length > 0) {
    segments.push(currentSeg.join(' '));
  }

  const firstTs = new Date(series[0]!.collectedAt).toLocaleTimeString();
  const lastTs = new Date(series[series.length - 1]!.collectedAt).toLocaleTimeString();

  return (
    <div className="w-full space-y-1">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full overflow-visible rounded-md border bg-muted/20"
        role="img"
        aria-label="Time series metric chart"
      >
        <line x1={padX} y1={padY} x2={width - padX} y2={padY} stroke="currentColor" strokeOpacity={0.12} />
        <line
          x1={padX}
          y1={padY + innerH / 2}
          x2={width - padX}
          y2={padY + innerH / 2}
          stroke="currentColor"
          strokeOpacity={0.12}
        />
        <line
          x1={padX}
          y1={padY + innerH}
          x2={width - padX}
          y2={padY + innerH}
          stroke="currentColor"
          strokeOpacity={0.18}
        />
        {segments.map((pts, i) => (
          <polyline
            key={i}
            fill="none"
            stroke="#38bdf8"
            strokeWidth={2.5}
            points={pts}
          />
        ))}
        {series.map((pt, idx) => {
          if (pt.isUnavailable) return null;
          const x = padX + (series.length === 1 ? innerW / 2 : (idx / (series.length - 1)) * innerW);
          const y = padY + innerH - ((pt.value - minVal) / span) * innerH;
          return (
            <circle
              key={idx}
              cx={x}
              cy={y}
              r={series.length <= 20 ? 3.5 : 2}
              fill="#38bdf8"
            >
              <title>{`${new Date(pt.collectedAt).toLocaleString()}: ${formatMetricStat(pt.value, unit)}`}</title>
            </circle>
          );
        })}
        <text x={4} y={padY + 4} fontSize={10} fill="currentColor" opacity={0.8}>
          {formatMetricStat(maxVal, unit)}
        </text>
        <text x={4} y={padY + innerH} fontSize={10} fill="currentColor" opacity={0.8}>
          {formatMetricStat(minVal, unit)}
        </text>
      </svg>
      <div className="flex justify-between text-[11px] text-muted-foreground font-mono">
        <span>{firstTs}</span>
        <span>
          {series.length} sample(s) {unit ? `(${unit})` : ''}
        </span>
        <span>{lastTs}</span>
      </div>
    </div>
  );
}
