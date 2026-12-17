import * as React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CustomerInvoiceDocument } from "@/components/field-services/CustomerInvoiceDocument";
import { PrintButton } from "@/components/field-services/PrintButton";
import { plainDay } from "@/components/field-services/InvoiceDocument";
import { cardClass, hintClass, linkClass, Notice, PageHeading, pillClass, primaryButton, secondaryButton } from "@/components/partner/ui";
import { openCustomerInvoiceDisputeAction, withdrawCustomerInvoiceDisputeAction } from "@/lib/field-services/billing-actions";
import { customerInvoiceForPartner } from "@/lib/field-services/billing";
import {
  CUSTOMER_INVOICE_STANDING_LABEL, customerInvoiceReference, daysOverdue, invoiceBalance, invoiceStanding,
  type CustomerInvoiceStanding,
} from "@/lib/field-services/billing-core";
import { londonParts, money } from "@/lib/field-services/jobs-core";
import { canDisputePartnerInvoice, canViewPartnerInvoices } from "@/lib/field-services/partners-core";
import { requirePartnerUser } from "@/lib/field-services/partner-session";

export const metadata = { title: "Invoice" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ status?: string; message?: string }> };
const h2 = "font-outfit text-lg font-black text-[#041635]";
const area = "min-h-24 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#1678CC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2691F0]";
const TONE: Record<CustomerInvoiceStanding, string> = {
  draft: "bg-slate-100 text-slate-700", outstanding: "bg-sky-50 text-sky-800", due: "bg-amber-50 text-amber-800",
  overdue: "bg-rose-50 text-rose-800", disputed: "bg-amber-50 text-amber-900", paid: "bg-emerald-50 text-emerald-700", void: "bg-slate-100 text-slate-600",
};

export default function PartnerInvoicePage(props: Props) {
  return (
    <React.Suspense fallback={<div className="text-sm text-slate-500">Loading...</div>}>
      <Content {...props} />
    </React.Suspense>
  );
}

