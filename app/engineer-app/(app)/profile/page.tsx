import * as React from "react";
import Link from "next/link";
import { PushSetting } from "@/components/engineer/PushSetting";
import { QueryNotice } from "@/components/engineer/QueryNotice";
import { AppLoading, cardClass, Check, hintClass, secondaryClass, textLinkClass } from "@/components/engineer/ui";
import { engineerSignOut, savePushPrefsAction, setRemindersAction, withdrawApplicationAction } from "@/lib/field-services/actions";
import { APPLICATION_RETENTION_MONTHS, nextStatuses, STATUS_LABEL, type EngineerStatus } from "@/lib/field-services/core";
import { currentSessionId } from "@/lib/auth";
import { pushOnHere } from "@/lib/field-services/push";
import { PUSH_CATEGORIES, pushKeys, readPushPrefs } from "@/lib/field-services/push-core";
import { requireEngineer } from "@/lib/field-services/session";
import { installRemindersEnabled, serviceWorkerAllowed } from "@/lib/field-services/switch";

export const metadata = { title: "Profile" };

const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" });

export default function ProfilePage() {
  return (
    <React.Suspense fallback={<AppLoading />}>
      <Content />
    </React.Suspense>
  );
}

async function Content() {
  const { profile } = await requireEngineer();
  const canWithdraw = nextStatuses(profile.status, "engineer").some((m) => m.to === "archived");
  const reminders = installRemindersEnabled();
  // Not offered until our key is set up.
  const keys = serviceWorkerAllowed ? pushKeys() : null;
  const pushOn = keys ? await pushOnHere(await currentSessionId()) : false;
  const pushPrefs = readPushPrefs(profile.pushPrefs);
  const installed = Boolean(profile.appStandaloneSeenAt || profile.appInstalledAt);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Profile</h1>
      <QueryNotice />

      <section className={`${cardClass} space-y-4`} aria-labelledby="account">
        <h2 id="account" className="text-lg font-bold">Account</h2>
        <dl className="grid gap-4 text-base sm:grid-cols-[9rem_1fr]">
          <dt className="font-bold text-slate-300">Name</dt>
          <dd>{profile.User.name}</dd>
          <dt className="font-bold text-slate-300">Email</dt>
          <dd className="break-all">{profile.User.email}</dd>
          <dt className="font-bold text-slate-300">Phone</dt>
          <dd>{profile.phone}</dd>
        </dl>
        <p className={hintClass}>
          To correct any of these, or to ask for a copy of what we hold or have it deleted, use our <a href="/privacy-request" className={textLinkClass}>privacy request form</a>. To change your password, <a href="/forgot-password" className={textLinkClass}>ask for a reset link</a>.
        </p>
        <form action={engineerSignOut}><button type="submit" className={secondaryClass}>Sign out</button></form>
      </section>

      <section className={`${cardClass} space-y-4`} aria-labelledby="app">
        <h2 id="app" className="text-lg font-bold">The app</h2>
        {installed ? (
          <p className="text-base text-slate-300">You have used Cyvrix Engineer as an installed app, so we will not send installation reminders.</p>
        ) : (
          <>
            <p className="text-base leading-relaxed text-slate-300">
              <Link href="/engineer-app/install" className={textLinkClass}>Install Cyvrix Engineer</Link> to keep it on your home screen.{reminders && " We send up to three reminders."}
            </p>
            {reminders && (
              <form action={setRemindersAction}>
                <input type="hidden" name="off" value={profile.remindersOff ? "false" : "true"} />
                <button type="submit" className={secondaryClass}>{profile.remindersOff ? "Turn reminders on" : "Turn reminders off"}</button>
              </form>
            )}
          </>
        )}
        {/* Keyed, so it follows when the app turns them back on by itself after signing in. */}
        {keys && <PushSetting key={String(pushOn)} engineerId={profile.id} publicKey={keys.publicKey} initiallyOn={pushOn} />}
        {keys && (
          <form action={savePushPrefsAction} className="space-y-3 border-t border-white/10 pt-4">
            <h3 className="text-base font-bold">What to notify you about</h3>
            <p className={hintClass}>Choose which phone notifications you want, on every phone signed in to your account. Emails still cover everything.</p>
            <fieldset className="space-y-3">
              <legend className="sr-only">Phone notification categories</legend>
              {Object.entries(PUSH_CATEGORIES).map(([key, label]) => (
                <Check key={key} name="category" value={key} label={label} defaultChecked={pushPrefs[key as keyof typeof PUSH_CATEGORIES]} />
              ))}
            </fieldset>
            <button type="submit" className={secondaryClass}>Save notification choices</button>
          </form>
        )}
      </section>

      <section className={`${cardClass} space-y-4`} aria-labelledby="history">
        <h2 id="history" className="text-lg font-bold">History</h2>
        <ol className="divide-y divide-white/10">
          {profile.History.map((h) => (
            <li key={h.id} className="space-y-1 py-3 first:pt-0">
              <p className="text-base font-bold">{STATUS_LABEL[h.toStatus as EngineerStatus] ?? h.toStatus}</p>
              <p className={hintClass}>{when.format(h.createdAt)}</p>
              {h.reason && <p className="whitespace-pre-line text-base text-slate-300">{h.reason}</p>}
            </li>
          ))}
        </ol>
      </section>

      {canWithdraw && (
        <section className={`${cardClass} space-y-4`} aria-labelledby="withdraw">
          <h2 id="withdraw" className="text-lg font-bold">Withdraw your application</h2>
          <p className="text-base leading-relaxed text-slate-300">This closes your application. We delete your account, details and documents {APPLICATION_RETENTION_MONTHS} months later. To have them deleted sooner, use the privacy request form.</p>
          <form action={withdrawApplicationAction} className="space-y-4">
            <Check name="confirm" label="Yes, withdraw my application" required />
            <button type="submit" className={secondaryClass}>Withdraw</button>
          </form>
        </section>
      )}
    </div>
  );
}
