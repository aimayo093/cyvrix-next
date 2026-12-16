import * as React from "react";
import Link from "next/link";

/** Shared pieces of the Cyvrix Engineer app, on the founder's app design of 16 December 2026 (DESIGN.md §11). */

export const focusClass = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2691F0] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a1322]";
const focus = focusClass;
export const inputClass = `w-full min-h-12 rounded-xl border border-white/20 bg-[#0a1322] px-4 py-3 text-base text-white placeholder-slate-400 focus:border-[#2691F0] ${focus}`;
export const labelClass = "block text-sm font-bold text-slate-200";
export const hintClass = "text-sm leading-relaxed text-slate-300";
export const primaryClass = `inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1f5fc8] px-6 py-3 text-base font-bold text-white transition-colors hover:bg-white hover:text-[#041635] sm:w-auto ${focus}`;
export const secondaryClass = `inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/15 px-6 py-3 text-base font-bold text-white transition-colors hover:bg-white/10 sm:w-auto ${focus}`;
export const textLinkClass = `rounded font-bold text-[#7ab8f4] underline-offset-4 hover:underline ${focus}`;
export const cardClass = "rounded-xl bg-[#17243a] p-4 sm:p-5";

export function Field({ id, label, hint, children }: { id: string; label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <label htmlFor={id} className={labelClass}>{label}</label>
      {hint && <p id={`${id}-hint`} className={hintClass}>{hint}</p>}
      {children}
    </div>
  );
}

export function Check({ name, label, defaultChecked, value, required }: { name: string; label: React.ReactNode; defaultChecked?: boolean; value?: string; required?: boolean }) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-white/15 bg-[#0a1322] px-4 py-3 text-base text-slate-200 has-checked:border-[#2691F0]/60 has-focus-visible:ring-2 has-focus-visible:ring-[#2691F0]">
      <input type="checkbox" name={name} value={value} defaultChecked={defaultChecked} required={required} className="h-5 w-5 shrink-0 accent-[#2691F0]" />
      <span>{label}</span>
    </label>
  );
}

export function Notice({ status, message }: { status?: string; message?: string }) {
  if (!message || (status !== "success" && status !== "error")) return null;
  const good = status === "success";
  return (
    <p
      role={good ? "status" : "alert"}
      className={`rounded-2xl border p-4 text-base font-semibold leading-relaxed ${good ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-200" : "border-rose-400/25 bg-rose-400/10 text-rose-200"}`}
    >
      {message.slice(0, 600)}
    </p>
  );
}

const TONE = {
  good: "bg-emerald-400/10 text-emerald-200",
  wait: "bg-amber-400/10 text-amber-200",
  bad: "bg-rose-400/10 text-rose-200",
  plain: "bg-white/10 text-slate-300",
} as const;
export function Tag({ tone, children }: { tone: keyof typeof TONE; children: React.ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${TONE[tone]}`}>{children}</span>;
}

/** The frame for pages shown before signing in. */
export function OutsideShell({ title, intro, children }: { title: string; intro?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-[#0a1322] px-5 pb-12 pt-[max(2.5rem,env(safe-area-inset-top))] text-white">
      <div className="mx-auto w-full max-w-lg space-y-6">
        <Link href="/engineer-app" className={`inline-flex items-center gap-3 rounded-xl ${focus}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a fixed local icon the service worker also serves offline */}
          <img src="/engineer-app/icon-192.png" alt="" width={44} height={44} className="rounded-xl" />
          <span className="font-outfit text-lg font-black">Cyvrix Engineer</span>
        </Link>
        <div>
          <h1 className="font-outfit text-3xl font-black text-balance">{title}</h1>
          {intro && <div className="mt-3 text-base leading-relaxed text-slate-300">{intro}</div>}
        </div>
        {children}
      </div>
    </main>
  );
}

/** The shape of a page while it loads. `framed` is for when the page frame itself is not there yet. */
export function AppLoading({ framed = false }: { framed?: boolean }) {
  return (
    <div className={`space-y-5 ${framed ? "mx-auto max-w-2xl px-5 pt-10" : ""}`} role="status" aria-label="Loading">
      <div className="h-9 w-56 animate-pulse rounded-xl bg-white/10" />
      <div className="h-40 animate-pulse rounded-xl bg-white/5" />
      <div className="h-40 animate-pulse rounded-xl bg-white/5" />
    </div>
  );
}
