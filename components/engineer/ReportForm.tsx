"use client";

import * as React from "react";
import { unstable_rethrow } from "next/navigation";
import { submitReportAction, type ReportState } from "@/lib/field-services/job-actions";
import { OUTCOMES } from "@/lib/field-services/jobs-core";
import type { ReportFieldView } from "@/lib/field-services/report-forms-core";
import { JobPhotos, type ShownPhoto } from "./JobPhotos";
import { SignaturePad } from "./SignaturePad";
import { cardClass, Field, hintClass, inputClass, labelClass, primaryClass } from "./ui";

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
export function ReportForm({ jobId, initial, photos, fields = [], minimumPhotos = 0 }: { jobId: string; initial: ReportState["values"]; photos: ShownPhoto[]; fields?: ReportFieldView[]; minimumPhotos?: number }) {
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
      {minimumPhotos > 0 && (
        <p className="rounded-xl border border-amber-400/25 bg-amber-400/10 p-4 text-base leading-relaxed text-amber-100">
          This service needs at least {minimumPhotos} photo{minimumPhotos === 1 ? "" : "s"} with the report. You have {photos.length} attached{photos.length >= minimumPhotos ? "." : `; ${minimumPhotos - photos.length} more needed before sending.`}
        </p>
      )}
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
        {fields.length > 0 && (
          <section className="space-y-4 rounded-xl border border-white/10 p-4" aria-label="Service report fields">
            <p className="text-sm font-bold text-slate-200">Extra details for this service</p>
            {fields.map((f) => {
              const id = `field_${f.key}`;
              const label = `${f.label}${f.required ? "" : " (optional)"}`;
              if (f.kind === "checkbox") {
                return (
                  <label key={f.id} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-white/15 bg-[#0a1322] px-4 py-3 text-base text-slate-200">
                    <input type="checkbox" id={id} name={id} value="on" required={f.required} disabled={pending} defaultChecked={v[id] === "on"} className="h-5 w-5 shrink-0 accent-[#2691F0]" />
                    <span>{label}{f.helpText && <span className={`block ${hintClass}`}>{f.helpText}</span>}</span>
                  </label>
                );
              }
              if (f.kind === "select") {
                return (
                  <Field key={f.id} id={id} label={label} hint={f.helpText ?? undefined}>
                    <select id={id} name={id} required={f.required} disabled={pending} defaultValue={v[id] ?? ""} className={inputClass} aria-describedby={f.helpText ? `${id}-hint` : undefined}>
                      <option value="">Choose an option</option>
                      {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </Field>
                );
              }
              if (f.kind === "textarea") {
                return (
                  <Field key={f.id} id={id} label={label} hint={f.helpText ?? undefined}>
                    <textarea id={id} name={id} rows={3} required={f.required} maxLength={4000} disabled={pending} defaultValue={v[id] ?? ""} className={inputClass} aria-describedby={f.helpText ? `${id}-hint` : undefined} />
                  </Field>
                );
              }
              return (
                <Field key={f.id} id={id} label={label} hint={f.helpText ?? undefined}>
                  <input id={id} name={id} type={f.kind === "number" ? "number" : f.kind === "date" ? "date" : "text"} step={f.kind === "number" ? "any" : undefined} required={f.required} maxLength={f.kind === "text" ? 4000 : undefined} disabled={pending} defaultValue={v[id] ?? ""} className={inputClass} aria-describedby={f.helpText ? `${id}-hint` : undefined} />
                </Field>
              );
            })}
          </section>
        )}
        <Field id="acknowledgedBy" label="Who on site agreed the work (optional)" hint="Their name, only if they agreed it with you. Add their signature below if they are willing to sign.">
          <input id="acknowledgedBy" name="acknowledgedBy" maxLength={120} readOnly={pending} defaultValue={v.acknowledgedBy} className={inputClass} aria-describedby="acknowledgedBy-hint" />
        </Field>
        <SignaturePad disabled={pending} />
        <p className="text-sm leading-relaxed text-slate-300">Please leave out passwords and personal details about people on site. Once sent, a report cannot be changed unless we send it back to you.</p>
        <button type="submit" disabled={pending || sendingPhotos} className={`${primaryClass} disabled:opacity-60`}>{pending ? "Sending" : sendingPhotos ? "Waiting for your photos" : "Send report"}</button>
      </form>
    </div>
  );
}
