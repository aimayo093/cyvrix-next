import * as React from "react";
import Link from "next/link";
import { JobRow, OfferCard } from "@/components/engineer/JobCard";
import { PushNudge } from "@/components/engineer/PushSetting";
import { QueryNotice } from "@/components/engineer/QueryNotice";
import { AppLoading, cardClass, secondaryClass } from "@/components/engineer/ui";
import { heldJobs, leftJobs, openOffers, pastJobs } from "@/lib/field-services/job-views";
import { currentSessionId } from "@/lib/auth";
import { pushOnHere } from "@/lib/field-services/push";
import { pushKeys } from "@/lib/field-services/push-core";
import { requireEngineer } from "@/lib/field-services/session";
import { serviceWorkerAllowed } from "@/lib/field-services/switch";

export const metadata = { title: "Jobs" };

const BEFORE_YOU_SAY_YES = [
  "The town, the date and the time. You see the full address once the job is yours",
  "What needs doing, and how long we expect it to take",
  "What it pays, including any travel, and what happens if it is cancelled",
  "Anything the site needs from you, such as an induction or safety boots",
];

export default function JobsPage() {
  return (
    <React.Suspense fallback={<AppLoading />}>
      <Content />
    </React.Suspense>
  );
}

async function Content() {
  const { profile } = await requireEngineer();
  const [offers, held, past, left] = await Promise.all([openOffers(profile), heldJobs(profile), pastJobs(profile), leftJobs(profile)]);
  const approved = profile.status === "approved";
  const offerPush = approved && serviceWorkerAllowed && pushKeys() !== null && !(await pushOnHere(await currentSessionId()));
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Jobs</h1>
      <QueryNotice />
      {offerPush && <PushNudge />}

      {offers.length > 0 && (
        <section aria-labelledby="offers" className="space-y-2.5">
          <h2 id="offers" className="text-lg font-bold">Offered to you</h2>
          {offers.map((o) => <OfferCard key={o.id} offer={o} />)}
        </section>
      )}

      {held.length > 0 && (
        <section className={cardClass} aria-labelledby="mine">
          <h2 id="mine" className="text-lg font-bold">Your jobs</h2>
          <ul className="mt-1 divide-y divide-white/10">{held.map((j) => <JobRow key={j.id} job={j} />)}</ul>
        </section>
      )}

      {offers.length + held.length === 0 && (
        <section className={`${cardClass} space-y-4`}>
          <h2 className="text-lg font-bold">{past.length + left.length ? "Nothing on at the moment" : "You have no jobs"}</h2>
          <p className="text-base leading-relaxed text-slate-300">
            {approved
              ? "When we have work that fits your skills and area, the offer appears here and we email you. Keep your schedule up to date so we ask you about the right days."
              : profile.status === "suspended"
                ? "Your account is suspended, so we cannot offer you work at the moment."
                : "Work is only offered to approved engineers. Finish your application and we will review it."}
          </p>
          {profile.status !== "suspended" && (
            <Link href={approved ? "/engineer-app/application/coverage" : "/engineer-app/application"} className={secondaryClass}>
              {approved ? "Update my schedule" : "Go to my application"}
            </Link>
          )}
        </section>
      )}

      {past.length > 0 && (
        <section className={cardClass} aria-labelledby="past">
          <h2 id="past" className="text-lg font-bold">Finished</h2>
          <ul className="mt-1 divide-y divide-white/10">{past.map((j) => <JobRow key={j.id} job={j} />)}</ul>
        </section>
      )}

      {left.length > 0 && (
        <section className={cardClass} aria-labelledby="left">
          <h2 id="left" className="text-lg font-bold">No longer yours</h2>
          <p className="mt-1 text-base leading-relaxed text-slate-300">Jobs you accepted that you are no longer on. Open one to claim an expense, or to see a claim you made.</p>
          <ul className="mt-1 divide-y divide-white/10">{left.map((j) => <JobRow key={j.id} job={j} />)}</ul>
        </section>
      )}

      <section className={`${cardClass} space-y-3`}>
        <h2 className="text-lg font-bold">What an offer tells you</h2>
        <ul className="list-disc space-y-2 pl-5 text-base leading-relaxed text-slate-300">
          {BEFORE_YOU_SAY_YES.map((x) => <li key={x}>{x}</li>)}
        </ul>
        <p className="text-base leading-relaxed text-slate-300">Nothing is booked until you accept, and you can always say no. An offer may go to other engineers too, and the first to accept gets the job.</p>
      </section>
    </div>
  );
}
