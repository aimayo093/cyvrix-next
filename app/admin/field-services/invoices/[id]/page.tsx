import * as React from "react";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { connection } from "next/server";
import { card, field, label, pill, primaryButton, secondaryButton, when } from "@/components/admin/procurement/ui";
import { AdminStatusNotice } from "@/components/admin/AdminStatusNotice";
import { InvoiceDocument, plainDay } from "@/components/field-services/InvoiceDocument";
import { PrintButton } from "@/components/field-services/PrintButton";
import { PrivateRouteFallback } from "@/components/shared/PrivateRouteFallback";
import { requireAdmin } from "@/lib/auth";
import { ENGAGEMENT_CLASSES } from "@/lib/field-services/core";
import { acceptInvoiceAction, payInvoiceAction, returnInvoiceAction, undoInvoicePaidAction } from "@/lib/field-services/invoice-actions";
import { invoiceForStaff } from "@/lib/field-services/invoices";
import { canInvoiceAs, STAFF_INVOICE_LABEL, type InvoiceStatus } from "@/lib/field-services/invoices-core";
import { londonParts, money } from "@/lib/field-services/jobs-core";
import { canReviewEngineers } from "@/lib/roles";

export const metadata = { title: "Engineer's invoice" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ status?: string; message?: string }> };

export default function StaffInvoicePage(props: Props) {
  return (
    <React.Suspense fallback={<PrivateRouteFallback />}>
      <Content {...props} />
    </React.Suspense>
  );
}

const link = "font-bold text-[#0f5aab] hover:underline";
const h2 = "font-outfit text-lg font-black text-[#041635]";

