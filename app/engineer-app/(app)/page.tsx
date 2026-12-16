import * as React from "react";
import Link from "next/link";
import { InstallBanner } from "@/components/engineer/EngineerAppRuntime";
import { QueryNotice } from "@/components/engineer/QueryNotice";
import { AppLoading, cardClass, primaryClass, secondaryClass, Tag } from "@/components/engineer/ui";
import { applicationSections, canEditApplication, completionPercent, STATUS_LABEL, type EngineerStatus } from "@/lib/field-services/core";
import { requireEngineer, type EngineerRecord } from "@/lib/field-services/session";

export const metadata = { title: { absolute: "Cyvrix Engineer" } };

const NEXT: Record<EngineerStatus, string> = {
  email_pending: "Confirm your email address to start.",
  draft: "Complete each part of your application, then submit it.",
  submitted: "We have your application. A person will review it and email you.",
  under_review: "Someone at CYVRIX is reviewing your application.",
  info_requested: "We need something more. Read the note below, make your changes and submit again.",
  assessment_required: "We will contact you to arrange a short conversation about your experience.",
  conditionally_approved: "You are approved subject to the points below.",
  approved: "You are approved. We will contact you when we have work that fits your skills and area.",
  suspended: "Your account is suspended. Read the note below, or write to support@cyvrix.co.uk.",
  rejected: "We were not able to accept your application. If you think that is wrong, write to support@cyvrix.co.uk and a person will look again.",
  archived: "This application is closed. Write to support@cyvrix.co.uk if you would like to reopen it.",
};

const tone = (s: string) => (s === "approved" ? "good" : s === "rejected" || s === "suspended" ? "bad" : s === "info_requested" || s === "draft" ? "wait" : "plain");
const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Europe/London" });
/** Dates are stored as midnight UTC, and something is valid for the whole of its last day. */
const startOfToday = () => new Date().setUTCHours(0, 0, 0, 0);
const SOON_MS = 60 * 24 * 60 * 60 * 1000;

/** Certificates and insurance that run out within two months, or already have. */
function expiring(p: EngineerRecord, today: number) {
  return [
    ...p.Certification.map((c) => ({ id: c.id, name: c.name, on: c.expiresOn })),
    ...p.Document.filter((d) => d.status !== "rejected").map((d) => ({ id: d.id, name: d.filename, on: d.expiresOn })),
  ]
    .filter((x): x is { id: string; name: string; on: Date } => x.on !== null && x.on.getTime() - today < SOON_MS)
    .sort((a, b) => a.on.getTime() - b.on.getTime());
}

export default function HomePage() {
  return (
    <React.Suspense fallback={<AppLoading />}>
      <Content />
    </React.Suspense>
  );
}

async function Content() {
  const { profile } = await requireEngineer();
  const status = profile.status as EngineerStatus;
  const facts = { ...profile, skills: profile.Skill, documents: profile.Document, certifications: profile.Certification };
  const percent = completionPercent(facts);
  const left = applicationSections(facts).filter((s) => s.missing.length > 0);
  const editing = canEditApplication(status);
  const note = profile.History.find((h) => h.toStatus === status)?.reason;
  const today = startOfToday();
  const dates = expiring(profile, today);

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <p className="text-base text-slate-400">Cyvrix Engineer</p>
        <h1 className="font-outfit text-3xl font-black text-balance">Hello, {(profile.User.name ?? "").split(" ")[0] || "there"}</h1>
      </header>
      <QueryNotice />

      <section className={`${cardClass} space-y-4`} aria-labelledby="status">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="status" className="font-outfit text-xl font-black">Your application</h2>
          <Tag tone={tone(status)}>{STATUS_LABEL[status] ?? status}</Tag>
        </div>
        <p className="text-base leading-relaxed text-slate-300">{NEXT[status]}</p>
        {note && (
          <blockquote className="whitespace-pre-line rounded-2xl bg-white/5 p-4 text-base leading-relaxed text-slate-200">
            <span className="mb-1 block text-sm font-bold text-slate-400">From our reviewer</span>
            {note}
          </blockquote>
        )}
        {editing && (
          <>
            <div>
              <div className="mb-2 flex justify-between text-sm font-bold text-slate-300">
                <span>Completed</span>
                <span className="tabular-nums">{percent}%</span>
              </div>
              <div role="progressbar" aria-label="Application completed" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-[#2691F0]" style={{ width: `${percent}%` }} />
              </div>
            </div>
            <Link href={left[0] ? `/engineer-app/application/${left[0].key}` : "/engineer-app/application"} className={primaryClass}>
              {left[0] ? `Continue: ${left[0].label.toLowerCase()}` : "Review and submit"}
            </Link>
          </>
        )}
        {status === "approved" && (
          <Link href="/engineer-app/application/coverage" className={secondaryClass}>Update my availability</Link>
        )}
      </section>

      {dates.length > 0 && (
        <section className={`${cardClass} space-y-3`} aria-labelledby="dates">
          <h2 id="dates" className="font-outfit text-xl font-black">Dates to watch</h2>
          <ul className="divide-y divide-white/10">
            {dates.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-4 py-3 text-base">
                <span className="min-w-0 truncate">{d.name}</span>
                <Tag tone={d.on.getTime() < today ? "bad" : "wait"}>{d.on.getTime() < today ? "Expired" : "Expires"} {day.format(d.on)}</Tag>
              </li>
            ))}
          </ul>
          <p className="text-base leading-relaxed text-slate-300">
            {editing ? "Add a renewed document in your application." : "Renewed something? Write to support@cyvrix.co.uk and we will tell you how to send it."}
          </p>
        </section>
      )}

      <InstallBanner />
    </div>
  );
}
