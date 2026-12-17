import * as React from "react";
import Link from "next/link";
import { card, pill, secondaryButton } from "@/components/admin/procurement/ui";
import { plainDay } from "@/components/field-services/InvoiceDocument";
import { createCustomerInvoiceAction, disconnectFreeAgentAction } from "@/lib/field-services/billing-actions";
import { freeAgentStatus } from "@/lib/field-services/freeagent";
import {
  customerInvoiceRowsForStaff, filterInvoiceSummaries, invoiceableSources, type CustomerInvoiceFilter,
  type CustomerInvoiceSummary,
} from "@/lib/field-services/billing";
import {
  AGING_BUCKETS, AGING_LABEL, CUSTOMER_INVOICE_STANDING_LABEL, agingBucket, customerInvoiceIssuer,
  daysOverdue, type AgingBucket, type CustomerInvoiceStanding,
} from "@/lib/field-services/billing-core";
import { londonParts, money } from "@/lib/field-services/jobs-core";
import type { Staff } from "@/lib/field-services/jobs";

const FILTERS: { key: CustomerInvoiceFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "open", label: "Open" },
  { key: "overdue", label: "Overdue" },
  { key: "disputed", label: "Disputed" },
  { key: "paid", label: "Paid" },
  { key: "draft", label: "Drafts" },
  { key: "void", label: "Void" },
];
const TONE: Record<CustomerInvoiceStanding, string> = {
  draft: "bg-slate-100 text-slate-700",
  outstanding: "bg-sky-50 text-sky-800",
  due: "bg-amber-50 text-amber-800",
  overdue: "bg-rose-50 text-rose-800",
  disputed: "bg-amber-50 text-amber-900",
  paid: "bg-emerald-50 text-emerald-700",
  void: "bg-slate-100 text-slate-600",
};
const day = (d: Date | null) => (d ? plainDay(d) : "Not issued");

