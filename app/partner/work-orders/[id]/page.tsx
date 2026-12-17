import * as React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { answerQuotationAction, cancelWorkOrderAction, respondCompletionAction, sendPartnerMessageAction } from "@/lib/field-services/partner-actions";
import {
  canApprovePartnerQuotation, canCreatePartnerWorkOrder, canMessagePartner, canSeePartnerCosts, canViewPartnerInvoices, partnerCancelProblem, workOrderReference,
  workOrderStatusLabel,
} from "@/lib/field-services/partners-core";
import { customerInvoiceReference, invoiceBalance } from "@/lib/field-services/billing-core";
import { requirePartnerUser } from "@/lib/field-services/partner-session";
import { OUTCOMES, durationText, jobStatusLabel, jobWhen, money } from "@/lib/field-services/jobs-core";
import { reportAnswerLabels, reportContextForJob } from "@/lib/field-services/report-forms";
import { reportAnswerEntries } from "@/lib/field-services/report-forms-core";
import { cardClass, hintClass, inputClass, linkClass, Notice, PageHeading, pillClass, primaryButton, secondaryButton, statusTone } from "@/components/partner/ui";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Work order" };

const dateTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", dateStyle: "medium", timeStyle: "short" });
const dayOnly = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", dateStyle: "medium" });
const h2 = "font-outfit text-lg font-black text-[#041635]";
const area = `${inputClass} min-h-24`;

export default function PartnerWorkOrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ status?: string; message?: string }> }) {
  return (
    <React.Suspense fallback={<div className="text-sm text-slate-500">Loading...</div>}>
      <Content params={params} searchParams={searchParams} />
    </React.Suspense>
  );
}

