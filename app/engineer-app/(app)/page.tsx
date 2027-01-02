import * as React from "react";
import Link from "next/link";
import { Bell, BriefcaseBusiness, CalendarDays, ClipboardList, FileText, Headphones, Network } from "lucide-react";
import { InstallBanner } from "@/components/engineer/EngineerAppRuntime";
import { JobRow, OfferCard } from "@/components/engineer/JobCard";
import { QueryNotice } from "@/components/engineer/QueryNotice";
import { AppLoading, cardClass, focusClass, primaryClass, secondaryClass, Tag, textLinkClass } from "@/components/engineer/ui";
import { setAcceptingAction } from "@/lib/field-services/actions";
import {
  agreementFacts,
  applicationSections,
  canEditApplication,
  canEditAvailability,
  completionPercent,
  readAvailability,
  STATUS_LABEL,
  type EngineerStatus,
} from "@/lib/field-services/core";
import { heldJobs, openOffers, workSummary } from "@/lib/field-services/job-views";
import { money } from "@/lib/field-services/jobs-core";
import { requireEngineer, type EngineerRecord } from "@/lib/field-services/session";
import { prisma } from "@/lib/prisma";

export const metadata = { title: { absolute: "Cyvrix Engineer" } };

const NEXT: Record<EngineerStatus, string> = {
  email_pending: "Confirm your email address to start.",
  draft: "Complete each part of your application, then submit it.",
  submitted: "We have your application. A person will review it and email you.",
  under_review: "Someone at CYVRIX is reviewing your application.",
  info_requested: "We need something more. Read the note below, make your changes and submit again.",
  assessment_required: "We would like to talk through your experience. Open Interviews in your application to see any proposed times.",
  conditionally_approved: "You are approved subject to the points below.",
  approved: "You are approved. When we have work that fits your skills and area, the offer appears here and we email you.",
  suspended: "Your account is suspended. Read the note below, or write to support@cyvrix.co.uk.",
  rejected: "We were not able to accept your application. If you think that is wrong, write to support@cyvrix.co.uk and a person will look again.",
  archived: "This application is closed. Write to support@cyvrix.co.uk if you would like to reopen it.",
};

const tone = (s: string) => (s === "approved" ? "good" : s === "rejected" || s === "suspended" ? "bad" : s === "info_requested" || s === "draft" ? "wait" : "plain");
const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Europe/London" });
/** Dates are stored as midnight UTC, and something is valid for the whole of its last day. */
const startOfToday = () => new Date().setUTCHours(0, 0, 0, 0);
const SOON_MS = 60 * 24 * 60 * 60 * 1000;

