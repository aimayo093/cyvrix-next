import * as React from "react";
import Link from "next/link";
import { ChevronRight, CircleCheck, CircleDashed } from "lucide-react";
import { QueryNotice } from "@/components/engineer/QueryNotice";
import { AppLoading, primaryClass } from "@/components/engineer/ui";
import { submitApplicationAction } from "@/lib/field-services/actions";
import { agreementFacts, applicationSections, canEditApplication, canEditAvailability } from "@/lib/field-services/core";
import { requireEngineer } from "@/lib/field-services/session";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "My application" };

export default function ApplicationPage() {
  return (
    <React.Suspense fallback={<AppLoading />}>
      <Content />
    </React.Suspense>
  );
}

async function Content() {
  const { profile } = await requireEngineer();
  const published = await prisma.engineerAgreement.findMany({
    where: { status: "published" },
    orderBy: { key: "asc" },
    select: { id: true, key: true, title: true, version: true, required: true },
  });
  const sections = applicationSections({
    ...profile,
    skills: profile.Skill,
    documents: profile.Document,
    certifications: profile.Certification,
    references: profile.Reference,
    agreements: agreementFacts(published, profile.AgreementAcceptance.map((a) => a.agreementId)),
  });
  const ready = sections.every((s) => s.missing.length === 0);
  const editing = canEditApplication(profile.status);

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold text-balance">My application</h1>
        <p className="text-base leading-relaxed text-slate-300">
          {editing
            ? "Each part saves on its own, so you can stop and come back."
            : canEditAvailability(profile.status)
              ? "Your application is fixed while it is reviewed and once it is decided. You can still change where and when you work."
              : "This application is closed."}
        </p>
      </header>
      <QueryNotice />
      <ol className="divide-y divide-white/10 overflow-hidden rounded-xl bg-[#17243a]">
        {sections.map((s) => {
          const done = s.missing.length === 0;
          return (
            <li key={s.key}>
              <Link
                href={`/engineer-app/application/${s.key}`}
                className="flex min-h-20 items-center gap-4 px-5 py-4 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2691F0]"
              >
                {done ? <CircleCheck className="h-6 w-6 shrink-0 text-emerald-300" aria-hidden="true" /> : <CircleDashed className="h-6 w-6 shrink-0 text-slate-500" aria-hidden="true" />}
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-bold">{s.label}</span>
                  <span className="block text-sm leading-relaxed text-slate-300">{done ? "Complete" : `Still needed: ${s.missing.join(", ")}`}</span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ol>
      <Link href="/engineer-app/interviews" className="flex min-h-14 items-center justify-between gap-3 rounded-xl bg-[#17243a] px-5 py-3 hover:bg-white/5">
        <span>
          <span className="block text-base font-bold">Interviews</span>
          <span className="block text-sm text-slate-300">See proposed times and book or decline one.</span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
      </Link>
      {editing && (
        <form action={submitApplicationAction} className="space-y-3">
          <button type="submit" disabled={!ready} className={`${primaryClass} disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-slate-300`}>
            Submit for review
          </button>
          <p className="text-sm leading-relaxed text-slate-300">
            {ready ? "Check your details first: they are fixed while we review them." : "You can submit once every part is complete."}
          </p>
        </form>
      )}
    </div>
  );
}
