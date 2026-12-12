import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Clock3,
  FileText,
  Globe2,
  Inbox,
  Mail,
  MessageSquare,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { loadRecentActivity, loadWebsiteActivity } from "@/lib/dashboard/loaders";
import { summarySentence, type QueueKind } from "@/lib/dashboard/queue";
import { seriesTotal, type DayCount } from "@/lib/dashboard/series";
import { ageLabel, greeting, type RangeDays } from "@/lib/dashboard/time";
import { todayDrafts, todayQueue, todaySecurity, todayTiles, todayTraffic, todayViewer } from "./data";

const number = (value: number | null | undefined) =>
  typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("en-GB") : "—";

const display = (value: number | null | undefined) => (typeof value === "number" && Number.isFinite(value) ? number(value) : "—");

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
  const width = 100;
  const height = 28;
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
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="mt-3 h-8 w-full" role="img" aria-label={label}>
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
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="admin-eyebrow">{date}</p>
        <h1 className="admin-title mt-1">{greeting(now, viewer.name)}</h1>
        <p className="admin-subtitle mt-1 max-w-2xl">
          {queue.ok ? summarySentence(queue.data, now) : "The live work queue could not be read."}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="admin-pill">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--admin-success)]" aria-hidden="true" />
          Live workspace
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
    { x: 72, y: 82 },
    { x: 448, y: 76 },
    { x: 458, y: 218 },
    { x: 272, y: 276 },
    { x: 78, y: 220 },
  ];
  const centre = { x: 264, y: 150 };
  const summary = nodes
    .map((node) => `${node.label}: ${node.value === null ? "unavailable" : node.value}`)
    .join(". ");

  return (
    <div className="relative">
      <svg
        viewBox="0 0 540 310"
        className="h-auto max-h-[250px] w-full min-w-[340px] lg:max-h-none"
        role="img"
        aria-label={`Operations network. ${summary}.`}
      >
        {nodes.map((node, index) => {
          const position = positions[index] ?? positions[0];
          const midX = (centre.x + position.x) / 2;
          const midY = (centre.y + position.y) / 2 - (index % 2 === 0 ? 28 : 18);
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

        <circle cx={centre.x} cy={centre.y} r="38" fill="none" stroke="var(--admin-accent)" strokeOpacity="0.24" />
        <circle cx={centre.x} cy={centre.y} r="25" fill="var(--admin-accent)" />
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
      <p className="text-[9px] font-black uppercase tracking-[0.14em] text-[var(--admin-sidebar-muted)]">{label}</p>
      <p className="mt-1 font-outfit text-xl font-black tabular-nums text-[var(--admin-sidebar-text)]">{display(value)}</p>
      <p className="mt-0.5 flex items-center gap-1 text-[10px] font-semibold text-[var(--admin-sidebar-muted)]">
        {note}
        {href && <ArrowUpRight className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />}
      </p>
    </>
  );
  const className =
    "group rounded-xl border border-white/10 bg-white/[0.055] p-3 transition-colors hover:border-[var(--admin-accent)]/50 hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)]";
  if (!href) return <div className={className}>{body}</div>;
  return (
    <Link href={href} className={className}>
      {body}
    </Link>
  );
}

export async function OperationsHero({ range, reviewHref }: { range: RangeDays; reviewHref: string }) {
  const viewer = await todayViewer();
  const [queue, tiles, traffic, security, drafts] = await Promise.all([
    todayQueue(),
    todayTiles(range),
    todayTraffic(range),
    viewer.canSeeSecurity ? todaySecurity() : Promise.resolve(null),
    todayDrafts(),
  ]);
  const data = tiles.ok ? tiles.data : null;
  const newEnquiries = data?.enquiries.total ?? null;
  const openTickets = data?.openTickets.now ?? null;
  const overdue = queue.ok ? queue.data.filter((item) => item.kind === "overdue").length : null;
  const securityScore = viewer.canSeeSecurity && security?.ok && security.data ? security.data.score : null;
  const visitors = traffic.state === "ok" ? traffic.traffic.visitors : null;
  const draftCount = drafts;
  const attention = overdue !== null && overdue > 0;

  const nodes = [
    networkPoint("Enquiries", newEnquiries, "New enquiries", false),
    networkPoint("Tickets", openTickets, "Open tickets", attention),
    networkPoint("Security", securityScore, viewer.canSeeSecurity ? "Latest score" : "Restricted", false),
    networkPoint("Website", visitors, "Visitors", false),
    networkPoint("AI drafts", draftCount, draftCount === null ? "Could not be read" : "Waiting for review", false),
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
            <p className="admin-eyebrow text-[var(--admin-sidebar-muted)]">Group operations</p>
            <h2 id="operations-hero-heading" className="mt-1 font-outfit text-2xl font-black tracking-[-0.03em] text-[var(--admin-sidebar-text)]">
              Here is the business.
            </h2>
            <p className="mt-1 max-w-xl text-xs font-medium leading-relaxed text-[var(--admin-sidebar-muted)]">
              Live counts from the work queue, security centre, website analytics and the AI draft review queue.
            </p>
          </div>
          <span className="admin-chip border border-white/10 bg-white/[0.06] text-[var(--admin-sidebar-text)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--admin-accent)]" aria-hidden="true" />
            Last {range} days
          </span>
        </div>

        <div className="mt-5 grid items-center gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <div className="order-2 hidden sm:block lg:order-1">
            <NetworkGraph nodes={nodes} />
          </div>
          <div className="order-1 grid grid-cols-2 gap-2 lg:order-2">
            <HeroStat label="New enquiries" value={newEnquiries} note={`Last ${range} days`} href="/admin/leads-crm" />
            <HeroStat label="Open tickets" value={openTickets} note="Staff queue" href="/admin/ticket-management" />
            <HeroStat label="Overdue" value={overdue} note={attention ? "Needs attention today" : "Nothing overdue"} href={reviewHref} />
            <HeroStat
              label="Security score"
              value={securityScore}
              note={viewer.canSeeSecurity ? "Latest scan" : "Restricted"}
              href={viewer.canSeeSecurity ? "/admin/security-center" : undefined}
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
            Genuine workspace data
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
}: {
  label: string;
  value: number | null;
  series: number[];
  note: React.ReactNode;
  href?: string;
  icon: typeof Inbox;
  tone?: "light" | "dark";
  index: number;
  trendLabel: string;
}) {
  const dark = tone === "dark";
  const body = (
    <>
      <div className="flex items-center gap-2">
        <span
          className={`flex h-8 w-8 items-center justify-center rounded-full ${
            dark ? "bg-white/10 text-[var(--admin-accent)]" : "bg-[var(--admin-surface-2)] text-[var(--admin-accent)]"
          }`}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <p className={`text-[10px] font-black uppercase tracking-[0.13em] ${dark ? "text-[var(--admin-sidebar-muted)]" : "text-[var(--admin-muted)]"}`}>
          {label}
        </p>
      </div>
      <p className={`mt-2 font-outfit text-3xl font-black tabular-nums ${dark ? "text-[var(--admin-sidebar-text)]" : "text-[var(--admin-text)]"}`}>
        {display(value)}
      </p>
      <Sparkline values={series} label={trendLabel} color={dark ? "var(--admin-accent)" : "var(--admin-chart-1)"} />
      <p className={`mt-1 text-[11px] font-semibold leading-snug ${dark ? "text-[var(--admin-sidebar-muted)]" : "text-[var(--admin-muted)]"}`}>{note}</p>
    </>
  );
  const className = `${dark ? "admin-card-dark" : "admin-card"} admin-card-pad admin-rise block transition-transform hover:-translate-y-0.5`;
  const style = { animationDelay: `${index * 45}ms` };
  if (!href) return <div className={className} style={style}>{body}</div>;
  return (
    <Link href={href} className={`${className} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)]`} style={style}>
      {body}
    </Link>
  );
}

export async function MetricGrid({ range }: { range: RangeDays }) {
  const [tiles, traffic, viewer] = await Promise.all([todayTiles(range), todayTraffic(range), todayViewer()]);
  const data = tiles.ok ? tiles.data : null;
  const drafts = await todayDrafts();
  const trafficNote =
    traffic.state === "not_configured"
      ? "Not connected"
      : traffic.state === "unavailable"
        ? "Analytics unavailable"
        : traffic.traffic.availableDays === 0
          ? "No visits recorded yet"
          : `Vercel Analytics · ${traffic.traffic.availableDays} days available`;

  return (
    <div className="grid grid-cols-1 gap-[var(--admin-gap)] sm:grid-cols-2">
      <MetricCard
        label="New enquiries"
        value={data?.enquiries.total ?? null}
        series={data ? data.enquiries.daily.map((day) => day.count) : []}
        note={data ? `Last ${range} days` : "Could not be read"}
        href="/admin/leads-crm"
        icon={Inbox}
        index={0}
        trendLabel={`Enquiries per day over ${range} days`}
      />
      <MetricCard
        label="Open tickets"
        value={data?.openTickets.now ?? null}
        series={data ? data.openTickets.daily.map((day) => day.count) : []}
        note={data ? "Now · opened per day" : "Could not be read"}
        href="/admin/ticket-management"
        icon={MessageSquare}
        index={1}
        trendLabel={`Tickets opened per day over ${range} days`}
      />
      {viewer.canSeeSecurity ? (
        <MetricCard
          label="Security score"
          value={data?.security.score ?? null}
          series={data && data.security.history.length > 1 ? data.security.history : []}
          note={!data ? "Could not be read" : data.security.score === null ? "No scan in this period" : "Latest scan"}
          href="/admin/security-center"
          icon={ShieldCheck}
          tone="dark"
          index={2}
          trendLabel={`Security score of each scan over ${range} days`}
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
  icon: typeof ShieldCheck;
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
    <Link href={href} className="flex items-center gap-2.5 rounded-xl py-2 transition-colors hover:bg-[var(--admin-surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)]">
      {body}
    </Link>
  );
}

export async function OperationalPulse({ range }: { range: RangeDays }) {
  const viewer = await todayViewer();
  const [security, drafts, traffic, tiles, activity] = await Promise.all([
    viewer.canSeeSecurity ? todaySecurity() : Promise.resolve(null),
    todayDrafts(),
    todayTraffic(range),
    todayTiles(range),
    loadWebsiteActivity(),
  ]);
  const data = tiles.ok ? tiles.data : null;
  const securityData = viewer.canSeeSecurity && security?.ok ? security.data : null;
  const score = securityData?.score ?? null;
  const highest = securityData?.highestSeverity ?? null;
  const urgent = highest === "critical" || highest === "high";
  const visitors = traffic.state === "ok" ? traffic.traffic.visitors : null;
  const blogDrafts = activity.ok ? activity.data.blogDrafts : null;

  return (
    <section aria-labelledby="pulse-heading" className="admin-card admin-card-pad">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="admin-eyebrow">Operational pulse</p>
          <h2 id="pulse-heading" className="mt-1 font-outfit text-xl font-black tracking-[-0.02em] text-[var(--admin-text)]">
            Across the business
          </h2>
        </div>
        <span className="admin-pill">
          <Activity className="h-3 w-3" aria-hidden="true" />
          Live
        </span>
      </div>
      <div className="mt-3 divide-y divide-[var(--admin-border)]/60">
        {viewer.canSeeSecurity && (
          <PulseRow
            icon={urgent ? ShieldAlert : ShieldCheck}
            label="Security"
            value={score === null ? "—" : String(score)}
            note={securityData ? `Scanned ${formatDistanceToNow(securityData.ranAt, { addSuffix: true })}` : "No scan yet"}
            href="/admin/security-center"
            tone={urgent ? "danger" : "success"}
          />
        )}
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
          note={traffic.state === "ok" ? `Visitors · last ${range} days` : traffic.state === "not_configured" ? "Analytics not connected" : "Analytics unavailable"}
          tone="info"
        />
        <PulseRow
          icon={Mail}
          label="Newsletter"
          value={data?.newsletter.now === null || data?.newsletter.now === undefined ? "—" : number(data.newsletter.now)}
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
          <p className="mt-1 font-outfit text-2xl font-black tabular-nums text-[var(--admin-text)]">{display(traffic.state === "ok" ? traffic.traffic.visitors : null)}</p>
          <p className="mt-1 text-[11px] font-semibold text-[var(--admin-muted)]">Last {range} days</p>
        </div>
        <div className="rounded-2xl bg-[var(--admin-surface-2)] p-4">
          <p className="admin-eyebrow">Page views</p>
          <p className="mt-1 font-outfit text-2xl font-black tabular-nums text-[var(--admin-text)]">{display(traffic.state === "ok" ? traffic.traffic.pageviews : null)}</p>
          <p className="mt-1 text-[11px] font-semibold text-[var(--admin-muted)]">Last {range} days</p>
        </div>
        <div className="rounded-2xl bg-[var(--admin-surface-2)] p-4">
          <p className="admin-eyebrow">Blog drafts</p>
          <p className="mt-1 font-outfit text-2xl font-black tabular-nums text-[var(--admin-text)]">{display(activity.ok ? activity.data.blogDrafts : null)}</p>
          <p className="mt-1 text-[11px] font-semibold text-[var(--admin-muted)]">Not published</p>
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
                  <span className="shrink-0 font-bold tabular-nums text-[var(--admin-muted)]">{page.pageviews.toLocaleString("en-GB")} views</span>
                </li>
              ))}
            </ol>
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

function chartPoints(series: DayCount[], max: number, width: number, height: number) {
  const step = series.length > 1 ? width / (series.length - 1) : 0;
  return series.map((day, index) => {
    const x = index * step;
    const y = height - (max === 0 ? 0 : (day.count / max) * (height - 12)) - 6;
    return { x, y, day: day.day, count: day.count };
  });
}

export async function TrendPanel({ range }: { range: RangeDays }) {
  const tiles = await todayTiles(range);
  if (!tiles.ok) {
    return (
      <section className="admin-card admin-card-pad">
        <p className="admin-eyebrow">Trend</p>
        <h2 className="mt-1 font-outfit text-xl font-black text-[var(--admin-text)]">Enquiries and tickets</h2>
        <div className="mt-4">
          <PanelError what="The daily figures" />
        </div>
      </section>
    );
  }
  const enquiries = tiles.data.enquiries.daily;
  const tickets = tiles.data.openTickets.daily;
  const width = 720;
  const height = 200;
  const peak = Math.max(0, ...enquiries.map((d) => d.count), ...tickets.map((d) => d.count));
  const max = Math.max(1, peak);
  const ePoints = chartPoints(enquiries, max, width, height);
  const tPoints = chartPoints(tickets, max, width, height);
  const toLine = (points: Array<{ x: number; y: number }>) => points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
  const eLine = toLine(ePoints);
  const tLine = toLine(tPoints);
  const eArea = `0,${height} ${eLine} ${width},${height}`;
  const middle = enquiries[Math.floor(enquiries.length / 2)];

  return (
    <section aria-labelledby="trend-heading" className="admin-card admin-card-pad">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="admin-eyebrow">Last {range} days</p>
          <h2 id="trend-heading" className="mt-1 font-outfit text-xl font-black tracking-[-0.02em] text-[var(--admin-text)]">
            Enquiries and tickets
          </h2>
        </div>
        <p className="flex items-center gap-3 text-[10px] font-black uppercase tracking-[0.1em] text-[var(--admin-muted)]">
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-4 rounded-full bg-[var(--admin-chart-1)]" aria-hidden="true" /> Enquiries
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-4 rounded-full bg-[var(--admin-chart-2)]" aria-hidden="true" /> Tickets
          </span>
        </p>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="mt-4 h-48 w-full"
        role="img"
        aria-label={`${seriesTotal(enquiries)} enquiries and ${seriesTotal(tickets)} tickets opened over the last ${range} days. ${peak === 0 ? "No activity in the period." : `Busiest day had ${peak}.`}`}
      >
        <defs>
          <linearGradient id="enquiry-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--admin-chart-1)" stopOpacity="0.2" />
            <stop offset="100%" stopColor="var(--admin-chart-1)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((fraction) => (
          <line
            key={fraction}
            x1="0"
            y1={height - fraction * (height - 12) - 6}
            x2={width}
            y2={height - fraction * (height - 12) - 6}
            stroke="var(--admin-border)"
            strokeOpacity="0.55"
            strokeDasharray="2 6"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        <polygon points={eArea} fill="url(#enquiry-area)" />
        <polyline
          points={tLine}
          fill="none"
          stroke="var(--admin-chart-2)"
          strokeWidth="1.5"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          pathLength={1}
          className="admin-chart-line"
        />
        <polyline
          points={eLine}
          fill="none"
          stroke="var(--admin-chart-1)"
          strokeWidth="2"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          pathLength={1}
          className="admin-chart-line"
        />
        {ePoints.map((point) => (
          <circle key={`e-${point.day}`} cx={point.x} cy={point.y} r="2.4" fill="var(--admin-chart-1)" opacity="0">
            <title>{`${point.day}: ${point.count} enquiries`}</title>
          </circle>
        ))}
      </svg>
      <div className="mt-1 flex justify-between text-[10px] font-bold tabular-nums text-[var(--admin-muted)]" aria-hidden="true">
        <span>{dayLabel(enquiries[0]?.day)}</span>
        <span>{dayLabel(middle?.day)}</span>
        <span>{dayLabel(enquiries[enquiries.length - 1]?.day)}</span>
      </div>
      <div className="mt-4 flex flex-wrap gap-4 border-t border-[var(--admin-border)]/60 pt-3 text-xs font-semibold text-[var(--admin-muted)]">
        <span>
          <strong className="text-[var(--admin-text)]">{number(seriesTotal(enquiries))}</strong> enquiries
        </span>
        <span>
          <strong className="text-[var(--admin-text)]">{number(seriesTotal(tickets))}</strong> tickets opened
        </span>
        <span className="ml-auto inline-flex items-center gap-1">
          <TrendingUp className="h-3 w-3 text-[var(--admin-accent)]" aria-hidden="true" />
          {peak === 0 ? "No activity in the period" : `Busiest day: ${peak}`}
        </span>
      </div>
    </section>
  );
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
          {activity.data.slice(0, 7).map((entry) => (
            <li key={entry.id} className="flex items-start gap-2.5 py-2.5">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--admin-surface-2)] text-[var(--admin-muted)]">
                <Clock3 className="h-3 w-3" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-bold text-[var(--admin-text)]">{entry.action}</span>
                <span className="block text-[10px] font-medium text-[var(--admin-muted)]">{entry.who}</span>
              </span>
              <span className="shrink-0 text-[10px] font-semibold text-[var(--admin-muted)]">
                {formatDistanceToNow(entry.when, { addSuffix: true })}
              </span>
            </li>
          ))}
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
