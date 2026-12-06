"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Search, Sparkles } from "lucide-react";
import { ADMIN_NAV } from "@/lib/admin-nav";
import { useAdminAppearance } from "@/components/admin/appearance/AdminAppearanceProvider";

export type DashboardFocus = "overview" | "work" | "website";

const FOCUS: Array<{ id: DashboardFocus; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "work", label: "Work" },
  { id: "website", label: "Website" },
];

const DESTINATIONS = ADMIN_NAV.flatMap((group) => [...group.primary, ...(group.more ?? [])]).map((item) => ({
  name: item.name,
  href: item.href,
}));

export function DashboardToolbar({
  range,
  focus,
  drafts,
  queueCount,
}: {
  range: number;
  focus: DashboardFocus;
  drafts: number | null;
  queueCount: number | null;
}) {
  const router = useRouter();
  const { preferences } = useAdminAppearance();
  const reduced = useReducedMotion();
  const [query, setQuery] = React.useState("");
  const [noMatch, setNoMatch] = React.useState(false);
  const duration =
    reduced || preferences.reducedMotion || preferences.motion === 0
      ? 0
      : Math.max(0.16, preferences.motion / 1000);
  const actionHref =
    drafts !== null && drafts > 0
      ? "/admin/ai-drafts"
      : focus === "website"
        ? `/admin?range=${range}&focus=work`
        : "#needs-you";
  const actionLabel =
    drafts !== null && drafts > 0
      ? `Review ${drafts} draft${drafts === 1 ? "" : "s"}`
      : queueCount !== null && queueCount > 0
        ? `Work queue · ${queueCount}`
        : "Work queue";

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const needle = query.trim().toLowerCase();
    if (!needle) return;
    const match = DESTINATIONS.find((item) => item.name.toLowerCase() === needle || item.href === needle) ??
      DESTINATIONS.find((item) => item.name.toLowerCase().includes(needle) || item.href.includes(needle));
    if (!match) {
      setNoMatch(true);
      return;
    }
    setNoMatch(false);
    router.push(match.href);
  };

  return (
    <section aria-label="Workspace controls" className="admin-card flex flex-wrap items-center gap-2.5 p-2.5">
      <form onSubmit={submit} className="relative min-w-[150px] flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--admin-muted)]" aria-hidden="true" />
        <input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setNoMatch(false);
          }}
          list="admin-dashboard-destinations"
          aria-label="Jump to an admin page"
          placeholder="Jump to a page…"
          className="admin-input !min-h-9 !rounded-full !border-transparent !bg-[var(--admin-surface-2)] pl-9 text-xs"
        />
        <datalist id="admin-dashboard-destinations">
          {DESTINATIONS.map((destination) => (
            <option key={destination.href} value={destination.name}>
              {destination.href}
            </option>
          ))}
        </datalist>
        <button type="submit" className="sr-only">
          Open page
        </button>
        {noMatch && (
          <span role="status" className="absolute left-3 top-full mt-1 text-[10px] font-bold text-[var(--admin-warning)]">
            No admin page matches that.
          </span>
        )}
      </form>

      <div role="group" aria-label="Dashboard focus" className="inline-flex rounded-full bg-[var(--admin-surface-2)] p-1">
        {FOCUS.map((option) => {
          const active = option.id === focus;
          return (
            <Link
              key={option.id}
              href={`/admin?range=${range}&focus=${option.id}`}
              aria-current={active ? "page" : undefined}
              className={`relative inline-flex min-h-8 items-center rounded-full px-3 text-[10px] font-black uppercase tracking-[0.08em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)] ${
                active ? "text-[var(--admin-active-text)]" : "text-[var(--admin-muted)] hover:text-[var(--admin-text)]"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="dashboard-focus-pill"
                  className="absolute inset-0 rounded-full bg-[var(--admin-active-pill)] shadow-sm"
                  transition={{ duration, ease: [0.16, 1, 0.3, 1] }}
                />
              )}
              <span className="relative z-10">{option.label}</span>
            </Link>
          );
        })}
      </div>

      <div role="group" aria-label="Reporting period" className="inline-flex items-center gap-0.5 rounded-full border border-[var(--admin-border)] bg-[var(--admin-surface)] p-1">
        {[7, 30, 90].map((days) => {
          const active = days === range;
          return (
            <Link
              key={days}
              href={`/admin?range=${days}&focus=${focus}`}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-8 items-center rounded-full px-2.5 text-[10px] font-black tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)] ${
                active ? "bg-[var(--admin-deep)] text-[var(--admin-sidebar-text)]" : "text-[var(--admin-muted)] hover:text-[var(--admin-text)]"
              }`}
            >
              {days}d
            </Link>
          );
        })}
      </div>

      <Link href={actionHref} className="admin-button admin-button-primary ml-auto">
        {actionHref === "/admin/ai-drafts" ? <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> : null}
        {actionLabel}
        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    </section>
  );
}
