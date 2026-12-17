import * as React from "react";
import Link from "next/link";
import { AppLoading, cardClass, secondaryClass, Tag } from "@/components/engineer/ui";
import { canEditApplication, penceToPounds } from "@/lib/field-services/core";
import { earningTotals, myEarnings, workSummary } from "@/lib/field-services/job-views";
import { expenseLabel, jobReference, money } from "@/lib/field-services/jobs-core";
import { requireEngineer } from "@/lib/field-services/session";

export const metadata = { title: "Earnings" };

const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Europe/London" });

export default function EarningsPage() {
  return (
    <React.Suspense fallback={<AppLoading />}>
      <Content />
    </React.Suspense>
  );
}

/** Only what approved reports and ended jobs have put on record. Never an estimate, and "paid" only when the founder recorded it. */
async function Content() {
  const { profile } = await requireEngineer();
  const [{ monthPence }, totals, rows] = await Promise.all([workSummary(profile), earningTotals(profile), myEarnings(profile)]);
  const rates = [
    profile.expectedHourlyPence ? `£${penceToPounds(profile.expectedHourlyPence)} an hour` : null,
    profile.expectedDailyPence ? `£${penceToPounds(profile.expectedDailyPence)} a day` : null,
  ].filter(Boolean);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Earnings</h1>
      <section className={cardClass}>
        <h2 className="text-sm text-slate-300">This month</h2>
        <p className="mt-2 text-3xl font-bold tabular-nums">{money(monthPence)}</p>
        {rows.length === 0 ? (
          <p className="mt-3 text-base leading-relaxed text-slate-300">Nothing yet. What a job pays appears here once we approve your report.</p>
        ) : (
          <>
            <p className="mt-1 text-sm text-slate-300">From jobs approved this month, before any tax. Expenses are not counted here.</p>
            <h2 className="mt-4 border-t border-white/10 pt-4 text-sm text-slate-300">All your jobs, with expenses</h2>
            <dl className="mt-2 grid grid-cols-2 gap-3">
              <div><dt className="text-sm text-slate-300">Owed to you</dt><dd className="mt-1 text-xl font-bold tabular-nums">{money(totals.owedPence)}</dd></div>
              <div><dt className="text-sm text-slate-300">Paid to you</dt><dd className="mt-1 text-xl font-bold tabular-nums">{money(totals.paidPence)}</dd></div>
            </dl>
          </>
        )}
      </section>

      {rows.length > 0 && (
        <section className={cardClass} aria-labelledby="each">
          <h2 id="each" className="text-lg font-bold">Job by job</h2>
          <ul className="mt-1 divide-y divide-white/10">
            {rows.map((e) => (
              <li key={e.id} className="space-y-1 py-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-base font-bold">{e.Job.title}</p>
                  <p className="text-base font-bold tabular-nums">{money(e.payPence + e.travelPence)}</p>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm leading-relaxed text-slate-300">
                    {jobReference(e.Job.number)} · {day.format(e.createdAt)}
                    {e.travelPence > 0 && ` · includes ${money(e.travelPence)} travel`}
                    {e.kind === "part" && " · job ended early"}
                    {e.kind === "expense" && ` · expense${e.Expense ? `: ${expenseLabel(e.Expense.category).toLowerCase()}` : ""}`}
                    {e.status === "paid" && e.paidOn && <span className="block">Paid {day.format(e.paidOn)}, reference {e.paidReference}</span>}
                  </p>
                  <Tag tone={e.status === "paid" ? "good" : "wait"}>{e.status === "paid" ? "Paid" : "Owed"}</Tag>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm leading-relaxed text-slate-300">Something missing or wrong? Write to support@cyvrix.co.uk with the job reference. Please do not email bank details.</p>
        </section>
      )}

      <section className={`${cardClass} space-y-3`}>
        <h2 className="text-lg font-bold">The rate you asked for</h2>
        <p className="text-base leading-relaxed text-slate-300">
          {rates.length ? `You told us you expect ${rates.join(", or ")}.` : "You have not told us what you expect to be paid."} It helps us bring you suitable work. Each offer says what that job pays before you accept it.
        </p>
        {canEditApplication(profile.status) && <Link href="/engineer-app/application/terms" className={secondaryClass}>Change it</Link>}
      </section>
    </div>
  );
}