/** Only things that work today. Photos are added from the job. */
const QUICK = [
  { href: "/engineer-app/application/coverage", label: "Schedule", icon: CalendarDays },
  { href: "/engineer-app/application/documents", label: "Documents", icon: FileText },
  { href: "/engineer-app/application", label: "Application", icon: ClipboardList },
  { href: "/engineer-app/support", label: "Support", icon: Headphones },
];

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
  const note = profile.History.find((h) => h.toStatus === status)?.reason;
  const today = startOfToday();
  const dates = expiring(profile, today);
  const { accepting } = readAvailability(profile.availability);
  const [summary, offers, held, published] = await Promise.all([
    workSummary(profile),
    openOffers(profile),
    heldJobs(profile),
    prisma.engineerAgreement.findMany({
      where: { status: "published" },
      orderBy: { key: "asc" },
      select: { id: true, key: true, title: true, version: true, required: true },
    }),
  ]);
  const agreements = agreementFacts(published, profile.AgreementAcceptance.map((a) => a.agreementId));
  /** Counted from the records. Nobody is rated yet, so that one says so. Never put example figures here. */
  const work = [
    { label: "This month", value: money(summary.monthPence).replace(/\.00$/, "") },
    { label: "Completed jobs", value: String(summary.completed) },
    { label: "Upcoming jobs", value: String(summary.upcoming) },
    { label: "Quality rating", value: "None yet" },
  ];

  return (
    <div className="space-y-4">
      <header className="flex items-center gap-3 border-b border-white/15 pb-5">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#1f5fc8]">
          <Network className="h-6 w-6" aria-hidden="true" />
        </span>
        <p className="flex-1 leading-tight">
          <span className="block text-lg font-bold">CYVRIX</span>
          <span className="block text-sm text-slate-300">ENGINEER</span>
        </p>
        <Link href="/engineer-app/profile#history" aria-label="Updates on your application" className={`flex h-11 w-11 items-center justify-center rounded-xl hover:bg-white/10 ${focusClass}`}>
          <Bell className="h-6 w-6" aria-hidden="true" />
        </Link>
      </header>
      <h1 className="pt-2 text-2xl font-bold text-balance">Welcome, {(profile.User.name ?? "").split(" ")[0] || "there"}</h1>
      <QueryNotice />

      {canEditAvailability(status) && <Available on={accepting} approved={status === "approved"} />}
      {(status !== "approved" || note) && <Application profile={profile} status={status} note={note} agreements={agreements} />}

      <dl className="grid grid-cols-2 gap-2.5">
        {work.map((w) => (
          <div key={w.label} className={cardClass}>
            <dt className="text-sm text-slate-300">{w.label}</dt>
            <dd className="mt-2 text-xl font-bold tabular-nums">{w.value}</dd>
          </div>
        ))}
      </dl>

      {held.length > 0 && (
        <section className={cardClass} aria-labelledby="yours">
          <h2 id="yours" className="text-lg font-bold">Your jobs</h2>
          <ul className="mt-1 divide-y divide-white/10">{held.slice(0, 3).map((j) => <JobRow key={j.id} job={j} />)}</ul>
        </section>
      )}

      <section aria-labelledby="assignments" className="space-y-2.5 pt-1">
        <div className="flex items-center justify-between">
          <h2 id="assignments" className="text-lg font-bold">Available assignments</h2>
          <Link href="/engineer-app/jobs" className={`${textLinkClass} inline-flex min-h-11 items-center text-base font-normal`}>View all</Link>
        </div>
        {offers.slice(0, 2).map((o) => <OfferCard key={o.id} offer={o} />)}
        {offers.length === 0 && <div className={`${cardClass} flex gap-4`}>
          <BriefcaseBusiness className="mt-1 h-6 w-6 shrink-0 text-[#7ab8f4]" aria-hidden="true" />
          <div>
            <p className="text-base font-bold">{summary.completed + held.length > 0 ? "No new offers" : "No assignments yet"}</p>
            <p className="mt-1 text-base leading-relaxed text-slate-300">
              {status === "approved" ? (accepting ? "When we have work that fits your skills and area, the offer appears here and we email you." : "Switch yourself to available when you want to hear about work.") : "Work is only offered to approved engineers. Your application comes first."}
            </p>
          </div>
        </div>}
      </section>

      {dates.length > 0 && (
        <section className={`${cardClass} space-y-2`} aria-labelledby="dates">
          <h2 id="dates" className="text-lg font-bold">Dates to watch</h2>
          <ul className="divide-y divide-white/10">
            {dates.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-4 py-3 text-base">
                <span className="min-w-0 truncate">{d.name}</span>
                <Tag tone={d.on.getTime() < today ? "bad" : "wait"}>{d.on.getTime() < today ? "Expired" : "Expires"} {day.format(d.on)}</Tag>
              </li>
            ))}
          </ul>
          <p className="text-base leading-relaxed text-slate-300">
            {canEditApplication(status) ? "Add a renewed document in your application." : "Renewed something? Write to support@cyvrix.co.uk and we will tell you how to send it."}
          </p>
        </section>
      )}

      <section className={cardClass} aria-labelledby="quick">
        <h2 id="quick" className="text-lg font-bold">Quick actions</h2>
        <ul className="-mx-2.5 mt-2 grid grid-cols-4">
          {QUICK.map(({ href, label, icon: Icon }) => (
            <li key={href}>
              <Link href={href} className={`flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-xl text-sm hover:bg-white/5 ${focusClass}`}>
                <Icon className="h-6 w-6 text-[#7ab8f4]" aria-hidden="true" />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <InstallBanner />
    </div>
  );
}

function Available({ on, approved }: { on: boolean; approved: boolean }) {
  return (
    <form action={setAcceptingAction} className={`flex items-center gap-3 rounded-xl p-4 ${on ? "bg-[#14303a]" : "bg-[#17243a]"}`}>
      <input type="hidden" name="accepting" value={on ? "no" : "yes"} />
      <span className={`h-2.5 w-2.5 shrink-0 self-start rounded-full ${on ? "mt-2 bg-emerald-400" : "mt-2 bg-slate-500"}`} aria-hidden="true" />
      <div className="flex-1">
        <p id="available" className="text-base font-bold">{on ? "Available for work" : "Not available for work"}</p>
        <p id="available-detail" className="text-sm leading-relaxed text-slate-300">
          {on ? (approved ? "Open to assignments in your area" : "Counts from when you are approved") : "We will not offer you new work"}
        </p>
      </div>
      <button
        type="submit"
        role="switch"
        aria-checked={on}
        aria-label="Available for work"
        aria-describedby="available-detail"
        className={`flex h-11 w-14 shrink-0 items-center justify-center rounded-xl ${focusClass}`}
      >
        <span className={`flex h-6 w-11 items-center rounded-full p-0.5 ${on ? "justify-end bg-emerald-700" : "justify-start bg-slate-600"}`}>
          <span className="h-5 w-5 rounded-full bg-white" />
        </span>
      </button>
    </form>
  );
}

function Application({
  profile,
  status,
  note,
  agreements,
}: {
  profile: EngineerRecord;
  status: EngineerStatus;
  note?: string | null;
  agreements: ReturnType<typeof agreementFacts>;
}) {
  const facts = { ...profile, skills: profile.Skill, documents: profile.Document, certifications: profile.Certification, references: profile.Reference, agreements };
  const percent = completionPercent(facts);
  const left = applicationSections(facts).filter((s) => s.missing.length > 0);
  return (
    <section className={`${cardClass} space-y-4`} aria-labelledby="status">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="status" className="text-lg font-bold">Your application</h2>
        <Tag tone={tone(status)}>{STATUS_LABEL[status] ?? status}</Tag>
      </div>
      <p className="text-base leading-relaxed text-slate-300">{NEXT[status]}</p>
      {note && (
        <blockquote className="whitespace-pre-line rounded-xl bg-white/5 p-4 text-base leading-relaxed text-slate-200">
          <span className="mb-1 block text-sm font-bold text-slate-300">From our reviewer</span>
          {note}
        </blockquote>
      )}
      {canEditApplication(status) ? (
        <>
          <div>
            <div className="mb-2 flex justify-between text-sm text-slate-300">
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
      ) : (
        <Link href="/engineer-app/application" className={secondaryClass}>See my application</Link>
      )}
    </section>
  );
}
