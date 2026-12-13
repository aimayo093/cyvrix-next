import "server-only";
import { prisma } from "@/lib/prisma";
import { buildAnalystReport } from "@/lib/security-analyst";
import { readScanResult } from "@/lib/security-scan";
import { fillDailySeries, scoreHistory, type DayCount } from "./series";
import { countPriorities, type PriorityCounts } from "./priority";
import { londonDayKeys, type RangeDays } from "./time";
import {
  buildQueue,
  CLOSED_LEAD_STATUSES,
  OVERDUE_TICKET_STATUSES,
  STAFF_TICKET_STATUSES,
  type QueueItem,
} from "./queue";

/**
 * Data for the admin Today dashboard and the sidebar counts.
 *
 * Every loader returns `{ ok: false }` when it cannot read, and never throws
 * and never substitutes zero: the page shows "—" and says why. Counts come
 * from count/groupBy/SQL, never from loading rows — the pool allows three
 * connections per client (DECISIONS §7).
 */

export type Loaded<T> = { ok: true; data: T } | { ok: false };

async function load<T>(label: string, run: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, data: await run() };
  } catch (error) {
    console.error(`[dashboard] ${label} could not be read.`, {
      message: error instanceof Error ? error.message : "Unknown error",
    });
    return { ok: false };
  }
}


/** End of today in London, as an instant, for "follow-up due today or earlier". */
function endOfLondonToday(now: Date): Date {
  const todayKey = londonDayKeys(7, now).at(-1) as string;
  // 23:59:59.999 London is at most 01:00 UTC the next day; the queue rule
  // compares London dates exactly, so this only needs to be generous.
  return new Date(Date.parse(`${todayKey}T23:59:59.999Z`) + 3_600_000);
}

/**
 * Rows per queue group, each fetched from its own most-urgent end: one capped
 * query over everything let 200 older rows push out a newer overdue ticket or
 * due follow-up entirely. The cap is high because the summary sentence counts
 * these rows ("3 enquiries waiting"); past 200 in one group it undercounts.
 */
const PER_GROUP = 200;

export function loadQueue(now: Date): Promise<Loaded<QueueItem[]>> {
  return load("Work queue", async () => {
    const ticketSelect = { id: true, ticketNumber: true, subject: true, company: true, status: true, slaDueAt: true, createdAt: true } as const;
    const leadSelect = { id: true, name: true, company: true, source: true, status: true, followUpDate: true, createdAt: true } as const;
    const [overdueTickets, waitingTickets, dueFollowUps, newLeads] = await Promise.all([
      prisma.ticket.findMany({
        where: { status: { in: [...OVERDUE_TICKET_STATUSES] }, slaDueAt: { lt: now } },
        select: ticketSelect,
        orderBy: { slaDueAt: "asc" },
        take: PER_GROUP,
      }),
      prisma.ticket.findMany({
        where: { status: { in: [...STAFF_TICKET_STATUSES] }, OR: [{ slaDueAt: null }, { slaDueAt: { gte: now } }] },
        select: ticketSelect,
        orderBy: { createdAt: "asc" },
        take: PER_GROUP,
      }),
      prisma.lead.findMany({
        where: { followUpDate: { lte: endOfLondonToday(now) }, status: { notIn: [...CLOSED_LEAD_STATUSES] } },
        select: leadSelect,
        orderBy: { followUpDate: "asc" },
        take: PER_GROUP,
      }),
      prisma.lead.findMany({
        where: { status: "NEW" },
        select: leadSelect,
        orderBy: { createdAt: "asc" },
        take: PER_GROUP,
      }),
    ]);
    // A lead can be in both lead groups; buildQueue keeps it once, as Follow up.
    const leads = [...new Map([...dueFollowUps, ...newLeads].map((lead) => [lead.id, lead])).values()];
    return buildQueue([...overdueTickets, ...waitingTickets], leads, now);
  });
}

export type NavCounts = { enquiries: number; tickets: number; overdueTickets: number };

