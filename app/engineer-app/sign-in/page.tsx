import * as React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EngineerAppRuntime } from "@/components/engineer/EngineerAppRuntime";
import { serviceWorkerAllowed } from "@/lib/field-services/switch";
import { SignInForm } from "@/components/engineer/SignInForm";
import { OutsideShell, textLinkClass } from "@/components/engineer/ui";
import { getSession } from "@/lib/auth";
import { homePathFor } from "@/lib/roles";

export const metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <>
      <EngineerAppRuntime signedIn={false} useWorker={serviceWorkerAllowed} />
      <React.Suspense fallback={<OutsideShell title="Sign in">{null}</OutsideShell>}>
        <Content />
      </React.Suspense>
    </>
  );
}

async function Content() {
  const session = await getSession();
  if (session) redirect(homePathFor(session.user.role));
  return (
    <OutsideShell
      title="Sign in"
      intro={
        <>
          New here? <Link href="/engineer-app/register" className={textLinkClass}>Register as an engineer</Link>
        </>
      }
    >
      <SignInForm />
    </OutsideShell>
  );
}
