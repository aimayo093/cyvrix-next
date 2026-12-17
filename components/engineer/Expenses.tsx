import { withdrawExpenseAction } from "@/lib/field-services/job-actions";
import type { jobForEngineer } from "@/lib/field-services/job-views";
import { EXPENSE_STATUS_LABEL, expenseLabel, jobReference, londonParts, money } from "@/lib/field-services/jobs-core";
import { ExpenseForm } from "./ExpenseForm";
import { cardClass, Tag, textLinkClass } from "./ui";

type Shown = NonNullable<Awaited<ReturnType<typeof jobForEngineer>>>["expenses"];

/** Stored as a date with no time. */
const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });

/** What this engineer has claimed back on the job, and a form to claim more. */
export function Expenses({ job, expenses }: { job: { id: string; number: number }; expenses: Shown }) {
  if (!expenses.open && expenses.claims.length === 0) return null;
  return (
    <section className={`${cardClass} space-y-3`} aria-labelledby="expenses">
      <div>
        <h2 id="expenses" className="text-lg font-bold">Expenses</h2>
        <p className="mt-1 text-base leading-relaxed text-slate-300">Claim back a cost the terms of this job allow. We check each claim, and an approved one is added to what we owe you.</p>
      </div>
      {expenses.claims.length > 0 && (
        <ul className="divide-y divide-white/10">
          {expenses.claims.map((c) => (
            <li key={c.id} className="space-y-1 py-3">
              <div className="flex items-start justify-between gap-3 text-base font-bold">
                <p>{expenseLabel(c.category)}</p>
                <p className="tabular-nums">{money(c.amountPence)}</p>
              </div>
              <div className="flex items-start justify-between gap-3">
                <p className="min-w-0 break-words text-sm leading-relaxed text-slate-300">{c.description}<span className="block">Spent {day.format(c.spentOn)}</span></p>
                <Tag tone={c.status === "approved" ? "good" : c.status === "refused" ? "bad" : c.status === "claimed" ? "wait" : "plain"}>{EXPENSE_STATUS_LABEL[c.status] ?? c.status}</Tag>
              </div>
              {c.noReceipt && <p className="break-words text-sm leading-relaxed text-slate-300">No receipt: {c.noReceipt}</p>}
              {c.reviewNote && <p className="whitespace-pre-line break-words rounded-xl bg-white/5 p-4 text-base leading-relaxed text-slate-200"><span className="mb-1 block text-sm font-bold text-slate-300">Our reply</span>{c.reviewNote}</p>}
              {expenses.open && (c.receipt || c.status === "claimed") && (
                <div className="flex flex-wrap gap-x-6">
                  {c.receipt && <a href={`/api/engineer/expenses/${c.id}`} target="_blank" rel="noreferrer" className={`${textLinkClass} inline-flex min-h-11 items-center text-sm`}>See the receipt<span className="sr-only"> for {c.description}</span></a>}
                  {c.status === "claimed" && (
                    <form action={withdrawExpenseAction}>
                      <input type="hidden" name="jobId" value={job.id} />
                      <input type="hidden" name="expenseId" value={c.id} />
                      <button type="submit" className={`${textLinkClass} min-h-11 text-sm`}>Withdraw<span className="sr-only"> the claim for {c.description}</span></button>
                    </form>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {expenses.open && (
        <details className="border-t border-white/10 pt-2">
          <summary className={`${textLinkClass} inline-flex min-h-11 cursor-pointer items-center text-base`}>Claim an expense</summary>
          <ExpenseForm jobId={job.id} reference={jobReference(job.number)} today={londonParts(new Date()).date} />
        </details>
      )}
    </section>
  );
}
