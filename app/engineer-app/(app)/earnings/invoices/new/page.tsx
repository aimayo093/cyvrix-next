import * as React from "react";
import Link from "next/link";
import { InvoiceForm } from "@/components/engineer/InvoiceForm";
import { AppLoading, cardClass, textLinkClass } from "@/components/engineer/ui";
import { invoiceDesk } from "@/lib/field-services/invoices";
import { jobReference } from "@/lib/field-services/jobs-core";
import { requireEngineer } from "@/lib/field-services/session";

export const metadata = { title: "Send an invoice" };

const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Europe/London" });

export default function NewInvoicePage() {
  return (
    <React.Suspense fallback={<AppLoading />}>
      <Content />
    </React.Suspense>
  );
}

async function Content() {
  const { profile } = await requireEngineer();
  const desk = await invoiceDesk(profile.id);
  return (
    <div className="space-y-4">
      <Link href="/engineer-app/earnings" className={`${textLinkClass} inline-flex min-h-11 items-center text-base`}>Back to earnings</Link>
      <h1 className="text-2xl font-bold">Send an invoice</h1>
      <section className={cardClass}>
        {desk.closed !== null ? (
          <p className="text-base leading-relaxed text-slate-300">{desk.closed}</p>
        ) : desk.ready.length === 0 ? (
          <p className="text-base leading-relaxed text-slate-300">There is nothing to invoice for at the moment. A job can go on an invoice once we approve your report.</p>
        ) : (
          <InvoiceForm
            billTo={desk.billTo}
            more={Math.max(0, desk.total.jobs - desk.ready.length)}
            start={desk.start}
            jobs={desk.ready.map((e) => ({
              id: e.id,
              reference: jobReference(e.Job.number),
              title: e.Job.title,
              day: day.format(e.Job.startsAt),
              pence: e.payPence + e.travelPence,
              note: e.kind === "part" ? "job ended early" : null,
            }))}
          />
        )}
      </section>
    </div>
  );
}
