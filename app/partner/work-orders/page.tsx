import * as React from "react";
import Link from "next/link";
import { connection } from "next/server";
import { cardClass, linkClass, Notice, PageHeading, pillClass, primaryButton, statusTone } from "@/components/partner/ui";
import { canCreatePartnerWorkOrder, workOrderReference, workOrderStatusLabel } from "@/lib/field-services/partners-core";
import { requirePartnerUser } from "@/lib/field-services/partner-session";
import { jobStatusLabel, jobWhen } from "@/lib/field-services/jobs-core";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Work orders" };

export default function PartnerWorkOrdersPage({ searchParams }: { searchParams: Promise<{ status?: string; message?: string; view?: string }> }) {
  return (
    <React.Suspense fallback={<div className="text-sm text-slate-500">Loading...</div>}>
      <Content searchParams={searchParams} />
    </React.Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<{ status?: string; message?: string; view?: string }> }) {
  await connection();
  const actor = await requirePartnerUser();
  const sp = await searchParams;
  const view = sp.view === "closed" ? "closed" : "open";
  const orders = await prisma.partnerWorkOrder.findMany({
    where: {
      organisationId: actor.organisationId,
      ...(view === "closed" ? { status: { in: ["closed", "cancelled"] } } : { status: { notIn: ["closed", "cancelled"] } }),
    },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      Site: { select: { name: true, town: true } },
      Service: { select: { name: true } },
      Job: { select: { number: true, status: true, engineerName: true, startsAt: true } },
    },
  });
  const canRequest = actor.orgStatus === "active" && canCreatePartnerWorkOrder(actor.role);
  return (
    <div className="space-y-5">
      <PageHeading title="Work orders" intro="Requests your organisation has sent to CYVRIX, and where each one has got to.">
        {canRequest && <Link href="/partner/work-orders/new" className={primaryButton}>New work order</Link>}
      </PageHeading>
      <Notice status={sp.status} message={sp.message} />
      <nav aria-label="Work order views" className="flex gap-2">
        <Link href="/partner/work-orders" aria-current={view === "open" ? "page" : undefined} className={`inline-flex min-h-10 items-center rounded-xl px-4 text-sm font-bold ${view === "open" ? "bg-[#041635] text-white" : "border border-slate-200 bg-white text-[#041635]"}`}>Open</Link>
        <Link href="/partner/work-orders?view=closed" aria-current={view === "closed" ? "page" : undefined} className={`inline-flex min-h-10 items-center rounded-xl px-4 text-sm font-bold ${view === "closed" ? "bg-[#041635] text-white" : "border border-slate-200 bg-white text-[#041635]"}`}>Closed and cancelled</Link>
      </nav>
      {orders.length === 0 ? (
        <p className={`${cardClass} text-sm text-slate-600`}>{view === "open" ? "There are no open work orders." : "Nothing closed or cancelled yet."}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-200 text-left text-sm">
            <thead className="border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3">Work order</th>
                <th scope="col" className="px-4 py-3">Site and service</th>
                <th scope="col" className="px-4 py-3">Requested</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3">Engineer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className="px-4 py-3">
                    <Link href={`/partner/work-orders/${o.id}`} className={linkClass}>{o.title}</Link>
                    <span className="block text-xs text-slate-500">{workOrderReference(o.number)}{o.externalReference ? ` · ${o.externalReference}` : ""}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{o.Site ? `${o.Site.name}, ${o.Site.town}` : "No site"}<span className="block text-xs text-slate-500">{o.Service?.name ?? "No service chosen"}</span></td>
                  <td className="px-4 py-3 text-slate-600">{o.requestedStart ? jobWhen(o.requestedStart) : "Not specified"}</td>
                  <td className="px-4 py-3"><span className={`${pillClass} ${statusTone(o.status)}`}>{workOrderStatusLabel(o.status)}</span>{o.Job && <span className="mt-1 block text-xs text-slate-500">Job {jobStatusLabel(o.Job.status).toLowerCase()}</span>}</td>
                  <td className="px-4 py-3 text-slate-600">{o.Job?.engineerName ?? "Not yet assigned"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {orders.length === 100 && <p className="text-sm text-slate-500">Showing the most recent 100.</p>}
    </div>
  );
}
