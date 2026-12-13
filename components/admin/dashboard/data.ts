import "server-only";
import * as React from "react";
import { connection } from "next/server";
import { getSession } from "@/lib/auth";
import { canManageSecurityCenter } from "@/lib/roles";
import { pendingDraftCount } from "@/lib/agent-drafts";
import { loadActiveClients, loadOverdueTickets, loadQueue, loadSecuritySummary, loadTicketPriorities, loadTiles } from "@/lib/dashboard/loaders";
import type { RangeDays } from "@/lib/dashboard/time";
import { getSiteTraffic } from "@/lib/site-traffic";

/**
 * Per-request shared reads for the Today page. Several blocks need the same
 * data (the header's summary and the queue; the tiles and the chart), and
 * `cache` makes them share one query instead of repeating it.
 */
/** The signed-in administrator, looked up once for the whole page. */
export const todayViewer = React.cache(async () => {
  const session = await getSession();
  return {
    id: session?.user.id ?? null,
    name: session?.user.name ?? null,
    // Same rule as the Security Centre page: other roles are sent away from
    // it, so the dashboard does not show them its findings either.
    canSeeSecurity: session ? canManageSecurityCenter(session.user.role) : false,
  };
});

export const todayQueue = React.cache(async () => {
  await connection();
  return loadQueue(new Date());
});

export const todayTiles = React.cache(async (range: RangeDays) => {
  await connection();
  return loadTiles(range, new Date());
});

export const todayTraffic = React.cache(async (range: RangeDays) => {
  await connection();
  return getSiteTraffic(range, new Date());
});

/** Active clients, read separately so one failed count does not blank the tiles. */
export const todayActiveClients = React.cache(async () => {
  await connection();
  return loadActiveClients();
});

/** Uncapped overdue-ticket count for the KPI and service panel. */
export const todayOverdue = React.cache(async () => {
  await connection();
  return loadOverdueTickets(new Date());
});

/** The AI review queue count, shared by the toolbar and every panel. */
export const todayDrafts = React.cache(async () => pendingDraftCount().catch(() => null));

/** The latest security scan, shared by the hero and the pulse. */
export const todaySecurity = React.cache(async () => {
  await connection();
  return loadSecuritySummary();
});

/** Open tickets grouped by priority, used by the service desk panel. */
export const todayTicketPriorities = React.cache(async () => {
  await connection();
  return loadTicketPriorities();
});
