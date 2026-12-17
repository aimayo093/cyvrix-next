import * as React from "react";

/** Shared pieces of the CYVRIX Partner Portal. */

export const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2691F0] focus-visible:ring-offset-2 focus-visible:ring-offset-white";
export const cardClass = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6";
export const inputClass = `min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:border-[#1678CC] ${focus}`;
export const labelClass = "block text-sm font-bold text-[#041635]";
export const hintClass = "text-xs leading-relaxed text-slate-500";
export const primaryButton = `inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#1678CC] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#0f5aab] disabled:opacity-60 ${focus}`;
export const secondaryButton = `inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-[#041635] transition-colors hover:border-[#1678CC] disabled:opacity-60 ${focus}`;
export const linkClass = `font-bold text-[#0f5aab] underline-offset-2 hover:underline ${focus}`;
export const pillClass = "inline-flex items-center rounded-full px-3 py-1 text-xs font-bold";

export function Notice({ status, message }: { status?: string; message?: string }) {
  if (!message || (status !== "success" && status !== "error")) return null;
  const good = status === "success";
  return (
    <p
      role={good ? "status" : "alert"}
      className={`rounded-2xl border p-4 text-sm font-semibold leading-relaxed ${good ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-200 bg-rose-50 text-rose-900"}`}
    >
      {message.slice(0, 800)}
    </p>
  );
}

export function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className={labelClass}>{label}</label>
      {hint && <p id={`${id}-hint`} className={hintClass}>{hint}</p>}
      {children}
    </div>
  );
}

export function PageHeading({ title, intro, children }: { title: string; intro?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-outfit text-2xl font-black text-[#041635] sm:text-3xl">{title}</h1>
        {intro && <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-600">{intro}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

export const statusTone = (status: string): string => {
  if (["closed", "approved", "accepted", "customer_acceptance_pending"].includes(status)) return "bg-emerald-50 text-emerald-800";
  if (["cancelled", "rejected", "rework_required", "on_hold", "escalated"].includes(status)) return "bg-rose-50 text-rose-800";
  if (["submitted", "awaiting_quotation", "awaiting_customer_approval", "quoted", "awaiting_dispatch", "engineer_matching", "offered"].includes(status)) return "bg-amber-50 text-amber-800";
  return "bg-sky-50 text-sky-800";
};
