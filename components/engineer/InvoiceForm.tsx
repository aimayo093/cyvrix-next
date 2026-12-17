"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { sendInvoiceAction } from "@/lib/field-services/invoice-actions";
import { invoicePath, MAX_NUMBER, ratePercent, VAT_RATE_BP, vatOn, type InvoiceInput } from "@/lib/field-services/invoices-core";
import { money } from "@/lib/field-services/jobs-core";
import { Field, hintClass, inputClass, primaryClass } from "./ui";

type Job = { id: string; reference: string; title: string; day: string; pence: number; note: string | null };
type Start = { number: string; fromName: string; fromAddress: string; vatRegistered: boolean; vatNumber: string };

const choice =
  "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-white/15 bg-[#0a1322] px-4 py-3 text-base text-slate-200 has-checked:border-[#2691F0]/60 has-focus-visible:ring-2 has-focus-visible:ring-[#2691F0]";
const mark = "h-5 w-5 shrink-0 accent-[#2691F0]";

/** The amounts are ours and cannot be typed. What is shown here is worked out again when it is sent. */
export function InvoiceForm({ jobs, more, billTo, start }: { jobs: Job[]; /** How many do not fit on this invoice. */ more: number; billTo: string; start: Start }) {
  const router = useRouter();
  const [chosen, setChosen] = React.useState(() => new Set(jobs.map((j) => j.id)));
  const [number, setNumber] = React.useState(start.number);
  const [fromName, setFromName] = React.useState(start.fromName);
  const [fromAddress, setFromAddress] = React.useState(start.fromAddress);
  const [registered, setRegistered] = React.useState(start.vatRegistered);
  const [vatNumber, setVatNumber] = React.useState(start.vatNumber);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, begin] = React.useTransition();
  // The same invoice keeps its id until it is sent or altered, so trying again after a lost connection cannot send it twice.
  const attempt = React.useRef<{ id: string; of: string } | null>(null);
  const problem = React.useRef<HTMLParagraphElement>(null);
  React.useEffect(() => {
    if (error) problem.current?.focus();
  }, [error]);

  const picked = jobs.filter((j) => chosen.has(j.id));
  const net = picked.reduce((n, j) => n + j.pence, 0);
  const vat = registered ? vatOn(net, VAT_RATE_BP) : 0;

  /** Changing anything takes the old problem away. */
  function change<T>(set: (v: T) => void, value: T) {
    set(value);
    setError(null);
  }
  function toggle(id: string) {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    change(setChosen, next);
  }

  function send(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    setError(null);
    begin(async () => {
      const typed: Omit<InvoiceInput, "id"> = { earningIds: picked.map((j) => j.id), number, fromName, fromAddress, vatNumber: registered ? vatNumber : null };
      const of = JSON.stringify(typed);
      if (attempt.current?.of !== of) attempt.current = { id: crypto.randomUUID(), of };
      const { id } = attempt.current;
      let refused: string | null;
      try {
        ({ error: refused } = await sendInvoiceAction({ id, ...typed }));
      } catch {
        refused = "We could not tell whether that was sent. Check your connection, then press Send invoice again. It will not be sent twice.";
      }
      if (refused) {
        setError(refused);
        return;
      }
      router.replace(`${invoicePath(id)}?status=success&message=${encodeURIComponent("Invoice sent. We will check it.")}`);
    });
  }

  return (
    <form onSubmit={send} className="space-y-6" noValidate>
      <fieldset className="space-y-3" disabled={pending}>
        <legend className="mb-3 text-lg font-bold">Jobs to invoice for</legend>
        {jobs.map((j) => (
          <label key={j.id} className={choice}>
            <input type="checkbox" checked={chosen.has(j.id)} onChange={() => toggle(j.id)} className={mark} />
            <span className="min-w-0 flex-1">
              <span className="block break-words font-bold text-white">{j.title}</span>
              <span className="block text-sm text-slate-300">{[j.reference, j.day, j.note].filter(Boolean).join(", ")}</span>
            </span>
            <span className="font-bold tabular-nums text-white">{money(j.pence)}</span>
          </label>
        ))}
        {more > 0 && <p className={hintClass}>These are your oldest {jobs.length}, which is as many as one invoice can hold. You can send another for the other {more} afterwards.</p>}
        <p className={hintClass}>Expenses are not listed. We pay those back from your claim, so leave them off your invoices.</p>
      </fieldset>

      <fieldset className="space-y-5" disabled={pending}>
        <legend className="mb-3 text-lg font-bold">Your details</legend>
        <Field id="number" label="Invoice number" hint="From your own records. Each invoice needs a different one.">
          <input id="number" value={number} onChange={(e) => change(setNumber, e.target.value)} maxLength={MAX_NUMBER} autoComplete="off" aria-describedby="number-hint" className={inputClass} />
        </Field>
        <Field id="fromName" label="Your name or business name">
          <input id="fromName" value={fromName} onChange={(e) => change(setFromName, e.target.value)} maxLength={120} autoComplete="organization" className={inputClass} />
        </Field>
        <Field id="fromAddress" label="Your business address" hint="An invoice has to show it.">
          <textarea id="fromAddress" value={fromAddress} onChange={(e) => change(setFromAddress, e.target.value)} rows={4} maxLength={400} autoComplete="street-address" aria-describedby="fromAddress-hint" className={inputClass} />
        </Field>
      </fieldset>

      <fieldset className="space-y-3" disabled={pending}>
        <legend className="mb-3 text-lg font-bold">Are you registered for VAT?</legend>
        <label className={choice}>
          <input type="radio" name="vat" checked={!registered} onChange={() => change(setRegistered, false)} className={mark} />
          No
        </label>
        <label className={choice}>
          <input type="radio" name="vat" checked={registered} onChange={() => change(setRegistered, true)} className={mark} />
          Yes, add VAT at {ratePercent(VAT_RATE_BP)}
        </label>
        {registered && (
          <Field id="vatNumber" label="VAT number" hint="9 or 12 digits, as on your VAT certificate.">
            <input id="vatNumber" value={vatNumber} onChange={(e) => change(setVatNumber, e.target.value)} maxLength={24} autoComplete="off" aria-describedby="vatNumber-hint" className={inputClass} />
          </Field>
        )}
      </fieldset>

      <div className="space-y-4 border-t border-white/10 pt-5">
        <div>
          <p className="text-sm text-slate-300">Addressed to</p>
          <p className="whitespace-pre-line text-base">{billTo}</p>
        </div>
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-base">
          {registered && (
            <>
              <dt className="text-slate-300">Before VAT</dt>
              <dd className="text-right tabular-nums">{money(net)}</dd>
              <dt className="text-slate-300">VAT at {ratePercent(VAT_RATE_BP)}</dt>
              <dd className="text-right tabular-nums">{money(vat)}</dd>
            </>
          )}
          <dt className="text-lg font-bold">Total</dt>
          <dd className="text-right text-lg font-bold tabular-nums">{money(net + vat)}</dd>
        </dl>
        <p className={hintClass}>Please do not put bank details anywhere on this form.</p>
        {error && (
          <p ref={problem} tabIndex={-1} role="alert" className="rounded-xl bg-rose-400/10 p-4 text-base font-semibold leading-relaxed text-rose-200 focus:outline-none">
            {error}
          </p>
        )}
        <button type="submit" disabled={pending} className={`${primaryClass} disabled:opacity-60`}>{pending ? "Sending" : "Send invoice"}</button>
      </div>
    </form>
  );
}
