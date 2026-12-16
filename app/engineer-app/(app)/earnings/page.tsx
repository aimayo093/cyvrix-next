import * as React from "react";
import Link from "next/link";
import { AppLoading, cardClass, secondaryClass } from "@/components/engineer/ui";
import { canEditApplication, penceToPounds } from "@/lib/field-services/core";
import { requireEngineer } from "@/lib/field-services/session";

export const metadata = { title: "Earnings" };

export default function EarningsPage() {
  return (
    <React.Suspense fallback={<AppLoading />}>
      <Content />
    </React.Suspense>
  );
}

/** Zero is the true figure: no job can be completed in the app yet. Never show an estimate here. */
async function Content() {
  const { profile } = await requireEngineer();
  const rates = [
    profile.expectedHourlyPence ? `£${penceToPounds(profile.expectedHourlyPence)} an hour` : null,
    profile.expectedDailyPence ? `£${penceToPounds(profile.expectedDailyPence)} a day` : null,
  ].filter(Boolean);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Earnings</h1>
      <section className={cardClass}>
        <h2 className="text-sm text-slate-300">This month</h2>
        <p className="mt-2 text-3xl font-bold tabular-nums">£0.00</p>
        <p className="mt-3 text-base leading-relaxed text-slate-300">You have not completed any jobs with us yet.</p>
      </section>
      <section className={`${cardClass} space-y-3`}>
        <h2 className="text-lg font-bold">The rate you asked for</h2>
        <p className="text-base leading-relaxed text-slate-300">
          {rates.length ? `You told us you expect ${rates.join(", or ")}.` : "You have not told us what you expect to be paid."} It helps us bring you suitable work. What a job pays is agreed with you before you accept it.
        </p>
        {canEditApplication(profile.status) && <Link href="/engineer-app/application/terms" className={secondaryClass}>Change it</Link>}
      </section>
    </div>
  );
}
