import type {
  AccentPresetId,
  AppearanceConfig,
  ThemePreset,
  ThemeSurfaceMode,
  ThemeTokens,
} from '../types/telemetry';

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export const QUICK_ACCENT_SWATCHES: { id: string; label: string; hex: string }[] = [
  { id: 'glacier', label: 'Glacier', hex: '#67e8f9' },
  { id: 'titanium', label: 'Titanium', hex: '#e2e8f0' },
  { id: 'amber', label: 'Amber', hex: '#fbbf24' },
  { id: 'sage', label: 'Sage', hex: '#6ee7b7' },
  { id: 'violet', label: 'Violet', hex: '#c084fc' },
  { id: 'rose', label: 'Rose', hex: '#fb7185' },
  { id: 'sky', label: 'Cobalt Sky', hex: '#38bdf8' },
  { id: 'lime', label: 'Acid Mint', hex: '#a3e635' },
];

export const LEGACY_ACCENT_HEX: Record<Exclude<AccentPresetId, 'custom'>, string> = {
  glacier: '#67e8f9',
  titanium: '#f1f5f9',
  amber: '#fcd34d',
  sage: '#6ee7b7',
};

export const BUILTIN_THEMES: ThemePreset[] = [
  {
    id: 'obsidian',
    name: 'Obsidian Glass',
    wallpaper: 'alpine',
    glassOpacity: 0.56,
    glassBlur: 22,
    builtin: true,
    tokens: {
      accent: '#67e8f9',
      surface: '#0b0f15',
      background: '#07090d',
      surfaceMode: 'dark',
      borderRadius: 20,
      borderIntensity: 55,
    },
  },
  {
    id: 'violet',
    name: 'Midnight Violet',
    wallpaper: 'theme',
    glassOpacity: 0.62,
    glassBlur: 24,
    builtin: true,
    tokens: {
      accent: '#c084fc',
      surface: '#130e22',
      background: '#080511',
      surfaceMode: 'dark',
      borderRadius: 20,
      borderIntensity: 65,
    },
  },
  {
    id: 'nord',
    name: 'Nordic Frost',
    wallpaper: 'slate',
    glassOpacity: 0.64,
    glassBlur: 22,
    builtin: true,
    tokens: {
      accent: '#7dd3fc',
      surface: '#141d29',
      background: '#0b1018',
      surfaceMode: 'dark',
      borderRadius: 16,
      borderIntensity: 60,
    },
  },
  {
    id: 'ember',
    name: 'Ember Carbon',
    wallpaper: 'theme',
    glassOpacity: 0.68,
    glassBlur: 20,
    builtin: true,
    tokens: {
      accent: '#fb923c',
      surface: '#1b1410',
      background: '#0d0907',
      surfaceMode: 'dark',
      borderRadius: 14,
      borderIntensity: 60,
    },
  },
  {
    id: 'emerald',
    name: 'Emerald Terminal',
    wallpaper: 'theme',
    glassOpacity: 0.72,
    glassBlur: 18,
    builtin: true,
    tokens: {
      accent: '#34d399',
      surface: '#0a1713',
      background: '#050b09',
      surfaceMode: 'dark',
      borderRadius: 10,
      borderIntensity: 70,
    },
  },
  {
    id: 'frost_light',
    name: 'Frosted Daylight',
    wallpaper: 'theme',
    glassOpacity: 0.74,
    glassBlur: 24,
    builtin: true,
    tokens: {
      accent: '#0284c7',
      surface: '#f5f8fc',
      background: '#dce5f0',
      surfaceMode: 'light',
      borderRadius: 20,
      borderIntensity: 70,
    },
  },
];

export const DEFAULT_THEME_TOKENS: ThemeTokens = { ...BUILTIN_THEMES[0].tokens };

export function parseHexColor(hex: string, fallback: RgbColor = { r: 103, g: 232, b: 249 }): RgbColor {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    };
  }
  return fallback;
}

