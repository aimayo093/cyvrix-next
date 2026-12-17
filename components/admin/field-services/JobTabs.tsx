import * as React from "react";
import Link from "next/link";
import { card, field, label, pill, primaryButton, secondaryButton } from "@/components/admin/procurement/ui";
import type { Prisma } from "@/generated/prisma";
import { openInvoices } from "@/lib/field-services/invoices";
import { staffInvoicePath } from "@/lib/field-services/invoices-core";
import { expenseLabel, HELD_STATUSES, jobReference, jobStatusLabel, jobWhen, londonParts, money } from "@/lib/field-services/jobs-core";
import { markPaidAction, undoPaidAction } from "@/lib/field-services/staff-job-actions";
import { prisma } from "@/lib/prisma";
import { InvoiceList } from "./InvoiceList";

/** The Jobs and Earnings tabs of /admin/field-services. */

const link = "font-bold text-[#0f5aab] hover:underline";
const th = "px-4 py-3";
const thead = "border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500";

const live = (now: Date): Prisma.FieldJobWhereInput => ({ status: "offered", Offer: { some: { status: "open", expiresAt: { gt: now } } } });
/** "Offered" with every offer run out counts as not offered, whether or not the daily job has marked it yet. */
const VIEWS = {
  open: { label: "Not finished", where: () => ({ status: { notIn: ["completed", "cancelled"] } }) },
  unassigned: { label: "Nobody assigned", where: (now) => ({ OR: [{ status: "draft" }, { status: "offered", NOT: live(now) }] }) },
  offered: { label: "Waiting for an answer", where: live },
  held: { label: "With an engineer", where: () => ({ status: { in: HELD_STATUSES.filter((s) => s !== "report_submitted") } }) },
  review: { label: "Report to check", where: () => ({ status: "report_submitted" }) },
  completed: { label: "Completed", where: () => ({ status: "completed" }) },
  cancelled: { label: "Cancelled", where: () => ({ status: "cancelled" }) },
} satisfies Record<string, { label: string; where: (now: Date) => Prisma.FieldJobWhereInput }>;
type View = keyof typeof VIEWS;

/** For the overview: what needs someone at CYVRIX. */
export async function jobFigures() {
  const now = new Date();
  const [unassigned, review, held, owed, expenses, invoices] = await Promise.all([
    prisma.fieldJob.count({ where: VIEWS.unassigned.where(now) }),
    prisma.fieldJob.count({ where: VIEWS.review.where() }),
    prisma.fieldJob.count({ where: VIEWS.held.where() }),
    prisma.fieldJobEarning.aggregate({ where: { status: "owed" }, _sum: { payPence: true, travelPence: true } }),
    prisma.fieldJobExpense.count({ where: { status: "claimed" } }),
    openInvoices(),
  ]);
  return { unassigned, review, held, expenses, invoices, owedPence: (owed._sum.payPence ?? 0) + (owed._sum.travelPence ?? 0) };
}

