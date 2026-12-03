import type { WidgetId, WidgetPlacement } from '../types/telemetry';

export const HUD_CANVAS_PAD = 16;
export const HUD_DOCK_CLEARANCE = 76;
const MIN_FIT_SCALE = 0.52;
const MIN_GAP = 10;

export const DEFAULT_WIDGET_HEIGHTS: Record<WidgetId, number> = {
  clock: 184,
  cpu: 204,
  gpu: 208,
  memory: 188,
  network: 180,
  cooling: 168,
};

export interface ProjectedWidgetRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ResponsiveHudLayout {
  positions: Record<WidgetId, { x: number; y: number }>;
  fitScale: number;
  effectiveScale: number;
}

interface AxisItem {
  id: WidgetId;
  pos: number;
  size: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function projectAxis(
  items: AxisItem[],
  canvasLen: number,
  padStart: number,
  padEnd: number,
  scale: number
): Map<WidgetId, number> {
  const result = new Map<WidgetId, number>();
  if (items.length === 0) return result;

  const maxAllowedEnd = Math.max(padStart, canvasLen - padEnd);
  let minPos = Infinity;
  let maxEnd = -Infinity;

  for (const item of items) {
    const scaledSize = item.size * scale;
    if (item.pos < minPos) minPos = item.pos;
    if (item.pos + scaledSize > maxEnd) maxEnd = item.pos + scaledSize;
  }

  // If every widget already fits inside [padStart, maxAllowedEnd], keep exact stored positions.
  if (minPos >= padStart && maxEnd <= maxAllowedEnd) {
    for (const item of items) {
      result.set(item.id, item.pos);
    }
    return result;
  }

  // Stage A: Shift group into available leading margin first to preserve spacing.
  const leadCorrection = minPos < padStart ? padStart - minPos : 0;
  const overflow = Math.max(0, maxEnd + leadCorrection - maxAllowedEnd);
  const leadSlack = Math.max(0, minPos + leadCorrection - padStart);
  const pullLeft = Math.min(overflow, leadSlack);

  const shifted = items.map((item) => ({
    ...item,
    pos: item.pos + leadCorrection - pullLeft,
    scaledSize: item.size * scale,
  }));

  let shiftedMaxEnd = -Infinity;
  for (const item of shifted) {
    if (item.pos + item.scaledSize > shiftedMaxEnd) {
      shiftedMaxEnd = item.pos + item.scaledSize;
    }
  }

  const remOverflow = shiftedMaxEnd - maxAllowedEnd;
  if (remOverflow <= 0) {
    for (const item of shifted) {
      const maxOrigin = Math.max(padStart, maxAllowedEnd - item.scaledSize);
      result.set(item.id, clamp(item.pos, padStart, maxOrigin));
    }
    return result;
  }

  // Stage B: Proportionally compress spacing using a uniform factor so aligned
  // rows and columns stay aligned while every widget remains inside [padStart, maxAllowedEnd].
  let k = 1;
  for (const item of shifted) {
    const offset = item.pos - padStart;
    if (offset > 0.5) {
      const avail = Math.max(0, maxAllowedEnd - item.scaledSize - padStart);
      k = Math.min(k, avail / offset);
    }
  }
  k = clamp(k, 0, 1);

  for (const item of shifted) {
    const maxOrigin = Math.max(padStart, maxAllowedEnd - item.scaledSize);
    const projected = padStart + (item.pos - padStart) * k;
    result.set(item.id, clamp(projected, padStart, maxOrigin));
  }

  return result;
}

function pairSeparation(a: ProjectedWidgetRect, b: ProjectedWidgetRect): number {
  const gapX = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
  const gapY = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height));
  return Math.max(gapX, gapY);
}

/**
 * Computes responsive positions (and, if needed, a gentle uniform fitScale) so
 * HUD tiles move smoothly with the window instead of getting clipped when the
 * window is resized smaller.
 */
