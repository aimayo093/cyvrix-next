import Link from "next/link";
import type { ReactNode } from "react";
import { formatDistanceToNow } from "date-fns";
import {
  Activity,
  AlertCircle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Bot,
  Building2,
  CheckCircle2,
  CircleUserRound,
  Clock3,
  FileText,
  Globe2,
  Inbox,
  Mail,
  MessageSquare,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { PRIORITY_BUCKETS, type PriorityBucket } from "@/lib/dashboard/priority";
import { loadRecentActivity, loadWebsiteActivity } from "@/lib/dashboard/loaders";
import { summarySentence, type QueueKind } from "@/lib/dashboard/queue";
import { halfPeriodChange, seriesTotal, type DayCount } from "@/lib/dashboard/series";
import { ageLabel, greeting, type RangeDays } from "@/lib/dashboard/time";
import {
  todayActiveClients,
  todayDrafts,
  todayOverdue,
  todayQueue,
  todaySecurity,
  todayTicketPriorities,
  todayTiles,
  todayTraffic,
  todayViewer,
} from "./data";
import { RefreshButton } from "./RefreshButton";

const number = (value: number | null | undefined) =>
  typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("en-GB") : "—";

const display = (value: number | null | undefined) =>
  typeof value === "number" && Number.isFinite(value) ? number(value) : "—";

function PanelError({ what }: { what: string }) {
  return (
    <p className="flex items-start gap-2 text-sm font-semibold text-[var(--admin-warning)]">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      {what} could not be read. Reload to try again.
    </p>
  );
}

function Sparkline({
  values,
  label,
  color = "var(--admin-chart-1)",
  fill = true,
}: {
  values: number[];
  label: string;
  color?: string;
  fill?: boolean;
}) {
  if (values.length === 0) return null;
  const width = 120;
  const height = 30;
  const max = Math.max(1, ...values);
  const min = Math.min(...values);
  const span = Math.max(1, max - min);
  const points = values.map((value, index) => {
    const x = values.length === 1 ? width / 2 : (index / (values.length - 1)) * width;
    const y = height - ((value - min) / span) * (height - 5) - 2.5;
    return [x, y] as const;
  });
  const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `0,${height} ${line} ${width},${height}`;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="mt-2 h-8 w-full" role="img" aria-label={label}>
      {fill && <polygon points={area} fill={color} opacity="0.1" />}
      <polyline
        points={line}
        fill="none"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        pathLength={1}
        className="admin-chart-line"
      />
    </svg>
  );
}

function ChangeLine({
  change,
  label,
  dark = false,
}: {
  change: number | null;
  label: string;
  dark?: boolean;
}) {
  if (change === null) return null;
  const Icon = change > 0 ? ArrowUpRight : change < 0 ? ArrowDownRight : Activity;
  return (
    <p
      className={`mt-1 inline-flex items-center gap-1 text-[10px] font-bold ${
        dark ? "text-[var(--admin-sidebar-muted)]" : "text-[var(--admin-muted)]"
      }`}
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
      {change > 0 ? "+" : ""}
      {change}%
      <span className="font-semibold opacity-80">{label}</span>
    </p>
  );
}

const QUEUE_STYLE: Record<QueueKind, { label: string; className: string }> = {
  overdue: { label: "Overdue", className: "admin-chip-danger" },
  follow_up: { label: "Follow up", className: "admin-chip-warning" },
  ticket: { label: "Ticket", className: "admin-chip-info" },
  enquiry: { label: "Enquiry", className: "admin-chip-accent" },
};

export async function DashboardHeader() {
  const [viewer, queue] = await Promise.all([todayViewer(), todayQueue()]);
  const now = new Date();
  const date = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Europe/London",
  }).format(now);
  const summary = queue.ok ? summarySentence(queue.data, now) : "The work queue could not be read.";

  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="admin-eyebrow">{date}</p>
        <h1 className="admin-title mt-1">Operations dashboard</h1>
        <p className="admin-subtitle mt-1 max-w-2xl">
          {greeting(now, viewer.name)}{viewer.name ? "." : ""} {summary}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <RefreshButton />
        <span className="admin-pill">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--admin-success)]" aria-hidden="true" />
          Workspace snapshot
        </span>
      </div>
    </header>
  );
}

type HeroNode = { label: string; value: number | null; note: string; attention?: boolean };

function networkPoint(label: string, value: number | null, note: string, attention = false): HeroNode {
  return { label, value, note, attention };
}

