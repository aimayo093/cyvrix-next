import * as React from "react";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { connection } from "next/server";
import { AdminStatusNotice } from "@/components/admin/AdminStatusNotice";
import { card, field, label, pill, primaryButton, secondaryButton, when } from "@/components/admin/procurement/ui";
import { PrivateRouteFallback } from "@/components/shared/PrivateRouteFallback";
import { requireAdmin } from "@/lib/auth";
import {
  agreementFacts,
  approvalProblems,
  DAYS,
  deletionDue,
  DOCUMENT_KINDS,
  ENGAGEMENT_CLASSES,
  ENGAGEMENT_PREFERENCES,
  INTERVIEW_MODES,
  INTERVIEW_STATUS_LABEL,
  installState,
  nextStatuses,
  penceToPounds,
  readAvailability,
  REFERENCE_STATUS_LABEL,
  SKILL_LEVELS,
  STATUS_LABEL,
  type DocumentKindKey,
  type EngineerStatus,
  type InterviewMode,
  type SkillLevel,
} from "@/lib/field-services/core";
import {
  cancelInterviewAction,
  changeStatusAction,
  checkCertificationAction,
  checkReferenceAction,
  completeInterviewAction,
  proposeInterviewAction,
  recordEngagementClassAction,
  resendEmailAction,
  reviewDocumentAction,
  verifySkillAction,
} from "@/lib/field-services/staff-actions";
import { staffThreadPath } from "@/lib/field-services/messages-core";
import { outboxLabel } from "@/lib/field-services/push-core";
import { jobReference, jobStatusLabel, jobWhen } from "@/lib/field-services/jobs-core";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";

export const metadata = { title: "Engineer" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ status?: string; message?: string }> };

export default function EngineerPage(props: Props) {
  return (
    <React.Suspense fallback={<PrivateRouteFallback />}>
      <Content {...props} />
    </React.Suspense>
  );
}

const day = (d: Date | null) => (d ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(d) : null);
const londonTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" });
const h2 = "font-outfit text-lg font-black text-[#041635]";

