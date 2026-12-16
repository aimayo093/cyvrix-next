import * as React from "react";
import Link from "next/link";
import { AppLoading, cardClass, secondaryClass } from "@/components/engineer/ui";
import { requireEngineer } from "@/lib/field-services/session";

export const metadata = { title: "Jobs" };

const BEFORE_YOU_SAY_YES = [
  "Where it is and when we need you there",
  "What needs doing, and how long we expect it to take",
  "What it pays, including any travel or parts agreed",
  "Anything the site needs from you, such as an induction or safety boots",
];

export default function JobsPage() {
  return (
    <React.Suspense fallback={<AppLoading />}>
      <Content />
    </React.Suspense>
  );
}

/** Says plainly that there is nothing, because job offers are not built yet (docs/field-services/01-assessment.md). */
async function Content() {
  const { profile } = await requireEngineer();
  const approved = profile.status === "approved";
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Jobs</h1>
      <section className={`${cardClass} space-y-4`}>
        <h2 className="text-lg font-bold">You have no jobs</h2>
        <p className="text-base leading-relaxed text-slate-300">
          {approved
            ? "When we have work that fits your skills and area, we will email or phone you about it. Keep your schedule up to date so we ask you about the right days."
            : "Work is only offered to approved engineers. Finish your application and we will review it."}
        </p>
        <Link href={approved ? "/engineer-app/application/coverage" : "/engineer-app/application"} className={secondaryClass}>
          {approved ? "Update my schedule" : "Go to my application"}
        </Link>
      </section>
      <section className={`${cardClass} space-y-3`}>
        <h2 className="text-lg font-bold">What we tell you before you say yes</h2>
        <ul className="list-disc space-y-2 pl-5 text-base leading-relaxed text-slate-300">
          {BEFORE_YOU_SAY_YES.map((x) => <li key={x}>{x}</li>)}
        </ul>
        <p className="text-base leading-relaxed text-slate-300">Nothing is booked until you agree, and you can always say no.</p>
      </section>
    </div>
  );
}
