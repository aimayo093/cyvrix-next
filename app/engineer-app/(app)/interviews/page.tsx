import * as React from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { QueryNotice } from "@/components/engineer/QueryNotice";
import { AppLoading, cardClass, hintClass, primaryClass, secondaryClass, Tag, textLinkClass } from "@/components/engineer/ui";
import { respondInterviewAction } from "@/lib/field-services/actions";
import { INTERVIEW_MODES, INTERVIEW_STATUS_LABEL } from "@/lib/field-services/core";
import { requireEngineer } from "@/lib/field-services/session";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Interviews" };

const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeStyle: "short", timeZone: "Europe/London" });

function splitInterviews<T extends { status: string; startsAt: Date }>(interviews: T[]) {
  const now = Date.now();
  const upcoming = interviews
    .filter((i) => i.status === "proposed" || (i.status === "scheduled" && i.startsAt.getTime() > now))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const past = interviews.filter((i) => i.status !== "proposed" && (i.status !== "scheduled" || i.startsAt.getTime() <= now));
  return { now, upcoming, past };
}

export default function InterviewsPage() {
  return (
    <React.Suspense fallback={<AppLoading />}>
      <Content />
    </React.Suspense>
  );
}

async function Content() {
  const { profile } = await requireEngineer();
  const interviews = await prisma.engineerInterview.findMany({
    where: { profileId: profile.id },
    orderBy: [{ startsAt: "desc" }],
    take: 30,
  });
  const { now, upcoming, past } = splitInterviews(interviews);

  return (
    <div className="space-y-6">
      <Link href="/engineer-app/application" className={`${textLinkClass} inline-flex min-h-11 items-center gap-1 text-base`}>
        <ChevronLeft className="h-5 w-5" aria-hidden="true" /> My application
      </Link>
      <header className="space-y-2">
        <h1 className="text-2xl font-bold text-balance">Interviews</h1>
        <p className="text-base leading-relaxed text-slate-300">We may invite you to a short conversation about your experience. Accept a proposed time or decline it and we will offer another.</p>
      </header>
      <QueryNotice />

      <section className={cardClass} aria-labelledby="upcoming">
        <h2 id="upcoming" className="text-lg font-bold">Upcoming</h2>
        {upcoming.length === 0 ? (
          <p className={`${hintClass} mt-2`}>No interviews proposed or booked.</p>
        ) : (
          <ul className="mt-2 divide-y divide-white/10">
            {upcoming.map((i) => (
              <li key={i.id} className="space-y-3 py-4 first:pt-2 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-base font-bold">{when.format(i.startsAt)}</p>
                  <Tag tone={i.status === "scheduled" ? "good" : i.startsAt.getTime() <= now ? "bad" : "wait"}>
                    {i.startsAt.getTime() <= now && i.status === "proposed" ? "Time has passed" : INTERVIEW_STATUS_LABEL[i.status as keyof typeof INTERVIEW_STATUS_LABEL] ?? i.status}
                  </Tag>
                </div>
                <p className={hintClass}>
                  {INTERVIEW_MODES[i.mode as keyof typeof INTERVIEW_MODES] ?? i.mode} · about {i.durationMinutes} minutes
                  {i.details ? ` · ${i.details}` : ""}
                </p>
                {i.status === "proposed" && (
                  <form action={respondInterviewAction} className="flex flex-wrap gap-3">
                    <input type="hidden" name="id" value={i.id} />
                    {i.startsAt.getTime() > now ? (
                      <button type="submit" name="answer" value="accept" className={primaryClass}>Accept this time</button>
                    ) : null}
                    <button type="submit" name="answer" value="decline" className={`${secondaryClass} disabled:opacity-50`}>Decline</button>
                  </form>
                )}
                {i.status === "scheduled" && <p className={hintClass}>If you cannot make it, write to support@cyvrix.co.uk and we will rearrange.</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {past.length > 0 && (
        <section className={cardClass} aria-labelledby="past">
          <h2 id="past" className="text-lg font-bold">Earlier interviews</h2>
          <ul className="mt-2 divide-y divide-white/10">
            {past.map((i) => (
              <li key={i.id} className="space-y-1 py-3 first:pt-2 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-base font-bold">{when.format(i.startsAt)}</p>
                  <Tag tone={i.status === "completed" ? "good" : i.status === "declined" || i.status === "scheduled" ? "plain" : "bad"}>
                    {i.status === "scheduled" ? "Scheduled (time passed)" : INTERVIEW_STATUS_LABEL[i.status as keyof typeof INTERVIEW_STATUS_LABEL] ?? i.status}
                  </Tag>
                </div>
                <p className={hintClass}>
                  {INTERVIEW_MODES[i.mode as keyof typeof INTERVIEW_MODES] ?? i.mode} · about {i.durationMinutes} minutes
                  {i.cancelReason ? ` · ${i.cancelReason}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