async function Content({ params, searchParams }: Props) {
  await connection();
  const user = await requireAdmin();
  if (!canReviewEngineers(user.role)) forbidden();
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const p = await prisma.engineerProfile.findUnique({
    where: { id },
    include: {
      User: { select: { name: true, email: true, emailVerified: true, OutboxEmail: { orderBy: { dueAt: "asc" } } } },
      Skill: { include: { Skill: true }, orderBy: { createdAt: "asc" } },
      Document: { orderBy: { createdAt: "desc" } },
      Certification: { orderBy: { createdAt: "asc" } },
      History: { orderBy: { createdAt: "desc" } },
      Reference: { orderBy: { createdAt: "asc" } },
      AgreementAcceptance: { orderBy: { acceptedAt: "desc" } },
      Interview: { orderBy: { startsAt: "desc" }, take: 20 },
      Job: { orderBy: { startsAt: "desc" }, take: 20, select: { id: true, number: true, title: true, status: true, startsAt: true } },
    },
  });
  if (!p) notFound();
  const publishedAgreements = await prisma.engineerAgreement.findMany({
    where: { status: "published" },
    orderBy: { key: "asc" },
    select: { id: true, key: true, title: true, version: true, required: true },
  });
  const agreementState = agreementFacts(publishedAgreements, p.AgreementAcceptance.map((a) => a.agreementId));

  const staffIds = [...new Set([p.engagementClassById, ...p.History.map((h) => h.actorId)].filter((x): x is string => Boolean(x)))];
  const names = new Map((await prisma.user.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true, email: true } })).map((u) => [u.id, u.name ?? u.email]));
  const status = p.status as EngineerStatus;
  const moves = nextStatuses(status, "staff");
  const problems = approvalProblems({
    ...p,
    skills: p.Skill,
    documents: p.Document,
    certifications: p.Certification,
    references: p.Reference,
    agreements: agreementState,
    emailVerified: Boolean(p.User.emailVerified),
  });
  const a = readAvailability(p.availability);
  const idField = <input type="hidden" name="profileId" value={p.id} />;
  const rate = [
    p.expectedHourlyPence ? `£${penceToPounds(p.expectedHourlyPence)} an hour` : null,
    p.expectedDailyPence ? `£${penceToPounds(p.expectedDailyPence)} a day` : null,
  ].filter(Boolean).join(", ");
  const deleteOn = day(deletionDue({ ...p, history: p.History }));
  const facts: [string, React.ReactNode][] = [
    ["Email", `${p.User.email}${p.User.emailVerified ? " (confirmed)" : " (not confirmed)"}`],
    ["Phone", p.phone],
    ["Job title", p.professionalTitle],
    ["Experience", p.yearsExperience === null ? null : `${p.yearsExperience} years`],
    ["Works from", [p.town, p.postcodeDistrict].filter(Boolean).join(", ") || null],
    ["Travels", p.travelRadiusMiles ? `${p.travelRadiusMiles} miles${p.ownTransport ? ", own transport" : ""}${p.overnightTravel ? ", can stay overnight" : ""}` : null],
    ["Available", a.days.length ? `${a.days.map((d) => DAYS[d].slice(0, 3)).join(", ")}, ${a.from} to ${a.to}${a.nights ? ", nights" : ""}${a.emergency ? ", urgent call-outs" : ""}` : null],
    ["Taking work", a.accepting ? "Yes" : "No, switched off by the engineer"],
    ["Would prefer to work", p.engagementPreference ? ENGAGEMENT_PREFERENCES[p.engagementPreference as keyof typeof ENGAGEMENT_PREFERENCES] : null],
    ["Expects", rate || null],
    ["Business", [p.businessName, p.companyNumber, p.vatRegistered ? "VAT registered" : null].filter(Boolean).join(" · ") || null],
    ["App", installState(p)],
    ...(deleteOn ? [["Deleted after", `${deleteOn}, unless it is ${status === "draft" || status === "info_requested" ? "changed" : "reopened"} before then`] as [string, string]] : []),
  ];

  return (
    <div className="space-y-6">
      <Link href="/admin/field-services" className="text-sm font-bold text-[#0f5aab] hover:underline">← Field services</Link>
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="font-outfit text-2xl font-black text-[#041635]">{p.User.name ?? p.User.email}</h1>
        <span className={`${pill} bg-slate-100 text-slate-700`}>{STATUS_LABEL[status] ?? status}</span>
        {status !== "email_pending" && <Link href={staffThreadPath(p.id, null)} className={secondaryButton}>Messages</Link>}
      </header>
      <AdminStatusNotice status={sp.status} message={sp.message} />

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="space-y-6">
          <section className={`${card} space-y-4`}>
            <h2 className={h2}>Application</h2>
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              {facts.map(([k, v]) => (
                <div key={k}>
                  <dt className={label}>{k}</dt>
                  <dd className="mt-0.5 break-words text-slate-800">{v || "—"}</dd>
                </div>
              ))}
            </dl>
            {p.summary && <p className="whitespace-pre-line border-t border-slate-100 pt-4 text-sm leading-relaxed text-slate-700">{p.summary}</p>}
          </section>

          <section className={`${card} space-y-3`}>
            <h2 className={h2}>Skills</h2>
            <p className="text-sm text-slate-500">Self-declared until you check them. Verify only the ones you have evidence for, and say what it was.</p>
            {p.Skill.length === 0 ? <p className="text-sm text-slate-600">None given.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {p.Skill.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <span>
                      <span className="font-bold text-slate-800">{s.Skill.name}</span> <span className="text-slate-500">{SKILL_LEVELS[s.level as SkillLevel] ?? s.level}</span>
                      {s.verifiedAt && <span className="block text-xs text-emerald-700">Verified {when(s.verifiedAt)}: {s.verifiedHow}</span>}
                    </span>
                    <form action={verifySkillAction} className="flex flex-wrap items-center gap-2">
                      {idField}
                      <input type="hidden" name="skillRowId" value={s.id} />
                      <input type="hidden" name="verified" value={s.verifiedAt ? "false" : "true"} />
                      {!s.verifiedAt && <input name="how" required minLength={5} maxLength={300} placeholder="How it was checked" aria-label={`How ${s.Skill.name} was checked`} className={`${field} w-56`} />}
                      <button type="submit" className={secondaryButton}>{s.verifiedAt ? "Remove" : "Verify"}<span className="sr-only"> {s.Skill.name}</span></button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={`${card} space-y-3`}>
            <h2 className={h2}>Certifications</h2>
            <p className="text-sm text-slate-500">Check with the issuer. An uploaded certificate on its own does not verify anything.</p>
            {p.Certification.length === 0 ? <p className="text-sm text-slate-600">None given.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {p.Certification.map((c) => (
                  <li key={c.id} className="space-y-2 py-3">
                    <p>
                      <span className="font-bold text-slate-800">{c.name}</span>{" "}
                      <span className={`${pill} ${c.status === "verified" ? "bg-emerald-50 text-emerald-700" : c.status === "not_verified" ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-600"}`}>
                        {c.status === "verified" ? "Verified" : c.status === "not_verified" ? "Could not be confirmed" : "Not checked"}
                      </span>
                      <span className="block text-slate-500">{[c.issuer, c.reference, c.issuedOn && `issued ${day(c.issuedOn)}`, c.expiresOn && `expires ${day(c.expiresOn)}`].filter(Boolean).join(" · ")}</span>
                      {c.checkedAt && <span className="block text-xs text-slate-500">Checked {when(c.checkedAt)}: {c.checkedHow}</span>}
                    </p>
                    <form action={checkCertificationAction} className="flex flex-wrap items-center gap-2">
                      {idField}
                      <input type="hidden" name="certificationId" value={c.id} />
                      <input name="how" required minLength={5} maxLength={300} placeholder="How it was checked" aria-label={`How ${c.name} was checked`} className={`${field} w-64`} />
                      <button name="result" value="verified" className={secondaryButton}>Verified<span className="sr-only">: {c.name}</span></button>
                      <button name="result" value="not_verified" className={secondaryButton}>Could not confirm<span className="sr-only"> {c.name}</span></button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={`${card} space-y-3`}>
            <h2 className={h2}>Documents</h2>
            <p className="text-sm text-slate-500">Files pass structural checks before they are stored. Opening one is recorded in the audit log.</p>
            {p.Document.length === 0 ? <p className="text-sm text-slate-600">None uploaded.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {p.Document.map((d) => {
                  const scanned = (d.scan as { externallyScanned?: boolean } | null)?.externallyScanned === true;
                  return (
                    <li key={d.id} className="space-y-2 py-3">
                      <p>
                        <a href={`/api/engineer/documents/${d.id}`} className="break-all font-bold text-[#0f5aab] hover:underline">{d.filename}</a>{" "}
                        <span className={`${pill} ${d.status === "accepted" ? "bg-emerald-50 text-emerald-700" : d.status === "rejected" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800"}`}>
                          {d.status === "accepted" ? "Accepted" : d.status === "rejected" ? "Not accepted" : "Waiting"}
                        </span>
                        <span className="block text-slate-500">
                          {[DOCUMENT_KINDS[d.kind as DocumentKindKey] ?? d.kind, `uploaded ${when(d.createdAt)}`, d.expiresOn && `expires ${day(d.expiresOn)}`, scanned ? "virus-scanned" : "not virus-scanned"].filter(Boolean).join(" · ")}
                        </span>
                        {d.reviewNote && <span className="block text-xs text-slate-500">{d.reviewNote}</span>}
                      </p>
                      <form action={reviewDocumentAction} className="flex flex-wrap items-center gap-2">
                        {idField}
                        <input type="hidden" name="documentId" value={d.id} />
                        <input name="note" maxLength={500} placeholder="Note (the engineer sees it)" aria-label={`Note about ${d.filename}`} className={`${field} w-64`} />
                        <button name="result" value="accepted" className={secondaryButton}>Accept<span className="sr-only"> {d.filename}</span></button>
                        <button name="result" value="rejected" className={secondaryButton}>Do not accept<span className="sr-only"> {d.filename}</span></button>
                      </form>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className={`${card} space-y-3`}>
            <h2 className={h2}>References</h2>
            <p className="text-sm text-slate-500">Two are needed to submit. Check them with the referee and say how; the engineer cannot remove one once it has been checked.</p>
            {p.Reference.length === 0 ? <p className="text-sm text-slate-600">None given.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {p.Reference.map((r) => (
                  <li key={r.id} className="space-y-2 py-3">
                    <p>
                      <span className="font-bold text-slate-800">{r.name}</span>{" "}
                      <span className={`${pill} ${r.status === "verified" ? "bg-emerald-50 text-emerald-700" : r.status === "not_verified" ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-600"}`}>
                        {REFERENCE_STATUS_LABEL[r.status as keyof typeof REFERENCE_STATUS_LABEL] ?? r.status}
                      </span>
                      <span className="block text-slate-500">{[r.relationship, r.organisation, r.email, r.phone].filter(Boolean).join(" · ")}</span>
                      {r.checkedAt && <span className="block text-xs text-slate-500">Checked {when(r.checkedAt)}: {r.checkedHow}</span>}
                    </p>
                    <form action={checkReferenceAction} className="flex flex-wrap items-center gap-2">
                      {idField}
                      <input type="hidden" name="referenceId" value={r.id} />
                      <input name="how" required minLength={5} maxLength={300} placeholder="How it was checked" aria-label={`How ${r.name} was checked`} className={`${field} w-64`} />
                      <button name="result" value="verified" className={secondaryButton}>Verified<span className="sr-only">: {r.name}</span></button>
                      <button name="result" value="not_verified" className={secondaryButton}>Could not verify<span className="sr-only"> {r.name}</span></button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={`${card} space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className={h2}>Agreements</h2>
              <Link href="/admin/field-services?tab=agreements" className="text-sm font-bold text-[#0f5aab] hover:underline">Manage wording</Link>
            </div>
            {agreementState.length === 0 ? <p className="text-sm text-slate-600">No published agreements.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {agreementState.map((a) => {
                  const record = p.AgreementAcceptance.find((x) => x.agreementId === a.id);
                  return (
                    <li key={a.id} className="py-2">
                      <span className="font-bold text-slate-800">{a.title}</span>{" "}
                      <span className={`${pill} ${a.accepted ? "bg-emerald-50 text-emerald-700" : a.required ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
                        {a.accepted ? "Accepted" : a.required ? "Not accepted — required" : "Not accepted"}
                      </span>
                      <span className="block text-xs text-slate-500">Version {a.version}{record ? ` · accepted by ${record.acceptedByName}, ${when(record.acceptedAt)}` : ""}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className={`${card} space-y-4`}>
            <h2 className={h2}>Interviews</h2>
            <p className="text-sm text-slate-500">Propose a time; the engineer accepts or declines it in their app. Times are shown in Europe/London.</p>
            {p.Interview.length === 0 ? <p className="text-sm text-slate-600">No interviews yet.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {p.Interview.map((i) => (
                  <li key={i.id} className="space-y-2 py-3">
                    <p>
                      <span className="font-bold text-slate-800">{londonTime.format(i.startsAt)}</span>{" "}
                      <span className={`${pill} ${i.status === "scheduled" ? "bg-emerald-50 text-emerald-700" : i.status === "proposed" ? "bg-amber-50 text-amber-800" : i.status === "completed" ? "bg-slate-100 text-slate-700" : "bg-rose-50 text-rose-700"}`}>
                        {INTERVIEW_STATUS_LABEL[i.status as keyof typeof INTERVIEW_STATUS_LABEL] ?? i.status}
                      </span>
                      <span className="block text-slate-500">
                        {INTERVIEW_MODES[i.mode as InterviewMode] ?? i.mode} · {i.durationMinutes} minutes{i.details ? ` · ${i.details}` : ""}
                      </span>
                      {i.cancelReason && <span className="block text-xs text-slate-500">Cancelled: {i.cancelReason}</span>}
                      {i.outcomeNote && <span className="block text-xs text-slate-500">Outcome: {i.outcomeNote}</span>}
                    </p>
                    {(i.status === "proposed" || i.status === "scheduled") && (
                      <form action={cancelInterviewAction} className="flex flex-wrap items-center gap-2">
                        {idField}
                        <input type="hidden" name="interviewId" value={i.id} />
                        <input name="reason" required minLength={5} maxLength={500} placeholder="Why it is cancelled" aria-label="Reason for cancelling" className={`${field} w-64`} />
                        <button type="submit" className={secondaryButton}>Cancel interview</button>
                      </form>
                    )}
                    {i.status === "scheduled" && (
                      <form action={completeInterviewAction} className="flex flex-wrap items-center gap-2">
                        {idField}
                        <input type="hidden" name="interviewId" value={i.id} />
                        <input name="note" required minLength={5} maxLength={500} placeholder="Outcome note" aria-label="Interview outcome" className={`${field} w-64`} />
                        <button type="submit" className={secondaryButton}>Mark complete</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {!["email_pending", "suspended", "rejected", "archived"].includes(status) && (
              <form action={proposeInterviewAction} className="space-y-3 border-t border-slate-100 pt-4">
                {idField}
                <h3 className="text-sm font-bold text-slate-800">Propose an interview time</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label htmlFor="interview-starts" className={label}>Date and time (UK)</label>
                    <input id="interview-starts" name="startsAt" type="datetime-local" required className={field} />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="interview-duration" className={label}>Minutes</label>
                    <select id="interview-duration" name="durationMinutes" defaultValue="30" className={field}>
                      {[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="interview-mode" className={label}>How</label>
                    <select id="interview-mode" name="mode" required defaultValue="phone" className={field}>
                      {Object.entries(INTERVIEW_MODES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="interview-details" className={label}>Details (optional)</label>
                    <input id="interview-details" name="details" maxLength={500} placeholder="Number to call, link or place" className={field} />
                  </div>
                </div>
                <button type="submit" className={secondaryButton}>Propose time</button>
              </form>
            )}
          </section>

          <section className={`${card} space-y-3`}>
            <h2 className={h2}>History</h2>
            <ol className="divide-y divide-slate-100 text-sm">
              {p.History.map((h) => (
                <li key={h.id} className="py-3">
                  <p className="font-bold text-slate-800">{STATUS_LABEL[h.toStatus as EngineerStatus] ?? h.toStatus}</p>
                  <p className="text-xs text-slate-500">{when(h.createdAt)} · {h.actorKind === "staff" ? (names.get(h.actorId ?? "") ?? "staff") : h.actorKind}</p>
                  {h.reason && <p className="mt-1 whitespace-pre-line text-slate-700">{h.reason}</p>}
                  {h.internalNote && <p className="mt-1 whitespace-pre-line rounded-xl bg-slate-50 p-3 text-slate-600"><span className="font-bold">Internal: </span>{h.internalNote}</p>}
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-6">
          <section className={`${card} space-y-4`}>
            <h2 className={h2}>Decision</h2>
            {problems.length > 0 && status !== "approved" && (
              <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                <p className="font-bold">Before this engineer can be approved:</p>
                <ul className="mt-1 list-disc space-y-1 pl-5">{problems.map((x) => <li key={x}>{x}</li>)}</ul>
              </div>
            )}
            {moves.length === 0 ? <p className="text-sm text-slate-600">There is nothing to decide at this stage.</p> : (
              <form action={changeStatusAction} className="space-y-3">
                {idField}
                <div className="space-y-1">
                  <label htmlFor="to" className={label}>Change status to</label>
                  <select id="to" name="to" required defaultValue={moves.length === 1 ? moves[0].to : ""} className={field}>
                    <option value="" disabled>Choose</option>
                    {moves.map((m) => <option key={m.to} value={m.to} disabled={m.to === "approved" && problems.length > 0}>{STATUS_LABEL[m.to]}{m.needsReason ? " (give a reason)" : ""}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="reason" className={label}>Message to the engineer</label>
                  <textarea id="reason" name="reason" rows={4} maxLength={2000} className={field} />
                  <p className="text-xs text-slate-500">They see this in the app and by email.</p>
                </div>
                <div className="space-y-1">
                  <label htmlFor="internalNote" className={label}>Internal note</label>
                  <textarea id="internalNote" name="internalNote" rows={2} maxLength={2000} className={field} />
                  <p className="text-xs text-slate-500">Staff only, though the engineer can ask for a copy of what we hold about them.</p>
                </div>
                <button type="submit" className={primaryButton}>Save decision</button>
              </form>
            )}
          </section>

          <section className={`${card} space-y-4`}>
            <h2 className={h2}>Engagement classification</h2>
            <p className="text-sm leading-relaxed text-slate-600">CYVRIX&apos;s own assessment of how this person would be engaged. It is not decided by what they prefer, and it needs proper advice on employment status and IR35.</p>
            {p.engagementClass && (
              <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
                <span className="font-bold">{ENGAGEMENT_CLASSES[p.engagementClass as keyof typeof ENGAGEMENT_CLASSES]}</span>
                <span className="block text-xs text-slate-500">{when(p.engagementClassAt)} · {names.get(p.engagementClassById ?? "") ?? "—"}</span>
                <span className="mt-1 block whitespace-pre-line">{p.engagementClassNote}</span>
              </p>
            )}
            {user.role === "SUPER_ADMIN" ? (
              <form action={recordEngagementClassAction} className="space-y-3">
                {idField}
                <div className="space-y-1">
                  <label htmlFor="engagementClass" className={label}>Classification</label>
                  <select id="engagementClass" name="engagementClass" required defaultValue={p.engagementClass ?? ""} className={field}>
                    <option value="" disabled>Choose</option>
                    {Object.entries(ENGAGEMENT_CLASSES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="class-note" className={label}>Basis for the decision</label>
                  <textarea id="class-note" name="note" required minLength={10} maxLength={2000} rows={3} className={field} />
                </div>
                <button type="submit" className={secondaryButton}>Record classification</button>
              </form>
            ) : (
              <p className="text-sm text-slate-500">Only the founder can record this.</p>
            )}
          </section>

          <section className={`${card} space-y-3`}>
            <h2 className={h2}>Jobs</h2>
            {p.Job.length === 0 ? <p className="text-sm text-slate-600">None yet.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {p.Job.map((j) => (
                  <li key={j.id} className="py-2">
                    <Link href={`/admin/field-services/jobs/${j.id}`} className="font-bold text-[#0f5aab] hover:underline">{jobReference(j.number)}</Link> {j.title}
                    <span className="block text-xs text-slate-500">{jobStatusLabel(j.status)} · {jobWhen(j.startsAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={`${card} space-y-3`}>
            <h2 className={h2}>Emails and notifications</h2>
            <ul className="divide-y divide-slate-100 text-sm">
              {p.User.OutboxEmail.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    {outboxLabel(e.kind)}
                    <span className="block text-xs text-slate-500">{e.status === "sent" ? `sent ${when(e.sentAt)}` : e.status === "pending" ? `due ${when(e.dueAt)}` : `${e.status === "cancelled" ? "not sent" : e.status}${e.lastError ? `: ${e.lastError}` : ""}`}</span>
                  </span>
                  {(e.status === "sent" || e.status === "failed") && e.kind !== "account_exists" && (
                    <form action={resendEmailAction}>
                      {idField}
                      <input type="hidden" name="outboxId" value={e.id} />
                      <button type="submit" className="text-xs font-bold text-[#0f5aab] hover:underline">Send again<span className="sr-only">: {outboxLabel(e.kind)}</span></button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
