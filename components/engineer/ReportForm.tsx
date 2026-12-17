"use client";

import * as React from "react";
import { unstable_rethrow } from "next/navigation";
import { submitReportAction, type ReportState } from "@/lib/field-services/job-actions";
import { OUTCOMES } from "@/lib/field-services/jobs-core";
import { JobPhotos, type ShownPhoto } from "./JobPhotos";
import { cardClass, Field, inputClass, labelClass, primaryClass } from "./ui";

/** Sends it, and treats a lost connection as one more refusal, so the report stays on the screen. */
async function send(previous: ReportState, fd: FormData): Promise<ReportState> {
  try {
    return await submitReportAction(previous, fd);
  } catch (error) {
    unstable_rethrow(error);
    const values = Object.fromEntries([...fd].filter((e): e is [string, string] => typeof e[1] === "string"));
    return { error: "We could not tell whether that was sent. Check your connection, then try again. Your report is still here.", values };
  }
}

/** A refused report comes back with every word still in it. */
export function ReportForm({ jobId, initial, photos }: { jobId: string; initial: ReportState["values"]; photos: ShownPhoto[] }) {
  const [state, submit, pending] = React.useActionState(send, { error: null, values: initial });
  const v = state.values;
  // A report sent now would leave behind the photos still on their way.
  const [sendingPhotos, setSendingPhotos] = React.useState(false);
  const [outcome, setOutcome] = React.useState(v.outcome ?? "");
  // React clears the form after each try and does not put a controlled radio back, so the choices are redrawn.
  const [tries, setTries] = React.useState({ state, count: 0 });
  if (tries.state !== state) {
    setTries({ state, count: tries.count + 1 });
    // From what was sent: a choice made before the page had finished loading never reached onChange.
    setOutcome(v.outcome ?? "");
  }
  const error = React.useRef<HTMLParagraphElement>(null);
  React.useEffect(() => {
    if (state.error) error.current?.focus();
  }, [state]);
  const area = (id: keyof ReportState["values"], label: string, hint: string | undefined, rows: number, required = false, minLength?: number) => (
    <Field id={id} label={required ? label : `${label} (optional)`} hint={hint}>
      <textarea id={id} name={id} rows={rows} minLength={minLength} maxLength={4000} required={required} readOnly={pending} defaultValue={v[id]} className={inputClass} aria-describedby={hint ? `${id}-hint` : undefined} />
    </Field>
  );

  return (
    <div className="space-y-4">
      <JobPhotos jobId={jobId} photos={photos} onBusy={setSendingPhotos} locked={pending} />
      <form action={submit} className={`${cardClass} space-y-5`}>
        <input type="hidden" name="jobId" value={jobId} />
        {state.error && <p ref={error} role="alert" tabIndex={-1} className="rounded-xl border border-rose-400/25 bg-rose-400/10 p-4 text-base font-semibold leading-relaxed text-rose-200">{state.error}</p>}
        <fieldset key={tries.count} className="space-y-2">
          <legend className={labelClass}>How did it go?</legend>
          {Object.entries(OUTCOMES).map(([value, text]) => (
            <label key={value} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-white/15 bg-[#0a1322] px-4 py-3 text-base text-slate-200 has-checked:border-[#2691F0]/60 has-focus-visible:ring-2 has-focus-visible:ring-[#2691F0]">
              <input type="radio" name="outcome" value={value} required checked={outcome === value} onChange={() => setOutcome(value)} className="h-5 w-5 shrink-0 accent-[#2691F0]" />
              {text}
            </label>
          ))}
        </fieldset>
        {area("workDone", outcome === "not_done" ? "What happened" : "What you did", undefined, 5, true, 20)}
        {area("findings", "What you found", "The fault and its cause, if there was one.", 3)}
        {area("equipment", "Equipment", "Makes, models, serial numbers and asset tags.", 3)}
        {area("materials", "Parts and materials used", undefined, 2)}
        {area("testing", "How you checked it", "For example what you tested, and the result.", 3, outcome === "complete")}
        {area("outstanding", "Still to be done", undefined, 3, outcome === "partial" || outcome === "not_done")}
        <Field id="acknowledgedBy" label="Who on site agreed the work (optional)" hint="Their name, only if they agreed it with you. This is not a signature.">
          <input id="acknowledgedBy" name="acknowledgedBy" maxLength={120} readOnly={pending} defaultValue={v.acknowledgedBy} className={inputClass} aria-describedby="acknowledgedBy-hint" />
        </Field>
        <p className="text-sm leading-relaxed text-slate-300">Please leave out passwords and personal details about people on site. Once sent, a report cannot be changed unless we send it back to you.</p>
        <button type="submit" disabled={pending || sendingPhotos} className={`${primaryClass} disabled:opacity-60`}>{pending ? "Sending" : sendingPhotos ? "Waiting for your photos" : "Send report"}</button>
      </form>
    </div>
  );
}
