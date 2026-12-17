"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { EXPENSE_CATEGORIES } from "@/lib/field-services/jobs-core";
import { shrinkPhoto, TOO_LARGE } from "./shrink-photo";
import { Field, inputClass, primaryClass, secondaryClass, textLinkClass } from "./ui";

const LOST = "We could not tell whether that was sent. Check your connection, then press Send the claim again. It will not be counted twice.";

/** Sends one claim. What was typed stays until we know we have it, and the same claim sent twice is one claim. */
export function ExpenseForm({ jobId, reference, today }: { jobId: string; reference: string; today: string }) {
  const router = useRouter();
  const form = React.useRef<HTMLFormElement>(null);
  const picker = React.useRef<HTMLInputElement>(null);
  const claimId = React.useRef<string | null>(null);
  const [receipt, setReceipt] = React.useState<File | null>(null);
  const [sending, setSending] = React.useState(false);
  const [result, setResult] = React.useState<{ good: boolean; text: string } | null>(null);

  // Choosing or removing the receipt swaps one button for the other, so whoever pressed it is taken to the new one.
  const receiptButton = React.useRef<HTMLButtonElement>(null);
  const moveFocus = React.useRef(false);
  React.useEffect(() => {
    if (moveFocus.current) receiptButton.current?.focus();
    moveFocus.current = false;
  }, [receipt]);
  function choose(file: File | null) {
    moveFocus.current = Boolean(file) !== Boolean(receipt);
    setReceipt(file);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const body = new FormData(event.currentTarget);
    setSending(true);
    setResult(null);
    try {
      claimId.current ??= crypto.randomUUID();
      body.set("id", claimId.current);
      body.set("jobId", jobId);
      if (receipt) {
        const photo = await shrinkPhoto(receipt);
        if (!photo) return setResult({ good: false, text: TOO_LARGE });
        body.set("receipt", photo, "receipt.jpg");
      }
      const response = await fetch("/api/engineer/expenses", { method: "POST", body, signal: AbortSignal.timeout(90_000) });
      if (!response.ok) {
        const answer = (await response.json().catch(() => null)) as { error?: string } | null;
        return setResult({ good: false, text: answer?.error ?? LOST });
      }
      claimId.current = null;
      setReceipt(null);
      form.current?.reset();
      setResult({ good: true, text: "Claim sent. We will check it and email you." });
      React.startTransition(() => router.refresh());
    } catch {
      setResult({ good: false, text: LOST });
    } finally {
      setSending(false);
    }
  }

  return (
    <form ref={form} onSubmit={submit} className="mt-2 space-y-4" aria-label={`Claim an expense on ${reference}`}>
      <Field id="expense-category" label="What it was">
        <select id="expense-category" name="category" required defaultValue="" disabled={sending} className={inputClass}>
          <option value="" disabled>Choose one</option>
          {Object.entries(EXPENSE_CATEGORIES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
      </Field>
      <Field id="expense-amount" label="Amount (£)" hint="The total on the receipt, for this job only.">
        <input id="expense-amount" name="amount" required inputMode="decimal" maxLength={12} disabled={sending} className={inputClass} aria-describedby="expense-amount-hint" />
      </Field>
      <Field id="expense-date" label="Date you spent it">
        <input id="expense-date" name="spentOn" type="date" required max={today} disabled={sending} className={inputClass} />
      </Field>
      <Field id="expense-description" label="What it was for" hint="For example four hours in the car park next to the site.">
        <input id="expense-description" name="description" required minLength={5} maxLength={300} disabled={sending} className={inputClass} aria-describedby="expense-description-hint" />
      </Field>
      <div className="space-y-2">
        <p className="text-sm font-bold text-slate-200">Receipt</p>
        <p className="text-sm leading-relaxed text-slate-300">A photo or a screenshot. Please cover any card number first.</p>
        <input
          ref={picker}
          type="file"
          accept="image/*"
          hidden
          aria-label="Receipt"
          onChange={(e) => {
            choose(e.target.files?.[0] ?? null);
            setResult(null);
            e.target.value = "";
          }}
        />
        {receipt ? (
          <p className="flex items-center justify-between gap-3 text-base">
            <span className="min-w-0 truncate">{receipt.name}</span>
            <button ref={receiptButton} type="button" onClick={() => choose(null)} disabled={sending} className={`${textLinkClass} min-h-11 shrink-0 text-sm`}>Remove<span className="sr-only"> the receipt</span></button>
          </p>
        ) : (
          <button ref={receiptButton} type="button" onClick={() => picker.current?.click()} disabled={sending} className={`${secondaryClass} disabled:opacity-60`}>Add the receipt</button>
        )}
      </div>
      {!receipt && (
        <Field id="expense-no-receipt" label="No receipt? Say why">
          <input id="expense-no-receipt" name="noReceipt" maxLength={300} disabled={sending} className={inputClass} />
        </Field>
      )}
      {result && (
        <p role={result.good ? "status" : "alert"} className={`rounded-xl border p-4 text-base font-semibold leading-relaxed ${result.good ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-200" : "border-rose-400/25 bg-rose-400/10 text-rose-200"}`}>{result.text}</p>
      )}
      <button type="submit" disabled={sending} className={`${primaryClass} disabled:opacity-60`}>{sending ? "Sending the claim" : "Send the claim"}</button>
    </form>
  );
}
