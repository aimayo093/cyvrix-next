"use client";

import * as React from "react";
import { card, field, label, primaryButton } from "@/components/admin/procurement/ui";
import { saveJobAction, type JobFormValues } from "@/lib/field-services/staff-job-actions";

type Skill = { id: string; name: string; category: string };
const h2 = "font-outfit text-lg font-black text-[#041635]";
const hint = "text-xs leading-relaxed text-slate-500";

/** Split in two on purpose: what any engineer offered the job reads, and what only the one who accepts it does. */
export function JobForm({ jobId, workOrderId, initial, skills }: { jobId?: string; workOrderId?: string; initial: JobFormValues; skills: Skill[] }) {
  const [state, submit, pending] = React.useActionState(saveJobAction, { error: null, values: initial });
  const v = state.values;
  const categories = [...new Set(skills.map((s) => s.category))];
  const error = React.useRef<HTMLParagraphElement>(null);
  React.useEffect(() => {
    if (state.error) error.current?.focus();
  }, [state]);

  return (
    <form action={submit} className="max-w-3xl space-y-6">
      {jobId && <input type="hidden" name="jobId" value={jobId} />}
      {!jobId && workOrderId && <input type="hidden" name="workOrderId" value={workOrderId} />}
      {state.error && (
        <p ref={error} role="alert" tabIndex={-1} className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-800">{state.error}</p>
      )}

      <section className={`${card} space-y-4`} aria-labelledby="offer-part">
        <div>
          <h2 id="offer-part" className={h2}>What engineers see in the offer</h2>
          <p className="mt-1 text-sm text-slate-600">Do not name the customer or the site here. Not everyone you offer it to will take the job.</p>
        </div>
        <div className="space-y-1">
          <label htmlFor="title" className={label}>Title</label>
          <input id="title" name="title" required minLength={5} maxLength={120} defaultValue={v.title} className={field} />
        </div>
        <div className="space-y-1">
          <label htmlFor="description" className={label}>The work</label>
          <textarea id="description" name="description" required minLength={20} maxLength={4000} rows={5} defaultValue={v.description} className={field} />
        </div>
        <div className="space-y-1">
          <label htmlFor="requirements" className={label}>Tools, certificates and anything the site needs (optional)</label>
          <textarea id="requirements" name="requirements" maxLength={4000} rows={3} defaultValue={v.requirements} className={field} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="town" className={label}>Town</label>
            <input id="town" name="town" required maxLength={120} defaultValue={v.town} className={field} />
          </div>
          <div className="space-y-1">
            <label htmlFor="postcode" className={label}>First half of the postcode</label>
            <input id="postcode" name="postcode" required maxLength={10} defaultValue={v.postcode} className={field} aria-describedby="postcode-hint" />
            <p id="postcode-hint" className={hint}>For example SA11. If you enter it all, only the first half is kept here.</p>
          </div>
          <div className="space-y-1">
            <label htmlFor="startsAt" className={label}>Starts (UK time)</label>
            <input id="startsAt" name="startsAt" type="datetime-local" required defaultValue={v.startsAt} className={field} />
          </div>
          <fieldset className="space-y-1">
            <legend className={label}>Should take</legend>
            <div className="flex items-center gap-2 text-sm text-slate-600">
              <input name="hours" type="number" min={0} max={24} required defaultValue={v.hours} aria-label="Hours" className={`${field} max-w-20`} /> hours
              <input name="minutes" type="number" min={0} max={59} defaultValue={v.minutes} aria-label="Minutes" className={`${field} max-w-20`} /> minutes
            </div>
          </fieldset>
          <div className="space-y-1">
            <label htmlFor="pay" className={label}>Pay for the job (£)</label>
            <input id="pay" name="pay" required inputMode="decimal" maxLength={12} defaultValue={v.pay} className={field} aria-describedby="pay-hint" />
            <p id="pay-hint" className={hint}>What CYVRIX pays the engineer. Never enter what the customer is charged.</p>
          </div>
          <div className="space-y-1">
            <label htmlFor="travel" className={label}>Travel allowance (£, optional)</label>
            <input id="travel" name="travel" inputMode="decimal" maxLength={12} defaultValue={v.travel} className={field} />
          </div>
          <div className="space-y-1">
            <label htmlFor="engineersRequired" className={label}>Engineers needed</label>
            <input id="engineersRequired" name="engineersRequired" type="number" min={1} max={20} required defaultValue={v.engineersRequired ?? "1"} className={field} aria-describedby="engineers-hint" />
            <p id="engineers-hint" className={hint}>Each accepted engineer has their own progress, report and pay at this job&apos;s pay.</p>
          </div>
        </div>
        <div className="space-y-1">
          <label htmlFor="terms" className={label}>Expenses and cancellation</label>
          <textarea id="terms" name="terms" required minLength={10} maxLength={4000} rows={3} defaultValue={v.terms} className={field} aria-describedby="terms-hint" />
          <p id="terms-hint" className={hint}>Which expenses you will cover and how, and what is paid if the job is cancelled. These are the terms they accept.</p>
        </div>
        <fieldset className="space-y-3">
          <legend className={label}>Skills the job needs</legend>
          <p className={hint}>Only engineers whose skill has been checked by one of us can be offered the job.</p>
          <div className="max-h-80 space-y-3 overflow-y-auto rounded-xl border border-slate-200 p-4">
            {categories.map((c) => (
              <div key={c}>
                <p className="text-xs font-bold text-slate-500">{c}</p>
                <div className="mt-1 grid gap-x-4 sm:grid-cols-2">
                  {skills.filter((s) => s.category === c).map((s) => (
                    <label key={s.id} className="flex min-h-11 items-center gap-2 text-sm text-slate-800 lg:min-h-8">
                      <input type="checkbox" name="skillIds" value={s.id} defaultChecked={v.skillIds?.includes(s.id)} className="h-4 w-4 shrink-0 accent-[#0f5aab]" />
                      {s.name}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </fieldset>
      </section>

      <section className={`${card} space-y-4`} aria-labelledby="site-part">
        <div>
          <h2 id="site-part" className={h2}>Site details</h2>
          <p className="mt-1 text-sm text-slate-600">Only the engineer who accepts sees these, and only until the job is over.</p>
        </div>
        <div className="space-y-1">
          <label htmlFor="customerName" className={label}>Customer</label>
          <input id="customerName" name="customerName" required maxLength={120} defaultValue={v.customerName} className={field} />
        </div>
        <div className="space-y-1">
          <label htmlFor="siteAddress" className={label}>Full site address</label>
          <textarea id="siteAddress" name="siteAddress" required minLength={8} maxLength={4000} rows={3} defaultValue={v.siteAddress} className={field} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="contactName" className={label}>Site contact (optional)</label>
            <input id="contactName" name="contactName" maxLength={120} defaultValue={v.contactName} className={field} />
          </div>
          <div className="space-y-1">
            <label htmlFor="contactPhone" className={label}>Contact&apos;s phone (optional)</label>
            <input id="contactPhone" name="contactPhone" type="tel" maxLength={40} defaultValue={v.contactPhone} className={field} />
          </div>
        </div>
        <div className="space-y-1">
          <label htmlFor="instructions" className={label}>Access and instructions (optional)</label>
          <textarea id="instructions" name="instructions" maxLength={4000} rows={4} defaultValue={v.instructions} className={field} aria-describedby="instructions-hint" />
          <p id="instructions-hint" className={hint}>Do not put passwords or alarm codes here. Give those by phone.</p>
        </div>
        <div className="space-y-1">
          <label htmlFor="internalNote" className={label}>Staff note (optional)</label>
          <textarea id="internalNote" name="internalNote" maxLength={4000} rows={2} defaultValue={v.internalNote} className={field} />
          <p className={hint}>No engineer sees this.</p>
        </div>
      </section>

      <button type="submit" disabled={pending} className={`${primaryButton} disabled:opacity-60`}>{pending ? "Saving" : jobId ? "Save job" : "Create job"}</button>
    </form>
  );
}
