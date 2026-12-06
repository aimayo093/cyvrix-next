import type { Metadata } from "next";
import * as React from "react";
import { AdminStatusNotice } from "@/components/admin/AdminStatusNotice";
import { PrivateRouteFallback } from "@/components/shared/PrivateRouteFallback";
import { parseRange } from "@/lib/dashboard/time";
import {
  ActivityPanel,
  DashboardHeader,
  MetricGrid,
  OperationalPulse,
  OperationsHero,
  TrendPanel,
  WebsiteFocus,
  WorkQueuePanel,
} from "@/components/admin/dashboard/premium";
import { DashboardToolbar, type DashboardFocus } from "@/components/admin/dashboard/toolbar";
import { todayDrafts, todayQueue } from "@/components/admin/dashboard/data";

export const metadata: Metadata = {
  // This page sits at the same segment as the admin layout, so the layout's
  // title template does not apply here. Absolute keeps the admin tab label
  // consistent with every child admin page.
  title: { absolute: "Dashboard | CYVRIX Admin" },
  description: "What is waiting on the CYVRIX team, and how the business is moving.",
};

type TodaySearch = { range?: string; focus?: string; status?: string; message?: string };

function focusFrom(value: string | undefined): DashboardFocus {
  return value === "work" || value === "website" ? value : "overview";
}

function PanelSkeleton({ className = "h-64" }: { className?: string }) {
  return <div className={`admin-card ${className} animate-pulse`} aria-hidden="true" />;
}

function ToolbarSkeleton() {
  return (
    <div className="admin-card flex h-[58px] items-center gap-2.5 p-2.5" aria-hidden="true">
      <div className="h-9 flex-1 animate-pulse rounded-full bg-[var(--admin-surface-2)]" />
      <div className="hidden h-9 w-44 animate-pulse rounded-full bg-[var(--admin-surface-2)] sm:block" />
      <div className="h-9 w-24 animate-pulse rounded-full bg-[var(--admin-surface-2)]" />
    </div>
  );
}

async function ToolbarCounts({ range, focus }: { range: number; focus: DashboardFocus }) {
  const [drafts, queue] = await Promise.all([todayDrafts(), todayQueue()]);
  return (
    <DashboardToolbar
      range={range}
      focus={focus}
      drafts={drafts}
      queueCount={queue.ok ? queue.data.length : null}
    />
  );
}

/**
 * The admin home. Each block streams in its own Suspense boundary and reports
 * its own failure, so a slow or failed query blanks one card, never the page
 * (DECISIONS §8). The toolbar is a real control surface: period and focus are
 * URL state, and the quick jump searches the actual admin routes.
 */
export default function DashboardPage({ searchParams }: { searchParams: Promise<TodaySearch> }) {
  return (
    <React.Suspense fallback={<PrivateRouteFallback />}>
      <DashboardContent searchParams={searchParams} />
    </React.Suspense>
  );
}

async function DashboardContent({ searchParams }: { searchParams: Promise<TodaySearch> }) {
  const sp = await searchParams;
  const range = parseRange(sp.range);
  const focus = focusFrom(sp.focus);
  const reviewHref = focus === "website" ? `/admin?range=${range}&focus=work` : "#needs-you";

  return (
    <div className="space-y-[var(--admin-gap)] pb-16">
      <AdminStatusNotice status={sp.status} message={sp.message} />

      <React.Suspense fallback={<ToolbarSkeleton />}>
        <ToolbarCounts range={range} focus={focus} />
      </React.Suspense>

      <React.Suspense fallback={<div className="h-24 animate-pulse rounded-2xl bg-[var(--admin-surface)]" aria-hidden="true" />}>
        <DashboardHeader />
      </React.Suspense>

      <div className="grid grid-cols-1 gap-[var(--admin-gap)] xl:grid-cols-12">
        <div className="xl:col-span-7">
          <React.Suspense fallback={<PanelSkeleton className="h-[410px]" />}>
            <OperationsHero range={range} reviewHref={reviewHref} />
          </React.Suspense>
        </div>
        <div className="xl:col-span-5">
          <React.Suspense fallback={<PanelSkeleton className="h-[410px]" />}>
            <MetricGrid range={range} />
          </React.Suspense>
        </div>

        {focus === "overview" && (
          <>
            <div className="xl:col-span-7">
              <React.Suspense fallback={<PanelSkeleton />}>
                <WorkQueuePanel />
              </React.Suspense>
            </div>
            <div className="xl:col-span-5">
              <React.Suspense fallback={<PanelSkeleton />}>
                <OperationalPulse range={range} />
              </React.Suspense>
            </div>
            <div className="xl:col-span-8">
              <React.Suspense fallback={<PanelSkeleton className="h-80" />}>
                <TrendPanel range={range} />
              </React.Suspense>
            </div>
            <div className="xl:col-span-4">
              <React.Suspense fallback={<PanelSkeleton className="h-80" />}>
                <ActivityPanel />
              </React.Suspense>
            </div>
          </>
        )}

        {focus === "work" && (
          <>
            <div className="xl:col-span-12">
              <React.Suspense fallback={<PanelSkeleton />}>
                <WorkQueuePanel limit={12} />
              </React.Suspense>
            </div>
            <div className="xl:col-span-8">
              <React.Suspense fallback={<PanelSkeleton className="h-80" />}>
                <TrendPanel range={range} />
              </React.Suspense>
            </div>
            <div className="xl:col-span-4">
              <React.Suspense fallback={<PanelSkeleton className="h-80" />}>
                <ActivityPanel />
              </React.Suspense>
            </div>
          </>
        )}

        {focus === "website" && (
          <>
            <div className="xl:col-span-12">
              <React.Suspense fallback={<PanelSkeleton />}>
                <WebsiteFocus range={range} />
              </React.Suspense>
            </div>
            <div className="xl:col-span-8">
              <React.Suspense fallback={<PanelSkeleton className="h-80" />}>
                <TrendPanel range={range} />
              </React.Suspense>
            </div>
            <div className="xl:col-span-4">
              <React.Suspense fallback={<PanelSkeleton className="h-80" />}>
                <ActivityPanel />
              </React.Suspense>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
