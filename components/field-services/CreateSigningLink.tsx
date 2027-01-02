"use client";

import * as React from "react";
import { createReportSigningLinkAction, type SigningLinkState } from "@/lib/field-services/signing-actions";

const START: SigningLinkState = { url: null, error: null };

/** Creates a single-use customer signing link and shows it once, without putting the token in the page URL. */
export function CreateSigningLink({ reportId, dark = false, buttonClass }: { reportId: string; dark?: boolean; buttonClass?: string }) {
  const [state, action, pending] = React.useActionState(createReportSigningLinkAction, START);
  const [copiedUrl, setCopiedUrl] = React.useState<string | null>(null);
  const copied = copiedUrl !== null && copiedUrl === state.url;
  const inputClass = dark
    ? "min-h-11 w-full rounded-xl border border-white/20 bg-black/20 px-3 text-base text-white"
    : "min-h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-800";
  const copy = async () => {
    if (!state.url) return;
    try {
      await navigator.clipboard.writeText(state.url);
      setCopiedUrl(state.url);
    } catch {
      setCopiedUrl(null);
    }
  };
  return (
    <div className="w-full space-y-2 print:hidden">
      <form action={action} className="space-y-2">
        <input type="hidden" name="reportId" value={reportId} />
        <button type="submit" disabled={pending} className={`${buttonClass ?? ""} disabled:opacity-50`}>
          {pending ? "Creating link..." : "Create customer signing link"}
        </button>
        {state.error && <p role="alert" className={dark ? "text-sm text-rose-300" : "text-sm text-rose-700"}>{state.error}</p>}
      </form>
      {state.url && (
        <div className="space-y-1">
          <label className={dark ? "block text-sm font-bold text-slate-200" : "block text-sm font-bold text-slate-700"} htmlFor={`signing-link-${reportId}`}>
            Customer signing link
          </label>
          <div className="flex flex-wrap gap-2">
            <input id={`signing-link-${reportId}`} readOnly value={state.url} onFocus={(e) => e.currentTarget.select()} className={`${inputClass} flex-1 min-w-64`} />
            <button type="button" onClick={copy} className={dark ? "min-h-11 rounded-xl border border-white/20 px-4 text-sm font-bold text-white hover:bg-white/10" : "min-h-10 rounded-lg border border-slate-200 px-4 text-sm font-bold text-slate-700 hover:bg-slate-50"}>
              <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>
          <p className={dark ? "text-sm leading-relaxed text-slate-300" : "text-sm leading-relaxed text-slate-500"}>
            Send this to the customer. It expires after 7 days and works once; creating another link cancels any unused one. Only the report content is shown, not photos or customer details.
          </p>
        </div>
      )}
    </div>
  );
}
