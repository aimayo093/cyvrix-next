import * as React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JobFacts, JobTag } from "@/components/engineer/JobCard";
import { Expenses } from "@/components/engineer/Expenses";
import { JobPhotos, Picture } from "@/components/engineer/JobPhotos";
import { QueryNotice } from "@/components/engineer/QueryNotice";
import { CreateSigningLink } from "@/components/field-services/CreateSigningLink";
import { AppLoading, cardClass, Field, focusClass, inputClass, primaryClass, secondaryClass, Tag, textLinkClass } from "@/components/engineer/ui";
import { acceptOfferAction, declineOfferAction, giveUpJobAction, moveJobAction } from "@/lib/field-services/job-actions";
import { jobForEngineer } from "@/lib/field-services/job-views";
import { canGiveUp, eventText, jobReference, jobWhen, money, nextSteps, offerEndedReason, OUTCOMES, PHOTO_STATUSES, REPORT_STATUSES, type Outcome } from "@/lib/field-services/jobs-core";
import { unreadAboutJob } from "@/lib/field-services/messages";
import { threadPath } from "@/lib/field-services/messages-core";
import { requireEngineer } from "@/lib/field-services/session";

export const metadata = { title: "Job" };

type Props = { params: Promise<{ id: string }> };

export default function EngineerJobPage(props: Props) {
  return (
    <React.Suspense fallback={<AppLoading />}>
      <Content {...props} />
    </React.Suspense>
  );
}

type Shown = NonNullable<Awaited<ReturnType<typeof jobForEngineer>>>;
type Mine = Extract<Shown, { view: "mine" }>;

