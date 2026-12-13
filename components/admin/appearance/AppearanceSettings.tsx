"use client";

import * as React from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  LayoutDashboard,
  LayoutPanelLeft,
  Monitor,
  Moon,
  Palette,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Type,
  Undo2,
} from "lucide-react";
import {
  DENSITY_OPTIONS,
  FONT_OPTIONS,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  PALETTES,
  TEXT_SCALE_OPTIONS,
  appearanceStyle,
  contrastWarnings,
  normaliseHex,
  paletteFor,
  paletteLabel,
  type AppearanceCustom,
  type AppearancePreferences,
  type DashboardWidgetId,
  type FontChoice,
  type InterfaceDensity,
  type TextScale,
  type ThemeMode,
} from "@/lib/admin-appearance";
import { useAdminAppearance } from "@/components/admin/appearance/AdminAppearanceProvider";

function Section({
  title,
  description,
  icon: Icon,
  children,
}: {
  title: string;
  description: string;
  icon: typeof Palette;
  children: React.ReactNode;
}) {
  return (
    <section className="admin-card admin-card-pad">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--admin-surface-2)] text-[var(--admin-accent)]">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-outfit text-base font-black text-[var(--admin-text)]">{title}</h2>
          <p className="mt-0.5 text-xs font-medium leading-relaxed text-[var(--admin-muted)]">{description}</p>
        </div>
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ id: T; name: string; icon?: typeof Sun }>;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-full bg-[var(--admin-surface-2)] p-1">
      {options.map((option) => {
        const Icon = option.icon;
        const selected = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.id)}
            className={`inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)] ${
              selected
                ? "bg-[var(--admin-active-pill)] text-[var(--admin-active-text)] shadow-sm"
                : "text-[var(--admin-muted)] hover:text-[var(--admin-text)]"
            }`}
          >
            {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
            {option.name}
          </button>
        );
      })}
    </div>
  );
}

function Toggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-sm font-bold text-[var(--admin-text)]">{label}</p>
        <p className="text-xs font-medium text-[var(--admin-muted)]">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)] ${
          checked ? "bg-[var(--admin-accent)]" : "bg-[var(--admin-border)]"
        }`}
      >
        <span
          className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow-sm transition-[left] duration-200 ${
            checked ? "left-6" : "left-1"
          }`}
        />
      </button>
    </div>
  );
}

function RangeField({
  label,
  value,
  min,
  max,
  suffix,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  suffix: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block">
      <span className="flex items-center justify-between text-xs font-bold text-[var(--admin-text)]">
        {label}
        <span className="tabular-nums text-[var(--admin-muted)]">
          {value}
          {suffix}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-2 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[var(--admin-border)]"
        style={{ accentColor: "var(--admin-accent)" }}
      />
    </label>
  );
}

function HexField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  // The field is remounted by its parent when the palette changes (keyed by
  // palette id), so the input starts from the new value without an effect that
  // would set state during a render-driven cascade.
  const [text, setText] = React.useState(value);
  const [invalid, setInvalid] = React.useState(false);

  const commit = (next: string) => {
    const normalised = normaliseHex(next);
    if (!normalised) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setText(normalised);
    onChange(normalised);
  };

  return (
    <label className="block">
      <span className="admin-label">{label}</span>
      <span className="flex items-center gap-2">
        <input
          type="color"
          value={value.toLowerCase()}
          onChange={(event) => {
            const next = event.target.value.toUpperCase();
            setText(next);
            setInvalid(false);
            onChange(next);
          }}
          aria-label={`${label} colour picker`}
          className="h-10 w-10 shrink-0 cursor-pointer rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-1"
        />
        <input
          value={text}
          onChange={(event) => {
            const next = event.target.value.toUpperCase();
            setText(next);
            setInvalid(false);
            if (normaliseHex(next)) onChange(next);
          }}
          onBlur={() => commit(text)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit(text);
            }
          }}
          maxLength={7}
          spellCheck={false}
          aria-label={`${label} hexadecimal value`}
          aria-invalid={invalid}
          className="admin-input font-mono uppercase"
        />
      </span>
      {invalid && <span className="mt-1 block text-[10px] font-bold text-[var(--admin-error)]">Use a six-digit hex value, for example #1678CC.</span>}
    </label>
  );
}

