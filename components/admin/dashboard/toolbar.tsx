"use client";

import * as React from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Sparkles } from "lucide-react";
import { useAdminAppearance } from "@/components/admin/appearance/AdminAppearanceProvider";
import { motionSeconds } from "@/lib/admin-appearance";

export type DashboardFocus = "overview" | "work" | "website";

const FOCUS: Array<{ id: DashboardFocus; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "work", label: "Work" },
  { id: "website", label: "Website" },
];

export function DashboardToolbar({
  range,
  focus,
  drafts,
  queueCount,
  queueHref,
}: {
  range: number;
  focus: DashboardFocus;
  drafts: number | null;
  queueCount: number | null;
  queueHref: string;
}) {
  const { preferences } = useAdminAppearance();
  const reduced = useReducedMotion();
  const duration =
    reduced || preferences.reducedMotion ? 0 : motionSeconds(preferences.motion);
  const actionHref =
    drafts !== null && drafts > 0
      ? "/admin/ai-drafts"
      : focus === "website"
        ? `/admin?range=${range}&focus=work`
        : queueHref;
  const actionLabel =
    drafts !== null && drafts > 0
      ? `Review ${drafts} draft${drafts === 1 ? "" : "s"}`
      : queueCount !== null && queueCount > 0
        ? `Work queue · ${queueCount}`
        : "Work queue";

  return (
    <section aria-label="Dashboard controls" className="admin-card flex flex-wrap items-center gap-2.5 p-2.5">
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

      <div
        role="group"
        aria-label="Reporting period"
        className="inline-flex items-center gap-0.5 rounded-full border border-[var(--admin-border)] bg-[var(--admin-surface)] p-1"
      >
        {[7, 30, 90].map((days) => {
          const active = days === range;
          return (
            <Link
              key={days}
              href={`/admin?range=${days}&focus=${focus}`}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-8 items-center rounded-full px-2.5 text-[10px] font-black tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)] ${
                active
                  ? "bg-[var(--admin-deep)] text-[var(--admin-sidebar-text)]"
                  : "text-[var(--admin-muted)] hover:text-[var(--admin-text)]"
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
