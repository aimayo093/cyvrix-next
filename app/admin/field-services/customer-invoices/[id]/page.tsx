import * as React from "react";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { connection } from "next/server";
import { AdminStatusNotice } from "@/components/admin/AdminStatusNotice";
import { card, field, label, pill, primaryButton, secondaryButton, when } from "@/components/admin/procurement/ui";
import { CustomerInvoiceDocument } from "@/components/field-services/CustomerInvoiceDocument";
import { PrintButton } from "@/components/field-services/PrintButton";
import { PrivateRouteFallback } from "@/components/shared/PrivateRouteFallback";
import { requireAdmin } from "@/lib/auth";
import {
  customerInvoiceForStaff, staffNames,
} from "@/lib/field-services/billing";
import {
  customerInvoiceReference, CUSTOMER_INVOICE_STANDING_LABEL, customerInvoiceIssuer, daysOverdue,
  invoiceBalance, invoiceStanding, type CustomerInvoiceStanding,
} from "@/lib/field-services/billing-core";
import {
  issueCustomerInvoiceAction, recordCustomerPaymentAction, resolveCustomerInvoiceDisputeAction,
  reverseCustomerPaymentAction, syncInvoiceToFreeAgentAction, updateCustomerInvoiceDraftAction, voidCustomerInvoiceAction,
} from "@/lib/field-services/billing-actions";
import { freeAgentStatus } from "@/lib/field-services/freeagent";
import { plainDay } from "@/components/field-services/InvoiceDocument";
import { londonParts, money } from "@/lib/field-services/jobs-core";
import { canReviewEngineers } from "@/lib/roles";

export const metadata = { title: "Customer invoice" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ status?: string; message?: string }> };
const h2 = "font-outfit text-lg font-black text-[#041635]";
const link = "font-bold text-[#0f5aab] hover:underline";
const area = `${field} min-h-20`;
const TONE: Record<CustomerInvoiceStanding, string> = {
  draft: "bg-slate-100 text-slate-700", outstanding: "bg-sky-50 text-sky-800", due: "bg-amber-50 text-amber-800",
  overdue: "bg-rose-50 text-rose-800", disputed: "bg-amber-50 text-amber-900", paid: "bg-emerald-50 text-emerald-700", void: "bg-slate-100 text-slate-600",
};

