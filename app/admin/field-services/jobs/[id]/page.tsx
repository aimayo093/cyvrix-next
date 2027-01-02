import * as React from "react";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { connection } from "next/server";
import { AdminStatusNotice } from "@/components/admin/AdminStatusNotice";
import { JobCommercialPanel } from "@/components/admin/field-services/JobCommercialPanel";
import { JobForm } from "@/components/admin/field-services/JobForm";
import { JobSlaPanel } from "@/components/admin/field-services/JobSlaPanel";
import { card, field, label, pill, primaryButton, secondaryButton, when } from "@/components/admin/procurement/ui";
import { PrivateRouteFallback } from "@/components/shared/PrivateRouteFallback";
import type { Prisma } from "@/generated/prisma";
import { requireAdmin } from "@/lib/auth";
import { penceToPounds } from "@/lib/field-services/core";
import { candidatesFor } from "@/lib/field-services/jobs";
import {
  assignmentStatusLabel,
  durationText,
  eventText,
  EXPENSE_STATUS_LABEL,
  expenseLabel,
  HELD_STATUSES,
  jobReference,
  jobStatusLabel,
  jobWhen,
  londonInput,
  money,
  OFFER_HOURS,
  OFFER_LABEL,
  offerIsOpen,
  OUTCOMES,
  photoStageLabel,
  type Outcome,
} from "@/lib/field-services/jobs-core";
import { canDiscuss, staffThreadPath } from "@/lib/field-services/messages-core";
import { reportAnswerLabels, reportContextForJob } from "@/lib/field-services/report-forms";
import { reportAnswerEntries } from "@/lib/field-services/report-forms-core";
import { decideExpenseAction, endJobAction, offerJobAction, removeJobPhotoAction, reviewReportAction, updateSiteAction, withdrawOffersAction } from "@/lib/field-services/staff-job-actions";
import { fieldServicesEnabled } from "@/lib/field-services/switch";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";

export const metadata = { title: "Job" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ status?: string; message?: string }> };

export default function JobPage(props: Props) {
  return (
    <React.Suspense fallback={<PrivateRouteFallback />}>
      <Content {...props} />
    </React.Suspense>
  );
}

const h2 = "font-outfit text-lg font-black text-[#041635]";
const link = "font-bold text-[#0f5aab] hover:underline";
function signingLinkStatus(latest: { revokedAt: Date | null; expiresAt: Date }) {
  const now = Date.now();
  return latest.revokedAt ? "Signing link cancelled" : latest.expiresAt.getTime() <= now ? "Signing link expired" : "Signing link created, not signed yet";
}
const include = {
  Skill: { include: { Skill: { select: { id: true, name: true, category: true } } } },
  Offer: { orderBy: { createdAt: "desc" }, include: { Profile: { select: { id: true, status: true, User: { select: { name: true, email: true } } } } } },
  Event: { orderBy: { createdAt: "desc" } },
  Assignment: { orderBy: { acceptedAt: "asc" } },
  Report: {
    orderBy: { version: "desc" },
    include: { SigningLink: { orderBy: { createdAt: "desc" }, select: { signedAt: true, signerName: true, signaturePng: true, expiresAt: true, revokedAt: true, createdAt: true } } },
  },
  Photo: { orderBy: { createdAt: "asc" } },
  Earning: { orderBy: { createdAt: "asc" } },
  Expense: { orderBy: { createdAt: "asc" } },
  WorkOrder: { select: { id: true, number: true, title: true } },
  Conversation: {
    orderBy: { createdAt: "asc" },
    include: {
      Message: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      Profile: { select: { id: true, User: { select: { name: true, email: true } } } },
    },
  },
} satisfies Prisma.FieldJobInclude;
type Job = Prisma.FieldJobGetPayload<{ include: typeof include }>;

