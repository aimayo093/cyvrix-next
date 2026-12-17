import * as React from "react";
import { ratePercent } from "@/lib/field-services/invoices-core";
import { money } from "@/lib/field-services/jobs-core";

/** An invoice as sent, the same for the engineer and for us. On paper it is all that prints (globals.css). */

export type ShownInvoice = {
  number: string;
  issuedOn: Date;
  fromName: string;
  fromAddress: string;
  billTo: string;
  vatNumber: string | null;
  vatRateBp: number;
  netPence: number;
  vatPence: number;
  totalPence: number;
  Line: { id: string; description: string; suppliedOn: Date; payPence: number; travelPence: number }[];
};

/** For a date stored with no time. */
export const plainDay = (d: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(d);

export function InvoiceDocument({ invoice: i }: { invoice: ShownInvoice }) {
  const vat = i.vatNumber !== null;
  return (
    <section id="invoice-document" aria-label={`Invoice ${i.number}`} className="space-y-6 rounded-xl bg-white p-5 text-base text-slate-800 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-outfit text-2xl font-black text-[#041635]">Invoice</p>
          <p className="break-words font-bold">{i.number}</p>
        </div>
        <p>Date: {plainDay(i.issuedOn)}</p>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <p className="text-sm font-bold text-slate-600">From</p>
          <p className="break-words font-bold">{i.fromName}</p>
          <p className="whitespace-pre-line break-words">{i.fromAddress}</p>
          {vat && <p className="mt-1">VAT number {i.vatNumber}</p>}
        </div>
        <div>
          <p className="text-sm font-bold text-slate-600">To</p>
          <p className="whitespace-pre-line break-words">{i.billTo}</p>
        </div>
      </div>
      <table className="w-full text-left">
        <thead className="border-b border-slate-300 text-sm text-slate-600">
          <tr>
            <th scope="col" className="py-2 pr-3 font-bold">Work</th>
            <th scope="col" className="whitespace-nowrap py-2 text-right font-bold">{vat ? "Before VAT" : "Amount"}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {i.Line.map((l) => (
            <tr key={l.id}>
              <td className="py-3 pr-3 align-top">
                <span className="break-words">{l.description}</span>
                <span className="block text-sm text-slate-600">
                  Job date {plainDay(l.suppliedOn)}
                  {l.travelPence > 0 && `, includes ${money(l.travelPence)} travel`}
                </span>
              </td>
              <td className="py-3 text-right align-top tabular-nums">{money(l.payPence + l.travelPence)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-slate-300">
          {vat && (
            <>
              <tr>
                <th scope="row" className="pt-3 pr-3 text-right font-normal">Before VAT</th>
                <td className="pt-3 text-right tabular-nums">{money(i.netPence)}</td>
              </tr>
              <tr>
                <th scope="row" className="pt-1 pr-3 text-right font-normal">VAT at {ratePercent(i.vatRateBp)}</th>
                <td className="pt-1 text-right tabular-nums">{money(i.vatPence)}</td>
              </tr>
            </>
          )}
          <tr className="text-lg font-bold text-[#041635]">
            <th scope="row" className="pt-3 pr-3 text-right">Total</th>
            <td className="pt-3 text-right tabular-nums">{money(i.totalPence)}</td>
          </tr>
        </tfoot>
      </table>
    </section>
  );
}
