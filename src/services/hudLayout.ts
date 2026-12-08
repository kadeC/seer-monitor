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

function computeCenteredHudLayout(
  visible: WidgetPlacement[],
  fallbackPositions: Record<WidgetId, { x: number; y: number }>,
  getHeight: (id: WidgetId) => number,
  canvasWidth: number,
  canvasHeight: number,
  userScale: number
): ResponsiveHudLayout {
  const usableW = Math.max(120, canvasWidth - HUD_CANVAS_PAD * 2);
  const usableH = Math.max(120, canvasHeight - HUD_CANVAS_PAD - HUD_DOCK_CLEARANCE);

  const count = visible.length;
  const cols = count <= 3 ? count : count === 4 ? 2 : 3;
  const rows: WidgetPlacement[][] = [];
  for (let i = 0; i < count; i += cols) {
    rows.push(visible.slice(i, i + cols));
  }

  const baseGapX = 24;
  const baseGapY = 22;
  const minGap = 12;

  const measureAt = (gapX: number, gapY: number, scale: number) => {
    const rowMetrics = rows.map((row) => {
      const width =
        row.reduce((sum, w) => sum + w.width * scale, 0) +
        Math.max(0, row.length - 1) * gapX;
      const height = Math.max(...row.map((w) => getHeight(w.id) * scale));
      return { width, height };
    });
    const totalW = Math.max(...rowMetrics.map((r) => r.width));
    const totalH =
      rowMetrics.reduce((sum, r) => sum + r.height, 0) +
      Math.max(0, rows.length - 1) * gapY;
    return { rowMetrics, totalW, totalH };
  };

  // First gently tighten gaps before scaling widgets down.
  const maxRowItems = Math.max(...rows.map((r) => r.length));
  const rawMaxRowContentW = Math.max(
    ...rows.map((r) => r.reduce((sum, w) => sum + w.width * userScale, 0))
  );
  const rawTotalContentH = rows.reduce(
    (sum, r) => sum + Math.max(...r.map((w) => getHeight(w.id) * userScale)),
    0
  );

  const availGapX =
    maxRowItems > 1 ? (usableW - rawMaxRowContentW) / (maxRowItems - 1) : baseGapX;
  const availGapY =
    rows.length > 1 ? (usableH - rawTotalContentH) / (rows.length - 1) : baseGapY;

  let gapX = clamp(availGapX, minGap, baseGapX);
  let gapY = clamp(availGapY, minGap, baseGapY);

  const minNeeded = measureAt(minGap, minGap, userScale);
  let fitScale = 1;
  if (minNeeded.totalW > usableW || minNeeded.totalH > usableH) {
    fitScale = clamp(
      Math.min(usableW / minNeeded.totalW, usableH / minNeeded.totalH),
      MIN_FIT_SCALE,
      1
    );
    gapX = minGap * fitScale;
    gapY = minGap * fitScale;
  }

  const effectiveScale = userScale * fitScale;
  const { rowMetrics, totalH } = measureAt(gapX, gapY, effectiveScale);

  const positions = { ...fallbackPositions };
  let curY = HUD_CANVAS_PAD + Math.max(0, (usableH - totalH) / 2);

  rows.forEach((row, rIdx) => {
    const { width: rowW, height: rowH } = rowMetrics[rIdx];
    let curX = HUD_CANVAS_PAD + Math.max(0, (usableW - rowW) / 2);
    for (const w of row) {
      positions[w.id] = {
        x: Math.round(curX),
        y: Math.round(curY),
      };
      curX += w.width * effectiveScale + gapX;
    }
    curY += rowH + gapY;
  });

  return {
    positions,
    fitScale,
    effectiveScale,
  };
}

/**
 * Computes responsive positions (and, if needed, a gentle uniform fitScale) so
 * HUD tiles stay centered in centered mode and move smoothly with the window
 * instead of getting clipped when the window is resized smaller.
 */
export function computeResponsiveHudLayout(
  widgets: WidgetPlacement[],
  measuredHeights: Partial<Record<WidgetId, number>>,
  canvasWidth: number,
  canvasHeight: number,
  userScale: number,
  centerLayout = false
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

  if (centerLayout) {
    return computeCenteredHudLayout(
      visible,
      fallbackPositions,
      getHeight,
      canvasWidth,
      canvasHeight,
      userScale
    );
  }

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