export default function CustomerInvoicePage(props: Props) {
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
  const invoice = await customerInvoiceForStaff({ id: user.id, role: user.role }, id);
  if (!invoice) notFound();
  const today = londonParts(new Date()).date;
  const paidPence = invoice.Payment.filter((p) => p.reversedAt === null).reduce((sum, p) => sum + p.amountPence, 0);
  const balancePence = invoiceBalance(invoice.totalPence, paidPence);
  const openDispute = invoice.Dispute.find((d) => d.status === "open");
  const standing = invoiceStanding({ status: invoice.status, issuedOn: invoice.issuedOn, dueOn: invoice.dueOn, totalPence: invoice.totalPence, paidPence, openDispute: Boolean(openDispute) }, today);
  const overdueDays = standing === "overdue" ? daysOverdue(invoice.dueOn, today) : 0;
  const founder = user.role === "SUPER_ADMIN";
  const names = await staffNames([
    invoice.createdById, invoice.voidedById, ...invoice.Payment.flatMap((p) => [p.recordedById, p.reversedById]),
    ...invoice.Dispute.map((d) => d.resolvedById),
  ]);
  const issuerReady = customerInvoiceIssuer() !== null;
  const freeAgent = await freeAgentStatus();
  const idField = <input type="hidden" name="invoiceId" value={invoice.id} />;
  return (
    <div className="space-y-6">
      <Link href="/admin/field-services?tab=billing" className={`text-sm ${link}`}>← Customer billing</Link>
      <header>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words font-outfit text-2xl font-black text-[#041635]">{customerInvoiceReference(invoice.number)}</h1>
          <span className={`${pill} ${TONE[standing]}`}>{CUSTOMER_INVOICE_STANDING_LABEL[standing]}</span>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          {invoice.billToName} · {money(invoice.totalPence)} · created {when(invoice.createdAt)}
          {invoice.issuedOn && ` · issued ${plainDay(invoice.issuedOn)} · due ${invoice.dueOn ? plainDay(invoice.dueOn) : "not set"}`}
          {overdueDays > 0 && ` · ${overdueDays} ${overdueDays === 1 ? "day" : "days"} overdue`}
        </p>
      </header>
      <AdminStatusNotice status={sp.status} message={sp.message} />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200">
            <CustomerInvoiceDocument invoice={invoice} />
          </div>
          <PrintButton className={secondaryButton} />
        </div>

        <aside className="space-y-6 text-sm">
          <section className={`${card} space-y-2`} aria-labelledby="source">
            <h2 id="source" className={h2}>Source</h2>
            {invoice.Organisation && <p><strong>Customer:</strong> <Link href={`/admin/field-services/partners/${invoice.Organisation.id}`} className={link}>{invoice.Organisation.name}</Link></p>}
            {invoice.WorkOrder && (
              <p><strong>Work order:</strong> <Link href={`/admin/field-services/partner-work-orders/${invoice.WorkOrder.id}`} className={link}>{invoice.WorkOrder.title}</Link></p>
            )}
            {invoice.Job && <p><strong>Job:</strong> <Link href={`/admin/field-services/jobs/${invoice.Job.id}`} className={link}>{invoice.Job.title}</Link> <span className="text-slate-500">({invoice.Job.status})</span></p>}
            {invoice.Quotation && <p><strong>Quotation:</strong> version {invoice.Quotation.version} · {invoice.Quotation.status}</p>}
            {invoice.purchaseOrderReference && <p><strong>Purchase order:</strong> {invoice.purchaseOrderReference}</p>}
            <p><strong>Payment terms:</strong> {invoice.paymentTermsDays} days</p>
            <p className="text-xs text-slate-500">Created by {names.get(invoice.createdById) ?? "a former member of staff"}.</p>
          </section>

          <section className={`${card} space-y-3`} aria-labelledby="freeagent">
            <h2 id="freeagent" className={h2}>FreeAgent</h2>
            {invoice.FreeAgentLink ? (
              <>
                <p className="text-slate-700">Draft created in FreeAgent on {when(invoice.FreeAgentLink.syncedAt)}{invoice.FreeAgentLink.status ? ` · ${invoice.FreeAgentLink.status}` : ""}.</p>
                <p><a href={invoice.FreeAgentLink.webUrl ?? "https://login.freeagent.com/"} target="_blank" rel="noreferrer" className={link}>Open FreeAgent</a></p>
                <p className="text-xs text-slate-500">Reference {invoice.FreeAgentLink.reference}. FreeAgent handles the external status and payments.</p>
              </>
            ) : invoice.status !== "issued" ? (
              <p className="text-slate-600">Only an issued invoice can be sent to FreeAgent.</p>
            ) : freeAgent.connected ? (
              <form action={syncInvoiceToFreeAgentAction} className="space-y-2">
                {idField}
                <p className="leading-relaxed text-slate-600">Creates a Draft invoice in FreeAgent with the matching contact and line items. No customer email is sent.</p>
                <button type="submit" className={primaryButton}>Create Draft in FreeAgent</button>
              </form>
            ) : (
              <p className="leading-relaxed text-slate-600">
                FreeAgent is not connected. <Link href="/admin/field-services?tab=billing" className={link}>Connect FreeAgent in Customer billing</Link>{!freeAgent.configured ? " after setting its environment variables" : ""}.
              </p>
            )}
          </section>

          {invoice.status === "draft" && (
            <>
              {!issuerReady && (
                <p role="status" className={`${card} border-amber-200 bg-amber-50 text-xs leading-relaxed text-amber-900`}>
                  Set <code>FIELD_SERVICES_CUSTOMER_INVOICE_ISSUER</code> in the environment before issuing this invoice. It is frozen into the invoice on issue.
                </p>
              )}
              <section className={`${card} space-y-4`} aria-labelledby="issue">
                <h2 id="issue" className={h2}>Issue this invoice</h2>
                <p className="leading-relaxed text-slate-600">Issue freezes the amounts, bill-to details and source. The partner finance users can then see it and raise a dispute if needed.</p>
                {issuerReady ? (
                  <form action={issueCustomerInvoiceAction} className="space-y-3">
                    {idField}
                    <div className="space-y-1">
                      <label htmlFor="issuedOn" className={label}>Date of issue</label>
                      <input id="issuedOn" name="issuedOn" type="date" required defaultValue={today} max={today} className={field} />
                    </div>
                    <p className="text-xs text-slate-500">Due date is worked out from the payment terms ({invoice.paymentTermsDays} days) when issued.</p>
                    <button type="submit" className={primaryButton}>Issue invoice</button>
                  </form>
                ) : <p className="text-xs text-slate-500">Issuing is unavailable until the issuer details are configured.</p>}
              </section>

              <section className={`${card} space-y-4`} aria-labelledby="draft">
                <h2 id="draft" className={h2}>Edit draft</h2>
                <form action={updateCustomerInvoiceDraftAction} className="space-y-3">
                  {idField}
                  <div className="space-y-1"><label htmlFor="billToName" className={label}>Customer name</label><input id="billToName" name="billToName" required maxLength={160} defaultValue={invoice.billToName} className={field} /></div>
                  <div className="space-y-1"><label htmlFor="billToAddress" className={label}>Billing address</label><textarea id="billToAddress" name="billToAddress" required minLength={10} maxLength={400} rows={3} defaultValue={invoice.billToAddress} className={area} /></div>
                  <div className="space-y-1"><label htmlFor="billToEmail" className={label}>Billing email (optional)</label><input id="billToEmail" name="billToEmail" type="email" maxLength={254} defaultValue={invoice.billToEmail ?? ""} className={field} /></div>
                  <div className="space-y-1"><label htmlFor="purchaseOrderReference" className={label}>Purchase order reference (optional)</label><input id="purchaseOrderReference" name="purchaseOrderReference" maxLength={80} defaultValue={invoice.purchaseOrderReference ?? ""} className={field} /></div>
                  <div className="space-y-1"><label htmlFor="paymentTermsDays" className={label}>Payment terms (days)</label><input id="paymentTermsDays" name="paymentTermsDays" type="number" min={0} max={120} required defaultValue={invoice.paymentTermsDays} className={field} /></div>
                  <div className="space-y-1"><label htmlFor="notes" className={label}>Notes on the invoice (optional)</label><textarea id="notes" name="notes" maxLength={2000} rows={3} defaultValue={invoice.notes ?? ""} className={area} /></div>
                  <button type="submit" className={secondaryButton}>Save draft</button>
                </form>
              </section>

              <section className={`${card} space-y-3`} aria-labelledby="void-draft">
                <h2 id="void-draft" className={h2}>Discard this draft</h2>
                <form action={voidCustomerInvoiceAction} className="space-y-2">
                  {idField}
                  <label htmlFor="draft-void-reason" className={label}>Why are you voiding it?</label>
                  <textarea id="draft-void-reason" name="reason" required minLength={10} maxLength={500} rows={2} className={area} />
                  <button type="submit" className={secondaryButton}>Void draft</button>
                </form>
              </section>
            </>
          )}

          {invoice.status === "issued" && (
            <>
              <section className={`${card} space-y-3`} aria-labelledby="payments">
                <h2 id="payments" className={h2}>Payments</h2>
                <dl className="space-y-1.5">
                  <div className="flex justify-between gap-3"><dt className="text-slate-600">Invoice total</dt><dd className="font-bold tabular-nums text-[#041635]">{money(invoice.totalPence)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-slate-600">Received</dt><dd className="tabular-nums text-slate-700">{money(paidPence)}</dd></div>
                  <div className="flex justify-between gap-3 border-t border-slate-100 pt-1.5"><dt className="font-bold text-[#041635]">Outstanding</dt><dd className="font-bold tabular-nums text-[#041635]">{money(balancePence)}</dd></div>
                </dl>
                {openDispute ? (
                  <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">A dispute is open. Resolve it below before recording a payment.</p>
                ) : balancePence > 0 && founder ? (
                  <details open={false}>
                    <summary className="cursor-pointer font-bold text-[#0f5aab]">Record a payment</summary>
                    <form action={recordCustomerPaymentAction} className="mt-3 space-y-3">
                      {idField}
                      <p className="text-xs leading-relaxed text-slate-500">Record money received against this invoice. Partial payments are allowed; the balance updates automatically. This site moves no money.</p>
                      <div className="space-y-1"><label htmlFor="amount" className={label}>Amount received (£)</label><input id="amount" name="amount" required inputMode="decimal" maxLength={12} defaultValue={(balancePence / 100).toFixed(2)} className={field} /></div>
                      <div className="space-y-1"><label htmlFor="paidOn" className={label}>Date received</label><input id="paidOn" name="paidOn" type="date" required defaultValue={today} max={today} className={field} /></div>
                      <div className="space-y-1"><label htmlFor="reference" className={label}>Payment reference</label><input id="reference" name="reference" required minLength={3} maxLength={60} className={field} /></div>
                      <button type="submit" className={primaryButton}>Record payment</button>
                    </form>
                  </details>
                ) : balancePence > 0 ? (
                  <p className="leading-relaxed text-slate-600">Only the founder can record a customer payment.</p>
                ) : (
                  <p className="font-semibold text-emerald-700">This invoice is paid in full.</p>
                )}
                {invoice.Payment.length > 0 && (
                  <ul className="space-y-2 border-t border-slate-100 pt-3">
                    {invoice.Payment.map((payment) => (
                      <li key={payment.id} className={`rounded-xl border p-3 ${payment.reversedAt ? "border-slate-200 bg-slate-50 text-slate-500" : "border-slate-200"}`}>
                        <p className="font-bold text-[#041635]">{money(payment.amountPence)} · {plainDay(payment.paidOn)} · {payment.reference}</p>
                        <p className="text-xs text-slate-500">Recorded by {names.get(payment.recordedById) ?? "a former member of staff"}{payment.reversedAt ? ` · reversed ${when(payment.reversedAt)} by ${names.get(payment.reversedById ?? "") ?? "a former member of staff"}` : ""}</p>
                        {payment.reversedAt && payment.reverseReason && <p className="mt-1 text-xs text-slate-500">{payment.reverseReason}</p>}
                        {!payment.reversedAt && founder && (
                          <details className="mt-2">
                            <summary className="cursor-pointer text-xs font-bold text-[#0f5aab]">Reverse this payment</summary>
                            <form action={reverseCustomerPaymentAction} className="mt-2 space-y-2">
                              {idField}
                              <input type="hidden" name="paymentId" value={payment.id} />
                              <label htmlFor={`reverse-${payment.id}`} className="block text-xs font-bold text-slate-600">Why are you reversing it?</label>
                              <input id={`reverse-${payment.id}`} name="reason" required minLength={10} maxLength={300} className={field} />
                              <button type="submit" className={secondaryButton}>Reverse payment</button>
                            </form>
                          </details>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className={`${card} space-y-3`} aria-labelledby="disputes">
                <h2 id="disputes" className={h2}>Disputes</h2>
                {invoice.Dispute.length === 0 ? <p className="text-slate-600">No disputes have been raised.</p> : (
                  <ul className="space-y-3">
                    {invoice.Dispute.map((d) => (
                      <li key={d.id} className="rounded-xl border border-slate-200 p-3">
                        <p className="font-bold text-[#041635]">{d.status === "open" ? "Open dispute" : d.status === "resolved" ? "Resolved" : "Withdrawn"} · raised {when(d.openedAt)}</p>
                        <p className="mt-1 whitespace-pre-line text-slate-700">{d.reason}</p>
                        <p className="mt-1 text-xs text-slate-500">Raised by {d.openedByKind === "partner" ? d.openedByName : names.get(d.openedById) ?? "a former member of staff"}.</p>
                        {d.status !== "open" && (
                          <p className="mt-1 text-xs text-slate-500">
                            {d.status === "resolved" ? `Resolved ${when(d.resolvedAt)} by ${names.get(d.resolvedById ?? "") ?? "a former member of staff"}: ` : `Withdrawn ${when(d.resolvedAt)} by ${d.openedByKind === "partner" ? d.openedByName : names.get(d.resolvedById ?? "") ?? "a former member of staff"}.`}
                            {d.resolutionNote}
                          </p>
                        )}
                        {d.status === "open" && (
                          <form action={resolveCustomerInvoiceDisputeAction} className="mt-3 space-y-2">
                            {idField}
                            <input type="hidden" name="disputeId" value={d.id} />
                            <label htmlFor={`resolve-${d.id}`} className="block text-xs font-bold text-slate-600">How was it resolved?</label>
                            <textarea id={`resolve-${d.id}`} name="note" required minLength={10} maxLength={1000} rows={2} className={area} />
                            <button type="submit" className={secondaryButton}>Resolve dispute</button>
                          </form>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className={`${card} space-y-3`} aria-labelledby="void-issued">
                <h2 id="void-issued" className={h2}>Void this invoice</h2>
                {paidPence > 0 ? (
                  <p className="text-xs leading-relaxed text-slate-600">Reverse every recorded payment before voiding an issued invoice.</p>
                ) : (
                  <form action={voidCustomerInvoiceAction} className="space-y-2">
                    {idField}
                    <label htmlFor="void-reason" className={label}>Why are you voiding it?</label>
                    <textarea id="void-reason" name="reason" required minLength={10} maxLength={500} rows={2} className={area} />
                    <p className="text-xs leading-relaxed text-slate-500">Voiding keeps the record and history, removes it from outstanding debt and lets the source be invoiced again.</p>
                    <button type="submit" className={secondaryButton}>Void invoice</button>
                  </form>
                )}
              </section>
            </>
          )}

          {invoice.status === "void" && (
            <section className={`${card} space-y-2`} aria-labelledby="voided">
              <h2 id="voided" className={h2}>Voided</h2>
              <p>Voided {invoice.voidedAt ? when(invoice.voidedAt) : "on an unrecorded date"} by {names.get(invoice.voidedById ?? "") ?? "a former member of staff"}.</p>
              <p className="whitespace-pre-line text-slate-700">{invoice.voidReason}</p>
            </section>
          )}

          <section className={`${card} space-y-2`} aria-labelledby="history">
            <h2 id="history" className={h2}>History</h2>
            <ul className="space-y-1 text-xs text-slate-600">
              {invoice.Event.map((e) => (
                <li key={e.id}>{when(e.createdAt)} · {e.kind.replace(/_/g, " ")} · {e.actorKind}{e.note ? ` · ${e.note}` : ""}</li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
