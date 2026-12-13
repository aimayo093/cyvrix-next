/**
 * The admin appearance system (DECISIONS: the admin is its own light-themed
 * surface; the public site is dark).
 *
 * This module is pure and safe to import from both server and client code. It
 * holds the presets, validation and the CSS-variable map. Nothing here reads
 * cookies or storage; `lib/admin-appearance-actions.ts` owns the cookie.
 */

export const APPEARANCE_VERSION = 1;
export const APPEARANCE_COOKIE_PREFIX = "cyvrix_admin_appearance";
export const DEFAULT_RADIUS = 20;
export const DEFAULT_SIDEBAR_WIDTH = 244;
export const MIN_RADIUS = 8;
export const MAX_RADIUS = 24;
export const MIN_SIDEBAR_WIDTH = 220;
export const MAX_SIDEBAR_WIDTH = 264;

export type ThemeMode = "light" | "dark" | "system";
export type PaletteId = "cyvrix" | "deep" | "ice" | "slate" | "custom";
export type FontChoice = "outfit" | "inter" | "system";
export type TextScale = "small" | "medium" | "large" | "xlarge";
export type InterfaceDensity = "compact" | "comfortable" | "roomy";

export type DashboardWidgetId = "servicePerformance" | "workQueue" | "activity" | "businessPulse";
export type DashboardWidgets = Record<DashboardWidgetId, boolean>;

export const DEFAULT_DASHBOARD_WIDGETS: DashboardWidgets = {
  servicePerformance: true,
  workQueue: true,
  activity: true,
  businessPulse: true,
};

export type AppearanceCustom = {
  accent: string;
  sidebar: string;
  background: string;
  surface: string;
  text: string;
};

export type AppearancePreferences = {
  version: number;
  mode: ThemeMode;
  palette: PaletteId;
  custom: AppearanceCustom | null;
  headingFont: FontChoice;
  bodyFont: FontChoice;
  textScale: TextScale;
  density: InterfaceDensity;
  radius: number;
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  shadow: number;
  motion: number;
  reducedMotion: boolean;
  dashboardWidgets: DashboardWidgets;
};

export type PalettePreset = {
  id: Exclude<PaletteId, "custom">;
  name: string;
  description: string;
  accent: string;
  accentHover: string;
  sidebar: string;
  background: string;
  surface: string;
  /** Base body text, used to seed a custom palette. */
  text: string;
};

export const PALETTES: PalettePreset[] = [
  {
    id: "cyvrix",
    name: "Cyvrix Blue",
    description: "The Cyvrix IT default: deep navy, signal blue and crisp white.",
    accent: "#1678CC",
    accentHover: "#0F5AAB",
    sidebar: "#041635",
    background: "#F1F5F9",
    surface: "#FFFFFF",
    text: "#0B1F3A",
  },
  {
    id: "deep",
    name: "Cyvrix Deep",
    description: "A deeper signal blue and near-black navy for high-focus work.",
    accent: "#0057D9",
    accentHover: "#0047B3",
    sidebar: "#020B1C",
    background: "#EDF2F9",
    surface: "#FFFFFF",
    text: "#071A33",
  },
  {
    id: "ice",
    name: "Cyvrix Ice",
    description: "The brightest Cyvrix blue on a cooler, quieter workspace.",
    accent: "#2563EB",
    accentHover: "#1D4ED8",
    sidebar: "#081B36",
    background: "#F5F8FC",
    surface: "#FFFFFF",
    text: "#0B1F3A",
  },
  {
    id: "slate",
    name: "Cyvrix Slate",
    description: "A muted steel blue with a graphite sidebar for long sessions.",
    accent: "#1E6FB8",
    accentHover: "#185A96",
    sidebar: "#111827",
    background: "#F1F5F9",
    surface: "#FFFFFF",
    text: "#0F172A",
  },
];