function customSeed(prefs: AppearancePreferences): AppearanceCustom {
  if (prefs.custom) return prefs.custom;
  const palette = paletteFor(prefs.palette);
  return {
    accent: palette.accent,
    sidebar: palette.sidebar,
    background: palette.background,
    surface: palette.surface,
    text: palette.text,
  };
}

type PreviewIdentity = { name: string | null; email: string; role: string };

const DASHBOARD_WIDGET_OPTIONS: Array<{ id: DashboardWidgetId; name: string; description: string }> = [
  {
    id: "servicePerformance",
    name: "Service performance",
    description: "Tickets opened and enquiries received over the selected period.",
  },
  {
    id: "activity",
    name: "Recent activity",
    description: "The latest security, ticket, enquiry and content events from the audit log.",
  },
  {
    id: "workQueue",
    name: "Work queue",
    description: "Overdue tickets, staff queue items and follow-ups that need a person.",
  },
  {
    id: "businessPulse",
    name: "Business pulse",
    description: "Security, clients, drafts, website, newsletter and content at a glance.",
  },
];

function previewInitials(identity: PreviewIdentity): string {
  const source = identity.name?.trim() || identity.email;
  const words = source.split(/[\s@._-]+/).filter(Boolean);
  return (words.slice(0, 2).map((word) => word[0]).join("") || source.slice(0, 2)).toUpperCase();
}

