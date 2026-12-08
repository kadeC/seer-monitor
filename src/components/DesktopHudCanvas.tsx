import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ExternalLink,
  EyeOff,
  Flame,
  LayoutGrid,
  Lock,
  Move,
  RotateCcw,
  Sliders,
  Unlock,
} from 'lucide-react';
import type {
  AppearanceConfig,
  CoolingConfig,
  TelemetryHistory,
  TelemetrySnapshot,
  WallpaperPresetId,
  WidgetId,
  WidgetPlacement,
} from '../types/telemetry';
import {
  computeResponsiveHudLayout,
  DEFAULT_WIDGET_HEIGHTS,
  HUD_CANVAS_PAD,
  HUD_DOCK_CLEARANCE,
} from '../services/hudLayout';
import { DEFAULT_WIDGETS } from '../services/storage';
import {
  applyThemePreset,
  BUILTIN_THEMES,
  QUICK_ACCENT_SWATCHES,
  updateCustomThemeTokens,
} from '../services/themes';
import { invokeSpawnHudWidget, isTauriRuntime, simulator } from '../services/telemetryBridge';
import { HudWidgetBody } from './HudWidgets';

interface DesktopHudCanvasProps {
  widgets: WidgetPlacement[];
  appearance: AppearanceConfig;
  telemetry: TelemetrySnapshot;
  history: TelemetryHistory;
  cooling: CoolingConfig;
  onWidgetsChange: (next: WidgetPlacement[]) => void;
  onAppearanceChange: (next: AppearanceConfig) => void;
  onCoolingChange: (next: CoolingConfig) => void;
}

const WALLPAPERS: { id: WallpaperPresetId; label: string }[] = [
  { id: 'theme', label: 'Theme Glow' },
  { id: 'alpine', label: 'Alpine' },
  { id: 'obsidian', label: 'Obsidian' },
  { id: 'slate', label: 'Slate' },
];