async function Content({ params, searchParams }: Props) {
  await connection();
  const user = await requireAdmin();
  if (!canReviewEngineers(user.role)) forbidden();
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const found = await invoiceForStaff({ id: user.id, role: user.role }, id);
  if (!found) notFound();
  const { invoice, names } = found;
  const founder = user.role === "SUPER_ADMIN";
  const open = invoice.status === "received" || invoice.status === "accepted";
  const engineer = invoice.Profile;
  const jobs = [...new Map(invoice.Line.map((l) => [l.Earning.jobId, l.description])).entries()];
  const idField = <input type="hidden" name="invoiceId" value={invoice.id} />;

  return (
    <div className="space-y-6">
      <Link href="/admin/field-services?tab=earnings&view=invoices" className={`text-sm ${link}`}>← Invoices</Link>
      <header>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words font-outfit text-2xl font-black text-[#041635]">Invoice {invoice.number}</h1>
          <span className={`${pill} ${open ? "bg-amber-50 text-amber-800" : invoice.status === "paid" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-700"}`}>
            {STAFF_INVOICE_LABEL[invoice.status as InvoiceStatus]}
          </span>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          {money(invoice.totalPence)} from {engineer ? <Link href={`/admin/field-services/${engineer.id}`} className={link}>{invoice.engineerName}</Link> : `${invoice.engineerName}, whose account has been deleted`} · received {when(invoice.createdAt)}
        </p>
      </header>
      <AdminStatusNotice status={sp.status} message={sp.message} />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200">
            <InvoiceDocument invoice={invoice} />
          </div>
          <PrintButton className={secondaryButton} />
        </div>

        <aside className="space-y-6 text-sm">
          {open && (
            <section className={`${card} space-y-3`} aria-labelledby="check">
              <h2 id="check" className={h2}>What to check</h2>
              <ul className="list-disc space-y-2 pl-5 leading-relaxed text-slate-700">
                <li>The amounts before VAT are the ones recorded under Earnings. The engineer cannot change them.</li>
                <li>The name and address are the engineer&apos;s own. On their record: {engineer?.businessName || "no business name"}{engineer?.companyNumber && `, company ${engineer.companyNumber}`}.</li>
                {invoice.vatNumber ? (
                  <li>
                    They have charged VAT. Check that {invoice.vatNumber} belongs to them at{" "}
                    <a href="https://www.gov.uk/check-uk-vat-number" target="_blank" rel="noreferrer" className={link}>gov.uk</a>. This site does not check it.
                    {engineer && !engineer.vatRegistered && " Their application said they were not registered."}
                  </li>
                ) : (
                  <li>No VAT is charged.{engineer?.vatRegistered && " Their application said they are registered, so ask them."}</li>
                )}
                {engineer && !canInvoiceAs(engineer.engagementClass) && (
                  <li className="font-bold text-rose-700">
                    They are now recorded as {engineer.engagementClass ? ENGAGEMENT_CLASSES[engineer.engagementClass as keyof typeof ENGAGEMENT_CLASSES].toLowerCase() : "unclassified"}, not as working for themselves. Take advice before paying this way.
                  </li>
                )}
              </ul>
            </section>
          )}

          {open && (
            <section className={`${card} space-y-4`} aria-labelledby="answer">
              <h2 id="answer" className={h2}>Answer it</h2>
              {invoice.status === "received" && (
                <form action={acceptInvoiceAction}>
                  {idField}
                  <button type="submit" className={primaryButton}>Accept the invoice</button>
                </form>
              )}
              <details>
                <summary className="cursor-pointer font-bold text-[#0f5aab]">Send it back</summary>
                <form action={returnInvoiceAction} className="mt-3 space-y-2">
                  {idField}
                  <label htmlFor="note" className={label}>What is wrong</label>
                  <textarea id="note" name="note" required minLength={10} maxLength={1000} rows={4} aria-describedby="note-hint" className={field} />
                  <p id="note-hint" className="leading-relaxed text-slate-600">The engineer sees this. What we owe them does not change, and it is still due whether or not they send another.</p>
                  <button type="submit" className={secondaryButton}>Send it back</button>
                </form>
              </details>
            </section>
          )}

          {open && (
            <section className={`${card} space-y-3`} aria-labelledby="pay">
              <h2 id="pay" className={h2}>Record a payment</h2>
              {founder ? (
                <form action={payInvoiceAction} className="space-y-3">
                  <p className="leading-relaxed text-slate-600">Pay {money(invoice.totalPence)} through your bank first. This site pays nobody. Never enter bank details.{invoice.status === "received" && " Recording a payment also accepts the invoice."}</p>
                  {idField}
                  <div className="space-y-1">
                    <label htmlFor="paidOn" className={label}>Date paid</label>
                    <input id="paidOn" name="paidOn" type="date" required max={londonParts(new Date()).date} className={field} />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="reference" className={label}>Payment reference</label>
                    <input id="reference" name="reference" required minLength={3} maxLength={60} className={field} />
                  </div>
                  <button type="submit" className={primaryButton}>Record payment of {money(invoice.totalPence)}</button>
                </form>
              ) : (
                <p className="leading-relaxed text-slate-600">Only the founder can record a payment.</p>
              )}
            </section>
          )}

          {!open && (
            <section className={`${card} space-y-3 leading-relaxed text-slate-700`} aria-labelledby="outcome">
              <h2 id="outcome" className={h2}>What happened</h2>
              {invoice.status === "withdrawn" && <p>The engineer withdrew it before we answered. The jobs on it can go on another invoice.</p>}
              {invoice.status === "returned" && (
                <>
                  <p>Sent back by {names.get(invoice.reviewedById ?? "") ?? "a former member of staff"} on {when(invoice.reviewedAt)}:</p>
                  <p className="whitespace-pre-line break-words">{invoice.reviewNote}</p>
                </>
              )}
              {invoice.status === "paid" && invoice.paidOn && (
                <>
                  <p>Paid {plainDay(invoice.paidOn)}, reference {invoice.paidReference}. Recorded by {names.get(invoice.paidById ?? "") ?? "a former member of staff"}.</p>
                  {founder && engineer && (
                    <details>
                      <summary className="cursor-pointer font-bold text-[#0f5aab]">Recorded by mistake?</summary>
                      <form action={undoInvoicePaidAction} className="mt-3 space-y-2">
                        {idField}
                        <label htmlFor="reason" className={label}>What was wrong</label>
                        <input id="reason" name="reason" required minLength={10} maxLength={300} className={field} />
                        <button type="submit" className={secondaryButton}>Put back to owed</button>
                      </form>
                    </details>
                  )}
                </>
              )}
            </section>
          )}

          <section className={`${card} space-y-2`} aria-labelledby="jobs">
            <h2 id="jobs" className={h2}>Jobs on it</h2>
            <ul className="space-y-1">
              {jobs.map(([jobId, description]) => <li key={jobId}><Link href={`/admin/field-services/jobs/${jobId}`} className={`${link} break-words`}>{description}</Link></li>)}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