export function computeResponsiveHudLayout(
  widgets: WidgetPlacement[],
  measuredHeights: Partial<Record<WidgetId, number>>,
  canvasWidth: number,
  canvasHeight: number,
  userScale: number
): ResponsiveHudLayout {
  const fallbackPositions = {} as Record<WidgetId, { x: number; y: number }>;
  for (const w of widgets) {
    fallbackPositions[w.id] = { x: w.x, y: w.y };
  }

  const visible = widgets.filter((w) => w.visible);
  if (visible.length === 0 || canvasWidth <= 0 || canvasHeight <= 0) {
    return {
      positions: fallbackPositions,
      fitScale: 1,
      effectiveScale: userScale,
    };
  }

  const getHeight = (id: WidgetId) => measuredHeights[id] ?? DEFAULT_WIDGET_HEIGHTS[id];

  // Record pairs that were non-overlapping in the original stored layout so resizing
  // never pushes separated tiles on top of each other.
  const separatedPairs: { a: WidgetId; b: WidgetId; origGap: number }[] = [];
  for (let i = 0; i < visible.length; i++) {
    const wa = visible[i];
    const ra: ProjectedWidgetRect = {
      x: wa.x,
      y: wa.y,
      width: wa.width * userScale,
      height: getHeight(wa.id) * userScale,
    };
    for (let j = i + 1; j < visible.length; j++) {
      const wb = visible[j];
      const rb: ProjectedWidgetRect = {
        x: wb.x,
        y: wb.y,
        width: wb.width * userScale,
        height: getHeight(wb.id) * userScale,
      };
      const sep = pairSeparation(ra, rb);
      if (sep >= -1) {
        separatedPairs.push({ a: wa.id, b: wb.id, origGap: Math.max(0, sep) });
      }
    }
  }

  const usableW = Math.max(120, canvasWidth - HUD_CANVAS_PAD * 2);
  const usableH = Math.max(120, canvasHeight - HUD_CANVAS_PAD - HUD_DOCK_CLEARANCE);

  const projectAt = (fitScale: number) => {
    const scale = userScale * fitScale;
    const xs = projectAxis(
      visible.map((w) => ({ id: w.id, pos: w.x, size: w.width })),
      canvasWidth,
      HUD_CANVAS_PAD,
      HUD_CANVAS_PAD,
      scale
    );
    const ys = projectAxis(
      visible.map((w) => ({ id: w.id, pos: w.y, size: getHeight(w.id) })),
      canvasHeight,
      HUD_CANVAS_PAD,
      HUD_DOCK_CLEARANCE,
      scale
    );

    const rects = new Map<WidgetId, ProjectedWidgetRect>();
    let valid = true;

    for (const w of visible) {
      const sw = w.width * scale;
      const sh = getHeight(w.id) * scale;
      if (sw > usableW + 0.5 || sh > usableH + 0.5) {
        valid = false;
      }
      rects.set(w.id, {
        x: xs.get(w.id) ?? w.x,
        y: ys.get(w.id) ?? w.y,
        width: sw,
        height: sh,
      });
    }

    if (valid) {
      for (const pair of separatedPairs) {
        const ra = rects.get(pair.a)!;
        const rb = rects.get(pair.b)!;
        const requiredGap = Math.min(pair.origGap, MIN_GAP * fitScale);
        if (pairSeparation(ra, rb) < requiredGap - 0.5) {
          valid = false;
          break;
        }
      }
    }

    return { valid, rects, scale };
  };

  // Try full scale first (zero scaling whenever margins/gaps absorb the resize).
  const full = projectAt(1);
  let chosen = full;
  let bestFitScale = 1;

  if (!full.valid) {
    let lo = MIN_FIT_SCALE;
    let hi = 1;
    let best = projectAt(MIN_FIT_SCALE);
    bestFitScale = MIN_FIT_SCALE;

    for (let iter = 0; iter < 12; iter++) {
      const mid = (lo + hi) / 2;
      const attempt = projectAt(mid);
      if (attempt.valid) {
        best = attempt;
        bestFitScale = mid;
        lo = mid;
      } else {
        hi = mid;
      }
    }
    chosen = best;
  }

  const positions = { ...fallbackPositions };
  for (const [id, rect] of chosen.rects.entries()) {
    positions[id] = {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
    };
  }

  return {
    positions,
    fitScale: bestFitScale,
    effectiveScale: chosen.scale,
  };
}