export async function Jobs({ view }: { view?: string }) {
  const now = new Date();
  const key: View = view && Object.hasOwn(VIEWS, view) ? (view as View) : "open";
  const over = key === "completed" || key === "cancelled";
  const rows = await prisma.fieldJob.findMany({
    where: VIEWS[key].where(now),
    orderBy: { startsAt: over ? "desc" : "asc" },
    take: 200,
    select: {
      id: true, number: true, title: true, status: true, town: true, postcodeDistrict: true, startsAt: true, payPence: true, travelPence: true, engineerName: true, customerName: true,
      Offer: { where: { status: "open", expiresAt: { gt: now } }, select: { id: true } },
    },
  });
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <form className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="tab" value="jobs" />
          <div className="space-y-1">
            <label htmlFor="view" className={label}>Show</label>
            <select id="view" name="view" defaultValue={key} className={`${field} min-w-56`}>
              {Object.entries(VIEWS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
          <button type="submit" className={secondaryButton}>Show</button>
        </form>
        <Link href="/admin/field-services/jobs/new" className={primaryButton}>New job</Link>
      </div>
      {rows.length === 0 ? (
        <p className={`${card} text-sm text-slate-600`}>{key === "open" ? "There are no jobs to do. Create one when a customer has agreed the work." : "No jobs here."}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-200 text-left text-sm">
            <thead className={thead}>
              <tr>
                <th scope="col" className={th}>Job</th>
                <th scope="col" className={th}>Where it is</th>
                <th scope="col" className={th}>Starts</th>
                <th scope="col" className={th}>Place</th>
                <th scope="col" className={th}>Engineer</th>
                <th scope="col" className={th}>Pay</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const status = r.status === "offered" && r.Offer.length === 0 ? "draft" : r.status;
                const late = r.startsAt < now && ["draft", "offered", "accepted", "en_route"].includes(status);
                return (
                  <tr key={r.id}>
                    <td className={th}>
                      <Link href={`/admin/field-services/jobs/${r.id}`} className={link}>{r.title}</Link>
                      <span className="block text-xs text-slate-500">{jobReference(r.number)} · {r.customerName}</span>
                    </td>
                    <td className={th}><span className={`${pill} ${status === "report_submitted" || status === "on_hold" ? "bg-amber-50 text-amber-800" : status === "completed" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-700"}`}>{jobStatusLabel(status)}</span></td>
                    <td className={`${th} text-slate-600`}>{jobWhen(r.startsAt)}{late && <span className="block text-xs font-bold text-rose-700">{status === "accepted" || status === "en_route" ? "Not marked as arrived" : "Start time passed"}</span>}</td>
                    <td className={`${th} text-slate-600`}>{r.town}, {r.postcodeDistrict}</td>
                    <td className={`${th} text-slate-600`}>{r.engineerName ?? (r.Offer.length ? `Offered to ${r.Offer.length}` : "Nobody")}</td>
                    <td className={`${th} tabular-nums text-slate-600`}>{money(r.payPence + r.travelPence)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {rows.length === 200 && <p className="text-sm text-slate-500">Showing the first 200.</p>}
    </section>
  );
}

/** A date with no time, as stored for the day a payment was made. */
const dateOnly = (d: Date | null) => (d ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(d) : "");
const londonDay = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Europe/London" });

export async function Earnings({ view, show, founder }: { view?: string; show?: string; founder: boolean }) {
  const onInvoices = view === "invoices";
  const paid = view === "paid";
  const status = paid ? "paid" : "owed";
  const [rows, total, claims, waiting] = await Promise.all([
    onInvoices ? [] : prisma.fieldJobEarning.findMany({
      where: { status },
      orderBy: paid ? { paidOn: "desc" } : { createdAt: "asc" },
      take: 200,
      include: { Job: { select: { id: true, number: true, title: true } }, Expense: { select: { category: true } }, InvoiceLine: { where: { live: true }, select: { Invoice: { select: { id: true, number: true } } } } },
    }),
    onInvoices ? null : prisma.fieldJobEarning.aggregate({ where: { status }, _sum: { payPence: true, travelPence: true } }),
    prisma.fieldJobExpense.findMany({ where: { status: "claimed" }, orderBy: { createdAt: "asc" }, take: 200, include: { Job: { select: { id: true, number: true, title: true } } } }),
    openInvoices(),
  ]);
  const now = new Date();
  const today = londonParts(now).date;
  return (
    <section className="space-y-4">
      <p className="max-w-3xl text-sm leading-relaxed text-slate-600">
        What engineers are owed from approved reports, approved expenses and jobs that ended early. This site pays nobody: pay engineers through your bank, then record it here so they can see it. Never enter bank details. It is owed whether or not they send an invoice.
        {!founder && " Only the founder can record a payment."}
      </p>
      {claims.length > 0 && (
        <section className={`${card} space-y-2 border-[#2691F0] text-sm`} aria-labelledby="claims">
          <h2 id="claims" className="font-outfit text-lg font-black text-[#041635]">Expense claims to check</h2>
          <ul className="divide-y divide-slate-100">
            {claims.map((c) => (
              <li key={c.id} className="py-2 text-slate-700">
                <strong className="tabular-nums">{money(c.amountPence)}</strong> for {expenseLabel(c.category).toLowerCase()}, {c.engineerName}. <Link href={`/admin/field-services/jobs/${c.Job.id}#expenses`} className={link}>{jobReference(c.Job.number)}</Link> {c.Job.title}
              </li>
            ))}
          </ul>
          {claims.length === 200 && <p className="text-slate-500">Showing the first 200.</p>}
        </section>
      )}
      <nav aria-label="Earnings" className="flex flex-wrap items-center gap-2">
        {([["owed", "Owed"], ["paid", "Paid"], ["invoices", waiting ? `Invoices (${waiting})` : "Invoices"]] as const).map(([k, text]) => {
          const here = k === (onInvoices ? "invoices" : status);
          return <Link key={k} href={`/admin/field-services?tab=earnings&view=${k}`} aria-current={here ? "page" : undefined} className={`${secondaryButton} ${here ? "border-[#2691F0]" : ""}`}>{text}</Link>;
        })}
        {total && <p className="ml-2 text-sm text-slate-700">Total {paid ? "paid" : "owed"}: <strong className="tabular-nums">{money((total._sum.payPence ?? 0) + (total._sum.travelPence ?? 0))}</strong>, before any VAT</p>}
      </nav>
      {onInvoices ? (
        <InvoiceList show={show} now={now.getTime()} />
      ) : rows.length === 0 ? (
        <p className={`${card} text-sm text-slate-600`}>{paid ? "No payments have been recorded." : "Nothing is owed."}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((e) => (
            <li key={e.id} className={`${card} flex flex-wrap items-end justify-between gap-4 text-sm`}>
              <div>
                <p className="font-outfit text-lg font-black tabular-nums text-[#041635]">{money(e.payPence + e.travelPence)}</p>
                <p className="text-slate-800">{e.engineerName}{e.travelPence > 0 && <span className="text-slate-500"> · includes {money(e.travelPence)} travel</span>}{e.kind === "part" && <span className="text-slate-500"> · job ended early</span>}{e.kind === "expense" && <span className="text-slate-500"> · expense{e.Expense && `: ${expenseLabel(e.Expense.category).toLowerCase()}`}</span>}</p>
                <p className="text-slate-500"><Link href={`/admin/field-services/jobs/${e.Job.id}`} className={link}>{jobReference(e.Job.number)}</Link> {e.Job.title} · recorded {londonDay.format(e.createdAt)}</p>
                {e.InvoiceLine[0] && <p className="text-slate-700">On invoice <Link href={staffInvoicePath(e.InvoiceLine[0].Invoice.id)} className={link}>{e.InvoiceLine[0].Invoice.number}</Link>{!paid && ". Record the payment there."}</p>}
                {paid && <p className="text-slate-700">Paid {dateOnly(e.paidOn)}, reference {e.paidReference}</p>}
              </div>
              {founder && !paid && !e.InvoiceLine[0] && (
                <form action={markPaidAction} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="earningId" value={e.id} />
                  <div className="space-y-1">
                    <label htmlFor={`on-${e.id}`} className={label}>Date paid</label>
                    <input id={`on-${e.id}`} name="paidOn" type="date" required max={today} className={field} />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor={`ref-${e.id}`} className={label}>Payment reference</label>
                    <input id={`ref-${e.id}`} name="reference" required minLength={3} maxLength={60} className={field} />
                  </div>
                  <button type="submit" className={primaryButton}>Record payment<span className="sr-only"> to {e.engineerName}</span></button>
                </form>
              )}
              {founder && paid && e.profileId && !e.InvoiceLine[0] && (
                <details>
                  <summary className="cursor-pointer font-bold text-[#0f5aab]">Recorded by mistake?</summary>
                  <form action={undoPaidAction} className="mt-2 flex flex-wrap items-end gap-2">
                    <input type="hidden" name="earningId" value={e.id} />
                    <div className="space-y-1">
                      <label htmlFor={`why-${e.id}`} className={label}>What was wrong</label>
                      <input id={`why-${e.id}`} name="reason" required minLength={10} maxLength={300} className={field} />
                    </div>
                    <button type="submit" className={secondaryButton}>Put back to owed</button>
                  </form>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {!onInvoices && rows.length === 200 && <p className="text-sm text-slate-500">Showing the first 200.</p>}
    </section>
  );
}