function previewRole(role: string): string {
  const spaced = role.replace(/_/g, " ").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function LivePreview({ identity }: { identity: PreviewIdentity }) {
  return (
    <div className="admin-preview-frame" aria-hidden="true">
      <div className="grid min-h-[360px] grid-cols-[104px_minmax(0,1fr)]">
        <div className="admin-preview-sidebar p-3">
          <p className="font-outfit text-[11px] font-black tracking-[0.18em]">CYVRIX</p>
          <div className="mt-4 flex items-center gap-2 rounded-full bg-white/5 p-1.5">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--admin-accent)] text-[8px] font-black text-[var(--admin-accent-contrast)]">
              {previewInitials(identity)}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[9px] font-bold">{identity.name?.trim() || identity.email.split("@")[0]}</span>
              <span className="block truncate text-[7px] uppercase tracking-[0.12em] opacity-60">{previewRole(identity.role)}</span>
            </span>
          </div>
          <div className="mt-4 space-y-1">
            <span className="flex items-center gap-1.5 rounded-full bg-[var(--admin-active-pill)] px-2 py-1 text-[8px] font-bold text-[var(--admin-active-text)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--admin-accent)]" />
              Dashboard
            </span>
            {["Enquiries", "Tickets", "Security", "AI drafts"].map((label) => (
              <span key={label} className="block px-2 py-1 text-[8px] font-semibold opacity-60">
                {label}
              </span>
            ))}
          </div>
        </div>
        <div className="p-3">
          <div className="flex items-center justify-between rounded-full border border-[var(--admin-border)] bg-[var(--admin-surface)] px-2 py-1">
            <span className="text-[8px] font-semibold text-[var(--admin-muted)]">Search workspace…</span>
            <span className="rounded-full bg-[var(--admin-accent)] px-2 py-0.5 text-[7px] font-black text-[var(--admin-accent-contrast)]">
              New enquiry
            </span>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-[1.35fr_1fr]">
            <div className="admin-card-dark p-3">
              <p className="text-[7px] font-black uppercase tracking-[0.18em] opacity-70">Operations overview</p>
              <p className="mt-1 font-outfit text-sm font-black">CYVRIX Operations</p>
              <p className="mt-1 text-[8px] leading-relaxed opacity-70">Managed IT and security</p>
              <svg viewBox="0 0 240 96" className="mt-2 h-20 w-full" role="presentation">
                <path d="M40 70 C 75 28, 115 30, 150 54 S 205 38, 218 26" fill="none" stroke="var(--admin-accent)" strokeWidth="2" strokeDasharray="3 4" />
                <circle cx="40" cy="70" r="6" fill="var(--admin-accent)" opacity="0.7" />
                <circle cx="150" cy="54" r="9" fill="var(--admin-accent)" />
                <circle cx="218" cy="26" r="5" fill="var(--admin-sidebar-text)" opacity="0.8" />
                <circle cx="102" cy="26" r="4" fill="var(--admin-sidebar-text)" opacity="0.5" />
              </svg>
              <span className="inline-flex rounded-full bg-[var(--admin-accent)] px-2 py-1 text-[7px] font-black text-[var(--admin-accent-contrast)]">
                View operations
              </span>
            </div>
            <div className="space-y-2">
              <div className="admin-preview-card p-2.5">
                <p className="text-[7px] font-black uppercase tracking-[0.14em] text-[var(--admin-muted)]">Sample metric</p>
                <p className="mt-1 font-outfit text-lg font-black">1,248</p>
                <p className="text-[6px] font-semibold uppercase tracking-[0.1em] text-[var(--admin-muted)]">Illustrative</p>
                <svg viewBox="0 0 120 24" className="mt-1 h-4 w-full" role="presentation">
                  <polyline points="0,20 20,18 40,13 60,16 80,8 100,11 120,3" fill="none" stroke="var(--admin-accent)" strokeWidth="1.5" />
                </svg>
              </div>
              <div className="admin-preview-card p-2.5">
                <p className="text-[7px] font-black uppercase tracking-[0.14em] text-[var(--admin-muted)]">Status sample</p>
                <p className="mt-1 font-outfit text-lg font-black">17</p>
                <p className="text-[6px] font-semibold uppercase tracking-[0.1em] text-[var(--admin-muted)]">Illustrative</p>
                <div className="mt-2 flex gap-1">
                  <span className="admin-chip admin-chip-success">On track</span>
                  <span className="admin-chip admin-chip-accent">Review</span>
                </div>
              </div>
            </div>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className="rounded-full bg-[var(--admin-accent)] px-2.5 py-1 text-[7px] font-black text-[var(--admin-accent-contrast)]">Primary</span>
            <span className="rounded-full border border-[var(--admin-border)] bg-[var(--admin-surface)] px-2.5 py-1 text-[7px] font-black">Secondary</span>
            <span className="ml-auto rounded-full border border-[var(--admin-border)] bg-[var(--admin-surface)] px-2 py-1 text-[7px] text-[var(--admin-muted)]">Input</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AppearanceSettings({ identity }: { identity: PreviewIdentity }) {
  const { preferences, setPreference, setPreferences, save, cancel, reset, dirty, saving, savedAt, error } = useAdminAppearance();
  const [pending, startTransition] = React.useTransition();
  // Remount the hex inputs when the saved values are restored. Without this,
  // a cancelled edit leaves the old draft text in the input even though the
  // palette and preview have reverted.
  const [fieldNonce, setFieldNonce] = React.useState(0);
  const warnings = contrastWarnings(preferences);
  const canSave = dirty && warnings.length === 0 && !saving && !pending;
  const custom = preferences.custom;
  const seed = customSeed(preferences);

  const updateCustom = (patch: Partial<AppearanceCustom>) => {
    setPreferences({
      ...preferences,
      palette: "custom",
      custom: { ...seed, ...patch },
    });
  };

  const choosePalette = (id: AppearancePreferences["palette"]) => {
    setPreferences({ ...preferences, palette: id, custom: null });
  };

  const onSave = () => {
    startTransition(async () => {
      const ok = await save();
      if (ok) setFieldNonce((current) => current + 1);
    });
  };

  const onCancel = () => {
    cancel();
    setFieldNonce((current) => current + 1);
  };

  const onReset = () => {
    reset();
    setFieldNonce((current) => current + 1);
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(360px,0.72fr)] xl:items-start">
      <div className="space-y-5">
        <Section
          title="Theme mode"
          description="Light is the reference default. System follows the operating system and updates without a reload."
          icon={Sun}
        >
          <Segmented<ThemeMode>
            label="Theme mode"
            value={preferences.mode}
            onChange={(value) => setPreference("mode", value)}
            options={[
              { id: "light", name: "Light", icon: Sun },
              { id: "dark", name: "Dark", icon: Moon },
              { id: "system", name: "System", icon: Monitor },
            ]}
          />
        </Section>

        <Section
          title="Palette"
          description={`${paletteLabel(preferences)}. Every preset is checked for readable text and interface contrast.`}
          icon={Palette}
        >
          <div className="grid gap-2 sm:grid-cols-2">
            {PALETTES.map((palette) => {
              const selected = preferences.palette === palette.id && !custom;
              return (
                <button
                  key={palette.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => choosePalette(palette.id)}
                  className={`group flex items-center gap-3 rounded-2xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)] ${
                    selected
                      ? "border-[var(--admin-accent)] bg-[var(--admin-surface-2)]"
                      : "border-[var(--admin-border)] hover:border-[var(--admin-accent)]/60"
                  }`}
                >
                  <span className="flex -space-x-1.5">
                    <span className="h-7 w-7 rounded-full border-2 border-[var(--admin-surface)]" style={{ background: palette.sidebar }} />
                    <span className="h-7 w-7 rounded-full border-2 border-[var(--admin-surface)]" style={{ background: palette.accent }} />
                    <span className="h-7 w-7 rounded-full border-2 border-[var(--admin-surface)]" style={{ background: palette.background }} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-black text-[var(--admin-text)]">{palette.name}</span>
                    <span className="mt-0.5 block text-[11px] font-medium leading-snug text-[var(--admin-muted)]">{palette.description}</span>
                  </span>
                  {selected && <Check className="h-4 w-4 shrink-0 text-[var(--admin-accent)]" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-[11px] font-medium text-[var(--admin-muted)]">
            Editing a custom colour switches the palette to Custom. Presets can be restored at any time.
          </p>
        </Section>

        <Section
          title="Custom colours"
          description="Overrides for the primary action, navigation, background, cards and text. Hex values are validated before they can be saved."
          icon={Sparkles}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <HexField key={`accent-${preferences.palette}-${fieldNonce}`} label="Primary action" value={seed.accent} onChange={(accent) => updateCustom({ accent })} />
            <HexField key={`sidebar-${preferences.palette}-${fieldNonce}`} label="Navigation" value={seed.sidebar} onChange={(sidebar) => updateCustom({ sidebar })} />
            <HexField key={`background-${preferences.palette}-${fieldNonce}`} label="Application background" value={seed.background} onChange={(background) => updateCustom({ background })} />
            <HexField key={`surface-${preferences.palette}-${fieldNonce}`} label="Card background" value={seed.surface} onChange={(surface) => updateCustom({ surface })} />
            <HexField key={`text-${preferences.palette}-${fieldNonce}`} label="Body text" value={seed.text} onChange={(text) => updateCustom({ text })} />
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => choosePalette("cyvrix")}
                className="admin-button admin-button-quiet w-full"
              >
                <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                Restore Cyvrix Blue
              </button>
            </div>
          </div>
        </Section>

        <Section
          title="Typography"
          description="Outfit and Inter are already self-hosted by the application. Text scale and density change the actual interface, not only the preview."
          icon={Type}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="admin-label">Heading font</span>
              <select
                value={preferences.headingFont}
                onChange={(event) => setPreference("headingFont", event.target.value as FontChoice)}
                className="admin-select"
              >
                {FONT_OPTIONS.map((font) => (
                  <option key={font.id} value={font.id}>
                    {font.name}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-[10px] font-medium text-[var(--admin-muted)]">
                {FONT_OPTIONS.find((font) => font.id === preferences.headingFont)?.description}
              </span>
            </label>
            <label className="block">
              <span className="admin-label">Body font</span>
              <select
                value={preferences.bodyFont}
                onChange={(event) => setPreference("bodyFont", event.target.value as FontChoice)}
                className="admin-select"
              >
                {FONT_OPTIONS.map((font) => (
                  <option key={font.id} value={font.id}>
                    {font.name}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-[10px] font-medium text-[var(--admin-muted)]">
                {FONT_OPTIONS.find((font) => font.id === preferences.bodyFont)?.description}
              </span>
            </label>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <span className="admin-label">Text size</span>
              <Segmented<TextScale>
                label="Text size"
                value={preferences.textScale}
                onChange={(value) => setPreference("textScale", value)}
                options={TEXT_SCALE_OPTIONS.map((option) => ({ id: option.id, name: option.name }))}
              />
            </div>
            <div>
              <span className="admin-label">Interface density</span>
              <Segmented<InterfaceDensity>
                label="Interface density"
                value={preferences.density}
                onChange={(value) => setPreference("density", value)}
                options={DENSITY_OPTIONS.map((option) => ({ id: option.id, name: option.name }))}
              />
            </div>
          </div>
        </Section>

        <Section
          title="Interface"
          description="Card geometry, sidebar width and shadow depth. Changes preview immediately on the redesigned dashboard; legacy CMS tables keep their existing geometry."
          icon={LayoutPanelLeft}
        >
          <div className="grid gap-5 sm:grid-cols-2">
            <RangeField
              label="Card corner radius"
              value={preferences.radius}
              min={8}
              max={24}
              suffix="px"
              onChange={(value) => setPreference("radius", value)}
            />
            <RangeField
              label="Expanded sidebar width"
              value={preferences.sidebarWidth}
              min={MIN_SIDEBAR_WIDTH}
              max={MAX_SIDEBAR_WIDTH}
              suffix="px"
              onChange={(value) => setPreference("sidebarWidth", value)}
            />
            <RangeField
              label="Shadow intensity"
              value={preferences.shadow}
              min={0}
              max={100}
              suffix="%"
              onChange={(value) => setPreference("shadow", value)}
            />
            <RangeField
              label="Animation intensity"
              value={preferences.motion}
              min={0}
              max={100}
              suffix="%"
              onChange={(value) => setPreference("motion", value)}
            />
          </div>
          <div className="mt-5 space-y-4">
            <Toggle
              label="Collapse sidebar"
              description="Show the navigation as icons only. The header toggle stays in sync and saves immediately."
              checked={preferences.sidebarCollapsed}
              onChange={(value) => setPreference("sidebarCollapsed", value)}
            />
            <Toggle
              label="Reduce motion"
              description="Disable the active-navigation glide, card entrances and chart draw animations."
              checked={preferences.reducedMotion}
              onChange={(value) => setPreference("reducedMotion", value)}
            />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--admin-muted)]">
            <span className="admin-pill">
              <LayoutPanelLeft className="h-3 w-3" aria-hidden="true" />
              Sidebar {preferences.sidebarCollapsed ? "collapsed" : "expanded"}
            </span>
            <span className="admin-pill">
              <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
              {preferences.density}
            </span>
            <span className="admin-pill">
              <Type className="h-3 w-3" aria-hidden="true" />
              {preferences.textScale === "xlarge" ? "extra large" : preferences.textScale}
            </span>
          </div>
        </Section>

        <Section
          title="Dashboard widgets"
          description="Choose which optional overview panels appear. The operations card and KPI cards are always visible."
          icon={LayoutDashboard}
        >
          <div className="space-y-4">
            {DASHBOARD_WIDGET_OPTIONS.map((widget) => (
              <Toggle
                key={widget.id}
                label={widget.name}
                description={widget.description}
                checked={preferences.dashboardWidgets[widget.id]}
                onChange={(value) =>
                  setPreference("dashboardWidgets", {
                    ...preferences.dashboardWidgets,
                    [widget.id]: value,
                  })
                }
              />
            ))}
          </div>
          <p className="mt-3 text-[11px] font-medium text-[var(--admin-muted)]">
            Saved widget choices apply to the overview. Focus views still show the panel you opened.
          </p>
        </Section>
      </div>

      <div className="space-y-4 xl:sticky xl:top-4">
        <div className="admin-card admin-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="admin-eyebrow">Live preview</p>
              <h2 className="mt-1 font-outfit text-lg font-black text-[var(--admin-text)]">{paletteLabel(preferences)}</h2>
              <p className="mt-1 text-xs font-medium text-[var(--admin-muted)]">
                The preview uses the same CSS tokens as the admin. Switching presets or editing a colour updates both at once.
              </p>
            </div>
            <span className={`admin-chip ${dirty ? "admin-chip-warning" : "admin-chip-success"}`}>
              {dirty ? "Unsaved" : "Saved"}
            </span>
          </div>
          <div className="mt-4 overflow-x-auto">
            <div style={appearanceStyle(preferences)}>
              <LivePreview identity={identity} />
            </div>
          </div>
        </div>

        {warnings.length > 0 && (
          <div role="alert" className="rounded-2xl border border-[color-mix(in_srgb,var(--admin-warning)_35%,var(--admin-border))] bg-[color-mix(in_srgb,var(--admin-warning)_10%,var(--admin-surface))] p-4">
            <p className="flex items-center gap-2 text-sm font-black text-[var(--admin-warning)]">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              Fix these before saving
            </p>
            <ul className="mt-2 space-y-1 text-xs font-semibold leading-relaxed text-[var(--admin-muted)]">
              {warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-2xl border border-[color-mix(in_srgb,var(--admin-error)_35%,var(--admin-border))] bg-[color-mix(in_srgb,var(--admin-error)_10%,var(--admin-surface))] p-3 text-sm font-bold text-[var(--admin-error)]">
            {error}
          </p>
        )}

        <div className="admin-card admin-card-pad">
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" onClick={onSave} disabled={!canSave} className="admin-button admin-button-primary flex-1 disabled:cursor-not-allowed disabled:opacity-50">
              <Save className="h-4 w-4" aria-hidden="true" />
              {saving || pending ? "Saving…" : "Save appearance"}
            </button>
            <button type="button" onClick={onCancel} disabled={!dirty || saving} className="admin-button admin-button-quiet flex-1 disabled:cursor-not-allowed disabled:opacity-50">
              <Undo2 className="h-4 w-4" aria-hidden="true" />
              Cancel
            </button>
          </div>
          <button type="button" onClick={onReset} disabled={saving} className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-full px-3 py-2 text-xs font-bold text-[var(--admin-muted)] hover:bg-[var(--admin-surface-2)] hover:text-[var(--admin-text)] disabled:opacity-50">
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset to Cyvrix defaults
          </button>
          <p aria-live="polite" className="mt-2 text-center text-[11px] font-semibold text-[var(--admin-muted)]">
            {savedAt && !dirty ? (
              <span className="inline-flex items-center gap-1.5 text-[var(--admin-success)]">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                Saved to your account in this browser
              </span>
            ) : dirty ? (
              "Changes are previewed live; save them to keep them after a reload."
            ) : (
              "Your appearance choice is saved for this browser."
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