export function loadNavCounts(now: Date): Promise<Loaded<NavCounts>> {
  return load("Sidebar counts", async () => {
    // One aggregate round trip on every admin page. The status lists are
    // literals because `Prisma.join`/`Prisma.raw` are `Sql` objects from the
    // Prisma namespace; after a hot reload that namespace can be a different
    // module instance from the client, and the list is sent as one bind
    // parameter (`IN ($1)`) which Postgres rejects. The lists mirror
    // STAFF_TICKET_STATUSES and OVERDUE_TICKET_STATUSES in ./queue.
    const [row] = await prisma.$queryRaw<
      { enquiries: bigint; staffTickets: bigint; overdueTickets: bigint; overdueInProgress: bigint }[]
    >`
      SELECT
        (SELECT count(*) FROM "public"."Lead" WHERE "status" = 'NEW') AS "enquiries",
        (SELECT count(*) FROM "public"."Ticket"
          WHERE "status"::text IN ('NEW','OPEN','ESCALATED')) AS "staffTickets",
        (SELECT count(*) FROM "public"."Ticket"
          WHERE "status"::text IN ('NEW','OPEN','ESCALATED','IN_PROGRESS') AND "slaDueAt" < ${now}) AS "overdueTickets",
        (SELECT count(*) FROM "public"."Ticket" WHERE "status" = 'IN_PROGRESS' AND "slaDueAt" < ${now}) AS "overdueInProgress"`;
    if (!row) throw new Error("Sidebar counts returned no row.");
    // Queue tickets = new/open/escalated, plus in-progress ones once overdue.
    return {
      enquiries: Number(row.enquiries),
      tickets: Number(row.staffTickets) + Number(row.overdueInProgress),
      overdueTickets: Number(row.overdueTickets),
    };
  });
}

/** Tables a per-day series may be drawn from. A fixed set, never input. */
export type SeriesTable = "Lead" | "Ticket" | "NewsletterSubscriber";

/**
 * One table per branch instead of interpolating the table name with
 * `Prisma.raw`. The raw marker is a `Sql` object from the Prisma namespace;
 * after a hot reload the client can come from a different module instance and
 * treats that object as a value, producing `FROM $1`. A literal table name in
 * each branch cannot be parameterised, and the table is a closed union anyway.
 */
export async function loadDailyCounts(
  table: SeriesTable,
  keys: string[]
): Promise<{ day: string; count: bigint }[]> {
  // A day before the first key, so London's offset cannot drop early rows.
  const since = new Date(Date.parse(`${keys[0]}T00:00:00Z`) - 86_400_000);
  switch (table) {
    case "Lead":
      return prisma.$queryRaw<{ day: string; count: bigint }[]>`
        SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/London', 'YYYY-MM-DD') AS day,
               count(*) AS count
        FROM "public"."Lead"
        WHERE "createdAt" >= ${since}
        GROUP BY 1`;
    case "Ticket":
      return prisma.$queryRaw<{ day: string; count: bigint }[]>`
        SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/London', 'YYYY-MM-DD') AS day,
               count(*) AS count
        FROM "public"."Ticket"
        WHERE "createdAt" >= ${since}
        GROUP BY 1`;
    case "NewsletterSubscriber":
      return prisma.$queryRaw<{ day: string; count: bigint }[]>`
        SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/London', 'YYYY-MM-DD') AS day,
               count(*) AS count
        FROM "public"."NewsletterSubscriber"
        WHERE "createdAt" >= ${since}
        GROUP BY 1`;
  }
}

export type TileData = {
  enquiries: { total: number; daily: DayCount[] };
  openTickets: { now: number; daily: DayCount[] };
  newsletter: { now: number; daily: DayCount[] };
  security: { score: number | null; history: number[] };
};

export function loadTiles(range: RangeDays, now: Date): Promise<Loaded<TileData>> {
  return load("Dashboard figures", async () => {
    const keys = londonDayKeys(range, now);
    const since = new Date(Date.parse(`${keys[0]}T00:00:00Z`) - 86_400_000);
    const [leadRows, ticketRows, subscriberRows, openTickets, subscribers, scans] = await Promise.all([
      loadDailyCounts("Lead", keys),
      loadDailyCounts("Ticket", keys),
      loadDailyCounts("NewsletterSubscriber", keys),
      prisma.ticket.count({ where: { status: { notIn: ["RESOLVED", "CLOSED"] } } }),
      prisma.newsletterSubscriber.count({ where: { status: "subscribed" } }),
      prisma.auditLog.findMany({
        where: { action: "SECURITY_SCAN_RUN", createdAt: { gte: since } },
        select: { metadata: true },
        // Newest first, so the cap keeps the latest scans (see scoreHistory).
        orderBy: { createdAt: "desc" },
        take: 90,
      }),
    ]);
    const enquiryDaily = fillDailySeries(leadRows, keys);
    const history = scoreHistory(scans.map((scan) => readScanResult(scan.metadata)?.score));
    return {
      enquiries: { total: enquiryDaily.reduce((sum, day) => sum + day.count, 0), daily: enquiryDaily },
      openTickets: { now: openTickets, daily: fillDailySeries(ticketRows, keys) },
      newsletter: { now: subscribers, daily: fillDailySeries(subscriberRows, keys) },
      security: { score: history.at(-1) ?? null, history },
    };
  });
}

