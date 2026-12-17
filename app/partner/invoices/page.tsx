import * as React from "react";
import Link from "next/link";
import { connection } from "next/server";
import { cardClass, linkClass, PageHeading, pillClass } from "@/components/partner/ui";
import { plainDay } from "@/components/field-services/InvoiceDocument";
import { partnerCustomerInvoiceRows } from "@/lib/field-services/billing";
import {
  CUSTOMER_INVOICE_STANDING_LABEL, daysOverdue, type CustomerInvoiceStanding,
} from "@/lib/field-services/billing-core";
import { londonParts, money } from "@/lib/field-services/jobs-core";
import { canViewPartnerInvoices } from "@/lib/field-services/partners-core";
import { requirePartnerUser } from "@/lib/field-services/partner-session";

export const metadata = { title: "Invoices" };

const TONE: Record<CustomerInvoiceStanding, string> = {
  draft: "bg-slate-100 text-slate-700", outstanding: "bg-sky-50 text-sky-800", due: "bg-amber-50 text-amber-800",
  overdue: "bg-rose-50 text-rose-800", disputed: "bg-amber-50 text-amber-900", paid: "bg-emerald-50 text-emerald-700", void: "bg-slate-100 text-slate-600",
};
const day = (d: Date | null) => (d ? plainDay(d) : "Not issued");

export default function PartnerInvoicesPage() {
  return (
    <React.Suspense fallback={<div className="text-sm text-slate-500">Loading...</div>}>
      <Content />
    </React.Suspense>
  );
}

async function Content() {
  await connection();
  const actor = await requirePartnerUser();
  if (!canViewPartnerInvoices(actor.role)) {
    return (
      <div className="space-y-4">
        <PageHeading title="Invoices" intro="Billing documents for your organisation." />
        <p className={`${cardClass} text-sm text-slate-600`}>Only an organisation administrator or finance user can view invoices.</p>
      </div>
    );
  }
  const asOf = londonParts(new Date()).date;
  const rows = await partnerCustomerInvoiceRows(actor, asOf);
  const visible = rows.filter((r) => r.status === "issued");
  const outstanding = visible.reduce((sum, r) => sum + r.balancePence, 0);
  const overdue = visible.filter((r) => r.standing === "overdue").reduce((sum, r) => sum + r.balancePence, 0);
  return (
    <div className="space-y-6">
      <PageHeading title="Invoices" intro="Issued invoices for your organisation and their payment status. Open an invoice to print it, record a query or raise a dispute." />
      <dl className="grid gap-4 sm:grid-cols-3">
        <div className={cardClass}><dt className="text-sm text-slate-600">Outstanding</dt><dd className="mt-2 font-outfit text-3xl font-black tabular-nums text-[#041635]">{money(outstanding)}</dd></div>
        <div className={cardClass}><dt className="text-sm text-slate-600">Overdue</dt><dd className="mt-2 font-outfit text-3xl font-black tabular-nums text-rose-700">{money(overdue)}</dd></div>
        <div className={cardClass}><dt className="text-sm text-slate-600">Open invoices</dt><dd className="mt-2 font-outfit text-3xl font-black tabular-nums text-[#041635]">{visible.filter((r) => r.balancePence > 0).length}</dd></div>
      </dl>
      {rows.length === 0 ? (
        <p className={`${cardClass} text-sm text-slate-600`}>No invoices have been issued to your organisation yet.</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((i) => {
            const overdueDays = i.standing === "overdue" ? daysOverdue(i.dueOn, asOf) : 0;
            return (
              <li key={i.id} className={`${cardClass} flex flex-wrap items-start justify-between gap-4 text-sm`}>
                <div className="min-w-0">
                  <p className="break-words font-bold text-[#041635]">
                    <Link href={`/partner/invoices/${i.id}`} className={linkClass}>{i.reference}</Link>
                    {i.WorkOrder ? ` · ${i.WorkOrder.title}` : i.Job ? ` · ${i.Job.title}` : ""}
                  </p>
                  <p className="text-slate-600">Issued {day(i.issuedOn)} · due {day(i.dueOn)}{i.purchaseOrderReference ? ` · PO ${i.purchaseOrderReference}` : ""}</p>
                  <p className="text-slate-500">Total {money(i.totalPence)} · paid {money(i.paidPence)} · balance {money(i.balancePence)}{overdueDays > 0 ? ` · ${overdueDays} ${overdueDays === 1 ? "day" : "days"} overdue` : ""}</p>
                </div>
                <span className={`${pillClass} ${TONE[i.standing]}`}>{CUSTOMER_INVOICE_STANDING_LABEL[i.standing]}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
