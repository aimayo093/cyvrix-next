import * as React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { RegisterForm } from "@/components/engineer/RegisterForm";
import { cardClass, OutsideShell, primaryClass, textLinkClass } from "@/components/engineer/ui";
import { getSession } from "@/lib/auth";
import { homePathFor } from "@/lib/roles";
import { recruitmentClosedReason } from "@/lib/field-services/session";

export const metadata = { title: "Register" };

type Props = { searchParams: Promise<{ sent?: string }> };

export default function RegisterPage(props: Props) {
  return (
    <React.Suspense fallback={<OutsideShell title="Join the Engineer Network">{null}</OutsideShell>}>
      <Content {...props} />
    </React.Suspense>
  );
}

async function Content({ searchParams }: Props) {
  await connection();
  const session = await getSession();
  if (session) redirect(homePathFor(session.user.role));
  if ((await searchParams).sent) {
    return (
      <OutsideShell title="Check your email">
        <div className={`${cardClass} space-y-4 text-base leading-relaxed text-slate-300`}>
          <p>We are sending you a message. Follow the link in it to confirm your address, then sign in to complete your application.</p>
          <p>If it has not arrived in a few minutes, look in your junk folder, or write to support@cyvrix.co.uk.</p>
        </div>
        <Link href="/engineer-app/sign-in" className={primaryClass}>Go to sign in</Link>
      </OutsideShell>
    );
  }
  const closed = await recruitmentClosedReason();
  if (closed) {
    return (
      <OutsideShell title="Registration is not open yet" intro="We are not taking new registrations at the moment.">
        <p className="text-base text-slate-300">
          Already registered? <Link href="/engineer-app/sign-in" className={textLinkClass}>Sign in</Link>
        </p>
      </OutsideShell>
    );
  }
  return (
    <OutsideShell
      title="Join the Engineer Network"
      intro={
        <>
          Create your account first; your experience and documents come next, and you can stop and come back at any time. Already registered?{" "}
          <Link href="/engineer-app/sign-in" className={textLinkClass}>Sign in</Link>
        </>
      }
    >
      <RegisterForm />
    </OutsideShell>
  );
}
