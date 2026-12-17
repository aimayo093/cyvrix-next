import * as React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { InvoiceTag } from "@/components/engineer/InvoiceTag";
import { QueryNotice } from "@/components/engineer/QueryNotice";
import { AppLoading, cardClass, primaryClass, secondaryClass, textLinkClass } from "@/components/engineer/ui";
import { InvoiceDocument, plainDay } from "@/components/field-services/InvoiceDocument";
import { PrintButton } from "@/components/field-services/PrintButton";
import { withdrawInvoiceAction } from "@/lib/field-services/invoice-actions";
import { invoiceForEngineer } from "@/lib/field-services/invoices";
import { requireEngineer } from "@/lib/field-services/session";

export const metadata = { title: "Invoice" };

type Props = { params: Promise<{ id: string }> };

export default function EngineerInvoicePage(props: Props) {
  return (
    <React.Suspense fallback={<AppLoading />}>
      <Content {...props} />
    </React.Suspense>
  );
}

const WHAT: Record<string, string> = {
  received: "We have it and will check it. You can withdraw it until we answer.",
  accepted: "We have checked it. It shows as paid once we have paid you.",
  withdrawn: "You withdrew this invoice. The jobs on it can go on another one.",
};

async function Content({ params }: Props) {
  const { profile } = await requireEngineer();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const invoice = await invoiceForEngineer(profile.id, id);
  if (!invoice) notFound();
  return (
    <div className="space-y-4">
      <Link href="/engineer-app/earnings" className={`${textLinkClass} inline-flex min-h-11 items-center text-base`}>Back to earnings</Link>
      <header className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 break-words text-2xl font-bold">Invoice {invoice.number}</h1>
        <InvoiceTag status={invoice.status} />
      </header>
      <QueryNotice />
      <section className={`${cardClass} space-y-3 text-base leading-relaxed`}>
        {invoice.status === "returned" ? (
          <>
            <p className="font-bold">We sent this back because:</p>
            <p className="whitespace-pre-line break-words">{invoice.reviewNote}</p>
            <p className="text-slate-300">This does not change what we owe you. If the jobs are still to be invoiced, send a corrected one.</p>
            <Link href="/engineer-app/earnings/invoices/new" className={primaryClass}>Send a corrected invoice</Link>
          </>
        ) : invoice.status === "paid" && invoice.paidOn ? (
          <p>Paid {plainDay(invoice.paidOn)}, reference {invoice.paidReference}. If it has not reached you, please tell us.</p>
        ) : (
          <p>{WHAT[invoice.status]}</p>
        )}
      </section>
      <InvoiceDocument invoice={invoice} />
      <div className="flex flex-col gap-3 sm:flex-row">
        <PrintButton className={secondaryClass} />
        {invoice.status === "received" && (
          <form action={withdrawInvoiceAction}>
            <input type="hidden" name="invoiceId" value={invoice.id} />
            <button type="submit" className={secondaryClass}>Withdraw this invoice</button>
          </form>
        )}
      </div>
    </div>
  );
}