export const DEFAULT_APPEARANCE: AppearancePreferences = {
  version: APPEARANCE_VERSION,
  mode: "light",
  palette: "cyvrix",
  custom: null,
  headingFont: "outfit",
  bodyFont: "inter",
  textScale: "medium",
  density: "comfortable",
  radius: DEFAULT_RADIUS,
  sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
  sidebarCollapsed: false,
  shadow: 55,
  motion: 60,
  reducedMotion: false,
  dashboardWidgets: DEFAULT_DASHBOARD_WIDGETS,
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const FONT_CHOICES: FontChoice[] = ["outfit", "inter", "system"];
const THEME_MODES: ThemeMode[] = ["light", "dark", "system"];
const TEXT_SCALES: TextScale[] = ["small", "medium", "large", "xlarge"];
const DENSITIES: InterfaceDensity[] = ["compact", "comfortable", "roomy"];
const PALETTE_IDS: PaletteId[] = ["cyvrix", "deep", "ice", "slate", "custom"];

/**
 * The four non-brand presets that older cookies can still name. Each maps to
 * the closest surviving brand preset, so an existing administrator keeps a
 * deliberate palette instead of silently falling back to the default.
 */
const LEGACY_PALETTES = new Map<string, PaletteId>([
  ["harbour", "cyvrix"],
  ["terracotta", "deep"],
  ["runway", "slate"],
  ["lagoon", "ice"],
]);

export const FONT_OPTIONS: Array<{ id: FontChoice; name: string; description: string }> = [
  { id: "outfit", name: "Outfit", description: "Geometric display face. Used by the reference headings." },
  { id: "inter", name: "Inter", description: "Neutral interface face, highly legible at small sizes." },
  { id: "system", name: "System", description: "The operating system's own interface font." },
];

export const TEXT_SCALE_OPTIONS: Array<{ id: TextScale; name: string; factor: number }> = [
  { id: "small", name: "Small", factor: 0.94 },
  { id: "medium", name: "Medium", factor: 1 },
  { id: "large", name: "Large", factor: 1.06 },
  { id: "xlarge", name: "Extra large", factor: 1.12 },
];

export const DENSITY_OPTIONS: Array<{ id: InterfaceDensity; name: string; cardPad: string; gap: string }> = [
  { id: "compact", name: "Compact", cardPad: "0.9rem", gap: "0.65rem" },
  { id: "comfortable", name: "Comfortable", cardPad: "1.1rem", gap: "0.9rem" },
  { id: "roomy", name: "Roomy", cardPad: "1.35rem", gap: "1.1rem" },
];

export function paletteFor(id: PaletteId): PalettePreset {
  return PALETTES.find((palette) => palette.id === id) ?? PALETTES[0];
}

export function appearanceCookieName(userId: string): string {
  return `${APPEARANCE_COOKIE_PREFIX}_${userId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

export function isHexColor(value: string): boolean {
  return HEX.test(value);
}

export function normaliseHex(value: string): string | null {
  const raw = value.trim();
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`.toUpperCase();
  }
  return HEX.test(raw) ? raw.toUpperCase() : null;
}

export function fontFamily(choice: FontChoice): string {
  switch (choice) {
    case "outfit":
      return "var(--font-outfit)";
    case "inter":
      return "var(--font-inter)";
    default:
      return "ui-sans-serif, system-ui, sans-serif";
  }
}

export function textScaleFactor(scale: TextScale): number {
  return TEXT_SCALE_OPTIONS.find((option) => option.id === scale)?.factor ?? 1;
}

export function densityValues(density: InterfaceDensity) {
  return DENSITY_OPTIONS.find((option) => option.id === density) ?? DENSITY_OPTIONS[1];
}