export async function BillingTab({ staff, show }: { staff: Staff; show?: string }) {
  const asOf = londonParts(new Date()).date;
  const filter: CustomerInvoiceFilter = FILTERS.some((f) => f.key === show) ? (show as CustomerInvoiceFilter) : "all";
  const [rows, sources, freeAgent] = await Promise.all([customerInvoiceRowsForStaff(staff, asOf), invoiceableSources(staff), freeAgentStatus()]);
  const shown = filterInvoiceSummaries(rows, filter);
  const issued = rows.filter((r) => r.status === "issued");
  const outstanding = issued.reduce((sum, r) => sum + r.balancePence, 0);
  const overdue = issued.filter((r) => r.standing === "overdue").reduce((sum, r) => sum + r.balancePence, 0);
  const disputed = rows.filter((r) => r.openDispute);
  const aging = new Map<AgingBucket, number>(AGING_BUCKETS.map((bucket) => [bucket, 0]));
  for (const row of issued) {
    if (row.balancePence > 0) aging.set(agingBucket(row.dueOn, asOf), (aging.get(agingBucket(row.dueOn, asOf)) ?? 0) + row.balancePence);
  }
  const issuerConfigured = customerInvoiceIssuer() !== null;
  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-outfit text-lg font-black text-[#041635]">Customer billing</h2>
        <p className="mt-1 max-w-4xl text-sm leading-relaxed text-slate-600">
          Customer invoices are raised from an accepted partner quotation or a completed job&apos;s commercial snapshot. Drafts can be checked before issue; an issued invoice is frozen and visible to the partner&apos;s finance users. Record receipts and disputes here; the CSV register is for manual accounting.
        </p>
      </div>

      {!issuerConfigured && (
        <p role="status" className="max-w-4xl rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold leading-relaxed text-amber-900">
          Set <code>FIELD_SERVICES_CUSTOMER_INVOICE_ISSUER</code> before issuing customer invoices. It is printed as the statutory issuer name and address on the invoice. Optionally set <code>FIELD_SERVICES_CUSTOMER_PAYMENT_DETAILS</code> for the payment instructions.
        </p>
      )}

      <section className={`${card} space-y-3`} aria-labelledby="freeagent">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="freeagent" className="font-outfit text-lg font-black text-[#041635]">FreeAgent accounting</h2>
            <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-600">Send issued customer invoices to FreeAgent as Drafts. CYVRIX does not email the customer; review and send the draft in FreeAgent.</p>
          </div>
          <span className={`${pill} ${freeAgent.connected ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{freeAgent.connected ? "Connected" : "Not connected"}</span>
        </div>
        {!freeAgent.configured ? (
          <p className="text-sm leading-relaxed text-slate-600">
            Set <code>FREEAGENT_CLIENT_ID</code>, <code>FREEAGENT_CLIENT_SECRET</code> and <code>FREEAGENT_REDIRECT_URI</code> in the environment to connect FreeAgent.
            {freeAgent.missing.length > 0 && <> Missing: <code>{freeAgent.missing.join(", ")}</code>.</>}
          </p>
        ) : freeAgent.connected ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <p className="text-slate-700">
              Connected as <strong>{freeAgent.connectedName || freeAgent.connectedEmail || "FreeAgent account"}</strong>
              {freeAgent.connectedEmail && freeAgent.connectedName ? ` (${freeAgent.connectedEmail})` : ""}{freeAgent.sandbox ? " · sandbox" : ""}.
            </p>
            <form action={disconnectFreeAgentAction}><button type="submit" className={secondaryButton}>Disconnect FreeAgent</button></form>
          </div>
        ) : freeAgent.needsReconnect ? (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <p className="text-rose-700">The stored FreeAgent connection cannot be read. Connect again to replace it.</p>
            <a href="/api/admin/field-services/accounting/freeagent/start" className={secondaryButton}>Reconnect FreeAgent</a>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <a href="/api/admin/field-services/accounting/freeagent/start" className={secondaryButton}>Connect FreeAgent</a>
            <p className="text-slate-600">You will be taken to FreeAgent to authorise access{freeAgent.sandbox ? " (sandbox)" : ""}.</p>
          </div>
        )}
      </section>

      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className={card}><dt className="text-sm text-slate-600">Outstanding</dt><dd className="mt-2 font-outfit text-3xl font-black tabular-nums text-[#041635]">{money(outstanding)}</dd></div>
        <div className={card}><dt className="text-sm text-slate-600">Overdue</dt><dd className="mt-2 font-outfit text-3xl font-black tabular-nums text-rose-700">{money(overdue)}</dd></div>
        <div className={card}><dt className="text-sm text-slate-600">Open disputes</dt><dd className="mt-2 font-outfit text-3xl font-black tabular-nums text-amber-800">{disputed.length}</dd></div>
        <div className={card}><dt className="text-sm text-slate-600">Paid invoices</dt><dd className="mt-2 font-outfit text-3xl font-black tabular-nums text-emerald-700">{rows.filter((r) => r.standing === "paid").length}</dd></div>
      </dl>

      <section className={card} aria-labelledby="aging">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 id="aging" className="font-outfit text-lg font-black text-[#041635]">Aged debt</h2>
            <p className="mt-1 text-sm text-slate-600">Outstanding issued invoices by days past the due date, as at {plainDay(new Date(`${asOf}T00:00:00.000Z`))}.</p>
          </div>
          <form action="/api/admin/field-services/customer-invoices/export" method="get" className="flex flex-wrap items-end gap-2 text-sm">
            <div className="space-y-1">
              <label htmlFor="export-from" className="block text-xs font-bold text-slate-600">From</label>
              <input id="export-from" name="from" type="date" className="min-h-9 rounded-xl border border-slate-300 px-2 py-1 text-sm" />
            </div>
            <div className="space-y-1">
              <label htmlFor="export-to" className="block text-xs font-bold text-slate-600">To</label>
              <input id="export-to" name="to" type="date" className="min-h-9 rounded-xl border border-slate-300 px-2 py-1 text-sm" />
            </div>
            <button type="submit" className={secondaryButton}>Download CSV</button>
          </form>
        </div>
        <dl className="mt-4 grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {AGING_BUCKETS.map((bucket) => (
            <div key={bucket} className="rounded-xl border border-slate-100 p-3">
              <dt className="text-xs font-bold text-slate-600">{AGING_LABEL[bucket]}</dt>
              <dd className="mt-1 font-outfit text-xl font-black tabular-nums text-[#041635]">{money(aging.get(bucket) ?? 0)}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className={card} aria-labelledby="invoiceable">
        <h2 id="invoiceable" className="font-outfit text-lg font-black text-[#041635]">Ready to invoice</h2>
        <p className="mt-1 text-sm text-slate-600">Accepted partner quotations and completed jobs with a commercial snapshot and no active invoice.</p>
        {sources.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">Nothing is waiting to be invoiced.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {sources.map((source) => (
              <li key={`${source.kind}-${source.id}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="break-words font-bold text-[#041635]">{source.label}</p>
                  <p className="text-slate-600">{source.detail} · {source.source} · {money(source.totalPence)} {source.currency}</p>
                </div>
                <form action={createCustomerInvoiceAction}>
                  {source.kind === "work_order"
                    ? <input type="hidden" name="workOrderId" value={source.id} />
                    : <input type="hidden" name="jobId" value={source.id} />}
                  <button type="submit" className={secondaryButton}>Create draft invoice</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="invoices">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="invoices" className="font-outfit text-lg font-black text-[#041635]">Customer invoices</h2>
          <nav aria-label="Invoice filters" className="flex flex-wrap gap-3 text-sm">
            {FILTERS.map((f) => (
              <Link
                key={f.key}
                href={`/admin/field-services?tab=billing&show=${f.key}`}
                aria-current={f.key === filter ? "page" : undefined}
                className={`inline-flex min-h-9 items-center font-bold ${f.key === filter ? "text-[#041635] underline underline-offset-4" : "text-[#0f5aab] hover:underline"}`}
              >
                {f.label}
              </Link>
            ))}
          </nav>
        </div>
        {shown.length === 0 ? (
          <p className={`${card} text-sm text-slate-600`}>No customer invoices here.</p>
        ) : (
          <ul className="space-y-3">
            {shown.map((invoice) => <InvoiceRow key={invoice.id} invoice={invoice} asOf={asOf} />)}
          </ul>
        )}
      </section>
    </div>
  );
}

function InvoiceRow({ invoice: i, asOf }: { invoice: CustomerInvoiceSummary; asOf: string }) {
  const overdueDays = i.standing === "overdue" ? daysOverdue(i.dueOn, asOf) : 0;
  return (
    <li className={`${card} flex flex-wrap items-start justify-between gap-4 text-sm`}>
      <div className="min-w-0">
        <p className="break-words font-bold text-[#041635]">
          <Link href={`/admin/field-services/customer-invoices/${i.id}`} className="text-[#0f5aab] hover:underline">{i.reference}</Link>
          {" "}from {i.billToName}
        </p>
        <p className="text-slate-600">
          {i.WorkOrder ? `Work order ${i.WorkOrder.title}` : i.Job ? `Job ${i.Job.title}` : "Direct invoice"}
          {" "}· issued {day(i.issuedOn)} · due {day(i.dueOn)}
        </p>
        <p className="text-slate-500">
          Total {money(i.totalPence)} · paid {money(i.paidPence)} · balance {money(i.balancePence)}
          {overdueDays > 0 ? ` · ${overdueDays} ${overdueDays === 1 ? "day" : "days"} overdue` : ""}
        </p>
      </div>
      <span className={`${pill} ${TONE[i.standing]}`}>{CUSTOMER_INVOICE_STANDING_LABEL[i.standing]}</span>
    </li>
  );
}