async function Content({ params }: Props) {
  const { profile } = await requireEngineer();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [shown, unread] = await Promise.all([jobForEngineer(profile, id), unreadAboutJob(profile, id)]);
  if (!shown) notFound();
  const { job, offer } = shown;

  return (
    <div className="space-y-4">
      <Link href="/engineer-app/jobs" className={`${textLinkClass} inline-flex min-h-11 items-center text-base`}>Back to jobs</Link>
      <header className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-slate-300">{jobReference(job.number)}</p>
          {shown.view === "mine" ? <JobTag status={shown.job.status} /> : <Tag tone={shown.open ? "good" : "plain"}>{shown.open ? "New offer" : "Offer ended"}</Tag>}
        </div>
        <h1 className="text-2xl font-bold text-balance">{job.title}</h1>
      </header>
      <QueryNotice />

      {shown.view === "mine" && <Progress shown={shown} approved={profile.status === "approved"} />}
      {/* Once the visit is over they are added on the report page instead, next to the words. */}
      {shown.view === "mine" && profile.status === "approved" && PHOTO_STATUSES.includes(shown.job.status) && !REPORT_STATUSES.includes(shown.job.status) && (
        <JobPhotos jobId={job.id} photos={shown.photos.filter((p) => p.reportId === null)} />
      )}
      {shown.view === "offer" && !shown.open && (
        <section className={`${cardClass} text-base leading-relaxed`}>
          <p className="font-bold">{profile.status === "approved" ? offerEndedReason(offer.status) : "Your account is not approved for work at the moment."}</p>
          {shown.why && <p className="my-3 whitespace-pre-line break-words rounded-xl bg-white/5 p-4 text-slate-200">{shown.why}</p>}
          <p className="mt-1 text-slate-300">{shown.expenses.open ? "If you spent money on it that the terms let you claim back, claim it below." : "There is nothing you need to do."}</p>
        </section>
      )}

      <section className={`${cardClass} space-y-4`}>
        <JobFacts job={job} />
        <dl className="border-t border-white/10 pt-3">
          <dt className="text-sm text-slate-300">Assignment payment</dt>
          <dd className="text-xl font-bold tabular-nums">{money(offer.payPence + offer.travelPence)}</dd>
          {profile.vatRegistered && <dd className="text-sm text-slate-300">Before VAT</dd>}
          {offer.travelPence > 0 && <dd className="text-sm text-slate-300">{money(offer.payPence)} for the job and {money(offer.travelPence)} for travel</dd>}
        </dl>
      </section>

      {shown.view === "mine" && shown.site && <Site site={shown.site} />}

      <section className={`${cardClass} space-y-4`}>
        <Words title="The work" text={job.description} />
        <Words title="What you need" text={job.requirements} />
        <Words title="Skills" text={job.Skill.map((s) => s.Skill.name).join(", ")} />
        <Words title="Expenses and cancellation" text={job.terms} />
      </section>

      {shown.view === "offer" && shown.open && (
        <section className={`${cardClass} space-y-4`} aria-labelledby="answer">
          <div>
            <h2 id="answer" className="text-lg font-bold">Your answer</h2>
            <p className="mt-1 text-base leading-relaxed text-slate-300">Answer by {jobWhen(offer.expiresAt)}. If you accept, you agree to do this job for the pay and terms above.</p>
          </div>
          <form action={acceptOfferAction}>
            <input type="hidden" name="jobId" value={job.id} />
            <button type="submit" className={primaryClass}>Accept this job</button>
          </form>
          <details className="border-t border-white/10 pt-2">
            <summary className={`${textLinkClass} inline-flex min-h-11 cursor-pointer items-center text-base`}>Decline it</summary>
            <form action={declineOfferAction} className="mt-2 space-y-3">
              <input type="hidden" name="jobId" value={job.id} />
              <Field id="decline" label="Why (optional)" hint="Saying no does not count against you.">
                <textarea id="decline" name="reason" rows={2} maxLength={300} className={inputClass} aria-describedby="decline-hint" />
              </Field>
              <button type="submit" className={secondaryClass}>Decline</button>
            </form>
          </details>
          <p className="border-t border-white/10 pt-3 text-base leading-relaxed text-slate-300">A question first? <Link href={threadPath(job.id)} className={textLinkClass}>Message us about this job</Link>.{unread > 0 && <> <Tag tone="wait">{unread} new</Tag></>}</p>
        </section>
      )}

      {/* Offered but not taken: the link is beside the answer, above. */}
      {profile.status === "approved" && (shown.view === "mine" || shown.expenses.open) && (
        <section className={`${cardClass} space-y-3`} aria-labelledby="messages">
          <div className="flex items-center justify-between gap-3">
            <h2 id="messages" className="text-lg font-bold">Questions or a problem?</h2>
            {unread > 0 && <Tag tone="wait">{unread} new</Tag>}
          </div>
          <Link href={threadPath(job.id)} className={secondaryClass}>Message us about this job</Link>
        </section>
      )}

      <Expenses job={job} expenses={shown.expenses} />

      {shown.view === "mine" && <After shown={shown} />}
    </div>
  );
}

function Words({ title, text }: { title: string; text: string | null }) {
  if (!text) return null;
  return (
    <div>
      <h2 className="text-base font-bold">{title}</h2>
      <p className="mt-1 whitespace-pre-line break-words text-base leading-relaxed text-slate-300">{text}</p>
    </div>
  );
}

const WAITING: Record<string, string> = {
  accepted: "The job is yours. Press the button when you set off.",
  en_route: "Press the button when you reach the site.",
  on_site: "You are on site.",
  in_progress: "You are working. Press Work finished when you are done.",
  on_hold: "The job is on hold. We have been told why.",
  work_done: "Now send your report. We cannot approve the job without it.",
  rework_required: "Your report needs changes. Read our note below, then send it again.",
  report_submitted: "We have your report and will email you when it has been checked.",
  completed: "All done, thank you. What you are owed is under Earnings.",
  cancelled: "This job was cancelled. Please do not attend.",
};