export const DesktopHudCanvas: React.FC<DesktopHudCanvasProps> = ({
  widgets,
  appearance,
  telemetry,
  history,
  cooling,
  onWidgetsChange,
  onAppearanceChange,
  onCoolingChange,
}) => {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const widgetRefs = useRef<Partial<Record<WidgetId, HTMLElement | null>>>({});
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [measuredHeights, setMeasuredHeights] = useState<Partial<Record<WidgetId, number>>>({});
  const [showStudioDrawer, setShowStudioDrawer] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<WidgetId | null>(null);
  const dragMeta = useRef<{
    id: WidgetId;
    startClientX: number;
    startClientY: number;
    startWidgetX: number;
    startWidgetY: number;
    baseWidgets: WidgetPlacement[];
    fitScale: number;
    effectiveScale: number;
    renderedWidth: number;
    renderedHeight: number;
  } | null>(null);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      setCanvasSize((prev) =>
        Math.abs(prev.width - rect.width) < 0.5 && Math.abs(prev.height - rect.height) < 0.5
          ? prev
          : { width: rect.width, height: rect.height }
      );
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const visibleWidgetKey = widgets
    .filter((w) => w.visible)
    .map((w) => w.id)
    .join(',');

  useEffect(() => {
    const observer = new ResizeObserver(() => {
      setMeasuredHeights((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const [id, el] of Object.entries(widgetRefs.current) as [WidgetId, HTMLElement | null][]) {
          if (!el) continue;
          const h = el.offsetHeight;
          if (h > 0 && Math.abs((prev[id] ?? 0) - h) > 1) {
            next[id] = h;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    });

    for (const el of Object.values(widgetRefs.current)) {
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
  }, [visibleWidgetKey]);

  const layout = useMemo(
    () =>
      computeResponsiveHudLayout(
        widgets,
        measuredHeights,
        canvasSize.width,
        canvasSize.height,
        appearance.widgetScale,
        appearance.centerLayout
      ),
    [
      widgets,
      measuredHeights,
      canvasSize.width,
      canvasSize.height,
      appearance.widgetScale,
      appearance.centerLayout,
    ]
  );

  const flashToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>, widget: WidgetPlacement) => {
    if (appearance.locked) return;
    if ((e.target as HTMLElement).closest('button, input')) return;
    const canvasRect = canvasRef.current?.getBoundingClientRect();
    if (!canvasRect) return;

    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDraggingId(widget.id);

    const renderedHeight =
      (measuredHeights[widget.id] ?? DEFAULT_WIDGET_HEIGHTS[widget.id]) * layout.effectiveScale;
    const renderedWidth = widget.width * layout.effectiveScale;

    // Anchor widgets at their currently visible positions so dragging starts seamlessly
    // without jumping any tiles (including when transitioning out of centered mode).
    const baseWidgets =
      layout.fitScale >= 0.999 || appearance.centerLayout
        ? widgets.map((w) => {
            const pos = layout.positions[w.id];
            if (!pos) return w;
            const inv = layout.fitScale < 0.999 ? 1 / layout.fitScale : 1;
            return {
              ...w,
              x: Math.round(pos.x * inv),
              y: Math.round(pos.y * inv),
            };
          })
        : widgets;

    const currentBase = baseWidgets.find((w) => w.id === widget.id) ?? widget;

    dragMeta.current = {
      id: widget.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startWidgetX: currentBase.x,
      startWidgetY: currentBase.y,
      baseWidgets,
      fitScale: layout.fitScale,
      effectiveScale: layout.effectiveScale,
      renderedWidth,
      renderedHeight,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragMeta.current || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const meta = dragMeta.current;
    const dx = e.clientX - meta.startClientX;
    const dy = e.clientY - meta.startClientY;

    if (appearance.centerLayout && Math.hypot(dx, dy) < 3) {
      return;
    }

    if (appearance.centerLayout) {
      onAppearanceChange({ ...appearance, centerLayout: false });
    }

    const scaleDivisor = meta.fitScale < 0.999 ? meta.fitScale : 1;

    let nx = meta.startWidgetX + dx / scaleDivisor;
    let ny = meta.startWidgetY + dy / scaleDivisor;

    if (appearance.snapToGrid) {
      nx = Math.round(nx / 16) * 16;
      ny = Math.round(ny / 16) * 16;
    }

    if (meta.fitScale >= 0.999) {
      const maxX = Math.max(HUD_CANVAS_PAD, rect.width - meta.renderedWidth - HUD_CANVAS_PAD);
      const maxY = Math.max(HUD_CANVAS_PAD, rect.height - meta.renderedHeight - HUD_DOCK_CLEARANCE);
      nx = Math.max(HUD_CANVAS_PAD, Math.min(maxX, nx));
      ny = Math.max(HUD_CANVAS_PAD, Math.min(maxY, ny));
    } else {
      nx = Math.max(HUD_CANVAS_PAD, nx);
      ny = Math.max(HUD_CANVAS_PAD, ny);
    }

    const activeId = meta.id;
    onWidgetsChange(
      meta.baseWidgets.map((w) => (w.id === activeId ? { ...w, x: nx, y: ny } : w))
    );
  };

  const handlePointerUp = () => {
    setDraggingId(null);
    dragMeta.current = null;
  };

  const handlePopOut = async (widget: WidgetPlacement) => {
    if (isTauriRuntime()) {
      const height = measuredHeights[widget.id] ?? DEFAULT_WIDGET_HEIGHTS[widget.id];
      const ok = await invokeSpawnHudWidget(widget.id, widget.width, height, false);
      if (ok) {
        flashToast(`Detached "${widget.title}" as native transparent desktop overlay`);
      }
    } else {
      flashToast('Run with `npm run tauri:dev` to detach widgets as transparent OS windows');
    }
  };

  const toggleWidget = (id: WidgetId) => {
    onWidgetsChange(widgets.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)));
  };

  const resetLayout = () => {
    onWidgetsChange(DEFAULT_WIDGETS.map((w) => ({ ...w })));
    onAppearanceChange({ ...appearance, centerLayout: true });
    flashToast('Tiles centered to default formation');
  };

  return (
    <div
      ref={canvasRef}
      className="hud-canvas"
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
    >
      {/* Floating Rainmeter HUD Widgets */}
      {widgets
        .filter((w) => w.visible)
        .map((widget) => {
          const isDragging = draggingId === widget.id;
          const pos = layout.positions[widget.id] ?? { x: widget.x, y: widget.y };
          return (
            <section
              key={widget.id}
              ref={(node) => {
                widgetRefs.current[widget.id] = node;
              }}
              className={`glass-panel hud-widget ${!appearance.locked ? 'draggable' : ''} ${isDragging ? 'dragging' : ''}`}
              style={{
                left: pos.x,
                top: pos.y,
                width: widget.width,
                transform: `scale(${layout.effectiveScale})`,
                zIndex: isDragging ? 35 : 15,
              }}
              onPointerDown={(e) => handlePointerDown(e, widget)}
              aria-label={widget.title}
            >
              <div className="widget-header">
                <span className="widget-kicker">{widget.title}</span>
                <div className="widget-actions">
                  {widget.id === 'clock' && (
                    <button
                      type="button"
                      className="widget-icon-btn mono"
                      style={{ width: 'auto', padding: '0 6px', fontSize: 9.5, letterSpacing: '0.04em' }}
                      title={`Switch to ${appearance.clockFormat === '24h' ? '12-hour' : '24-hour'} clock`}
                      onClick={() =>
                        onAppearanceChange({
                          ...appearance,
                          clockFormat: appearance.clockFormat === '24h' ? '12h' : '24h',
                        })
                      }
                    >
                      {appearance.clockFormat === '24h' ? '24H' : '12H'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="widget-icon-btn"
                    title="Detach to native transparent OS desktop window"
                    onClick={() => handlePopOut(widget)}
                  >
                    <ExternalLink size={12} />
                  </button>
                  <button
                    type="button"
                    className="widget-icon-btn"
                    title="Hide widget"
                    onClick={() => toggleWidget(widget.id)}
                  >
                    <EyeOff size={12} />
                  </button>
                </div>
              </div>

              <HudWidgetBody
                id={widget.id}
                telemetry={telemetry}
                history={history}
                cooling={cooling}
                clockFormat={appearance.clockFormat}
                onCoolingChange={onCoolingChange}
              />
            </section>
          );
        })}

      {/* Quick Rainmeter Studio Popover Drawer */}
      {showStudioDrawer && (
        <aside className="glass-panel hud-quick-drawer" aria-label="Rainmeter Skin Customizer">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="widget-kicker">HUD Studio</span>
            <button
              type="button"
              className="widget-icon-btn"
              title="Reset layout"
              onClick={resetLayout}
            >
              <RotateCcw size={12} />
            </button>
          </div>

          {/* Theme Presets (Built-in + Saved Custom Themes) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <span className="kv-label">Theme Presets</span>
            <div className="theme-preset-grid compact">
              {[...BUILTIN_THEMES, ...appearance.savedThemes].map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`theme-preset-btn ${appearance.themeId === preset.id ? 'active' : ''}`}
                  onClick={() => onAppearanceChange(applyThemePreset(appearance, preset))}
                >
                  <span className="theme-dots" aria-hidden="true">
                    <span style={{ background: preset.tokens.background }} />
                    <span style={{ background: preset.tokens.surface }} />
                    <span style={{ background: preset.tokens.accent }} />
                  </span>
                  <span className="theme-preset-name">{preset.name}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Custom Theme Colors */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span className="kv-label">Custom Colors</span>
            <div className="color-picker-row">
              <label className="color-field">
                <span>Accent</span>
                <input
                  type="color"
                  className="color-input"
                  value={appearance.theme.accent}
                  onChange={(e) =>
                    onAppearanceChange(updateCustomThemeTokens(appearance, { accent: e.target.value }))
                  }
                />
              </label>
              <label className="color-field">
                <span>Surface</span>
                <input
                  type="color"
                  className="color-input"
                  value={appearance.theme.surface}
                  onChange={(e) =>
                    onAppearanceChange(updateCustomThemeTokens(appearance, { surface: e.target.value }))
                  }
                />
              </label>
              <label className="color-field">
                <span>Canvas</span>
                <input
                  type="color"
                  className="color-input"
                  value={appearance.theme.background}
                  onChange={(e) =>
                    onAppearanceChange(updateCustomThemeTokens(appearance, { background: e.target.value }))
                  }
                />
              </label>
            </div>
            <div className="swatch-row" style={{ flexWrap: 'wrap' }}>
              {QUICK_ACCENT_SWATCHES.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  title={a.label}
                  className={`swatch-btn ${appearance.theme.accent.toLowerCase() === a.hex.toLowerCase() ? 'active' : ''}`}
                  style={{ background: a.hex }}
                  onClick={() =>
                    onAppearanceChange(updateCustomThemeTokens(appearance, { accent: a.hex }))
                  }
                />
              ))}
            </div>
          </div>

          {/* Clock Format */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="kv-label">Clock Format</span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
              <button
                type="button"
                className={`preset-btn ${appearance.clockFormat === '24h' ? 'active' : ''}`}
                onClick={() => onAppearanceChange({ ...appearance, clockFormat: '24h' })}
              >
                24H Military
              </button>
              <button
                type="button"
                className={`preset-btn ${appearance.clockFormat === '12h' ? 'active' : ''}`}
                onClick={() => onAppearanceChange({ ...appearance, clockFormat: '12h' })}
              >
                12H AM/PM
              </button>
            </div>
          </div>

          {/* Glass Opacity */}
          <div className="range-row">
            <div className="range-label">
              <span>Glass Opacity</span>
              <span className="mono">{Math.round(appearance.glassOpacity * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.25}
              max={0.9}
              step={0.01}
              value={appearance.glassOpacity}
              onChange={(e) =>
                onAppearanceChange({ ...appearance, glassOpacity: parseFloat(e.target.value) })
              }
            />
          </div>

          {/* Glass Blur */}
          <div className="range-row">
            <div className="range-label">
              <span>Backdrop Blur</span>
              <span className="mono">{appearance.glassBlur}px</span>
            </div>
            <input
              type="range"
              min={8}
              max={36}
              step={1}
              value={appearance.glassBlur}
              onChange={(e) =>
                onAppearanceChange({ ...appearance, glassBlur: parseInt(e.target.value, 10) })
              }
            />
          </div>

          {/* Corner Radius */}
          <div className="range-row">
            <div className="range-label">
              <span>Corner Radius</span>
              <span className="mono">{appearance.theme.borderRadius}px</span>
            </div>
            <input
              type="range"
              min={6}
              max={24}
              step={1}
              value={appearance.theme.borderRadius}
              onChange={(e) =>
                onAppearanceChange(
                  updateCustomThemeTokens(appearance, {
                    borderRadius: parseInt(e.target.value, 10),
                  })
                )
              }
            />
          </div>

          {/* Scale */}
          <div className="range-row">
            <div className="range-label">
              <span>Widget Scale</span>
              <span className="mono">{Math.round(appearance.widgetScale * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.85}
              max={1.15}
              step={0.01}
              value={appearance.widgetScale}
              onChange={(e) =>
                onAppearanceChange({ ...appearance, widgetScale: parseFloat(e.target.value) })
              }
            />
          </div>

          {/* Wallpaper Preview */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="kv-label">Desktop Backdrop</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 5 }}>
              {WALLPAPERS.map((wp) => (
                <button
                  key={wp.id}
                  type="button"
                  className={`preset-btn ${appearance.wallpaper === wp.id ? 'active' : ''}`}
                  onClick={() => onAppearanceChange({ ...appearance, wallpaper: wp.id })}
                >
                  {wp.label}
                </button>
              ))}
            </div>
          </div>

          {/* Active Modules */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="kv-label">Active Skins</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              {widgets.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className={`preset-btn ${w.visible ? 'active' : ''}`}
                  style={{ padding: '4px 9px' }}
                  onClick={() => toggleWidget(w.id)}
                >
                  {w.id.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </aside>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          className="glass-panel mono"
          style={{
            position: 'absolute',
            top: 18,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 45,
            padding: '8px 16px',
            borderRadius: 999,
            fontSize: 11.5,
            color: 'var(--accent)',
          }}
        >
          {toast}
        </div>
      )}

      {/* Minimal Floating Rainmeter Dock */}
      <div className="hud-floating-dock" role="toolbar" aria-label="HUD Controls">
        <button
          type="button"
          className={`dock-pill-btn ${appearance.locked ? 'active' : ''}`}
          onClick={() => onAppearanceChange({ ...appearance, locked: !appearance.locked })}
        >
          {appearance.locked ? <Lock size={13} /> : <Unlock size={13} />}
          <span>{appearance.locked ? 'Locked' : 'Drag Unlocked'}</span>
        </button>

        <button
          type="button"
          className={`dock-pill-btn ${appearance.snapToGrid ? 'active' : ''}`}
          onClick={() => onAppearanceChange({ ...appearance, snapToGrid: !appearance.snapToGrid })}
        >
          <Move size={13} />
          <span>Snap Grid</span>
        </button>

        <button
          type="button"
          className={`dock-pill-btn ${appearance.centerLayout ? 'active' : ''}`}
          title="Keep tiles centered in the window"
          onClick={() => {
            onAppearanceChange({ ...appearance, centerLayout: true });
            flashToast('Tiles centered in window');
          }}
        >
          <LayoutGrid size={13} />
          <span>Center</span>
        </button>

        <div className="dock-divider" />

        {telemetry.source === 'simulated' && (
          <button
            type="button"
            className="dock-pill-btn"
            title="Trigger simulated render burst to watch temps and fan curves react"
            onClick={() => {
              simulator.triggerWorkloadSpike();
              flashToast('Simulated thermal load burst triggered (12s)');
            }}
          >
            <Flame size={13} />
            <span>Load Burst</span>
          </button>
        )}

        <button
          type="button"
          className={`dock-pill-btn ${showStudioDrawer ? 'active' : ''}`}
          onClick={() => setShowStudioDrawer((s) => !s)}
        >
          <Sliders size={13} />
          <span>Customize Glass</span>
        </button>
      </div>
    </div>
  );
};
