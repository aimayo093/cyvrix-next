import * as React from "react";
import { ratePercent } from "@/lib/field-services/invoices-core";
import { customerInvoiceReference } from "@/lib/field-services/billing-core";
import { money } from "@/lib/field-services/jobs-core";
import { plainDay } from "@/components/field-services/InvoiceDocument";

export type ShownCustomerInvoice = {
  number: number;
  status: string;
  currency: string;
  billToName: string;
  billToAddress: string;
  billToEmail: string | null;
  purchaseOrderReference: string | null;
  notes: string | null;
  paymentTermsDays: number;
  netPence: number;
  vatRateBp: number;
  vatPence: number;
  totalPence: number;
  issuerDetails: string | null;
  paymentDetails: string | null;
  issuedOn: Date | null;
  dueOn: Date | null;
  voidReason?: string | null;
  Line: { id: string; description: string; quantity: number; unitPence: number; totalPence: number }[];
};

/** A customer invoice as issued. The print stylesheet isolates this document when printing. */
export function CustomerInvoiceDocument({ invoice: i }: { invoice: ShownCustomerInvoice }) {
  const vat = i.vatRateBp > 0;
  const issuer = (i.issuerDetails ?? "CYVRIX LIMITED").split("\n").filter(Boolean);
  return (
    <section id="customer-invoice-document" aria-label={`Customer invoice ${customerInvoiceReference(i.number)}`} className="space-y-6 rounded-xl bg-white p-5 text-base text-slate-800 sm:p-8">
      {i.status === "draft" && (
        <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-900 print:hidden">
          Draft preview. This invoice is not valid until it is issued.
        </p>
      )}
      {i.status === "void" && (
        <p role="note" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm font-semibold text-rose-900">
          Void invoice. {i.voidReason ?? "This invoice has been cancelled and is not payable."}
        </p>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-outfit text-2xl font-black text-[#041635]">Invoice</p>
          <p className="break-words font-bold">{customerInvoiceReference(i.number)}</p>
        </div>
        <dl className="text-right text-sm">
          {i.issuedOn ? (
            <>
              <div><dt className="inline text-slate-500">Issued: </dt><dd className="inline">{plainDay(i.issuedOn)}</dd></div>
              <div><dt className="inline text-slate-500">Due: </dt><dd className="inline">{i.dueOn ? plainDay(i.dueOn) : "Not recorded"}</dd></div>
              <div className="text-xs text-slate-500">Payment terms: {i.paymentTermsDays} days</div>
            </>
          ) : <div className="text-slate-500">Not yet issued</div>}
        </dl>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <p className="text-sm font-bold text-slate-600">From</p>
          <p className="break-words font-bold">{issuer[0] ?? "CYVRIX LIMITED"}</p>
          {issuer.length > 1 && <p className="whitespace-pre-line break-words">{issuer.slice(1).join("\n")}</p>}
        </div>
        <div>
          <p className="text-sm font-bold text-slate-600">Bill to</p>
          <p className="break-words font-bold">{i.billToName}</p>
          <p className="whitespace-pre-line break-words">{i.billToAddress}</p>
          {i.billToEmail && <p className="break-words text-sm text-slate-600">{i.billToEmail}</p>}
          {i.purchaseOrderReference && <p className="mt-1 text-sm text-slate-600">Purchase order: {i.purchaseOrderReference}</p>}
        </div>
      </div>

      <table className="w-full text-left">
        <thead className="border-b border-slate-300 text-sm text-slate-600">
          <tr>
            <th scope="col" className="py-2 pr-3 font-bold">Description</th>
            <th scope="col" className="whitespace-nowrap py-2 pr-3 text-right font-bold">Qty</th>
            <th scope="col" className="whitespace-nowrap py-2 pr-3 text-right font-bold">Unit</th>
            <th scope="col" className="whitespace-nowrap py-2 text-right font-bold">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {i.Line.map((l) => (
            <tr key={l.id}>
              <td className="py-3 pr-3 align-top"><span className="break-words">{l.description}</span></td>
              <td className="whitespace-nowrap py-3 pr-3 text-right align-top tabular-nums">{l.quantity}</td>
              <td className="whitespace-nowrap py-3 pr-3 text-right align-top tabular-nums">{money(l.unitPence)}</td>
              <td className="whitespace-nowrap py-3 text-right align-top tabular-nums">{money(l.totalPence)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-slate-300">
          {vat && (
            <>
              <tr>
                <th scope="row" colSpan={3} className="pt-3 pr-3 text-right font-normal">Net</th>
                <td className="whitespace-nowrap pt-3 text-right tabular-nums">{money(i.netPence)}</td>
              </tr>
              <tr>
                <th scope="row" colSpan={3} className="pt-1 pr-3 text-right font-normal">VAT at {ratePercent(i.vatRateBp)}</th>
                <td className="whitespace-nowrap pt-1 text-right tabular-nums">{money(i.vatPence)}</td>
              </tr>
            </>
          )}
          <tr className="text-lg font-bold text-[#041635]">
            <th scope="row" colSpan={3} className="pt-3 pr-3 text-right">Total</th>
            <td className="whitespace-nowrap pt-3 text-right tabular-nums">{money(i.totalPence)}</td>
          </tr>
        </tfoot>
      </table>

      {i.notes && (
        <div>
          <p className="text-sm font-bold text-slate-600">Notes</p>
          <p className="mt-1 whitespace-pre-line break-words text-sm">{i.notes}</p>
        </div>
      )}

      {i.paymentDetails && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-sm font-bold text-slate-600">How to pay</p>
          <p className="mt-1 whitespace-pre-line break-words text-sm">{i.paymentDetails}</p>
          <p className="mt-2 text-xs text-slate-500">Please quote {customerInvoiceReference(i.number)} with your payment.</p>
        </div>
      )}

      <footer className="border-t border-slate-300 pt-3 text-xs text-slate-500">
        {i.status === "issued" ? "This invoice was issued from the CYVRIX Field Services billing record. Amounts and issue details are fixed once issued." : "CYVRIX Field Services customer invoice record."}
      </footer>
    </section>
  );
}
