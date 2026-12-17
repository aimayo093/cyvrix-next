import * as React from "react";
import { BottomNav } from "@/components/engineer/BottomNav";
import { EngineerAppRuntime } from "@/components/engineer/EngineerAppRuntime";
import { currentSessionId } from "@/lib/auth";
import { unreadForEngineer } from "@/lib/field-services/messages";
import { pushOnHere } from "@/lib/field-services/push";
import { pushKeys } from "@/lib/field-services/push-core";
import { serviceWorkerAllowed } from "@/lib/field-services/switch";
import { QueryNotice } from "@/components/engineer/QueryNotice";
import { AppLoading, primaryClass, secondaryClass } from "@/components/engineer/ui";
import { engineerSignOut, resendConfirmation } from "@/lib/field-services/actions";
import { requireEngineer } from "@/lib/field-services/session";

/** Signed-in pages. Nothing inside is shown until the email address is confirmed. */
export default function SignedInLayout({ children }: { children: React.ReactNode }) {
  return (
    <React.Suspense fallback={<AppLoading framed />}>
      <Content>{children}</Content>
    </React.Suspense>
  );
}

async function Content({ children }: { children: React.ReactNode }) {
  const { profile } = await requireEngineer();
  if (!profile.User.emailVerified) {
    return (
      <>
        <EngineerAppRuntime engineerId={profile.id} useWorker={serviceWorkerAllowed} />
        <main className="mx-auto max-w-lg space-y-6 px-5 pb-12 pt-[max(2.5rem,env(safe-area-inset-top))]">
          <h1 className="font-outfit text-3xl font-black text-balance">Confirm your email address</h1>
          <p className="text-base leading-relaxed text-slate-300">
            We sent a link to <strong className="break-all text-white">{profile.User.email}</strong>. Open it, then come back here. Your application opens as soon as it is confirmed.
          </p>
          <QueryNotice />
          <div className="flex flex-col gap-3 sm:flex-row">
            <a href="/engineer-app" className={primaryClass}>I have confirmed it</a>
            <form action={resendConfirmation}>
              <button type="submit" className={secondaryClass}>Send a new link</button>
            </form>
          </div>
          <form action={engineerSignOut}>
            <button type="submit" className="min-h-11 text-base font-bold text-slate-300 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2691F0]">Sign out</button>
          </form>
        </main>
      </>
    );
  }
  const keys = pushKeys();
  const [onHere, unread] = await Promise.all([keys ? currentSessionId().then(pushOnHere) : true, unreadForEngineer(profile.id, profile.status === "approved")]);
  const resumePush = keys && !onHere ? keys.publicKey : null;
  return (
    <>
      <EngineerAppRuntime engineerId={profile.id} useWorker={serviceWorkerAllowed} resumePush={resumePush} />
      <main className="mx-auto max-w-2xl px-5 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-[max(2rem,env(safe-area-inset-top))]">
        {children}
      </main>
      <BottomNav unread={unread} />
    </>
  );
}