function NetworkGraph({ nodes }: { nodes: HeroNode[] }) {
  const positions = [
    { x: 120, y: 45 },
    { x: 90, y: 120 },
    { x: 120, y: 195 },
    { x: 780, y: 45 },
    { x: 810, y: 120 },
    { x: 780, y: 195 },
  ];
  const centre = { x: 450, y: 120 };
  const summary = nodes
    .map((node) => `${node.label}: ${node.value === null ? "unavailable" : node.value}`)
    .join(". ");

  return (
    <div className="relative">
      <svg
        viewBox="0 0 900 240"
        preserveAspectRatio="xMidYMid meet"
        className="h-[240px] w-full"
        role="img"
        aria-label={`Service topology. ${summary}.`}
      >
        <circle cx={centre.x} cy={centre.y} r="72" fill="none" stroke="var(--admin-sidebar-text)" strokeOpacity="0.08" />
        <circle cx={centre.x} cy={centre.y} r="48" fill="none" stroke="var(--admin-accent)" strokeOpacity="0.18" />
        {nodes.map((node, index) => {
          const position = positions[index] ?? positions[0];
          const midX = (centre.x + position.x) / 2;
          const midY = (centre.y + position.y) / 2 - (index % 2 === 0 ? 26 : 16);
          return (
            <path
              key={`path-${node.label}`}
              d={`M ${centre.x} ${centre.y} Q ${midX} ${midY} ${position.x} ${position.y}`}
              fill="none"
              stroke={node.attention ? "var(--admin-accent)" : "var(--admin-sidebar-muted)"}
              strokeWidth={node.attention ? 1.7 : 1.1}
              className="admin-network-path"
            />
          );
        })}

        <circle cx={centre.x} cy={centre.y} r="27" fill="var(--admin-accent)" />
        <circle cx={centre.x} cy={centre.y} r="39" fill="none" stroke="var(--admin-accent)" strokeOpacity="0.24" />
        <text x={centre.x} y={centre.y + 3} textAnchor="middle" fontSize="10" fontWeight="900" fill="var(--admin-accent-contrast)">
          CYVRIX
        </text>

        {nodes.map((node, index) => {
          const position = positions[index] ?? positions[0];
          return (
            <g key={node.label}>
              <circle
                cx={position.x}
                cy={position.y}
                r={node.attention ? 11 : 8}
                fill={node.attention ? "var(--admin-accent)" : "var(--admin-sidebar-text)"}
                fillOpacity={node.attention ? 1 : 0.72}
                stroke="var(--admin-sidebar)"
                strokeWidth="2"
                className={node.attention ? "admin-pulse-node" : undefined}
              />
              <text
                x={position.x}
                y={position.y - 15}
                textAnchor="middle"
                fontSize="18"
                fontWeight="900"
                fill={node.attention ? "var(--admin-accent)" : "var(--admin-sidebar-text)"}
              >
                {display(node.value)}
              </text>
              <text x={position.x} y={position.y + 24} textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--admin-sidebar-muted)">
                {node.label}
              </text>
            </g>
          );
        })}
      </svg>
      <ul className="sr-only">
        {nodes.map((node) => (
          <li key={node.label}>
            {node.label}: {node.value === null ? "unavailable" : node.value}. {node.note}.
          </li>
        ))}
      </ul>
    </div>
  );
}

function HeroStat({ label, value, note, href }: { label: string; value: number | null; note: string; href?: string }) {
  const body = (
    <>
      <p className="text-[9px] font-black uppercase tracking-[0.16em] text-[var(--admin-sidebar-muted)]">{label}</p>
      <p className="mt-1 font-outfit text-3xl font-black tabular-nums leading-none text-[var(--admin-sidebar-text)]">
        {display(value)}
      </p>
      <p className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-[var(--admin-sidebar-muted)]">
        {note}
        {href && <ArrowUpRight className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />}
      </p>
    </>
  );
  if (!href) return <div className="min-w-0">{body}</div>;
  return (
    <Link
      href={href}
      className="group min-w-0 rounded-xl transition-colors hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)]"
    >
      {body}
    </Link>
  );
}