/** Where the job is, and the buttons that move it on. Times are taken when they are pressed. */
function Progress({ shown, approved }: { shown: Mine; approved: boolean }) {
  const { job } = shown;
  if (shown.held && !approved) {
    return (
      <section className={`${cardClass} text-base leading-relaxed`}>
        <p className="font-bold">You cannot carry on with this job at the moment.</p>
        <p className="mt-1 text-slate-300">Your account is not approved for work. Please do not attend, and write to support@cyvrix.co.uk.</p>
      </section>
    );
  }
  const steps = nextSteps(job.status);
  const [first, ...rest] = steps.filter((s) => !s.needsReason);
  const report = REPORT_STATUSES.includes(job.status);
  const cancelled = shown.events.findLast((e) => e.kind === "cancelled")?.note;
  return (
    <section className={`${cardClass} space-y-4`} aria-label="Progress">
      <p className="text-base leading-relaxed">{WAITING[job.status]}</p>
      {job.status === "cancelled" && cancelled && <p className="whitespace-pre-line rounded-xl bg-white/5 p-4 text-base leading-relaxed text-slate-200">{cancelled}</p>}
      {job.status === "rework_required" && shown.reports[0]?.reviewNote && (
        <blockquote className="whitespace-pre-line rounded-xl bg-white/5 p-4 text-base leading-relaxed text-slate-200">
          <span className="mb-1 block text-sm font-bold text-slate-300">From our reviewer</span>
          {shown.reports[0].reviewNote}
        </blockquote>
      )}
      {report && <Link href={`/engineer-app/jobs/${job.id}/report`} className={primaryClass}>{job.status === "work_done" ? "Write the report" : "Change the report"}</Link>}
      {job.status === "completed" && <Link href="/engineer-app/earnings" className={secondaryClass}>See my earnings</Link>}
      {first && <Move jobId={job.id} to={first.to} action={first.action} primary={!report} />}
      {rest.map((s) => <Move key={s.to} jobId={job.id} to={s.to} action={s.action} />)}
      {steps.filter((s) => s.needsReason).map((s) => (
        <details key={s.to} className="border-t border-white/10 pt-2">
          <summary className={`${textLinkClass} inline-flex min-h-11 cursor-pointer items-center text-base`}>{s.action}</summary>
          <form action={moveJobAction} className="mt-2 space-y-3">
            <input type="hidden" name="jobId" value={job.id} />
            <input type="hidden" name="to" value={s.to} />
            <Field id={`why-${s.to}`} label="What is stopping you?" hint="For example no access, a missing part or more time needed. We are emailed straight away.">
              <textarea id={`why-${s.to}`} name="reason" required minLength={10} maxLength={500} rows={3} className={inputClass} aria-describedby={`why-${s.to}-hint`} />
            </Field>
            <button type="submit" className={secondaryClass}>Tell CYVRIX</button>
          </form>
        </details>
      ))}
    </section>
  );
}

function Move({ jobId, to, action, primary = false }: { jobId: string; to: string; action: string; primary?: boolean }) {
  return (
    <form action={moveJobAction}>
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="to" value={to} />
      <button type="submit" className={primary ? primaryClass : secondaryClass}>{action}</button>
    </form>
  );
}

