"use client";

import * as React from "react";
import { PasswordInput } from "@/components/shared/PasswordInput";
import { register, type RegisterState } from "@/lib/field-services/actions";
import { cardClass, Check, Field, inputClass, Notice, primaryClass, textLinkClass } from "./ui";

const START: RegisterState = { error: null, values: { name: "", email: "", phone: "" } };

export function RegisterForm() {
  const [state, action, pending] = React.useActionState(register, START);
  return (
    <form action={action} className={`${cardClass} space-y-5`}>
      <Notice status="error" message={state.error ?? undefined} />
      <Field id="name" label="Full name">
        <input id="name" name="name" required maxLength={120} autoComplete="name" defaultValue={state.values.name} className={inputClass} />
      </Field>
      <Field id="email" label="Email address">
        <input id="email" name="email" type="email" required maxLength={254} autoComplete="email" defaultValue={state.values.email} className={inputClass} />
      </Field>
      <Field id="phone" label="Mobile number">
        <input id="phone" name="phone" type="tel" required maxLength={40} autoComplete="tel" defaultValue={state.values.phone} className={inputClass} />
      </Field>
      <Field id="password" label="Choose a password" hint="At least 8 characters. Passwords known from data breaches are refused.">
        <PasswordInput id="password" name="password" required minLength={8} maxLength={200} tone="dark" autoComplete="new-password" aria-describedby="password-hint" className="min-h-12 py-3" />
      </Field>
      <Field id="confirm" label="Type it again">
        <PasswordInput id="confirm" name="confirm" required minLength={8} maxLength={200} tone="dark" autoComplete="new-password" className="min-h-12 py-3" />
      </Field>
      {/* Hidden from people and screen readers; only automated form-fillers complete it. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="company_website">Leave this empty</label>
        <input id="company_website" name="company_website" tabIndex={-1} autoComplete="off" />
      </div>
      <p className="text-base leading-relaxed text-slate-300">
        Our{" "}
        <a href="/privacy-policy" target="_blank" rel="noreferrer" className={textLinkClass}>
          privacy policy (opens in a new tab)
        </a>{" "}
        explains what we hold about engineers and why.
      </p>
      <Check name="privacy" required label="I have read the privacy policy" />
      <button type="submit" disabled={pending} className={`${primaryClass} disabled:opacity-60`}>
        {pending ? "Creating your account…" : "Create account"}
      </button>
      <p className="text-sm leading-relaxed text-slate-400">Registering is not a promise of work, and it does not make you an employee of CYVRIX.</p>
    </form>
  );
}