export async function OperationsHero({ range, reviewHref }: { range: RangeDays; reviewHref: string }) {
  const viewer = await todayViewer();
  const [clients, overdueResult, tiles, traffic, security, drafts] = await Promise.all([
    todayActiveClients(),
    todayOverdue(),
    todayTiles(range),
    todayTraffic(range),
    viewer.canSeeSecurity ? todaySecurity() : Promise.resolve(null),
    todayDrafts(),
  ]);
  const data = tiles.ok ? tiles.data : null;
  const activeClients = clients.ok ? clients.data : null;
  const newEnquiries = data?.enquiries.total ?? null;
  const openTickets = data?.openTickets.now ?? null;
  const overdue = overdueResult.ok ? overdueResult.data : null;
  const securityReadable = viewer.canSeeSecurity && security?.ok === true;
  const securityData = securityReadable ? security.data : null;
  const securityScore = securityData?.score ?? null;
  const visitors = traffic.state === "ok" ? traffic.traffic.visitors : null;
  const draftCount = drafts;
  const attention = overdue !== null && overdue > 0;

  const nodes = [
    networkPoint("Enquiries", newEnquiries, "New enquiries", false),
    networkPoint("Clients", activeClients, "Active clients", false),
    networkPoint("Tickets", openTickets, "Open tickets", attention),
    networkPoint(
      "Security",
      securityScore,
      !viewer.canSeeSecurity ? "Restricted" : securityData ? "Latest score" : securityReadable ? "No scan yet" : "Could not be read",
      securityScore !== null && securityScore < 85,
    ),
    networkPoint("Website", visitors, "Visitors", false),
    networkPoint(
      "AI drafts",
      draftCount,
      draftCount === null ? "Could not be read" : "Waiting for review",
      false,
    ),
  ];

  return (
    <section className="admin-card-dark relative overflow-hidden p-5 sm:p-6" aria-labelledby="operations-hero-heading">
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.18]"
        style={{
          backgroundImage:
            "radial-gradient(circle at 1px 1px, color-mix(in srgb, var(--admin-sidebar-text) 32%, transparent) 1px, transparent 0)",
          backgroundSize: "18px 18px",
        }}
        aria-hidden="true"
      />
      <div className="relative">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="admin-eyebrow text-[var(--admin-sidebar-muted)]">Operations intelligence</p>
            <h2
              id="operations-hero-heading"
              className="mt-1 font-outfit text-2xl font-black tracking-[-0.03em] text-[var(--admin-sidebar-text)]"
            >
              Network and service overview
            </h2>
            <p className="mt-1 max-w-xl text-xs font-medium leading-relaxed text-[var(--admin-sidebar-muted)]">
              A current view of the client book, service queue, security posture, website and AI review queue.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {viewer.canSeeSecurity && (
              <span className="admin-chip border border-white/10 bg-white/[0.06] text-[var(--admin-sidebar-text)]">
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                Security {display(securityScore)}
              </span>
            )}
            <span className="admin-chip border border-white/10 bg-white/[0.06] text-[var(--admin-sidebar-text)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--admin-accent)]" aria-hidden="true" />
              Last {range} days
            </span>
          </div>
        </div>

        <div className="mt-4 hidden sm:block">
          <NetworkGraph nodes={nodes} />
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 border-t border-white/10 pt-4 sm:grid-cols-3 sm:divide-x sm:divide-white/10">
          <HeroStat
            label="Active clients"
            value={activeClients}
            note={clients.ok ? "Client book" : "Could not be read"}
            href="/admin/client-management"
          />
          <div className="sm:pl-5">
            <HeroStat
              label="Open tickets"
              value={openTickets}
              note={data ? `${seriesTotal(data.openTickets.daily)} opened · ${overdue ?? "—"} overdue` : "Could not be read"}
              href="/admin/ticket-management"
            />
          </div>
          <div className="sm:pl-5">
            <HeroStat
              label="Overdue"
              value={overdue}
              note={overdue === null ? "Could not be read" : attention ? "Needs attention today" : "Nothing overdue"}
              href={reviewHref}
            />
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          <Link href={reviewHref} className="admin-button admin-button-primary">
            Review work
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          {viewer.canSeeSecurity && (
            <Link href="/admin/security-center" className="admin-button admin-button-secondary">
              Security Centre
            </Link>
          )}
          <Link href="/admin/ai-drafts" className="admin-button admin-button-secondary">
            AI drafts{draftCount ? ` · ${draftCount}` : ""}
          </Link>
          <p className="ml-auto hidden text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--admin-sidebar-muted)] sm:block">
            Request-time workspace data
          </p>
        </div>
      </div>
    </section>
  );
}

function MetricCard({
  label,
  value,
  series,
  note,
  href,
  icon: Icon,
  tone = "light",
  index,
  trendLabel,
  status,
  change,
  changeLabel,
}: {
  label: string;
  value: number | null;
  series: number[];
  note: ReactNode;
  href?: string;
  icon: LucideIcon;
  tone?: "light" | "dark";
  index: number;
  trendLabel: string;
  status: string;
  change: number | null;
  changeLabel: string;
}) {
  const dark = tone === "dark";
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span
          className={`flex h-9 w-9 items-center justify-center rounded-xl ${
            dark ? "bg-white/10 text-[var(--admin-accent)]" : "bg-[var(--admin-surface-2)] text-[var(--admin-accent)]"
          }`}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <span
          className={`admin-chip ${
            dark ? "border border-white/10 bg-white/[0.06] text-[var(--admin-sidebar-text)]" : "admin-chip-sage"
          }`}
        >
          {status}
        </span>
      </div>
      <p
        className={`mt-3 text-[10px] font-black uppercase tracking-[0.14em] ${
          dark ? "text-[var(--admin-sidebar-muted)]" : "text-[var(--admin-muted)]"
        }`}
      >
        {label}
      </p>
      <p
        className={`mt-1 font-outfit text-3xl font-black tabular-nums leading-none ${
          dark ? "text-[var(--admin-sidebar-text)]" : "text-[var(--admin-text)]"
        }`}
      >
        {display(value)}
      </p>
      <ChangeLine change={change} label={changeLabel} dark={dark} />
      <Sparkline values={series} label={trendLabel} color={dark ? "var(--admin-accent)" : "var(--admin-chart-1)"} />
      <p
        className={`mt-auto pt-1 text-[10px] font-semibold leading-snug ${
          dark ? "text-[var(--admin-sidebar-muted)]" : "text-[var(--admin-muted)]"
        }`}
      >
        {note}
      </p>
    </>
  );
  const className = `${dark ? "admin-card-dark" : "admin-card"} admin-card-pad admin-rise flex min-h-[196px] flex-col transition-transform hover:-translate-y-0.5`;
  const style = { animationDelay: `${index * 45}ms` };
  if (!href) return <div className={className} style={style}>{body}</div>;
  return (
    <Link
      href={href}
      className={`${className} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)]`}
      style={style}
    >
      {body}
    </Link>
  );
}