async function Content({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ status?: string; message?: string }> }) {
  await connection();
  const actor = await requirePartnerUser();
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const order = await prisma.partnerWorkOrder.findFirst({
    where: { id, organisationId: actor.organisationId },
    include: {
      Site: true,
      Service: { select: { name: true, category: true } },
      Quotation: { orderBy: { version: "desc" }, include: { Item: true } },
      CustomerInvoice: { where: { status: { in: ["issued", "void"] } }, orderBy: { createdAt: "desc" }, select: { id: true, number: true, status: true, issuedOn: true, dueOn: true, totalPence: true, Payment: { select: { amountPence: true, reversedAt: true } } } },
      Event: { orderBy: { createdAt: "desc" }, take: 30 },
      Message: { orderBy: { createdAt: "asc" }, take: 100 },
      Job: {
        select: {
          id: true, number: true, status: true, engineerName: true, startsAt: true, durationMinutes: true,
          Report: {
            where: { status: "approved" }, orderBy: { version: "desc" },
            select: { id: true, version: true, engineerName: true, outcome: true, workDone: true, findings: true, equipment: true, materials: true, testing: true, outstanding: true, acknowledgedBy: true, signaturePng: true, answers: true, createdAt: true },
          },
        },
      },
    },
  });
  if (!order) notFound();
  await prisma.partnerMessage.updateMany({ where: { organisationId: actor.organisationId, workOrderId: order.id, fromPartner: false, readAt: null }, data: { readAt: new Date() } });
  const active = actor.orgStatus === "active";
  const showCosts = canSeePartnerCosts(actor.role);
  const showInvoices = canViewPartnerInvoices(actor.role);
  const canApprove = active && canApprovePartnerQuotation(actor.role);
  const canRequest = active && canCreatePartnerWorkOrder(actor.role);
  const canCancel = canRequest && !order.jobId && partnerCancelProblem(order.status) === null;
  const latestSent = order.Quotation.find((q) => q.status === "sent");
  const reports = order.Job?.Report ?? [];
  const answerLabels = await reportAnswerLabels([...new Set(reports.flatMap((r) => Object.keys(reportAnswerEntries(r.answers))))], order.Job ? await reportContextForJob(order.Job.id) : {});
  return (
    <div className="space-y-5">
      <Link href="/partner/work-orders" className={linkClass}>← Work orders</Link>
      <PageHeading
        title={order.title}
        intro={<>{workOrderReference(order.number)} · submitted {dateTime.format(order.createdAt)}{order.externalReference ? ` · your reference ${order.externalReference}` : ""}</>}
      >
        <span className={`${pillClass} ${statusTone(order.status)}`}>{workOrderStatusLabel(order.status)}</span>
      </PageHeading>
      <Notice status={sp.status} message={sp.message} />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          <section className={`${cardClass} space-y-3`} aria-labelledby="request">
            <h2 id="request" className={h2}>The request</h2>
            <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">{order.description}</p>
            {order.requirements && <div><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Requirements</p><p className="whitespace-pre-line text-sm text-slate-700">{order.requirements}</p></div>}
            {order.requiredCertifications && <div><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Required certifications</p><p className="text-sm text-slate-700">{order.requiredCertifications}</p></div>}
            {order.requiredTools && <div><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Required tools</p><p className="text-sm text-slate-700">{order.requiredTools}</p></div>}
            {order.equipmentDetails && <div><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Equipment</p><p className="whitespace-pre-line text-sm text-slate-700">{order.equipmentDetails}</p></div>}
            {order.cancelledReason && <p className="rounded-xl bg-slate-100 p-3 text-sm text-slate-700">Cancelled: {order.cancelledReason}</p>}
          </section>

          <section className={`${cardClass} space-y-3`} aria-labelledby="quotations">
            <h2 id="quotations" className={h2}>Quotations</h2>
            {order.Quotation.length === 0 ? (
              <p className="text-sm text-slate-600">No quotation has been prepared. CYVRIX will confirm the price or send a quotation if one is needed.</p>
            ) : (
              <ul className="space-y-4">
                {order.Quotation.map((q) => (
                  <li key={q.id} className="rounded-xl border border-slate-200 p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold text-[#041635]">Quotation version {q.version}</p>
                      <span className={`${pillClass} ${statusTone(q.status)}`}>{q.status === "sent" ? "Awaiting your answer" : q.status === "accepted" ? "Accepted" : q.status === "declined" ? "Declined" : q.status === "withdrawn" ? "Withdrawn" : q.status === "expired" ? "Expired" : "Draft"}</span>
                    </div>
                    {q.status !== "draft" && (
                      showCosts ? (
                      <>
                        <table className="mt-3 w-full text-left text-xs">
                          <thead className="text-slate-500"><tr><th className="py-1">Item</th><th className="py-1 text-right">Qty</th><th className="py-1 text-right">Unit</th><th className="py-1 text-right">Total</th></tr></thead>
                          <tbody className="divide-y divide-slate-100">
                            {q.Item.map((item) => (
                              <tr key={item.id}><td className="py-1.5 text-slate-700">{item.description}</td><td className="py-1.5 text-right tabular-nums">{item.quantity}</td><td className="py-1.5 text-right tabular-nums">{money(item.unitPence)}</td><td className="py-1.5 text-right tabular-nums">{money(item.totalPence)}</td></tr>
                            ))}
                          </tbody>
                        </table>
                        <p className="mt-2 text-right text-slate-700">Net {money(q.netPence)} · VAT {money(q.vatPence)} · <strong>{money(q.totalPence)}</strong></p>
                        {q.notes && <p className="mt-2 whitespace-pre-line text-slate-600">{q.notes}</p>}
                        {q.validUntil && <p className={hintClass}>Valid until {dayOnly.format(q.validUntil)}</p>}
                        {q.responseNote && <p className="mt-1 text-slate-600">Your note: {q.responseNote}</p>}
                      </>
                      ) : (
                        <p className="mt-2 text-slate-600">Pricing and notes are visible to organisation administrators and finance users.</p>
                      )
                    )}
                    {q.status === "sent" && q.id === latestSent?.id && (
                      canApprove ? (
                        <div className="mt-4 flex flex-wrap items-start gap-3">
                          <form action={answerQuotationAction}>
                            <input type="hidden" name="quotationId" value={q.id} />
                            <input type="hidden" name="workOrderId" value={order.id} />
                            <input type="hidden" name="answer" value="accept" />
                            <button type="submit" className={primaryButton}>Accept quotation</button>
                          </form>
                          <form action={answerQuotationAction} className="flex flex-wrap items-start gap-2">
                            <input type="hidden" name="quotationId" value={q.id} />
                            <input type="hidden" name="workOrderId" value={order.id} />
                            <input type="hidden" name="answer" value="decline" />
                            <label htmlFor={`decline-${q.id}`} className="sr-only">Why are you declining?</label>
                            <input id={`decline-${q.id}`} name="note" required minLength={5} maxLength={1000} placeholder="Why you are declining" className={inputClass} />
                            <button type="submit" className={secondaryButton}>Decline</button>
                          </form>
                        </div>
                      ) : <p className="mt-3 text-slate-600">An organisation administrator or finance user can accept or decline this quotation.</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {showInvoices && order.CustomerInvoice.length > 0 && (
            <section className={`${cardClass} space-y-3`} aria-labelledby="invoices">
              <h2 id="invoices" className={h2}>Invoices</h2>
              <ul className="space-y-2 text-sm">
                {order.CustomerInvoice.map((invoice) => {
                  const paid = invoice.Payment.filter((p) => p.reversedAt === null).reduce((sum, p) => sum + p.amountPence, 0);
                  return (
                    <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                      <div>
                        <Link href={`/partner/invoices/${invoice.id}`} className={linkClass}>{customerInvoiceReference(invoice.number)}</Link>
                        <p className="text-xs text-slate-500">
                          {invoice.status === "draft" ? "Draft" : invoice.status === "void" ? "Void" : invoice.issuedOn ? `Issued ${dayOnly.format(invoice.issuedOn)} · due ${invoice.dueOn ? dayOnly.format(invoice.dueOn) : "not set"}` : "Not issued"}
                          {invoice.status === "issued" && ` · balance ${money(invoiceBalance(invoice.totalPence, paid))}`}
                        </p>
                      </div>
                      <span className={`${pillClass} ${invoice.status === "void" ? "bg-slate-100 text-slate-600" : invoice.status === "draft" ? "bg-slate-100 text-slate-700" : "bg-sky-50 text-sky-800"}`}>
                        {invoice.status === "issued" && paid >= invoice.totalPence ? "Paid" : invoice.status === "draft" ? "Draft" : invoice.status === "void" ? "Void" : "Issued"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {reports.length > 0 && (
            <section className={`${cardClass} space-y-4`} aria-labelledby="reports">
              <h2 id="reports" className={h2}>Completion reports</h2>
              {reports.map((r) => (
                <article key={r.id} className="space-y-2 rounded-xl border border-slate-200 p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-[#041635]">{OUTCOMES[r.outcome as keyof typeof OUTCOMES] ?? r.outcome} · version {r.version}</p>
                    <span className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span>{r.engineerName} · {dateTime.format(r.createdAt)}</span>
                      <Link href={`/partner/work-orders/${order.id}/reports/${r.id}`} className={linkClass}>Print / save PDF</Link>
                    </span>
                  </div>
                  <p className="whitespace-pre-line leading-relaxed text-slate-700">{r.workDone}</p>
                  {r.findings && <p><strong>Findings:</strong> <span className="whitespace-pre-line">{r.findings}</span></p>}
                  {r.equipment && <p><strong>Equipment:</strong> <span className="whitespace-pre-line">{r.equipment}</span></p>}
                  {r.materials && <p><strong>Materials:</strong> <span className="whitespace-pre-line">{r.materials}</span></p>}
                  {r.testing && <p><strong>Testing:</strong> <span className="whitespace-pre-line">{r.testing}</span></p>}
                  {r.outstanding && <p><strong>Outstanding:</strong> <span className="whitespace-pre-line">{r.outstanding}</span></p>}
                  {r.acknowledgedBy && <p className="text-slate-600">Acknowledged on site by: {r.acknowledgedBy} (recorded by the engineer)</p>}
                  {Object.entries(reportAnswerEntries(r.answers)).filter(([, value]) => value !== "").map(([key, value]) => (
                    <p key={key}><strong>{answerLabels[key] ?? key}:</strong> <span className="whitespace-pre-line">{typeof value === "boolean" ? (value ? "Yes" : "No") : value}</span></p>
                  ))}
                  {r.signaturePng && (
                    <div>
                      {/* eslint-disable-next-line @next/next/no-img-element -- inline signature PNG validated on upload */}
                      <img src={r.signaturePng} alt={`Signature of ${r.acknowledgedBy ?? "customer"}`} className="mt-1 h-20 w-auto max-w-full rounded border border-slate-200 bg-white" />
                      <p className="text-xs text-slate-500">Customer signature captured with this report.</p>
                    </div>
                  )}
                </article>
              ))}
              {order.status === "customer_acceptance_pending" && canRequest && (
                <div className="flex flex-wrap items-start gap-3 border-t border-slate-100 pt-4">
                  <form action={respondCompletionAction}>
                    <input type="hidden" name="workOrderId" value={order.id} />
                    <input type="hidden" name="answer" value="accept" />
                    <button type="submit" className={primaryButton}>Accept and close work order</button>
                  </form>
                  <form action={respondCompletionAction} className="flex flex-wrap items-start gap-2">
                    <input type="hidden" name="workOrderId" value={order.id} />
                    <input type="hidden" name="answer" value="rework" />
                    <label htmlFor="rework-note" className="sr-only">What needs putting right?</label>
                    <textarea id="rework-note" name="note" required minLength={10} maxLength={1000} rows={2} placeholder="What still needs putting right?" className={area} />
                    <button type="submit" className={secondaryButton}>Request rework</button>
                  </form>
                </div>
              )}
            </section>
          )}

          <section className={`${cardClass} space-y-3`} aria-labelledby="messages">
            <h2 id="messages" className={h2}>Messages about this work order</h2>
            {order.Message.length === 0 ? <p className="text-sm text-slate-600">No messages yet.</p> : (
              <ul className="space-y-2 text-sm">
                {order.Message.map((m) => (
                  <li key={m.id} className={`rounded-xl p-3 ${m.fromPartner ? "bg-sky-50 ml-8" : "bg-slate-100 mr-8"}`}>
                    <p className="text-xs font-bold text-slate-500">{m.fromPartner ? "You" : "CYVRIX"} · {dateTime.format(m.createdAt)}</p>
                    <p className="mt-1 whitespace-pre-line leading-relaxed text-slate-800">{m.body}</p>
                  </li>
                ))}
              </ul>
            )}
            {active && canMessagePartner(actor.role) ? (
              <form action={sendPartnerMessageAction} className="space-y-2">
                <input type="hidden" name="workOrderId" value={order.id} />
                <label htmlFor="message" className="block text-sm font-bold text-[#041635]">Send a message</label>
                <textarea id="message" name="body" required maxLength={4000} rows={3} className={area} />
                <button type="submit" className={secondaryButton}>Send message</button>
              </form>
            ) : <p className={hintClass}>Read-only reporting users cannot send messages.</p>}
          </section>
        </div>

        <aside className="space-y-5 text-sm">
          <section className={`${cardClass} space-y-2`} aria-labelledby="details">
            <h2 id="details" className={h2}>Details</h2>
            <p><strong>Service:</strong> {order.Service ? `${order.Service.category} · ${order.Service.name}` : "Not selected"}</p>
            <p><strong>Priority:</strong> {order.priority}</p>
            {order.serviceLevel && <p><strong>Service level:</strong> {order.serviceLevel}</p>}
            {order.purchaseOrderReference && <p><strong>Purchase order:</strong> {order.purchaseOrderReference}</p>}
            {order.endCustomerReference && <p><strong>End customer ref:</strong> {order.endCustomerReference}</p>}
            {order.requestedStart && <p><strong>Requested start:</strong> {jobWhen(order.requestedStart)}{order.durationMinutes ? `, about ${durationText(order.durationMinutes)}` : ""}</p>}
            {order.Job && (
              <div className="border-t border-slate-100 pt-2">
                <p><strong>Field job:</strong> CYV-FS-{10_000 + order.Job.number} · {jobStatusLabel(order.Job.status)}</p>
                <p><strong>Engineer:</strong> {order.Job.engineerName ?? "Not yet assigned"}</p>
              </div>
            )}
          </section>
          {order.Site && (
            <section className={`${cardClass} space-y-1`} aria-labelledby="site">
              <h2 id="site" className={h2}>Site</h2>
              <p className="font-bold text-[#041635]">{order.Site.name}</p>
              <p className="whitespace-pre-line text-slate-700">{order.Site.address}, {order.Site.town}, {order.Site.postcode}</p>
              {order.Site.contactName && <p className="text-slate-600">Contact: {order.Site.contactName}{order.Site.contactPhone ? ` · ${order.Site.contactPhone}` : ""}</p>}
              {order.Site.accessInstructions && <p className="whitespace-pre-line text-slate-600">Access: {order.Site.accessInstructions}</p>}
            </section>
          )}
          {canCancel && (
            <section className={`${cardClass} space-y-2`} aria-labelledby="cancel">
              <h2 id="cancel" className={h2}>Cancel this request</h2>
              <form action={cancelWorkOrderAction} className="space-y-2">
                <input type="hidden" name="workOrderId" value={order.id} />
                <label htmlFor="cancel-reason" className="block text-xs font-bold text-slate-600">Why are you cancelling?</label>
                <textarea id="cancel-reason" name="reason" required minLength={10} maxLength={500} rows={2} className={area} />
                <button type="submit" className={secondaryButton}>Cancel work order</button>
              </form>
            </section>
          )}
          <section className={`${cardClass} space-y-2`} aria-labelledby="history">
            <h2 id="history" className={h2}>History</h2>
            <ul className="space-y-1 text-xs text-slate-600">
              {order.Event.map((e) => (
                <li key={e.id}>{dateTime.format(e.createdAt)} · {workOrderStatusLabel(e.toStatus)}{e.kind === "quotation_sent" ? " · quotation sent" : e.kind === "job_created" ? " · field job created" : ""}</li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