/** sRGB relative luminance, WCAG 2.x. */
export function relativeLuminance(hex: string): number {
  const normal = normaliseHex(hex);
  if (!normal) return 0;
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const r = channel(parseInt(normal.slice(1, 3), 16));
  const g = channel(parseInt(normal.slice(3, 5), 16));
  const b = channel(parseInt(normal.slice(5, 7), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

/** Blend a hex toward black; used for a custom accent's hover state. */
export function shadeHex(hex: string, factor: number): string {
  const normal = normaliseHex(hex) ?? "#000000";
  const channel = (start: number) => {
    const value = Math.round(parseInt(normal.slice(start, start + 2), 16) * factor);
    return Math.max(0, Math.min(255, value)).toString(16).padStart(2, "0");
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`.toUpperCase();
}

/** The more readable of the two brand inks on a coloured surface. */
export function readableOn(hex: string): string {
  return contrastRatio(hex, "#FFFFFF") >= contrastRatio(hex, "#041635") ? "#FFFFFF" : "#041635";
}

/** Animation duration in seconds, from the 0–100 intensity preference. */
export function motionSeconds(intensity: number): number {
  if (!Number.isFinite(intensity) || intensity <= 0) return 0;
  return 0.12 + (Math.min(100, intensity) / 100) * 0.24;
}

export function contrastWarnings(prefs: AppearancePreferences): string[] {
  const palette = paletteFor(prefs.palette);
  const custom = prefs.custom;
  const background = custom?.background ?? palette.background;
  const surface = custom?.surface ?? palette.surface;
  const text = custom?.text ?? palette.text;
  const accent = custom?.accent ?? palette.accent;
  const warnings: string[] = [];
  if (contrastRatio(text, background) < 4.5) {
    warnings.push("Body text on the application background is below WCAG AA (4.5:1).");
  }
  if (contrastRatio(text, surface) < 4.5) {
    warnings.push("Body text on cards is below WCAG AA (4.5:1).");
  }
  if (contrastRatio(readableOn(accent), accent) < 3) {
    warnings.push("Text on the primary action colour is below the 3:1 interface minimum.");
  }
  const sidebar = custom?.sidebar ?? palette.sidebar;
  if (contrastRatio("#F5F9FF", sidebar) < 4.5) {
    warnings.push("Sidebar text on the navigation colour is below WCAG AA (4.5:1).");
  }
  return warnings;
}

function validHexOrNull(value: unknown): string | null {
  return typeof value === "string" ? normaliseHex(value) : null;
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

/**
 * Accepts a cookie value (percent-encoded JSON) or raw JSON. Anything that is
 * not a complete, valid object falls back to the defaults rather than throwing:
 * an appearance cookie is a preference, never a reason to break the admin.
 */
export function parseAppearance(raw: string | null | undefined): AppearancePreferences {
  if (!raw) return { ...DEFAULT_APPEARANCE };
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // Keep the raw value; JSON.parse below will reject it if it is not JSON.
  }
  let value: unknown;
  try {
    value = JSON.parse(decoded);
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ...DEFAULT_APPEARANCE };
  const input = value as Record<string, unknown>;
  const namedPalette = typeof input.palette === "string" ? input.palette : "";
  const palette = PALETTE_IDS.includes(namedPalette as PaletteId)
    ? (namedPalette as PaletteId)
    : (LEGACY_PALETTES.get(namedPalette) ?? "cyvrix");
  const customRaw = input.custom;
  let custom: AppearanceCustom | null = null;
  // Custom overrides only exist for the Custom palette. A stale cookie that
  // names a preset but carries custom colours would otherwise render one
  // palette while the settings UI reports another.
  if (palette === "custom" && customRaw && typeof customRaw === "object" && !Array.isArray(customRaw)) {
    const c = customRaw as Record<string, unknown>;
    const accent = validHexOrNull(c.accent);
    const sidebar = validHexOrNull(c.sidebar);
    const background = validHexOrNull(c.background);
    const surface = validHexOrNull(c.surface);
    const text = validHexOrNull(c.text);
    if (accent && sidebar && background && surface && text) {
      custom = { accent, sidebar, background, surface, text };
    }
  }
  const widgetsRaw = input.dashboardWidgets;
  const dashboardWidgets = { ...DEFAULT_DASHBOARD_WIDGETS };
  if (widgetsRaw && typeof widgetsRaw === "object" && !Array.isArray(widgetsRaw)) {
    const widgets = widgetsRaw as Record<string, unknown>;
    for (const key of Object.keys(dashboardWidgets) as DashboardWidgetId[]) {
      if (typeof widgets[key] === "boolean") dashboardWidgets[key] = widgets[key];
    }
  }
  return {
    version: APPEARANCE_VERSION,
    mode: THEME_MODES.includes(input.mode as ThemeMode) ? (input.mode as ThemeMode) : "light",
    palette: palette === "custom" && !custom ? "cyvrix" : palette,
    custom,
    headingFont: FONT_CHOICES.includes(input.headingFont as FontChoice) ? (input.headingFont as FontChoice) : "outfit",
    bodyFont: FONT_CHOICES.includes(input.bodyFont as FontChoice) ? (input.bodyFont as FontChoice) : "inter",
    textScale: TEXT_SCALES.includes(input.textScale as TextScale) ? (input.textScale as TextScale) : "medium",
    density: DENSITIES.includes(input.density as InterfaceDensity) ? (input.density as InterfaceDensity) : "comfortable",
    radius: clamp(input.radius, MIN_RADIUS, MAX_RADIUS, DEFAULT_RADIUS),
    sidebarWidth: clamp(input.sidebarWidth, MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH, DEFAULT_SIDEBAR_WIDTH),
    sidebarCollapsed: input.sidebarCollapsed === true,
    shadow: clamp(input.shadow, 0, 100, 55),
    motion: clamp(input.motion, 0, 100, 60),
    reducedMotion: input.reducedMotion === true,
    dashboardWidgets,
  };
}

/** The cookie value. Percent-encoding keeps the JSON cookie-octet safe. */
export function serialiseAppearance(prefs: AppearancePreferences): string {
  return encodeURIComponent(JSON.stringify(parseAppearance(JSON.stringify(prefs))));
}

/**
 * CSS variables for the admin root. Palette colours themselves live in
 * `admin-theme.css`; these are the per-user overrides and the non-colour
 * customisation (type, density, radius, motion).
 */
export function appearanceStyle(prefs: AppearancePreferences): Record<string, string> {
  const palette = paletteFor(prefs.palette);
  const density = densityValues(prefs.density);
  const accent = prefs.custom?.accent ?? palette.accent;
  const style: Record<string, string> = {
    "--admin-radius": `${prefs.radius}px`,
    "--admin-sidebar-w": `${prefs.sidebarWidth}px`,
    "--admin-motion": `${Math.round(motionSeconds(prefs.motion) * 1000)}ms`,
    "--admin-font-heading": fontFamily(prefs.headingFont),
    "--admin-font-body": fontFamily(prefs.bodyFont),
    "--admin-type-scale": String(textScaleFactor(prefs.textScale)),
    "--admin-card-pad": density.cardPad,
    "--admin-gap": density.gap,
    "--admin-shadow-alpha": String(prefs.shadow / 100),
    "--admin-accent-contrast": readableOn(accent),
  };
  if (prefs.custom) {
    style["--admin-accent-override"] = prefs.custom.accent;
    style["--admin-accent-hover-override"] = shadeHex(prefs.custom.accent, 0.86);
    style["--admin-sidebar-override"] = prefs.custom.sidebar;
    style["--admin-bg-override"] = prefs.custom.background;
    style["--admin-surface-override"] = prefs.custom.surface;
    style["--admin-text-override"] = prefs.custom.text;
  }
  return style;
}

/** A human label for the current palette, used in the settings summary. */
export function paletteLabel(prefs: AppearancePreferences): string {
  return prefs.palette === "custom" ? "Custom palette" : paletteFor(prefs.palette).name;
}
