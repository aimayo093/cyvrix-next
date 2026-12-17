"use client";

import * as React from "react";
import { withdrawExpenseAction } from "@/lib/field-services/job-actions";
import { secondaryClass, textLinkClass } from "./ui";

/** Asks first, because withdrawing deletes the receipt and cannot be undone. */
export function WithdrawClaim({ jobId, expenseId, description, hasReceipt }: { jobId: string; expenseId: string; description: string; hasReceipt: boolean }) {
  const [asking, setAsking] = React.useState(false);
  const opener = React.useRef<HTMLButtonElement>(null);
  const keep = React.useRef<HTMLButtonElement>(null);
  const wasAsking = React.useRef(false);

  // The button that was pressed has gone, so a keyboard or screen reader is taken to the one that replaced it.
  React.useEffect(() => {
    if (asking) keep.current?.focus();
    else if (wasAsking.current) opener.current?.focus();
    wasAsking.current = asking;
  }, [asking]);

  if (!asking) {
    return (
      <button ref={opener} type="button" onClick={() => setAsking(true)} className={`${textLinkClass} min-h-11 text-sm`}>
        Withdraw<span className="sr-only"> the claim for {description}</span>
      </button>
    );
  }
  const question = `withdraw-${expenseId}`;
  return (
    <form action={withdrawExpenseAction} role="group" aria-labelledby={question} className="w-full space-y-3 rounded-xl bg-white/5 p-4">
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="expenseId" value={expenseId} />
      <p id={question} className="text-base leading-relaxed text-slate-200">Withdraw this claim?{hasReceipt && " We will delete the receipt, so keep your own copy if you need it."} You can claim again later.</p>
      <button ref={keep} type="button" onClick={() => setAsking(false)} aria-describedby={question} className={secondaryClass}>Keep the claim</button>
      <button type="submit" className={`${textLinkClass} min-h-11 text-base`}>Yes, withdraw it</button>
    </form>
  );
}