async function Content({ params, searchParams }: Props) {
  await connection();
  const actor = await requirePartnerUser();
  if (!canViewPartnerInvoices(actor.role)) notFound();
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const invoice = await customerInvoiceForPartner(actor, id);
  if (!invoice) notFound();
  const today = londonParts(new Date()).date;
  const paidPence = invoice.Payment.filter((p) => p.reversedAt === null).reduce((sum, p) => sum + p.amountPence, 0);
  const balancePence = invoiceBalance(invoice.totalPence, paidPence);
  const openDispute = invoice.Dispute.find((d) => d.status === "open");
  const standing = invoiceStanding({ status: invoice.status, issuedOn: invoice.issuedOn, dueOn: invoice.dueOn, totalPence: invoice.totalPence, paidPence, openDispute: Boolean(openDispute) }, today);
  const overdueDays = standing === "overdue" ? daysOverdue(invoice.dueOn, today) : 0;
  const active = actor.orgStatus === "active" && actor.status === "active";
  const canDispute = active && canDisputePartnerInvoice(actor.role);
  return (
    <div className="space-y-5">
      <Link href="/partner/invoices" className={linkClass}>← Invoices</Link>
      <PageHeading
        title={customerInvoiceReference(invoice.number)}
        intro={<>{invoice.WorkOrder ? `${invoice.WorkOrder.title} · ` : invoice.Job ? `${invoice.Job.title} · ` : ""}issued {invoice.issuedOn ? plainDay(invoice.issuedOn) : "not yet"} · due {invoice.dueOn ? plainDay(invoice.dueOn) : "not set"}{overdueDays > 0 ? ` · ${overdueDays} ${overdueDays === 1 ? "day" : "days"} overdue` : ""}</>}
      >
        <span className={`${pillClass} ${TONE[standing]}`}>{CUSTOMER_INVOICE_STANDING_LABEL[standing]}</span>
      </PageHeading>
      <Notice status={sp.status} message={sp.message} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white">
            <CustomerInvoiceDocument invoice={invoice} />
          </div>
          <PrintButton className={secondaryButton} />
        </div>
        <aside className="space-y-5 text-sm">
          <section className={`${cardClass} space-y-2`} aria-labelledby="summary">
            <h2 id="summary" className={h2}>Payment summary</h2>
            <dl className="space-y-1.5">
              <div className="flex justify-between gap-3"><dt className="text-slate-600">Invoice total</dt><dd className="font-bold tabular-nums text-[#041635]">{money(invoice.totalPence)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-600">Received</dt><dd className="tabular-nums text-slate-700">{money(paidPence)}</dd></div>
              <div className="flex justify-between gap-3 border-t border-slate-100 pt-1.5"><dt className="font-bold text-[#041635]">Outstanding</dt><dd className="font-bold tabular-nums text-[#041635]">{money(balancePence)}</dd></div>
            </dl>
            <p className={hintClass}>Payment terms: {invoice.paymentTermsDays} days.{invoice.purchaseOrderReference ? ` Purchase order ${invoice.purchaseOrderReference}.` : ""}</p>
            {invoice.WorkOrder && <Link href={`/partner/work-orders/${invoice.WorkOrder.id}`} className={linkClass}>Open work order</Link>}
          </section>

          {invoice.Payment.length > 0 && (
            <section className={`${cardClass} space-y-2`} aria-labelledby="payments">
              <h2 id="payments" className={h2}>Payments recorded</h2>
              <ul className="space-y-2">
                {invoice.Payment.map((p) => (
                  <li key={p.id} className={`rounded-xl border p-2 ${p.reversedAt ? "border-slate-200 bg-slate-50 text-slate-500" : "border-slate-200"}`}>
                    <p className="font-bold text-[#041635]">{money(p.amountPence)} · {plainDay(p.paidOn)}</p>
                    <p className="text-xs text-slate-500">Reference {p.reference}{p.reversedAt ? " · reversed" : ""}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className={`${cardClass} space-y-3`} aria-labelledby="disputes">
            <h2 id="disputes" className={h2}>Queries and disputes</h2>
            {invoice.Dispute.length === 0 ? (
              <p className="text-slate-600">No disputes raised. Contact CYVRIX if something on this invoice is wrong.</p>
            ) : (
              <ul className="space-y-3">
                {invoice.Dispute.map((d) => (
                  <li key={d.id} className="rounded-xl border border-slate-200 p-3">
                    <p className="font-bold text-[#041635]">{d.status === "open" ? "Open dispute" : d.status === "resolved" ? "Resolved" : "Withdrawn"} · {plainDay(new Date(d.openedAt))}</p>
                    <p className="mt-1 whitespace-pre-line text-slate-700">{d.reason}</p>
                    {d.status === "resolved" && d.resolutionNote && <p className="mt-1 text-xs text-slate-500">CYVRIX resolution: {d.resolutionNote}</p>}
                    {d.status === "open" && canDispute && (
                      <form action={withdrawCustomerInvoiceDisputeAction} className="mt-2">
                        <input type="hidden" name="invoiceId" value={invoice.id} />
                        <input type="hidden" name="disputeId" value={d.id} />
                        <button type="submit" className={secondaryButton}>Withdraw dispute</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {invoice.status === "issued" && !openDispute && canDispute && (
              <details>
                <summary className="cursor-pointer font-bold text-[#0f5aab]">Raise a dispute</summary>
                <form action={openCustomerInvoiceDisputeAction} className="mt-3 space-y-2">
                  <input type="hidden" name="invoiceId" value={invoice.id} />
                  <label htmlFor="dispute-reason" className="block text-sm font-bold text-[#041635]">What is wrong with this invoice?</label>
                  <textarea id="dispute-reason" name="reason" required minLength={10} maxLength={1000} rows={3} className={area} />
                  <p className={hintClass}>A dispute pauses payment recording until CYVRIX resolves it. Be specific about the charge or amount you are querying.</p>
                  <button type="submit" className={primaryButton}>Raise dispute</button>
                </form>
              </details>
            )}
            {!canDispute && <p className={hintClass}>Only an organisation administrator or finance user can raise or withdraw a dispute.</p>}
          </section>

          <section className={`${cardClass} space-y-2`} aria-labelledby="history">
            <h2 id="history" className={h2}>History</h2>
            <ul className="space-y-1 text-xs text-slate-600">
              {invoice.Event.map((e) => (
                <li key={e.id}>{plainDay(new Date(e.createdAt))} · {e.kind.replace(/_/g, " ")}{e.note ? ` · ${e.note}` : ""}</li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