export function inferSurfaceMode(hex: string): ThemeSurfaceMode {
  const { r, g, b } = parseHexColor(hex, { r: 11, g: 15, b: 21 });
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.56 ? 'light' : 'dark';
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function adjustColor(rgb: RgbColor, delta: number): RgbColor {
  return {
    r: clampByte(rgb.r + delta),
    g: clampByte(rgb.g + delta),
    b: clampByte(rgb.b + delta),
  };
}

function rgba(rgb: RgbColor, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${a.toFixed(3)})`;
}

export function applyThemePreset(appearance: AppearanceConfig, preset: ThemePreset): AppearanceConfig {
  return {
    ...appearance,
    accent: 'custom',
    themeId: preset.id,
    theme: { ...preset.tokens },
    wallpaper: preset.wallpaper,
    glassOpacity: preset.glassOpacity,
    glassBlur: preset.glassBlur,
  };
}

export function updateCustomThemeTokens(
  appearance: AppearanceConfig,
  patch: Partial<ThemeTokens>
): AppearanceConfig {
  const nextTheme: ThemeTokens = {
    ...appearance.theme,
    ...patch,
  };
  if (patch.surface && patch.surfaceMode === undefined) {
    nextTheme.surfaceMode = inferSurfaceMode(patch.surface);
  }
  return {
    ...appearance,
    accent: 'custom',
    themeId: 'custom',
    theme: nextTheme,
  };
}

export function applyThemeToRoot(appearance: AppearanceConfig): void {
  const root = document.documentElement;
  const tokens = appearance.theme ?? DEFAULT_THEME_TOKENS;
  const isLight = tokens.surfaceMode === 'light';

  const accentRgb = parseHexColor(tokens.accent, { r: 103, g: 232, b: 249 });
  const accentStrongRgb = adjustColor(accentRgb, isLight ? -24 : -18);
  const surfaceRgb = parseHexColor(tokens.surface, { r: 11, g: 15, b: 21 });
  const surfaceHoverRgb = adjustColor(surfaceRgb, isLight ? -8 : 8);
  const bgRgb = parseHexColor(tokens.background, { r: 7, g: 9, b: 13 });

  const borderScale = Math.max(0, Math.min(1, tokens.borderIntensity / 100));
  const opacity = Math.max(0.25, Math.min(0.92, appearance.glassOpacity));
  const radiusLg = Math.max(6, Math.min(24, Math.round(tokens.borderRadius)));
  const radiusMd = Math.max(4, Math.round(radiusLg * 0.7));
  const radiusSm = Math.max(4, Math.round(radiusLg * 0.45));

  root.setAttribute('data-theme', appearance.themeId);
  root.setAttribute('data-surface-mode', tokens.surfaceMode);

  const s = root.style;
  s.setProperty('--glass-opacity', String(opacity));
  s.setProperty('--glass-blur', `${appearance.glassBlur}px`);

  // Accent palette
  s.setProperty('--accent', tokens.accent);
  s.setProperty('--accent-strong', `rgb(${accentStrongRgb.r}, ${accentStrongRgb.g}, ${accentStrongRgb.b})`);
  s.setProperty('--accent-soft', rgba(accentRgb, isLight ? 0.14 : 0.15));
  s.setProperty('--accent-hairline', rgba(accentRgb, isLight ? 0.42 : 0.36));

  // Surface & canvas palette
  s.setProperty('--bg-void', tokens.background);
  s.setProperty('--bg-panel', rgba(surfaceRgb, opacity));
  s.setProperty('--bg-panel-hover', rgba(surfaceHoverRgb, Math.min(0.96, opacity + 0.08)));
  s.setProperty('--bg-elevated', rgba(surfaceRgb, isLight ? 0.88 : 0.8));
  s.setProperty('--titlebar-bg', rgba(bgRgb, isLight ? 0.78 : 0.7));
  s.setProperty('--dock-bg', rgba(surfaceRgb, isLight ? 0.84 : 0.76));
  s.setProperty('--cc-bg', rgba(bgRgb, isLight ? 0.78 : 0.74));
  s.setProperty('--cc-sidebar-bg', rgba(surfaceRgb, isLight ? 0.7 : 0.6));
  s.setProperty('--cc-card-bg', rgba(surfaceRgb, isLight ? 0.74 : 0.64));

  // Ambient wallpaper glow derived from theme colors
  s.setProperty('--theme-glow-1', rgba(accentRgb, isLight ? 0.2 : 0.16));
  s.setProperty('--theme-glow-2', rgba(surfaceHoverRgb, isLight ? 0.42 : 0.38));

  // Borders, speculars, ink, tracks, and thermal semantics
  if (isLight) {
    s.setProperty('--border-subtle', `rgba(15, 23, 42, ${(0.16 * borderScale).toFixed(3)})`);
    s.setProperty('--border-strong', `rgba(15, 23, 42, ${(0.28 * borderScale).toFixed(3)})`);
    s.setProperty(
      '--specular-top',
      `inset 0 1px 0 rgba(255, 255, 255, ${(0.72 * borderScale).toFixed(3)})`
    );
    s.setProperty('--text-primary', 'rgba(15, 23, 42, 0.94)');
    s.setProperty('--text-secondary', 'rgba(51, 65, 85, 0.82)');
    s.setProperty('--text-muted', 'rgba(100, 116, 139, 0.82)');
    s.setProperty('--surface-tint', 'rgba(15, 23, 42, 0.045)');
    s.setProperty('--surface-tint-hover', 'rgba(15, 23, 42, 0.095)');
    s.setProperty('--track-bg', 'rgba(15, 23, 42, 0.12)');
    s.setProperty('--track-subtle', 'rgba(15, 23, 42, 0.075)');
    s.setProperty('--thermal-cool', '#059669');
    s.setProperty('--thermal-warm', '#d97706');
    s.setProperty('--thermal-hot', '#e11d48');
    s.setProperty(
      '--shadow-glass',
      `0 18px 36px -14px rgba(15, 23, 42, 0.16), 0 2px 10px -2px rgba(15, 23, 42, 0.08), var(--specular-top)`
    );
  } else {
    s.setProperty('--border-subtle', `rgba(255, 255, 255, ${(0.14 * borderScale).toFixed(3)})`);
    s.setProperty('--border-strong', `rgba(255, 255, 255, ${(0.26 * borderScale).toFixed(3)})`);
    s.setProperty(
      '--specular-top',
      `inset 0 1px 0 rgba(255, 255, 255, ${(0.18 * borderScale).toFixed(3)})`
    );
    s.setProperty('--text-primary', 'rgba(244, 247, 251, 0.96)');
    s.setProperty('--text-secondary', 'rgba(196, 206, 220, 0.74)');
    s.setProperty('--text-muted', 'rgba(148, 163, 184, 0.58)');
    s.setProperty('--surface-tint', 'rgba(255, 255, 255, 0.04)');
    s.setProperty('--surface-tint-hover', 'rgba(255, 255, 255, 0.09)');
    s.setProperty('--track-bg', 'rgba(255, 255, 255, 0.09)');
    s.setProperty('--track-subtle', 'rgba(255, 255, 255, 0.06)');
    s.setProperty('--thermal-cool', '#6ee7b7');
    s.setProperty('--thermal-warm', '#fbbf24');
    s.setProperty('--thermal-hot', '#fb7185');
    s.setProperty(
      '--shadow-glass',
      `0 20px 44px -16px rgba(0, 0, 0, 0.68), 0 2px 10px -2px rgba(0, 0, 0, 0.45), var(--specular-top)`
    );
  }

  // Corner geometry
  s.setProperty('--radius-lg', `${radiusLg}px`);
  s.setProperty('--radius-md', `${radiusMd}px`);
  s.setProperty('--radius-sm', `${radiusSm}px`);
}