export async function MetricGrid({ range }: { range: RangeDays }) {
  const [tiles, traffic, viewer, overdueResult, drafts] = await Promise.all([
    todayTiles(range),
    todayTraffic(range),
    todayViewer(),
    todayOverdue(),
    todayDrafts(),
  ]);
  const data = tiles.ok ? tiles.data : null;
  const overdue = overdueResult.ok ? overdueResult.data : null;
  const trafficNote =
    traffic.state === "not_configured"
      ? "Vercel Analytics is not connected"
      : traffic.state === "unavailable"
        ? "Vercel Analytics is unavailable"
        : traffic.traffic.availableDays === 0
          ? "No visits recorded yet"
          : `Vercel Analytics · ${traffic.traffic.availableDays} days available`;
  const securityHistory = data?.security.history ?? [];
  const previousScore = securityHistory.length > 1 ? securityHistory[securityHistory.length - 2] : null;
  const scoreChange =
    data?.security.score != null && previousScore != null && previousScore !== 0
      ? Math.round(((data.security.score - previousScore) / previousScore) * 100)
      : null;

  return (
    <div className="grid content-start grid-cols-1 gap-[var(--admin-gap)] sm:grid-cols-2">
      <MetricCard
        label="New enquiries"
        value={data?.enquiries.total ?? null}
        series={data ? data.enquiries.daily.map((day) => day.count) : []}
        note={data ? `Last ${range} days` : "Could not be read"}
        href="/admin/leads-crm"
        icon={Inbox}
        index={0}
        trendLabel={`Enquiries per day over ${range} days`}
        status="Period"
        change={data ? halfPeriodChange(data.enquiries.daily.map((day) => day.count)) : null}
        changeLabel="vs first half"
      />
      <MetricCard
        label="Open tickets"
        value={data?.openTickets.now ?? null}
        series={data ? data.openTickets.daily.map((day) => day.count) : []}
        note={data ? `${seriesTotal(data.openTickets.daily)} opened · ${overdue ?? "—"} overdue` : "Could not be read"}
        href="/admin/ticket-management"
        icon={MessageSquare}
        index={1}
        trendLabel={`Tickets opened per day over ${range} days`}
        status="Now"
        change={null}
        changeLabel=""
      />
      {viewer.canSeeSecurity ? (
        <MetricCard
          label="Security score"
          value={data?.security.score ?? null}
          series={securityHistory.length > 1 ? securityHistory : []}
          note={!data ? "Could not be read" : data.security.score === null ? "No scan in this period" : "Latest completed scan"}
          href="/admin/security-center"
          icon={ShieldCheck}
          tone="dark"
          index={2}
          trendLabel={`Security score of each scan over ${range} days`}
          status="Latest"
          change={scoreChange}
          changeLabel="vs previous scan"
        />
      ) : (
        <MetricCard
          label="AI drafts"
          value={drafts}
          series={[]}
          note={drafts === null ? "Could not be read" : "Waiting for review"}
          href="/admin/ai-drafts"
          icon={Sparkles}
          tone="dark"
          index={2}
          trendLabel="AI drafts waiting for review"
          status="Review"
          change={null}
          changeLabel=""
        />
      )}
      <MetricCard
        label="Website visitors"
        value={traffic.state === "ok" ? traffic.traffic.visitors : null}
        series={traffic.state === "ok" ? traffic.traffic.daily.map((day) => day.count) : []}
        note={trafficNote}
        href={`/admin?range=${range}&focus=website`}
        icon={Globe2}
        index={3}
        trendLabel={`Website visitors per day over ${range} days`}
        status="Analytics"
        change={traffic.state === "ok" ? halfPeriodChange(traffic.traffic.daily.map((day) => day.count)) : null}
        changeLabel="vs first half"
      />
    </div>
  );
}

