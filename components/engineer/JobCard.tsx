import * as React from "react";
import Link from "next/link";
import { CalendarDays, Clock, MapPin } from "lucide-react";
import { durationText, jobReference, jobStatusLabel, jobWhen, money, REPORT_STATUSES } from "@/lib/field-services/jobs-core";
import { cardClass, focusClass, primaryClass, Tag } from "./ui";

type Shown = { id: string; number: number; title: string; town: string; postcodeDistrict: string; startsAt: Date; durationMinutes: number };

const statusTone = (s: string) => (s === "completed" ? "good" : REPORT_STATUSES.includes(s) || s === "on_hold" ? "wait" : "plain");
export const JobTag = ({ status }: { status: string }) => <Tag tone={statusTone(status)}>{jobStatusLabel(status)}</Tag>;

/** Where, when and how long. The area only: the address is shown once the job is theirs. */
export function JobFacts({ job }: { job: Shown }) {
  const rows = [
    { icon: MapPin, label: "Place", text: `${job.town}, ${job.postcodeDistrict}` },
    { icon: CalendarDays, label: "Starts", text: jobWhen(job.startsAt) },
    { icon: Clock, label: "Should take", text: durationText(job.durationMinutes) },
  ];
  return (
    <dl className="space-y-2 text-base text-slate-300">
      {rows.map(({ icon: Icon, label, text }) => (
        <div key={label} className="flex items-center gap-2.5">
          <dt>
            <Icon className="h-5 w-5 text-[#7ab8f4]" aria-hidden="true" />
            <span className="sr-only">{label}</span>
          </dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  );
}

/** An offer waiting for an answer, laid out as in the founder's design. */
export function OfferCard({ offer }: { offer: { payPence: number; travelPence: number; expiresAt: Date; Job: Shown } }) {
  const { Job: job } = offer;
  return (
    <article className={`${cardClass} space-y-3`} aria-labelledby={`offer-${job.id}`}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-slate-300">{jobReference(job.number)}</p>
        <Tag tone="good">New offer</Tag>
      </div>
      <h3 id={`offer-${job.id}`} className="text-lg font-bold text-balance">{job.title}</h3>
      <JobFacts job={job} />
      <div className="flex flex-wrap items-end justify-between gap-3 border-t border-white/10 pt-3">
        <div>
          <p className="text-sm text-slate-300">Assignment payment</p>
          <p className="text-xl font-bold tabular-nums">{money(offer.payPence + offer.travelPence)}</p>
        </div>
        <Link href={`/engineer-app/jobs/${job.id}`} className={`${primaryClass} w-auto`}>View job<span className="sr-only">: {job.title}</span></Link>
      </div>
      <p className="text-sm text-slate-300">Answer by {jobWhen(offer.expiresAt)}</p>
    </article>
  );
}

/** Without a status for a job that is no longer theirs. */
export function JobRow({ job }: { job: Shown & { status?: string } }) {
  return (
    <li>
      <Link href={`/engineer-app/jobs/${job.id}`} className={`block rounded-xl py-3 hover:bg-white/5 ${focusClass}`}>
        <span className="flex items-start justify-between gap-3">
          <span className="text-base font-bold">{job.title}</span>
          {job.status && <span className="shrink-0"><JobTag status={job.status} /></span>}
        </span>
        <span className="mt-1 block text-sm leading-relaxed text-slate-300">{jobReference(job.number)} · {job.town} · {jobWhen(job.startsAt)}</span>
      </Link>
    </li>
  );
}