/** Active client companies. Isolated so its failure cannot blank the other tiles. */
export function loadActiveClients(): Promise<Loaded<number>> {
  return load("Active clients", () => prisma.clientCompany.count({ where: { status: "active" } }));
}

/** Open tickets past their recorded SLA. One uncapped aggregate, not the queue page. */
export function loadOverdueTickets(now: Date): Promise<Loaded<number>> {
  return load("Overdue tickets", () =>
    prisma.ticket.count({
      where: {
        status: { in: [...OVERDUE_TICKET_STATUSES] },
        slaDueAt: { lt: now },
      },
    }),
  );
}

export type TicketPriorityCounts = PriorityCounts;

/** Open tickets grouped by the normalised priority buckets. One aggregate query. */
export function loadTicketPriorities(): Promise<Loaded<TicketPriorityCounts>> {
  return load("Ticket priorities", async () => {
    const rows = await prisma.ticket.groupBy({
      by: ["priority"],
      where: { status: { notIn: ["RESOLVED", "CLOSED"] } },
      _count: { _all: true },
    });
    return countPriorities(rows.map((row) => ({ priority: row.priority, count: row._count._all })));
  });
}

export type SecuritySummary = { ranAt: Date; score: number; highestSeverity: string | null };

/** The latest scan, or `data: null` when no scan has run yet. */
export function loadSecuritySummary(): Promise<Loaded<SecuritySummary | null>> {
  return load("Security summary", async () => {
    const latest = await prisma.auditLog.findFirst({
      where: { action: "SECURITY_SCAN_RUN" },
      orderBy: { createdAt: "desc" },
      select: { metadata: true, createdAt: true },
    });
    if (!latest) return null;
    // A scan that exists but cannot be read is a failure to read, shown as
    // "—", not "No scan has run yet".
    const result = readScanResult(latest.metadata);
    if (!result) throw new Error("The latest scan record could not be read.");
    const report = await buildAnalystReport(result);
    return { ranAt: latest.createdAt, score: result.score, highestSeverity: report.highestSeverity };
  });
}

/** Entity types written by content actions — what "the website changed" means. */
// The entity types content actions actually write (grep `entityType:` in lib/).
// A type listed here that nothing writes would never show; one written but
// missing would hide real edits.
const CONTENT_ENTITY_TYPES = [
  "CmsPage",
  "BlogPost",
  "LegalPage",
  "Service",
  "ServicePackage",
  "SiteSetting",
  "BrandAsset",
  "NavigationItem",
  "MediaAsset",
];

async function namesFor(userIds: (string | null)[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return new Map();
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } });
  return new Map(users.map((user) => [user.id, user.name?.trim() || user.email]));
}

const humanise = (action: string) => {
  const text = action.replace(/[_-]+/g, " ").toLowerCase().trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export type ActivityEntry = { id: string; action: string; who: string; when: Date };

export function loadWebsiteActivity(): Promise<Loaded<{ edits: { what: string; who: string; when: Date }[]; blogDrafts: number }>> {
  return load("Website activity", async () => {
    const [entries, blogDrafts] = await Promise.all([
      prisma.auditLog.findMany({
        where: { entityType: { in: CONTENT_ENTITY_TYPES } },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { action: true, userId: true, createdAt: true },
      }),
      prisma.blogPost.count({ where: { status: "DRAFT" } }),
    ]);
    const names = await namesFor(entries.map((entry) => entry.userId));
    return {
      edits: entries.map((entry) => ({
        what: humanise(entry.action),
        who: (entry.userId && names.get(entry.userId)) || "System",
        when: entry.createdAt,
      })),
      blogDrafts,
    };
  });
}

export function loadRecentActivity(): Promise<Loaded<ActivityEntry[]>> {
  return load("Recent activity", async () => {
    const entries = await prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { id: true, action: true, userId: true, createdAt: true },
    });
    const names = await namesFor(entries.map((entry) => entry.userId));
    return entries.map((entry) => ({
      id: entry.id,
      action: humanise(entry.action),
      who: (entry.userId && names.get(entry.userId)) || "System",
      when: entry.createdAt,
    }));
  });
}