async function Content({ params, searchParams }: Props) {
  await connection();
  const user = await requireAdmin();
  if (!canReviewEngineers(user.role)) forbidden();
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const job = await prisma.fieldJob.findUnique({ where: { id }, include });
  if (!job) notFound();
  const answerLabels = await reportAnswerLabels([...new Set(job.Report.flatMap((r) => Object.keys(reportAnswerEntries(r.answers))))], await reportContextForJob(job.id));

  const now = new Date();
  const open = job.Offer.filter((o) => offerIsOpen(o, now));
  // Offers can run out before anything marks the job: show where it really is.
  const status = job.status === "offered" && open.length === 0 ? "draft" : job.status;
  const held = HELD_STATUSES.includes(status);
  const over = status === "completed" || status === "cancelled";
  const activeAssignments = job.Assignment.filter((a) => HELD_STATUSES.includes(a.status));
  const occupiedAssignments = job.Assignment.filter((a) => !["released", "cancelled"].includes(a.status));
  const waiting = job.Report.filter((r) => r.status === "submitted");
  // With those an administrator removed, for the reason. One the engineer took back before sending is left out.
  const unsent = job.Photo.filter((p) => !p.reportId && (!p.removedAt || p.removeReason));
  const holder = job.Offer.find((o) => o.status === "accepted")?.Profile;

  return (
    <div className="space-y-6">
      <Link href="/admin/field-services?tab=jobs" className="text-sm font-bold text-[#0f5aab] hover:underline">← Jobs</Link>
      <header>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-outfit text-2xl font-black text-[#041635]">{job.title}</h1>
          <span className={`${pill} ${status === "completed" ? "bg-emerald-50 text-emerald-700" : status === "cancelled" ? "bg-slate-100 text-slate-700" : status === "report_submitted" || status === "on_hold" ? "bg-amber-50 text-amber-800" : "bg-sky-50 text-sky-800"}`}>{jobStatusLabel(status)}</span>
        </div>
        <p className="mt-1 text-sm text-slate-500">{jobReference(job.number)} · {job.town} ({job.postcodeDistrict}) · {jobWhen(job.startsAt)}, about {durationText(job.durationMinutes)} · {money(job.payPence)}{job.travelPence ? ` and ${money(job.travelPence)} travel` : ""}</p>
      </header>
      <AdminStatusNotice status={sp.status} message={sp.message} />
      {job.WorkOrder && (
        <p className="text-sm text-slate-600">
          From partner work order <Link href={`/admin/field-services/partner-work-orders/${job.WorkOrder.id}`} className={link}>CYV-PO-{10_000 + job.WorkOrder.number}</Link>: {job.WorkOrder.title}.
        </p>
      )}
      {held && holder && holder.status !== "approved" && (
        <p role="status" className="max-w-3xl rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold leading-relaxed text-rose-800">
          {job.engineerName} is no longer an approved engineer, so they cannot see the site details or carry on. Take the job back or approve them again.
        </p>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="space-y-6">
          {waiting.map((report) => <Review key={report.id} job={job} report={report} labels={answerLabels} />)}
          {!over && occupiedAssignments.length < job.engineersRequired && <OfferForm job={job} />}
          {job.Offer.length > 0 && <Offers job={job} now={now} canWithdraw={open.length > 0} />}
          {job.Assignment.length > 0 && <Assignments job={job} />}
          {status === "draft" ? (
            <EditJob job={job} />
          ) : (
            <Details job={job} />
          )}
          {job.Report.filter((r) => r.status !== "submitted").map((r) => (
            <section key={r.id} className={`${card} space-y-4`}><Report r={r} photos={job.Photo.filter((p) => p.reportId === r.id)} labels={answerLabels} jobId={job.id} /></section>
          ))}
          {unsent.length > 0 && (
            <section className={`${card} space-y-4`}>
              <div>
                <h2 className={h2}>Photos not sent with a report</h2>
                <p className="mt-1 text-sm text-slate-600">{held ? "Added during the visit. Any still here go with the next report from the engineer who took them." : "Added during a visit that ended without a report."}</p>
              </div>
              <Photos photos={unsent} named />
            </section>
          )}
          {job.Expense.length > 0 && <Expenses job={job} />}
          {job.Conversation.some((c) => c.Message.length > 0) && <JobMessages job={job} />}
          <History job={job} />
        </div>
        <aside className="space-y-6">
          {held && <Site job={job} />}
          <JobCommercialPanel jobId={job.id} status={status} role={user.role} />
          <JobSlaPanel jobId={job.id} status={status} role={user.role} />
          {job.Earning.length > 0 && (
            <section className={`${card} space-y-2 text-sm`}>
              <h2 className={h2}>Owed to the engineer</h2>
              {job.Earning.map((e) => (
                <p key={e.id} className="text-slate-700">
                  <strong>{money(e.payPence + e.travelPence)}</strong> to {e.engineerName}{e.kind === "part" ? ", for a job that ended early" : e.kind === "expense" ? ", for an expense" : ""}. {e.status === "paid" ? `Recorded as paid, reference ${e.paidReference}.` : "Not yet recorded as paid."}
                </p>
              ))}
              <Link href="/admin/field-services?tab=earnings" className={link}>All earnings</Link>
            </section>
          )}
          {!over && <End job={job} active={activeAssignments} />}
        </aside>
      </div>
    </div>
  );
}

const JobId = ({ job }: { job: Job }) => <input type="hidden" name="jobId" value={job.id} />;

function JobMessages({ job }: { job: Job }) {
  const threads = job.Conversation.filter((c) => c.Message.length > 0);
  return (
    <section className={`${card} space-y-4`} aria-labelledby="job-messages">
      <div>
        <h2 id="job-messages" className={h2}>Messages about this job</h2>
        <p className="mt-1 text-sm text-slate-600">Kept with the job record after the engineer&apos;s account is deleted. The general conversation is deleted with the account.</p>
      </div>
      {threads.map((c) => {
        const name = c.Profile ? (c.Profile.User.name ?? c.Profile.User.email) : c.engineerName;
        return (
          <div key={c.id} className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {c.Profile ? (
                <Link href={staffThreadPath(c.Profile.id, job.id)} className={link}>{name}</Link>
              ) : (
                <span className="font-bold text-slate-700">{name}</span>
              )}
              {!c.Profile && <span className={`${pill} bg-slate-100 text-slate-700`}>Account deleted</span>}
              <span className="text-slate-500">{c.Message.length} message{c.Message.length === 1 ? "" : "s"}</span>
            </div>
            <ol className="space-y-2">
              {c.Message.map((m) => (
                <li key={m.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
                  <p className="text-xs font-bold text-slate-500">{m.fromStaff ? "CYVRIX" : name} · {when(m.createdAt)}</p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-slate-700">{m.body}</p>
                </li>
              ))}
            </ol>
          </div>
        );
      })}
    </section>
  );
}

async function OfferForm({ job }: { job: Job }) {
  const on = fieldServicesEnabled();
  const past = job.startsAt <= new Date();
  if (!on || past) {
    return (
      <section className={`${card} space-y-2`}>
        <h2 className={h2}>Offer this job</h2>
        <p className="text-sm text-slate-600">{past ? "The start time has passed. Change it below before offering the job." : "Field services is switched off, so engineers cannot open the app or answer an offer. You can prepare the job now and offer it once it is on."}</p>
      </section>
    );
  }
  const candidates = await candidatesFor(job);
  const can = candidates.filter((c) => c.problems.length === 0);
  const cannot = candidates.filter((c) => c.problems.length > 0);
  return (
    <section className={`${card} space-y-4`} aria-labelledby="offer">
      <div>
        <h2 id="offer" className={h2}>Offer this job</h2>
        <p className="mt-1 text-sm text-slate-600">
          {job.engineersRequired > 1
            ? `This job needs ${job.engineersRequired} engineers. Each who accepts gets their own assignment at the same pay; offers close once enough have accepted.`
            : "The first to accept gets it, and everyone is offered the same pay."} Distance is not worked out: compare the areas yourself.
        </p>
      </div>
      {can.length === 0 ? (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{candidates.length === 0 ? "There are no approved engineers yet." : "No approved engineer can take this job. The reasons are below."}</p>
      ) : (
        <form action={offerJobAction} className="space-y-4">
          <JobId job={job} />
          <fieldset>
            <legend className={label}>Engineers who can take it</legend>
            <ul className="mt-1 divide-y divide-slate-100">
              {can.map((c) => (
                <li key={c.id}>
                  <label className="flex min-h-11 items-start gap-3 py-3 text-sm">
                    <input type="checkbox" name="profileIds" value={c.id} className="mt-0.5 h-4 w-4 shrink-0 accent-[#0f5aab]" />
                    <span>
                      <span className="font-bold text-slate-800">{c.name}</span>{" "}
                      <span className="text-slate-500">
                        {[[c.town, c.postcodeDistrict].filter(Boolean).join(", "), c.travelRadiusMiles ? `travels ${c.travelRadiusMiles} miles` : null, c.expectedDailyPence ? `expects £${penceToPounds(c.expectedDailyPence)} a day` : c.expectedHourlyPence ? `expects £${penceToPounds(c.expectedHourlyPence)} an hour` : null].filter(Boolean).join(" · ")}
                      </span>
                      {c.sameArea && <span className={`${pill} ml-2 bg-emerald-50 text-emerald-700`}>Same postcode area</span>}
                      {c.notes.map((n) => <span key={n} className="block text-amber-800">{n}</span>)}
                      <span className="mt-1 block text-xs text-slate-600">Match score {c.score}/100</span>
                    </span>
                  </label>
                  {c.eligible && (
                    <details className="mt-1 ml-7 text-xs text-slate-600">
                      <summary className="cursor-pointer font-bold text-[#0f5aab]">Why this score</summary>
                      <ul className="mt-1 space-y-0.5">
                        {c.breakdown.map((b) => <li key={b.key}><strong>{b.label} ({b.weightBp / 100}%):</strong> {b.score}/100 · {b.explanation}</li>)}
                      </ul>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </fieldset>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label htmlFor="hours" className={label}>Time to answer</label>
              <select id="hours" name="hours" defaultValue="24" className={field}>
                {OFFER_HOURS.map((h) => <option key={h} value={h}>{h} hours</option>)}
              </select>
            </div>
            <button type="submit" className={primaryButton}>Send the offer</button>
          </div>
          <p className="text-xs text-slate-500">An offer never runs past the start of the job.</p>
        </form>
      )}
      {cannot.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer py-2 font-bold text-[#0f5aab]">Engineers who cannot take it ({cannot.length})</summary>
          <ul className="divide-y divide-slate-100">
            {cannot.map((c) => (
              <li key={c.id} className="py-2">
                <Link href={`/admin/field-services/${c.id}`} className={link}>{c.name}</Link> <span className="text-slate-600">{c.problems.join(" ")}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function Offers({ job, now, canWithdraw }: { job: Job; now: Date; canWithdraw: boolean }) {
  return (
    <section className={`${card} space-y-3`} aria-labelledby="offers">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="offers" className={h2}>Offers</h2>
        {canWithdraw && (
          <form action={withdrawOffersAction}>
            <JobId job={job} />
            <button type="submit" className={secondaryButton}>Withdraw open offers</button>
          </form>
        )}
      </div>
      <ul className="divide-y divide-slate-100 text-sm">
        {job.Offer.map((o) => {
          const open = offerIsOpen(o, now);
          return (
            <li key={o.id} className="py-3">
              <p>
                <Link href={`/admin/field-services/${o.Profile.id}`} className={link}>{o.Profile.User.name ?? o.Profile.User.email}</Link>{" "}
                <span className={`${pill} ${open ? "bg-amber-50 text-amber-800" : o.status === "accepted" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-700"}`}>{OFFER_LABEL[!open && o.status === "open" ? "expired" : o.status] ?? o.status}</span>
              </p>
              <p className="text-xs text-slate-500">Offered {when(o.createdAt)} at {money(o.payPence + o.travelPence)}{open ? `, until ${when(o.expiresAt)}` : o.respondedAt ? `, ended ${when(o.respondedAt)}` : ""}</p>
              {/* An ended conversation is still in the Messages tab. */}
              {canDiscuss([o], now) && <Link href={staffThreadPath(o.Profile.id, job.id)} className={`text-xs ${link}`}>Messages<span className="sr-only"> with {o.Profile.User.name ?? o.Profile.User.email} about this job</span></Link>}
              {o.declineReason && <p className="mt-1 whitespace-pre-line text-slate-700">{o.declineReason}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

async function EditJob({ job }: { job: Job }) {
  const held = job.Skill.map((s) => s.skillId);
  const skills = await prisma.skillCatalogueItem.findMany({ where: { OR: [{ active: true }, { id: { in: held } }] }, orderBy: [{ category: "asc" }, { name: "asc" }], select: { id: true, name: true, category: true } });
  return (
    <details className="group">
      <summary className={`${secondaryButton} cursor-pointer`}>Change the job</summary>
      <div className="mt-4">
        <JobForm
          jobId={job.id}
          skills={skills}
          initial={{
            title: job.title, description: job.description, requirements: job.requirements ?? "", terms: job.terms, town: job.town, postcode: job.postcodeDistrict,
            startsAt: londonInput(job.startsAt), hours: String(Math.floor(job.durationMinutes / 60)), minutes: String(job.durationMinutes % 60),
            pay: penceToPounds(job.payPence), travel: job.travelPence ? penceToPounds(job.travelPence) : "", engineersRequired: String(job.engineersRequired),
            customerName: job.customerName, siteAddress: job.siteAddress, contactName: job.contactName ?? "", contactPhone: job.contactPhone ?? "",
            instructions: job.instructions ?? "", internalNote: job.internalNote ?? "", skillIds: held,
          }}
        />
      </div>
    </details>
  );
}

function Assignments({ job }: { job: Job }) {
  return (
    <section className={`${card} space-y-3`} aria-labelledby="assignments">
      <div>
        <h2 id="assignments" className={h2}>Engineers on this job</h2>
        <p className="mt-1 text-sm text-slate-600">{job.Assignment.length} assignment{job.Assignment.length === 1 ? "" : "s"} for {job.engineersRequired} engineer{job.engineersRequired === 1 ? "" : "s"} needed. Each person has their own progress, report and pay.</p>
      </div>
      <ul className="divide-y divide-slate-100 text-sm">
        {job.Assignment.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <span>
              <span className="font-bold text-slate-800">{a.engineerName}</span>{" "}
              <span className={`${pill} ${a.status === "completed" ? "bg-emerald-50 text-emerald-700" : HELD_STATUSES.includes(a.status) ? "bg-sky-50 text-sky-800" : "bg-slate-100 text-slate-700"}`}>{assignmentStatusLabel(a.status)}</span>
              <span className="block text-xs text-slate-500">
                Accepted {when(a.acceptedAt)} · {money(a.payPence + a.travelPence)}
                {a.completedAt ? ` · completed ${when(a.completedAt)}` : ""}
                {a.releasedAt ? ` · released ${when(a.releasedAt)}${a.releasedReason ? `: ${a.releasedReason}` : ""}` : ""}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Details({ job }: { job: Job }) {
  const rows: [string, string | null][] = [
    ["Engineer", job.engineerName],
    ["Engineers needed", String(job.engineersRequired)],
    ["The work", job.description],
    ["Tools, certificates and site needs", job.requirements],
    ["Expenses and cancellation", job.terms],
    ["Skills", job.Skill.map((s) => s.Skill.name).join(", ")],
    ["Customer", job.customerName],
    ["Site", [job.siteAddress, job.contactName, job.contactPhone].filter(Boolean).join("\n")],
    ["Access and instructions", job.instructions],
    ["Staff note", job.internalNote],
  ];
  return (
    <section className={`${card} space-y-4`}>
      <h2 className={h2}>The job</h2>
      <dl className="space-y-3 text-sm">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k}>
            <dt className={label}>{k}</dt>
            <dd className="mt-0.5 whitespace-pre-line break-words text-slate-800">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The time is when the photo reached us, not when it was taken. */
function Photos({ photos, named = false }: { photos: Job["Photo"]; named?: boolean }) {
  const kept = photos.filter((p) => !p.removedAt);
  const gone = photos.filter((p) => p.removedAt);
  return (
    <div className="space-y-3">
      {kept.length > 0 && (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {kept.map((p) => {
            const what = `${photoStageLabel(p.stage)}${p.note ? `: ${p.note}` : ""}`;
            return (
              <li key={p.id} className="space-y-1 text-sm">
                <a href={`/api/engineer/photos/${p.id}`} target="_blank" rel="noreferrer" className="block rounded-xl">
                  {/* eslint-disable-next-line @next/next/no-img-element -- private, checked on every request, and must not pass through the image cache */}
                  <img src={`/api/engineer/photos/${p.id}`} alt={what} width={p.width} height={p.height} loading="lazy" className="aspect-square w-full rounded-xl bg-slate-100 object-cover" />
                </a>
                <p className="break-words text-slate-800">{what}</p>
                <p className="text-xs text-slate-500">{named ? `${p.engineerName}, r` : "R"}eceived {when(p.createdAt)}</p>
                <details>
                  <summary className="cursor-pointer py-1 text-xs font-bold text-[#0f5aab]">Remove</summary>
                  <form action={removeJobPhotoAction} className="mt-1 space-y-2">
                    <input type="hidden" name="jobId" value={p.jobId} />
                    <input type="hidden" name="photoId" value={p.id} />
                    <label htmlFor={`why-${p.id}`} className={label}>Why</label>
                    <textarea id={`why-${p.id}`} name="reason" required minLength={10} maxLength={300} rows={2} className={field} />
                    <p className="text-xs text-slate-500">This deletes the picture for good. Your reason stays here, so do not repeat what it showed.</p>
                    <button type="submit" className={secondaryButton}>Delete this photo</button>
                  </form>
                </details>
              </li>
            );
          })}
        </ul>
      )}
      {gone.map((p) => <p key={p.id} className="text-sm text-slate-600">A photo was removed, {when(p.removedAt!)}. {p.removeReason}</p>)}
    </div>
  );
}

function Report({ r, photos, labels, jobId }: { r: Job["Report"][number]; photos: Job["Photo"]; labels: Record<string, string>; jobId?: string }) {
  const rows: [string, string | null][] = [
    ["Work done", r.workDone],
    ["What they found", r.findings],
    ["Equipment and serial numbers", r.equipment],
    ["Parts and materials", r.materials],
    ["How it was checked", r.testing],
    ["Still to be done", r.outstanding],
    ["Agreed on site with (as told by the engineer)", r.acknowledgedBy],
  ];
  const answers = Object.entries(reportAnswerEntries(r.answers)).filter(([, value]) => value !== "");
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className={h2}>Report {r.version} <span className={`${pill} bg-slate-100 text-slate-700`}>{r.status === "approved" ? "Approved" : r.status === "returned" ? "Sent back" : "Waiting for you"}</span></h2>
          <p className="text-xs text-slate-500">Sent by {r.engineerName}, {when(r.createdAt)}</p>
        </div>
        {jobId && <Link href={`/admin/field-services/jobs/${jobId}/reports/${r.id}`} className={`text-xs ${link}`}>Print / save PDF</Link>}
      </div>
      <p className="text-sm font-bold text-slate-800">{OUTCOMES[r.outcome as Outcome] ?? r.outcome}</p>
      <dl className="space-y-3 text-sm">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k}>
            <dt className={label}>{k}</dt>
            <dd className="mt-0.5 whitespace-pre-line break-words text-slate-800">{v}</dd>
          </div>
        ))}
        {answers.map(([key, value]) => (
          <div key={key}>
            <dt className={label}>{labels[key] ?? key}</dt>
            <dd className="mt-0.5 whitespace-pre-line break-words text-slate-800">{typeof value === "boolean" ? (value ? "Yes" : "No") : value}</dd>
          </div>
        ))}
      </dl>
      {r.signaturePng && (
        <div>
          <p className={label}>Customer signature</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- inline signature PNG validated on upload */}
          <img src={r.signaturePng} alt={`Signature of ${r.acknowledgedBy ?? "customer"}`} className="mt-1 h-24 w-auto max-w-full rounded border border-slate-200 bg-white" />
        </div>
      )}
      {(() => {
        const signed = r.SigningLink.find((l) => l.signedAt && l.signerName && l.signaturePng);
        if (signed?.signedAt && signed.signerName && signed.signaturePng) {
          return (
            <div>
              <p className={label}>Customer signature (signing link)</p>
              {/* eslint-disable-next-line @next/next/no-img-element -- inline signature PNG validated on signing */}
              <img src={signed.signaturePng} alt={`Signature of ${signed.signerName}`} className="mt-1 h-24 w-auto max-w-full rounded border border-slate-200 bg-white" />
              <p className="mt-1 text-xs text-slate-500">Signed by {signed.signerName} on {when(signed.signedAt)} through a single-use CYVRIX link.</p>
            </div>
          );
        }
        const latest = r.SigningLink[0];
        return latest ? (
          <p className="text-xs text-slate-500">
            {signingLinkStatus(latest)} · {when(latest.createdAt)}
            {" "}<Link href={`/admin/field-services/jobs/${jobId}/reports/${r.id}`} className={link}>Manage link</Link>
          </p>
        ) : null;
      })()}
      {photos.length > 0 ? (
        <div className="space-y-2">
          <h3 className={label}>Photos</h3>
          <Photos photos={photos} />
        </div>
      ) : <p className="text-sm text-slate-600">No photos were sent with this report.</p>}
      {r.reviewNote && <p className="whitespace-pre-line rounded-xl bg-slate-50 p-3 text-sm text-slate-700"><span className="font-bold">Our reply: </span>{r.reviewNote}</p>}
    </>
  );
}

const spent = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });

function Expenses({ job }: { job: Job }) {
  return (
    <section className={`${card} space-y-3 ${job.Expense.some((c) => c.status === "claimed") ? "border-[#2691F0]" : ""}`} aria-labelledby="expenses">
      <div>
        <h2 id="expenses" className={h2}>Expenses</h2>
        <p className="mt-1 text-sm text-slate-600">Check each claim against the job&apos;s terms. Approving records it as owed. It does not pay anyone.</p>
        <p className="mt-2 whitespace-pre-line break-words rounded-xl bg-slate-50 p-3 text-sm text-slate-700"><span className="font-bold">The terms: </span>{job.terms}</p>
      </div>
      <ul className="divide-y divide-slate-100 text-sm">
        {job.Expense.map((c) => (
          <li key={c.id} className="space-y-2 py-4">
            <p className="text-slate-800">
              <strong className="tabular-nums">{money(c.amountPence)}</strong> for {expenseLabel(c.category).toLowerCase()}{" "}
              <span className={`${pill} ${c.status === "claimed" ? "bg-amber-50 text-amber-800" : c.status === "approved" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-700"}`}>{c.status === "claimed" ? "Waiting for you" : (EXPENSE_STATUS_LABEL[c.status] ?? c.status)}</span>
            </p>
            <p className="break-words text-slate-700">{c.description}</p>
            <p className="text-xs text-slate-500">{c.engineerName}, spent {spent.format(c.spentOn)}, claimed {when(c.createdAt)}</p>
            {c.noReceipt ? (
              <p className="break-words text-slate-700"><span className="font-bold">No receipt: </span>{c.noReceipt}</p>
            ) : c.status === "withdrawn" ? (
              <p className="text-slate-600">The receipt was deleted when the engineer withdrew the claim.</p>
            ) : (
              <a href={`/api/engineer/expenses/${c.id}`} target="_blank" rel="noreferrer" className={link}>See the receipt<span className="sr-only"> for {c.description}</span></a>
            )}
            {c.reviewNote && <p className="whitespace-pre-line rounded-xl bg-slate-50 p-3 text-slate-700"><span className="font-bold">Our reply: </span>{c.reviewNote}</p>}
            {c.status === "claimed" && (
              <form action={decideExpenseAction} className="space-y-3 pt-2">
                <JobId job={job} />
                <input type="hidden" name="expenseId" value={c.id} />
                <div className="space-y-1">
                  <label htmlFor={`reply-${c.id}`} className={label}>Message to the engineer (needed if you refuse)</label>
                  <textarea id={`reply-${c.id}`} name="note" maxLength={1000} rows={2} className={field} />
                </div>
                <div className="flex flex-wrap gap-3">
                  <button name="result" value="approve" className={primaryButton}>Approve {money(c.amountPence)}</button>
                  <button name="result" value="refuse" className={secondaryButton}>Refuse<span className="sr-only"> {money(c.amountPence)} for {c.description}</span></button>
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Review({ job, report, labels }: { job: Job; report: Job["Report"][number]; labels: Record<string, string> }) {
  const assignment = job.Assignment.find((a) => a.profileId === report.profileId && a.status === "report_submitted") ?? job.Assignment.find((a) => a.profileId === report.profileId);
  const offer = job.Offer.find((o) => o.id === assignment?.offerId && o.status === "accepted");
  return (
    <section className={`${card} space-y-4 border-[#2691F0]`}>
      <Report r={report} photos={job.Photo.filter((p) => p.reportId === report.id)} labels={labels} jobId={job.id} />
      <form action={reviewReportAction} className="space-y-3 border-t border-slate-100 pt-4">
        <JobId job={job} />
        <input type="hidden" name="reportId" value={report.id} />
        <div className="space-y-1">
          <label htmlFor={`note-${report.id}`} className={label}>Message to the engineer (needed if you send it back)</label>
          <textarea id={`note-${report.id}`} name="note" maxLength={2000} rows={3} className={field} />
        </div>
        <p className="text-sm text-slate-600">Approving completes this engineer&apos;s part and records {offer ? money(offer.payPence + offer.travelPence) : "the agreed pay"} as owed. The job completes when every engineer&apos;s part is done. It does not pay anyone.</p>
        <div className="flex flex-wrap gap-3">
          <button name="result" value="approve" className={primaryButton}>Approve report</button>
          <button name="result" value="return" className={secondaryButton}>Send back for changes</button>
        </div>
      </form>
    </section>
  );
}

function Site({ job }: { job: Job }) {
  return (
    <section className={`${card} space-y-3`}>
      <h2 className={h2}>Site details</h2>
      <p className="text-sm text-slate-600">The engineers on the job are emailed if you change anything they can see.</p>
      <form action={updateSiteAction} className="space-y-3">
        <JobId job={job} />
        <div className="space-y-1">
          <label htmlFor="siteAddress" className={label}>Full site address</label>
          <textarea id="siteAddress" name="siteAddress" required minLength={8} maxLength={2000} rows={3} defaultValue={job.siteAddress} className={field} />
        </div>
        <div className="space-y-1">
          <label htmlFor="contactName" className={label}>Site contact</label>
          <input id="contactName" name="contactName" maxLength={120} defaultValue={job.contactName ?? ""} className={field} />
        </div>
        <div className="space-y-1">
          <label htmlFor="contactPhone" className={label}>Contact&apos;s phone</label>
          <input id="contactPhone" name="contactPhone" type="tel" maxLength={40} defaultValue={job.contactPhone ?? ""} className={field} />
        </div>
        <div className="space-y-1">
          <label htmlFor="instructions" className={label}>Access and instructions</label>
          <textarea id="instructions" name="instructions" maxLength={4000} rows={3} defaultValue={job.instructions ?? ""} className={field} />
        </div>
        <div className="space-y-1">
          <label htmlFor="internalNote" className={label}>Staff note</label>
          <textarea id="internalNote" name="internalNote" maxLength={4000} rows={2} defaultValue={job.internalNote ?? ""} className={field} />
        </div>
        <button type="submit" className={secondaryButton}>Save site details</button>
      </form>
    </section>
  );
}

function End({ job, active }: { job: Job; active: Job["Assignment"] }) {
  const held = active.length > 0;
  const single = active.length === 1;
  return (
    <section className={`${card} space-y-3`}>
      <h2 className={h2}>{held ? "End it early" : "Cancel the job"}</h2>
      <form action={endJobAction} className="space-y-3">
        <JobId job={job} />
        {single && <input type="hidden" name="holderId" value={active[0].profileId ?? ""} />}
        {!single && active.length > 1 && (
          <div className="space-y-1">
            <label htmlFor="holderId" className={label}>Engineer</label>
            <select id="holderId" name="holderId" required defaultValue={active[0]?.profileId ?? ""} className={field}>
              {active.map((a) => <option key={a.id} value={a.profileId ?? ""}>{a.engineerName} · {assignmentStatusLabel(a.status)}</option>)}
            </select>
            <p className="text-xs text-slate-500">Take other engineers off before cancelling if more than one is still on the job.</p>
          </div>
        )}
        <div className="space-y-1">
          <label htmlFor="reason" className={label}>Reason</label>
          <textarea id="reason" name="reason" required minLength={10} maxLength={2000} rows={3} className={field} />
          {held && <p className="text-xs text-slate-500">The engineer reads this in the app.</p>}
        </div>
        {held && (
          <div className="space-y-1">
            <label htmlFor="owed" className={label}>Owed to the engineer (£)</label>
            <input id="owed" name="owed" required inputMode="decimal" maxLength={12} className={field} aria-describedby="owed-hint" />
            <p id="owed-hint" className="text-xs leading-relaxed text-slate-500">What the terms they accepted say they are due, up to the agreed pay. Enter 0 if it is nothing. What is owed does not depend on the customer paying.</p>
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          {held && <button name="how" value="release" className={secondaryButton}>Take the engineer off</button>}
          <button name="how" value="cancel" className={secondaryButton}>Cancel the job</button>
        </div>
        {held && <p className="text-xs text-slate-500">Taking them off lets you offer the place to someone else. Cancelling ends it for good.</p>}
      </form>
    </section>
  );
}

async function History({ job }: { job: Job }) {
  const ids = [...new Set(job.Event.map((e) => e.actorId).filter((x): x is string => Boolean(x)))];
  const names = new Map((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } })).map((u) => [u.id, u.name ?? u.email]));
  const engineers = new Map(job.Offer.map((o) => [o.Profile.id, o.Profile.User.name ?? o.Profile.User.email]));
  return (
    <section className={`${card} space-y-3`}>
      <h2 className={h2}>History</h2>
      <p className="text-sm text-slate-500">Times on site are when the engineer pressed the button.</p>
      <ol className="divide-y divide-slate-100 text-sm">
        {job.Event.map((e) => (
          <li key={e.id} className="py-3">
            <p className="font-bold text-slate-800">{eventText(e)}{e.kind === "offered" && e.profileId && engineers.has(e.profileId) ? `: ${engineers.get(e.profileId)}` : ""}</p>
            <p className="text-xs text-slate-500">{when(e.createdAt)} · {e.actorKind === "system" ? "automatic" : (names.get(e.actorId ?? "") ?? e.actorKind)}</p>
            {e.note && <p className="mt-1 whitespace-pre-line text-slate-700">{e.note}</p>}
            {e.internalNote && <p className="mt-1 whitespace-pre-line rounded-xl bg-slate-50 p-3 text-slate-600"><span className="font-bold">Internal: </span>{e.internalNote}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}
