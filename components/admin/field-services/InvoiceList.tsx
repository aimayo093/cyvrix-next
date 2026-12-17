import * as React from "react";
import Link from "next/link";
import { card, pill } from "@/components/admin/procurement/ui";
import { plainDay } from "@/components/field-services/InvoiceDocument";
import { INVOICE_VIEWS, staffInvoices, type InvoiceView } from "@/lib/field-services/invoices";
import { STAFF_INVOICE_LABEL, staffInvoicePath, type InvoiceStatus } from "@/lib/field-services/invoices-core";
import { money } from "@/lib/field-services/jobs-core";

const DAY = 24 * 3_600_000;
const age = (since: Date, now: number) => {
  const days = Math.floor((now - since.getTime()) / DAY);
  return days === 0 ? "today" : days === 1 ? "1 day ago" : `${days} days ago`;
};

/** Engineers' invoices, inside the Earnings tab. */
export async function InvoiceList({ show, now }: { show?: string; now: number }) {
  const key: InvoiceView = show && Object.hasOwn(INVOICE_VIEWS, show) ? (show as InvoiceView) : "open";
  const rows = await staffInvoices(key);
  return (
    <div className="space-y-4">
      <nav aria-label="Invoices" className="flex flex-wrap gap-4 text-sm">
        {Object.entries(INVOICE_VIEWS).map(([k, v]) => (
          <Link
            key={k}
            href={`/admin/field-services?tab=earnings&view=invoices&show=${k}`}
            aria-current={k === key ? "page" : undefined}
            className={`inline-flex min-h-11 items-center font-bold lg:min-h-9 ${k === key ? "text-[#041635] underline underline-offset-4" : "text-[#0f5aab] hover:underline"}`}
          >
            {v.label}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <p className={`${card} text-sm text-slate-600`}>{key === "open" ? "No invoices are waiting." : "No invoices here."}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((i) => (
            <li key={i.id} className={`${card} flex flex-wrap items-center justify-between gap-4 text-sm`}>
              <div className="min-w-0">
                <p className="font-outfit text-lg font-black tabular-nums text-[#041635]">{money(i.totalPence)}</p>
                <p className="break-words text-slate-800">
                  <Link href={staffInvoicePath(i.id)} className="font-bold text-[#0f5aab] hover:underline">{i.number}</Link> from {i.engineerName}
                  {i.vatPence > 0 && <span className="text-slate-500"> · includes {money(i.vatPence)} VAT</span>}
                </p>
                <p className="text-slate-500">
                  Dated {plainDay(i.issuedOn)}
                  {key === "open" && `, received ${age(i.createdAt, now)}`}
                  {i.paidOn && `, paid ${plainDay(i.paidOn)}, reference ${i.paidReference}`}
                </p>
              </div>
              <span className={`${pill} ${i.status === "received" || i.status === "accepted" ? "bg-amber-50 text-amber-800" : i.status === "returned" || i.status === "withdrawn" ? "bg-slate-100 text-slate-700" : "bg-emerald-50 text-emerald-700"}`}>
                {STAFF_INVOICE_LABEL[i.status as InvoiceStatus]}
              </span>
            </li>
          ))}
        </ul>
      )}
      {rows.length === 200 && <p className="text-sm text-slate-500">Showing the first 200.</p>}
    </div>
  );
}
