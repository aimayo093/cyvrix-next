import * as React from "react";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { connection } from "next/server";
import { AdminStatusNotice } from "@/components/admin/AdminStatusNotice";
import { card, field, label, pill, primaryButton, secondaryButton, when } from "@/components/admin/procurement/ui";
import { PrivateRouteFallback } from "@/components/shared/PrivateRouteFallback";
import { requireAdmin } from "@/lib/auth";
import { money } from "@/lib/field-services/jobs-core";
import { customerInvoiceReference } from "@/lib/field-services/billing-core";
import { workOrderReference, workOrderStatusLabel } from "@/lib/field-services/partners-core";
import { createCustomerInvoiceAction } from "@/lib/field-services/billing-actions";
import { createQuotationAction, replyPartnerMessageAction, sendQuotationAction, staffWorkOrderAction } from "@/lib/field-services/staff-partner-actions";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";

export const metadata = { title: "Partner work order" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ status?: string; message?: string }> };
const h2 = "font-outfit text-lg font-black text-[#041635]";
const link = "font-bold text-[#0f5aab] hover:underline";
const area = `${field} min-h-20`;
const QUOTE_STATUS: Record<string, string> = { draft: "Draft", sent: "Sent — awaiting partner", accepted: "Accepted by partner", declined: "Declined by partner", expired: "Expired", withdrawn: "Withdrawn" };

export default function StaffPartnerWorkOrderPage(props: Props) {
  return (
    <React.Suspense fallback={<PrivateRouteFallback />}>
      <Content {...props} />
    </React.Suspense>
  );
}