function Site({ site }: { site: NonNullable<Mine["site"]> }) {
  return (
    <section className={`${cardClass} space-y-4`} aria-labelledby="site">
      <h2 id="site" className="text-lg font-bold">The site</h2>
      <div className="text-base leading-relaxed">
        <p className="font-bold">{site.customerName}</p>
        <p className="whitespace-pre-line break-words text-slate-300">{site.siteAddress}</p>
      </div>
      <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(site.siteAddress.replace(/\s+/g, " "))}`} target="_blank" rel="noreferrer" className={secondaryClass}>Open in maps</a>
      {(site.contactName || site.contactPhone) && (
        <p className="text-base leading-relaxed text-slate-300">
          Ask for {site.contactName ?? "the site contact"}
          {site.contactPhone && <>: <a href={`tel:${site.contactPhone}`} className={`${textLinkClass} inline-flex min-h-11 items-center`}>{site.contactPhone}</a></>}
        </p>
      )}
      <Words title="Access and instructions" text={site.instructions} />
      <p className="text-sm leading-relaxed text-slate-300">These details are for this job only. Please do not copy or share them.</p>
    </section>
  );
}

const STATE: Record<string, string> = { submitted: "Being checked", approved: "Approved", returned: "Sent back" };

function After({ shown }: { shown: Mine }) {
  const { job } = shown;
  return (
    <>
      {shown.reports.length > 0 && (
        <section className={cardClass} aria-labelledby="reports">
          <h2 id="reports" className="text-lg font-bold">Your reports</h2>
          <ul className="mt-1 divide-y divide-white/10">
            {shown.reports.map((r) => {
              const latestLink = r.SigningLink[0];
              const signedLink = latestLink?.signedAt ? latestLink : null;
              return (
              <li key={r.id} className="py-3">
                <details>
                  <summary className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl text-base font-bold ${focusClass}`}>
                    <span>Report {r.version} <span className="block text-sm font-normal text-slate-300">{jobWhen(r.createdAt)}</span></span>
                    <Tag tone={r.status === "approved" ? "good" : r.status === "returned" ? "wait" : "plain"}>{STATE[r.status] ?? r.status}</Tag>
                  </summary>
                  <div className="mt-3 space-y-3">
                    <Words title="How it went" text={OUTCOMES[r.outcome as Outcome] ?? r.outcome} />
                    <Words title="Work done" text={r.workDone} />
                    <Words title="What you found" text={r.findings} />
                    <Words title="Equipment" text={r.equipment} />
                    <Words title="Parts and materials" text={r.materials} />
                    <Words title="How you checked it" text={r.testing} />
                    <Words title="Still to be done" text={r.outstanding} />
                    <Words title="Agreed on site with" text={r.acknowledgedBy} />
                    <Words title="Photos" text={r._count.Photo ? `${r._count.Photo} sent${shown.held ? "" : ". They can be seen here only while the job is open."}` : null} />
                    {shown.photos.some((p) => p.reportId === r.id) && (
                      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                        {shown.photos.filter((p) => p.reportId === r.id).map((p) => <li key={p.id}><Picture photo={p} /></li>)}
                      </ul>
                    )}
                    <Words title="Our reply" text={r.reviewNote} />
                    {signedLink ? (
                      <Words title="Customer signature" text={`${signedLink.signerName ?? "Customer"} signed this report version on ${jobWhen(signedLink.signedAt!)} using a signing link.`} />
                    ) : (
                      <CreateSigningLink reportId={r.id} dark buttonClass={`${secondaryClass} text-base`} />
                    )}
                  </div>
                </details>
              </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className={cardClass} aria-labelledby="history">
        <h2 id="history" className="text-lg font-bold">What has happened</h2>
        <ol className="mt-1 divide-y divide-white/10">
          {shown.events.filter((e) => e.kind !== "offered").map((e) => (
            <li key={e.id} className="py-3 text-base">
              <p className="flex justify-between gap-3"><span>{eventText(e)}</span><span className="shrink-0 text-sm text-slate-300">{jobWhen(e.createdAt)}</span></p>
              {e.note && <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-300">{e.note}</p>}
            </li>
          ))}
        </ol>
      </section>

      {shown.held && canGiveUp(job.status) && (
        <section className={cardClass}>
          <details>
            <summary className={`${textLinkClass} inline-flex min-h-11 cursor-pointer items-center text-base`}>I can no longer do this job</summary>
            <form action={giveUpJobAction} className="mt-2 space-y-3">
              <input type="hidden" name="jobId" value={job.id} />
              <Field id="give-up" label="Why?" hint="You will come off the job straight away, and we will find someone else.">
                <textarea id="give-up" name="reason" required minLength={10} maxLength={500} rows={3} className={inputClass} aria-describedby="give-up-hint" />
              </Field>
              <button type="submit" className={secondaryClass}>Give up this job</button>
            </form>
          </details>
        </section>
      )}
    </>
  );
}