export async function WorkQueuePanel({ limit = 8 }: { limit?: number }) {
  const queue = await todayQueue();
  return (
    <section id="needs-you" aria-labelledby="queue-heading" className="admin-card admin-card-pad">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="admin-eyebrow">Work queue</p>
          <h2 id="queue-heading" className="mt-1 font-outfit text-xl font-black tracking-[-0.02em] text-[var(--admin-text)]">
            Needs you
          </h2>
        </div>
        {queue.ok && (
          <span className="admin-chip admin-chip-accent">
            {queue.data.length > limit ? `Showing ${limit} of ${queue.data.length}` : `${queue.data.length} waiting`}
          </span>
        )}
      </div>
      {!queue.ok ? (
        <div className="mt-4">
          <PanelError what="The work queue" />
        </div>
      ) : queue.data.length === 0 ? (
        <p className="mt-5 flex items-center gap-2 py-4 text-sm font-semibold text-[var(--admin-success)]">
          <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          Nothing is waiting on you.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-[var(--admin-border)]/60">
          {queue.data.slice(0, limit).map((item) => (
            <li key={item.key}>
              <Link
                href={item.href}
                className="flex min-h-11 items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-[var(--admin-surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)]"
              >
                <span className={`admin-chip ${QUEUE_STYLE[item.kind].className}`}>{QUEUE_STYLE[item.kind].label}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-[var(--admin-text)]">{item.title}</span>
                  {item.detail && <span className="block truncate text-xs font-medium text-[var(--admin-muted)]">{item.detail}</span>}
                </span>
                <span className="shrink-0 text-[10px] font-bold tabular-nums text-[var(--admin-muted)]">{ageLabel(item.since, new Date())}</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--admin-muted)]" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap gap-4 border-t border-[var(--admin-border)]/60 pt-3 text-xs font-bold">
        <Link href="/admin/leads-crm" className="text-[var(--admin-accent-strong)] hover:underline">
          All enquiries
        </Link>
        <Link href="/admin/ticket-management" className="text-[var(--admin-accent-strong)] hover:underline">
          All tickets
        </Link>
        <Link href="/admin/ai-drafts" className="ml-auto inline-flex items-center gap-1 text-[var(--admin-muted)] hover:text-[var(--admin-text)]">
          Review drafts <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

function PulseRow({
  icon: Icon,
  label,
  value,
  note,
  href,
  tone = "info",
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  note: string;
  href?: string;
  tone?: "success" | "warning" | "danger" | "info" | "accent";
}) {
  const chip = `admin-chip-${tone}`;
  const body = (
    <>
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${chip}`}>
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-black text-[var(--admin-text)]">{label}</span>
        <span className="block truncate text-[11px] font-medium text-[var(--admin-muted)]">{note}</span>
      </span>
      <span className="shrink-0 font-outfit text-sm font-black tabular-nums text-[var(--admin-text)]">{value}</span>
    </>
  );
  if (!href) return <div className="flex items-center gap-2.5 py-2">{body}</div>;
  return (
    <Link
      href={href}
      className="flex items-center gap-2.5 rounded-xl py-2 transition-colors hover:bg-[var(--admin-surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)]"
    >
      {body}
    </Link>
  );
}

export async function OperationalPulse({ range }: { range: RangeDays }) {
  const viewer = await todayViewer();
  const [security, drafts, traffic, tiles, activity, clients] = await Promise.all([
    viewer.canSeeSecurity ? todaySecurity() : Promise.resolve(null),
    todayDrafts(),
    todayTraffic(range),
    todayTiles(range),
    loadWebsiteActivity(),
    todayActiveClients(),
  ]);
  const data = tiles.ok ? tiles.data : null;
  const securityReadable = viewer.canSeeSecurity && security?.ok === true;
  const securityData = securityReadable ? security.data : null;
  const score = securityData?.score ?? null;
  const highest = securityData?.highestSeverity ?? null;
  const urgent = highest === "critical" || highest === "high";
  const securityTone: "success" | "warning" | "danger" | "info" = !securityReadable
    ? "warning"
    : urgent
      ? "danger"
      : highest === "medium"
        ? "warning"
        : securityData
          ? "success"
          : "info";
  const securityNote = !securityReadable
    ? "Security could not be read"
    : securityData
      ? `Scanned ${formatDistanceToNow(securityData.ranAt, { addSuffix: true })}${highest ? ` · highest ${highest}` : " · no open findings"}`
      : "No scan yet";
  const visitors = traffic.state === "ok" ? traffic.traffic.visitors : null;
  const blogDrafts = activity.ok ? activity.data.blogDrafts : null;

  return (
    <section aria-labelledby="pulse-heading" className="admin-card admin-card-pad">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="admin-eyebrow">Operations pulse</p>
          <h2 id="pulse-heading" className="mt-1 font-outfit text-xl font-black tracking-[-0.02em] text-[var(--admin-text)]">
            Business pulse
          </h2>
        </div>
        <span className="admin-pill">
          <Activity className="h-3 w-3" aria-hidden="true" />
          Snapshot
        </span>
      </div>
      <div className="mt-3 divide-y divide-[var(--admin-border)]/60">
        {viewer.canSeeSecurity && (
          <PulseRow
            icon={urgent || highest === "medium" ? ShieldAlert : ShieldCheck}
            label="Security"
            value={score === null ? "—" : String(score)}
            note={securityNote}
            href="/admin/security-center"
            tone={securityTone}
          />
        )}
        <PulseRow
          icon={Building2}
          label="Clients"
          value={clients.ok ? number(clients.data) : "—"}
          note={clients.ok ? "Active client book" : "Could not be read"}
          href="/admin/client-management"
          tone="info"
        />
        <PulseRow
          icon={Bot}
          label="AI drafts"
          value={drafts === null ? "—" : String(drafts)}
          note={drafts === null ? "Could not be read" : "Waiting for review"}
          href="/admin/ai-drafts"
          tone="accent"
        />
        <PulseRow
          icon={Globe2}
          label="Website"
          value={visitors === null ? "—" : number(visitors)}
          note={
            traffic.state === "ok"
              ? `Visitors · last ${range} days`
              : traffic.state === "not_configured"
                ? "Analytics not connected"
                : "Analytics unavailable"
          }
          href={`/admin?range=${range}&focus=website`}
          tone="info"
        />
        <PulseRow
          icon={Mail}
          label="Newsletter"
          value={data?.newsletter.now == null ? "—" : number(data.newsletter.now)}
          note="Subscribed now"
          href="/admin/email"
          tone="success"
        />
        <PulseRow
          icon={FileText}
          label="Content"
          value={blogDrafts === null ? "—" : String(blogDrafts)}
          note={blogDrafts === null ? "Could not be read" : "Unpublished blog drafts"}
          href="/admin/blog-and-insights"
          tone="warning"
        />
      </div>
    </section>
  );
}

export async function WebsiteFocus({ range }: { range: RangeDays }) {
  const [activity, traffic, drafts, tiles] = await Promise.all([
    loadWebsiteActivity(),
    todayTraffic(range),
    todayDrafts(),
    todayTiles(range),
  ]);
  const data = tiles.ok ? tiles.data : null;
  const trafficNote =
    traffic.state === "ok"
      ? `Last ${range} days`
      : traffic.state === "not_configured"
        ? "Analytics not connected"
        : "Analytics unavailable";
  return (
    <section aria-labelledby="website-heading" className="admin-card admin-card-pad">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="admin-eyebrow">Website & content</p>
          <h2 id="website-heading" className="mt-1 font-outfit text-xl font-black tracking-[-0.02em] text-[var(--admin-text)]">
            What visitors are doing
          </h2>
          <p className="mt-1 text-xs font-medium text-[var(--admin-muted)]">
            Traffic, top pages, content drafts and the review queue.
          </p>
        </div>
        {drafts !== null && (
          <Link href="/admin/ai-drafts" className="admin-button admin-button-quiet">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            {drafts} AI drafts
          </Link>
        )}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-[var(--admin-surface-2)] p-4">
          <p className="admin-eyebrow">Visitors</p>
          <p className="mt-1 font-outfit text-2xl font-black tabular-nums text-[var(--admin-text)]">
            {display(traffic.state === "ok" ? traffic.traffic.visitors : null)}
          </p>
          <p className="mt-1 text-[11px] font-semibold text-[var(--admin-muted)]">{trafficNote}</p>
        </div>
        <div className="rounded-2xl bg-[var(--admin-surface-2)] p-4">
          <p className="admin-eyebrow">Page views</p>
          <p className="mt-1 font-outfit text-2xl font-black tabular-nums text-[var(--admin-text)]">
            {display(traffic.state === "ok" ? traffic.traffic.pageviews : null)}
          </p>
          <p className="mt-1 text-[11px] font-semibold text-[var(--admin-muted)]">{trafficNote}</p>
        </div>
        <div className="rounded-2xl bg-[var(--admin-surface-2)] p-4">
          <p className="admin-eyebrow">Blog drafts</p>
          <p className="mt-1 font-outfit text-2xl font-black tabular-nums text-[var(--admin-text)]">
            {display(activity.ok ? activity.data.blogDrafts : null)}
          </p>
          <p className="mt-1 text-[11px] font-semibold text-[var(--admin-muted)]">
            {activity.ok ? "Not published" : "Could not be read"}
          </p>
        </div>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.12em] text-[var(--admin-muted)]">Top pages</p>
          {traffic.state === "ok" && traffic.traffic.topPages && traffic.traffic.topPages.length > 0 ? (
            <ol className="mt-2 space-y-1.5">
              {traffic.traffic.topPages.map((page) => (
                <li key={page.path} className="flex items-center justify-between gap-3 text-xs">
                  <span className="truncate font-mono text-[var(--admin-text)]">{page.path}</span>
                  <span className="shrink-0 font-bold tabular-nums text-[var(--admin-muted)]">
                    {page.pageviews.toLocaleString("en-GB")} views
                  </span>
                </li>
              ))}
            </ol>
          ) : traffic.state !== "ok" ? (
            <p className="mt-2 text-xs font-semibold text-[var(--admin-muted)]">
              {traffic.state === "not_configured" ? "Analytics is not connected." : "Analytics is unavailable."}
            </p>
          ) : (
            <p className="mt-2 text-xs font-semibold text-[var(--admin-muted)]">No page data available.</p>
          )}
        </div>
        <div>
          <p className="text-xs font-black uppercase tracking-[0.12em] text-[var(--admin-muted)]">Recent content changes</p>
          {activity.ok && activity.data.edits.length > 0 ? (
            <ul className="mt-2 space-y-2">
              {activity.data.edits.slice(0, 5).map((edit, index) => (
                <li key={`${edit.what}-${index}`} className="text-xs">
                  <span className="block truncate font-bold text-[var(--admin-text)]">{edit.what}</span>
                  <span className="block text-[var(--admin-muted)]">
                    {edit.who} · {formatDistanceToNow(edit.when, { addSuffix: true })}
                  </span>
                </li>
              ))}
            </ul>
          ) : !activity.ok ? (
            <div className="mt-2">
              <PanelError what="Recent content changes" />
            </div>
          ) : (
            <p className="mt-2 text-xs font-semibold text-[var(--admin-muted)]">No content changes recorded yet.</p>
          )}
        </div>
      </div>
      {data && (
        <p className="mt-4 border-t border-[var(--admin-border)]/60 pt-3 text-[11px] font-semibold text-[var(--admin-muted)]">
          Newsletter: {number(data.newsletter.now)} subscribed · Open tickets: {number(data.openTickets.now)}
        </p>
      )}
    </section>
  );
}

const PRIORITY_CHIP: Record<PriorityBucket, string> = {
  CRITICAL: "admin-chip-danger",
  HIGH: "admin-chip-warning",
  MEDIUM: "admin-chip-info",
  LOW: "admin-chip-sage",
};

function BarChart({
  enquiries,
  tickets,
  range,
}: {
  enquiries: DayCount[];
  tickets: DayCount[];
  range: RangeDays;
}) {
  const width = 760;
  const height = 226;
  const left = 6;
  const right = 6;
  const top = 12;
  const bottom = 26;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const max = Math.max(1, ...tickets.map((day) => day.count), ...enquiries.map((day) => day.count));
  const group = plotWidth / Math.max(1, tickets.length);
  const barWidth = Math.max(2, group * 0.28);
  const gap = Math.max(1, group * 0.08);
  const totalTickets = seriesTotal(tickets);
  const totalEnquiries = seriesTotal(enquiries);
  const busiest = Math.max(0, ...tickets.map((day) => day.count), ...enquiries.map((day) => day.count));
  const middle = tickets[Math.floor(tickets.length / 2)];
  const last = tickets[tickets.length - 1];

  return (
    <div className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        className="h-auto w-full min-w-[520px]"
        role="img"
        aria-label={`${totalTickets} tickets opened and ${totalEnquiries} enquiries received over the last ${range} days. ${
          busiest === 0 ? "No activity in the period." : `Busiest day had ${busiest}.`
        }`}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((fraction) => (
          <line
            key={fraction}
            x1={left}
            y1={top + plotHeight - fraction * plotHeight}
            x2={width - right}
            y2={top + plotHeight - fraction * plotHeight}
            stroke="var(--admin-border)"
            strokeOpacity="0.65"
            strokeDasharray="2 6"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {tickets.map((day, index) => {
          const ticketHeight = (day.count / max) * plotHeight;
          const enquiryHeight = ((enquiries[index]?.count ?? 0) / max) * plotHeight;
          const x = left + index * group + Math.max(0, (group - (barWidth * 2 + gap)) / 2);
          return (
            <g key={day.day}>
              <rect
                x={x}
                y={top + plotHeight - ticketHeight}
                width={barWidth}
                height={Math.max(0, ticketHeight)}
                rx="2"
                fill="var(--admin-chart-1)"
                className="admin-chart-bar"
                style={{ animationDelay: `${index * 5}ms` }}
              >
                <title>{`${day.day}: ${day.count} tickets opened`}</title>
              </rect>
              <rect
                x={x + barWidth + gap}
                y={top + plotHeight - enquiryHeight}
                width={barWidth}
                height={Math.max(0, enquiryHeight)}
                rx="2"
                fill="var(--admin-chart-2)"
                className="admin-chart-bar"
                style={{ animationDelay: `${index * 5 + 30}ms` }}
              >
                <title>{`${day.day}: ${enquiries[index]?.count ?? 0} enquiries`}</title>
              </rect>
            </g>
          );
        })}
        <text x={left} y={height - 6} fontSize="10" fill="var(--admin-muted)">
          {dayLabel(tickets[0]?.day)}
        </text>
        <text x={width / 2} y={height - 6} textAnchor="middle" fontSize="10" fill="var(--admin-muted)">
          {dayLabel(middle?.day)}
        </text>
        <text x={width - right} y={height - 6} textAnchor="end" fontSize="10" fill="var(--admin-muted)">
          {dayLabel(last?.day)}
        </text>
      </svg>
    </div>
  );
}

export async function ServicePerformance({ range }: { range: RangeDays }) {
  const [tiles, overdueResult, priorities] = await Promise.all([
    todayTiles(range),
    todayOverdue(),
    todayTicketPriorities(),
  ]);
  if (!tiles.ok) {
    return (
      <section className="admin-card admin-card-pad">
        <p className="admin-eyebrow">Service desk</p>
        <h2 className="mt-1 font-outfit text-xl font-black text-[var(--admin-text)]">Service performance</h2>
        <div className="mt-4">
          <PanelError what="The daily service figures" />
        </div>
      </section>
    );
  }
  const enquiries = tiles.data.enquiries.daily;
  const tickets = tiles.data.openTickets.daily;
  const totalTickets = seriesTotal(tickets);
  const totalEnquiries = seriesTotal(enquiries);
  const overdue = overdueResult.ok ? overdueResult.data : null;
  const priorityCounts = priorities.ok ? priorities.data : null;

  return (
    <section aria-labelledby="service-heading" className="admin-card admin-card-pad">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="admin-eyebrow">Service desk</p>
          <h2 id="service-heading" className="mt-1 font-outfit text-xl font-black tracking-[-0.02em] text-[var(--admin-text)]">
            Service performance
          </h2>
          <p className="mt-1 text-xs font-medium text-[var(--admin-muted)]">
            Tickets opened and enquiries received, with the current queue.
          </p>
        </div>
        <p className="flex items-center gap-3 text-[10px] font-black uppercase tracking-[0.1em] text-[var(--admin-muted)]">
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-4 rounded-full bg-[var(--admin-chart-1)]" aria-hidden="true" /> Tickets
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-4 rounded-full bg-[var(--admin-chart-2)]" aria-hidden="true" /> Enquiries
          </span>
        </p>
      </div>

      <div className="mt-3">
        {totalTickets + totalEnquiries === 0 ? (
          <div className="flex min-h-48 items-center justify-center rounded-xl border border-dashed border-[var(--admin-border)]">
            <p className="text-sm font-semibold text-[var(--admin-muted)]">No tickets or enquiries in this period.</p>
          </div>
        ) : (
          <BarChart enquiries={enquiries} tickets={tickets} range={range} />
        )}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: "Open now", value: tiles.data.openTickets.now, note: "Staff queue" },
          { label: "Overdue", value: overdue, note: overdue === null ? "Could not be read" : overdue === 0 ? "Nothing overdue" : "Needs attention" },
          { label: "Tickets opened", value: totalTickets, note: `Last ${range} days` },
          { label: "Enquiries", value: totalEnquiries, note: `Last ${range} days` },
        ].map((item) => (
          <div key={item.label} className="rounded-xl bg-[var(--admin-surface-2)] px-3 py-2.5">
            <p className="text-[9px] font-black uppercase tracking-[0.14em] text-[var(--admin-muted)]">{item.label}</p>
            <p className="mt-1 font-outfit text-xl font-black tabular-nums text-[var(--admin-text)]">{display(item.value)}</p>
            <p className="mt-0.5 text-[10px] font-semibold text-[var(--admin-muted)]">{item.note}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--admin-border)]/60 pt-3">
        <span className="text-[9px] font-black uppercase tracking-[0.14em] text-[var(--admin-muted)]">Open by priority</span>
        {priorityCounts ? (
          PRIORITY_BUCKETS.map((priority) => (
            <span
              key={priority}
              className={`admin-chip ${PRIORITY_CHIP[priority]}`}
              title={priority === "MEDIUM" ? "Includes tickets recorded as STANDARD or NORMAL" : undefined}
            >
              {priority} {priorityCounts[priority] ?? 0}
            </span>
          ))
        ) : (
          <span className="text-[11px] font-semibold text-[var(--admin-muted)]">Priority breakdown could not be read.</span>
        )}
        <Link href="/admin/ticket-management" className="ml-auto inline-flex items-center gap-1 text-xs font-bold text-[var(--admin-accent-strong)] hover:underline">
          Open tickets <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

function activityIcon(action: string): LucideIcon {
  const value = action.toLowerCase();
  if (value.includes("security")) return ShieldCheck;
  if (value.includes("ticket")) return MessageSquare;
  if (value.includes("lead") || value.includes("enquir")) return Inbox;
  if (value.includes("blog") || value.includes("page") || value.includes("content")) return FileText;
  if (value.includes("user") || value.includes("auth") || value.includes("profile")) return CircleUserRound;
  return Clock3;
}

export async function ActivityPanel() {
  const activity = await loadRecentActivity();
  return (
    <section aria-labelledby="activity-heading" className="admin-card admin-card-pad">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="admin-eyebrow">Audit trail</p>
          <h2 id="activity-heading" className="mt-1 font-outfit text-xl font-black tracking-[-0.02em] text-[var(--admin-text)]">
            Recent activity
          </h2>
        </div>
        <Link href="/admin/audit-logs" className="text-xs font-bold text-[var(--admin-accent-strong)] hover:underline">
          Audit log
        </Link>
      </div>
      {!activity.ok ? (
        <div className="mt-3">
          <PanelError what="Recent activity" />
        </div>
      ) : activity.data.length === 0 ? (
        <p className="mt-4 text-sm font-semibold text-[var(--admin-muted)]">No activity recorded yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-[var(--admin-border)]/60">
          {activity.data.slice(0, 7).map((entry) => {
            const Icon = activityIcon(entry.action);
            return (
              <li key={entry.id} className="flex items-start gap-2.5 py-2.5">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--admin-surface-2)] text-[var(--admin-muted)]">
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-bold text-[var(--admin-text)]">{entry.action}</span>
                  <span className="block text-[10px] font-medium text-[var(--admin-muted)]">{entry.who}</span>
                </span>
                <span className="shrink-0 text-[10px] font-semibold text-[var(--admin-muted)]">
                  {formatDistanceToNow(entry.when, { addSuffix: true })}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function dayLabel(key: string | undefined): string {
  if (!key) return "";
  return new Date(`${key}T12:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}
