"use client";

import * as React from "react";
import { login } from "@/app/(auth)/login/actions";
import { PasswordInput } from "@/components/shared/PasswordInput";
import { cardClass, Field, inputClass, Notice, primaryClass, textLinkClass } from "./ui";

/**
 * The site's own sign-in, inside the app's address so an installed app does not
 * have to open a browser for it. Same action, same limits, same session.
 */
export function SignInForm() {
  const [error, action, pending] = React.useActionState(async (_previous: string | null, fd: FormData) => {
    const result = await login(fd);
    if ("error" in result && result.error) return result.error;
    // Staff accounts need a code, which the main sign-in page asks for.
    window.location.assign("destination" in result && result.destination ? result.destination : "/login");
    return null;
  }, null);
  return (
    <form action={action} className={`${cardClass} space-y-5`}>
      <Notice status="error" message={error ?? undefined} />
      <Field id="email" label="Email address">
        <input id="email" name="email" type="email" required autoComplete="username" className={inputClass} />
      </Field>
      <Field id="password" label="Password">
        <PasswordInput id="password" name="password" required tone="dark" autoComplete="current-password" className="min-h-12 py-3" />
      </Field>
      <button type="submit" disabled={pending} className={`${primaryClass} disabled:opacity-60`}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
      <p className="text-base">
        <a href="/forgot-password" className={textLinkClass}>Forgotten your password?</a>
      </p>
    </form>
  );
}
