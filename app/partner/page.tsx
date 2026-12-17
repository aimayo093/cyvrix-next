import * as React from "react";
import Link from "next/link";
import { connection } from "next/server";
import { cardClass, linkClass, PageHeading, pillClass, primaryButton, statusTone } from "@/components/partner/ui";
import { canCreatePartnerWorkOrder, workOrderReference, workOrderStatusLabel } from "@/lib/field-services/partners-core";
import { requirePartnerUser } from "@/lib/field-services/partner-session";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Overview" };

export default function PartnerOverviewPage() {
  return (
    <React.Suspense fallback={<div className="text-sm text-slate-500">Loading...</div>}>
      <Content />
    </React.Suspense>
  );
}

async function Content() {
  await connection();
  const actor = await requirePartnerUser();
  const orgId = actor.organisationId;
  const [orders, statuses, sites, team, unread, messages] = await Promise.all([
    prisma.partnerWorkOrder.findMany({
      where: { organisationId: orgId },
      orderBy: { createdAt: "desc" },
      take: 8,
      include: {
        Site: { select: { name: true, town: true } },
        Service: { select: { name: true } },
        Job: { select: { id: true, number: true, status: true, engineerName: true, startsAt: true } },
      },
    }),
    prisma.partnerWorkOrder.groupBy({ by: ["status"], where: { organisationId: orgId }, _count: true }),
    prisma.partnerSite.count({ where: { organisationId: orgId } }),
    prisma.partnerMembership.count({ where: { organisationId: orgId } }),
    prisma.partnerMessage.count({ where: { organisationId: orgId, fromPartner: false, readAt: null } }),
    prisma.partnerMessage.findMany({ where: { organisationId: orgId }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, fromPartner: true, authorName: true, body: true, createdAt: true, workOrderId: true } }),
  ]);
  const count = new Map(statuses.map((s) => [s.status, s._count]));
  const sum = (list: string[]) => list.reduce((n, s) => n + (count.get(s) ?? 0), 0);
  const activeStatuses = ["accepted", "scheduled", "en_route", "on_site", "in_progress", "on_hold", "escalated", "work_completed", "report_submitted", "quality_review", "rework_required", "customer_acceptance_pending"];
  const figures: { label: string; value: number; href: string }[] = [
    { label: "Open work orders", value: statuses.reduce((n, s) => n + (["closed", "cancelled"].includes(s.status) ? 0 : s._count), 0), href: "/partner/work-orders" },
    { label: "Awaiting your approval", value: sum(["awaiting_customer_approval"]), href: "/partner/work-orders" },
    { label: "With an engineer or in review", value: sum(activeStatuses), href: "/partner/work-orders" },
    { label: "Closed", value: sum(["closed"]), href: "/partner/work-orders" },
    { label: "Sites", value: sites, href: "/partner/sites" },
    { label: "Team members", value: team, href: "/partner/team" },
  ];
  const canRequest = actor.orgStatus === "active" && canCreatePartnerWorkOrder(actor.role);
  return (
    <div className="space-y-6">
      <PageHeading
        title={`Welcome, ${actor.organisation.name}`}
        intro="Request engineers, follow your work orders and review completion reports. Only your organisation's records are shown here."
      >
        {canRequest && <Link href="/partner/work-orders/new" className={primaryButton}>New work order</Link>}
      </PageHeading>

      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {figures.map((f) => (
          <div key={f.label} className={cardClass}>
            <dt className="text-sm font-semibold text-slate-600"><Link href={f.href} className={linkClass}>{f.label}</Link></dt>
            <dd className="mt-2 font-outfit text-3xl font-black tabular-nums text-[#041635]">{f.value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section className={`${cardClass} space-y-3`} aria-labelledby="recent-orders">
          <div className="flex items-center justify-between gap-3">
            <h2 id="recent-orders" className="font-outfit text-lg font-black text-[#041635]">Recent work orders</h2>
            <Link href="/partner/work-orders" className={linkClass}>All work orders</Link>
          </div>
          {orders.length === 0 ? (
            <p className="text-sm leading-relaxed text-slate-600">No work orders yet. {canRequest ? "Create one when you need an engineer on site." : "An administrator or dispatch requester can create one."}</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {orders.map((o) => (
                <li key={o.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link href={`/partner/work-orders/${o.id}`} className={linkClass}>{o.title}</Link>
                    <span className={`${pillClass} ${statusTone(o.status)}`}>{workOrderStatusLabel(o.status)}</span>
                  </div>
                  <p className="mt-1 text-slate-600">
                    {workOrderReference(o.number)} · {o.Site ? `${o.Site.name}, ${o.Site.town}` : "No site"} · {o.Service?.name ?? "No service chosen"}
                    {o.Job && <> · Engineer: {o.Job.engineerName ?? "not yet assigned"}</>}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-6">
          <section className={`${cardClass} space-y-2`} aria-labelledby="messages">
            <div className="flex items-center justify-between gap-3">
              <h2 id="messages" className="font-outfit text-lg font-black text-[#041635]">Messages</h2>
              {unread > 0 && <span className={`${pillClass} bg-amber-50 text-amber-800`}>{unread} unread</span>}
            </div>
            {messages.length === 0 ? (
              <p className="text-sm text-slate-600">No messages yet. <Link href="/partner/messages" className={linkClass}>Message the dispatch team</Link>.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {messages.map((m) => (
                  <li key={m.id} className="py-2">
                    <p className="font-bold text-[#041635]">{m.fromPartner ? "You" : "CYVRIX"} <span className="font-normal text-slate-500">· {m.createdAt.toLocaleDateString("en-GB", { timeZone: "Europe/London" })}</span></p>
                    <p className="line-clamp-2 text-slate-600">{m.body}</p>
                    <Link href={m.workOrderId ? `/partner/work-orders/${m.workOrderId}` : "/partner/messages"} className={linkClass}>Open</Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className={`${cardClass} space-y-2 text-sm text-slate-600`} aria-labelledby="help">
            <h2 id="help" className="font-outfit text-lg font-black text-[#041635]">How requests work</h2>
            <p>Send the site, the work and when it is needed. CYVRIX reviews the request, confirms the price or quotation, then arranges an approved engineer. You can follow status and read the approved report here.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