async function Content({ params, searchParams }: Props) {
  await connection();
  const user = await requireAdmin();
  if (!canReviewEngineers(user.role)) forbidden();
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const order = await prisma.partnerWorkOrder.findUnique({
    where: { id },
    include: {
      Organisation: { select: { id: true, name: true, status: true, whiteLabelBrandName: true } },
      Site: true,
      Service: { select: { id: true, name: true, category: true } },
      Job: { select: { id: true, number: true, status: true, engineerName: true, startsAt: true } },
      Quotation: { orderBy: { version: "desc" }, include: { Item: true } },
      CustomerInvoice: { orderBy: { createdAt: "desc" }, select: { id: true, number: true, status: true } },
      Event: { orderBy: { createdAt: "desc" }, take: 50 },
      Message: { orderBy: { createdAt: "asc" }, take: 100 },
    },
  });
  if (!order) notFound();
  const status = order.status;
  const canCancel = !order.jobId && ["submitted", "awaiting_quotation", "quoted", "awaiting_customer_approval", "approved", "awaiting_dispatch"].includes(status);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-4 text-sm">
        <Link href={`/admin/field-services/partners/${order.Organisation.id}`} className={link}>← {order.Organisation.name}</Link>
        <Link href="/admin/field-services?tab=partners" className={link}>Partners</Link>
      </div>
      <header>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-outfit text-2xl font-black text-[#041635]">{order.title}</h1>
          <span className={`${pill} bg-sky-50 text-sky-800`}>{workOrderStatusLabel(status)}</span>
          {order.Job && <span className={`${pill} bg-slate-100 text-slate-700`}>Job CYV-FS-{10_000 + order.Job.number}</span>}
        </div>
        <p className="mt-1 text-sm text-slate-500">{workOrderReference(order.number)} · {order.Organisation.name} · submitted {when(order.createdAt)} · priority {order.priority}</p>
      </header>
      <AdminStatusNotice status={sp.status} message={sp.message} />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <section className={`${card} space-y-3 text-sm`} aria-labelledby="request">
            <h2 id="request" className={h2}>Request</h2>
            <p className="whitespace-pre-line leading-relaxed text-slate-700">{order.description}</p>
            {order.requirements && <p><strong>Requirements:</strong> <span className="whitespace-pre-line">{order.requirements}</span></p>}
            {order.requiredCertifications && <p><strong>Certifications:</strong> {order.requiredCertifications}</p>}
            {order.requiredTools && <p><strong>Tools:</strong> {order.requiredTools}</p>}
            {order.equipmentDetails && <p><strong>Equipment:</strong> <span className="whitespace-pre-line">{order.equipmentDetails}</span></p>}
            {order.cancelledReason && <p className="rounded-xl bg-slate-100 p-3">Cancelled: {order.cancelledReason}</p>}
          </section>

          <section className={`${card} space-y-4`} aria-labelledby="quotations">
            <h2 id="quotations" className={h2}>Quotations</h2>
            {order.Quotation.length === 0 ? <p className="text-sm text-slate-600">No quotation yet.</p> : (
              <ul className="space-y-3 text-sm">
                {order.Quotation.map((q) => (
                  <li key={q.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold text-[#041635]">Version {q.version} · {QUOTE_STATUS[q.status] ?? q.status}</p>
                      <p className="text-xs text-slate-500">{q.validUntil ? `Valid until ${when(q.validUntil)}` : "No expiry"}</p>
                    </div>
                    <ul className="mt-2 space-y-1 text-xs text-slate-700">
                      {q.Item.map((i) => <li key={i.id}>{i.description} · {i.quantity} × {money(i.unitPence)} = {money(i.totalPence)}</li>)}
                    </ul>
                    <p className="mt-2 text-right text-slate-700">Net {money(q.netPence)} + VAT {money(q.vatPence)} = <strong>{money(q.totalPence)}</strong></p>
                    {q.notes && <p className="mt-1 whitespace-pre-line text-slate-600">{q.notes}</p>}
                    {q.responseNote && <p className="mt-1 text-slate-600">Partner note: {q.responseNote}</p>}
                    {q.status === "draft" && status === "quoted" && (
                      <form action={sendQuotationAction} className="mt-3">
                        <input type="hidden" name="workOrderId" value={order.id} />
                        <input type="hidden" name="quotationId" value={q.id} />
                        <button type="submit" className={primaryButton}>Send quotation to partner</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {status === "awaiting_quotation" && (
              <details open={order.Quotation.length === 0}>
                <summary className="cursor-pointer text-sm font-bold text-[#0f5aab]">Prepare a quotation</summary>
                <form action={createQuotationAction} className="mt-3 space-y-3">
                  <input type="hidden" name="workOrderId" value={order.id} />
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="grid gap-2 sm:grid-cols-[1fr_6rem_8rem]">
                      <div><label htmlFor={`item-d-${i}`} className="sr-only">Line {i + 1} description</label><input id={`item-d-${i}`} name="itemDescription" maxLength={300} placeholder={i === 0 ? "Description (for example: Engineer on site, hourly)" : "Description"} className={field} /></div>
                      <div><label htmlFor={`item-q-${i}`} className="sr-only">Line {i + 1} quantity</label><input id={`item-q-${i}`} name="itemQuantity" inputMode="numeric" maxLength={6} placeholder="Qty" className={field} /></div>
                      <div><label htmlFor={`item-u-${i}`} className="sr-only">Line {i + 1} unit price</label><input id={`item-u-${i}`} name="itemUnit" inputMode="decimal" maxLength={12} placeholder="Unit price £" className={field} /></div>
                    </div>
                  ))}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1"><label className={label} htmlFor="quote-notes">Notes for the partner</label><textarea id="quote-notes" name="notes" maxLength={2000} rows={2} className={area} /></div>
                    <div className="space-y-1"><label className={label} htmlFor="quote-valid">Valid until (optional)</label><input id="quote-valid" name="validUntil" type="date" className={field} /></div>
                  </div>
                  <button type="submit" className={primaryButton}>Prepare quotation draft</button>
                </form>
              </details>
            )}
          </section>

          <section className={`${card} space-y-3`} aria-labelledby="messages">
            <h2 id="messages" className={h2}>Messages about this work order</h2>
            {order.Message.length === 0 ? <p className="text-sm text-slate-600">No messages yet.</p> : (
              <ul className="space-y-2 text-sm">
                {order.Message.map((m) => (
                  <li key={m.id} className={`rounded-xl p-3 ${m.fromPartner ? "bg-slate-100 mr-8" : "bg-sky-50 ml-8"}`}>
                    <p className="text-xs font-bold text-slate-500">{m.fromPartner ? `Partner · ${m.authorName}` : `CYVRIX · ${m.authorName}`} · {when(m.createdAt)}</p>
                    <p className="mt-1 whitespace-pre-line text-slate-800">{m.body}</p>
                  </li>
                ))}
              </ul>
            )}
            <form action={replyPartnerMessageAction} className="space-y-2">
              <input type="hidden" name="organisationId" value={order.Organisation.id} />
              <input type="hidden" name="workOrderId" value={order.id} />
              <label htmlFor="reply" className={label}>Reply to the partner</label>
              <textarea id="reply" name="body" required maxLength={4000} rows={3} className={area} />
              <button type="submit" className={secondaryButton}>Send reply</button>
            </form>
          </section>
        </div>

        <aside className="space-y-6 text-sm">
          <section className={`${card} space-y-2`} aria-labelledby="details">
            <h2 id="details" className={h2}>Details</h2>
            <p><strong>Partner:</strong> <Link href={`/admin/field-services/partners/${order.Organisation.id}`} className={link}>{order.Organisation.name}</Link>{order.Organisation.whiteLabelBrandName ? ` (white-label: ${order.Organisation.whiteLabelBrandName})` : ""}</p>
            <p><strong>Service:</strong> {order.Service ? `${order.Service.category} · ${order.Service.name}` : "Not selected"}</p>
            <p><strong>Priority / SLA:</strong> {order.priority}{order.serviceLevel ? ` · ${order.serviceLevel}` : ""}</p>
            {order.externalReference && <p><strong>Partner reference:</strong> {order.externalReference}</p>}
            {order.endCustomerReference && <p><strong>End customer reference:</strong> {order.endCustomerReference}</p>}
            {order.purchaseOrderReference && <p><strong>Purchase order:</strong> {order.purchaseOrderReference}</p>}
            {order.requestedStart && <p><strong>Requested start:</strong> {when(order.requestedStart)}{order.durationMinutes ? `, ${order.durationMinutes} minutes` : ""}</p>}
            {order.Site && (
              <div className="border-t border-slate-100 pt-2">
                <p><strong>Site:</strong> {order.Site.name}</p>
                <p className="whitespace-pre-line text-slate-600">{order.Site.address}, {order.Site.town}, {order.Site.postcode}</p>
                {order.Site.contactName && <p className="text-slate-600">Contact: {order.Site.contactName}{order.Site.contactPhone ? ` · ${order.Site.contactPhone}` : ""}</p>}
                {order.Site.accessInstructions && <p className="whitespace-pre-line text-slate-600">Access: {order.Site.accessInstructions}</p>}
              </div>
            )}
          </section>

          <section className={`${card} space-y-3`} aria-labelledby="actions">
            <h2 id="actions" className={h2}>Actions</h2>
            {status === "submitted" && (
              <>
                <form action={staffWorkOrderAction}><input type="hidden" name="workOrderId" value={order.id} /><input type="hidden" name="to" value="awaiting_quotation" /><button type="submit" className={primaryButton}>Move to awaiting quotation</button></form>
                <form action={staffWorkOrderAction}><input type="hidden" name="workOrderId" value={order.id} /><input type="hidden" name="to" value="approved" /><button type="submit" className={secondaryButton}>Approve without a quotation</button></form>
              </>
            )}
            {status === "awaiting_customer_approval" && (
              <form action={staffWorkOrderAction}><input type="hidden" name="workOrderId" value={order.id} /><input type="hidden" name="to" value="awaiting_quotation" /><button type="submit" className={secondaryButton}>Return to awaiting quotation</button></form>
            )}
            {status === "approved" && !order.jobId && (
              <Link href={`/admin/field-services/jobs/new?workOrder=${order.id}`} className={primaryButton}>Create field job from this work order</Link>
            )}
            {order.Job && (
              <p><Link href={`/admin/field-services/jobs/${order.Job.id}`} className={link}>Open field job CYV-FS-{10_000 + order.Job.number}</Link> <span className="text-slate-600">· {order.Job.engineerName ?? "not yet assigned"}</span></p>
            )}
            {order.CustomerInvoice.length > 0 && (
              <div className="border-t border-slate-100 pt-3">
                <p className="font-bold text-[#041635]">Customer invoices</p>
                <ul className="mt-1 space-y-1">
                  {order.CustomerInvoice.map((invoice) => (
                    <li key={invoice.id}>
                      <Link href={`/admin/field-services/customer-invoices/${invoice.id}`} className={link}>{customerInvoiceReference(invoice.number)}</Link> <span className="text-slate-500">· {invoice.status}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {order.CustomerInvoice.every((invoice) => invoice.status === "void") && (order.Quotation.some((q) => q.status === "accepted") || (order.Job?.status === "completed")) && status !== "cancelled" && (
              <form action={createCustomerInvoiceAction}>
                <input type="hidden" name="workOrderId" value={order.id} />
                <button type="submit" className={secondaryButton}>Create draft invoice</button>
              </form>
            )}
            {status === "approved" && order.Service && <p className="text-xs text-slate-500">Creating the job snapshots the customer charge from the active rate card (or the accepted quotation) and resolves the engineer pay from the compensation card where one matches.</p>}
            {canCancel && (
              <form action={staffWorkOrderAction} className="space-y-2 border-t border-slate-100 pt-3">
                <input type="hidden" name="workOrderId" value={order.id} />
                <input type="hidden" name="to" value="cancelled" />
                <label htmlFor="cancel-note" className={label}>Reason to cancel</label>
                <textarea id="cancel-note" name="note" required minLength={10} maxLength={1000} rows={2} className={area} />
                <button type="submit" className={secondaryButton}>Cancel work order</button>
              </form>
            )}
            {["offered", "accepted", "scheduled", "en_route", "on_site", "in_progress", "on_hold", "escalated", "work_completed", "report_submitted", "quality_review", "rework_required", "customer_acceptance_pending", "closed", "cancelled"].includes(status) && (
              <p className="text-xs leading-relaxed text-slate-500">Operational progress follows the linked field job. {order.Job ? "Open the field job to manage it." : ""}</p>
            )}
          </section>

          <section className={`${card} space-y-2`} aria-labelledby="history">
            <h2 id="history" className={h2}>History</h2>
            <ul className="space-y-1 text-xs text-slate-600">
              {order.Event.map((e) => (
                <li key={e.id}>{when(e.createdAt)} · {workOrderStatusLabel(e.toStatus)} · {e.actorKind}{e.note ? ` · ${e.note}` : ""}</li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
