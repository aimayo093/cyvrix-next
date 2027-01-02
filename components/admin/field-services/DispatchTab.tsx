import * as React from "react";
import Link from "next/link";
import { card, field, label, pill, primaryButton, secondaryButton } from "@/components/admin/procurement/ui";
import { readAvailability } from "@/lib/field-services/core";
import { durationText, HELD_STATUSES, jobReference, jobStatusLabel, jobWhen, londonParts } from "@/lib/field-services/jobs-core";
import { DEFAULT_MATCHING_WEIGHTS } from "@/lib/field-services/matching-core";
import { getMatchingWeights, rankedCandidatesFor } from "@/lib/field-services/matching";
import { SLA_DAYS, type SlaPolicyInput } from "@/lib/field-services/sla-core";
import { slaStatusesForJobs } from "@/lib/field-services/sla";
import { workOrderReference, workOrderStatusLabel } from "@/lib/field-services/partners-core";
import { runSlaAlertCheckAction, saveMatchingWeightsAction, saveSlaAlertRecipientsAction, saveSlaPolicyAction, setSlaPolicyActiveAction } from "@/lib/field-services/staff-dispatch-actions";
import { prisma } from "@/lib/prisma";

const h2 = "font-outfit text-lg font-black text-[#041635]";
const link = "font-bold text-[#0f5aab] hover:underline";
const area = `${field} min-h-16`;

type PolicyDefaults = Partial<SlaPolicyInput> & { id?: string };

function PolicyFields({ p = {}, orgs }: { p?: PolicyDefaults; orgs: { id: string; name: string }[] }) {
  const key = p.id ?? "new";
  const days = p.workingDays ?? ["mon", "tue", "wed", "thu", "fri"];
  return (
    <>
      {p.id && <input type="hidden" name="policyId" value={p.id} />}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1"><label className={label} htmlFor={`p-name-${key}`}>Policy name</label><input id={`p-name-${key}`} name="name" required maxLength={120} defaultValue={p.name ?? ""} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`p-level-${key}`}>Service level (optional)</label><input id={`p-level-${key}`} name="serviceLevel" maxLength={120} defaultValue={p.serviceLevel ?? ""} className={field} placeholder="Matches work order service level" /></div>
        <div className="space-y-1"><label className={label} htmlFor={`p-cat-${key}`}>Service category (optional)</label><input id={`p-cat-${key}`} name="serviceCategory" maxLength={120} defaultValue={p.serviceCategory ?? ""} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`p-country-${key}`}>Country</label><input id={`p-country-${key}`} name="country" required maxLength={2} defaultValue={p.country ?? "GB"} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`p-org-${key}`}>Partner organisation (optional)</label><select id={`p-org-${key}`} name="partnerOrganisationId" defaultValue={p.partnerOrganisationId ?? ""} className={field}><option value="">Any partner</option>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></div>
        <div className="space-y-1"><label className={label} htmlFor={`p-start-${key}`}>Working day starts</label><input id={`p-start-${key}`} name="startTime" type="time" required defaultValue={p.startTime ?? "08:00"} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`p-end-${key}`}>Working day ends</label><input id={`p-end-${key}`} name="endTime" type="time" required defaultValue={p.endTime ?? "18:00"} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`p-tz-${key}`}>Time zone</label><select id={`p-tz-${key}`} name="timeZone" defaultValue={p.timeZone ?? "Europe/London"} className={field}><option value="Europe/London">Europe/London</option></select></div>
      </div>
      <fieldset className="space-y-1">
        <legend className={label}>Working days</legend>
        <div className="flex flex-wrap gap-3">
          {SLA_DAYS.map((d) => (
            <label key={d} className="flex min-h-9 items-center gap-2 text-sm text-slate-800">
              <input type="checkbox" name="workingDays" value={d} defaultChecked={days.includes(d)} className="h-4 w-4 accent-[#0f5aab]" />
              {d.slice(0, 1).toUpperCase() + d.slice(1)}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {([
          ["acknowledgeMinutes", "Acknowledgement (min)", p.acknowledgeMinutes ?? 60],
          ["acceptMinutes", "Acceptance (min)", p.acceptMinutes ?? 120],
          ["arriveMinutes", "Arrival after start (min)", p.arriveMinutes ?? 0],
          ["restoreMinutes", "Restoration after start (min)", p.restoreMinutes ?? 240],
          ["resolveMinutes", "Resolution after start (min)", p.resolveMinutes ?? 480],
          ["escalationMinutes", "Warn before due (min)", p.escalationMinutes ?? 30],
        ] as const).map(([name, text, value]) => (
          <div key={name} className="space-y-1">
            <label className={label} htmlFor={`p-${name}-${key}`}>{text}</label>
            <input id={`p-${name}-${key}`} name={name} type="number" min={0} max={525600} required defaultValue={value} className={field} />
          </div>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
        <div className="space-y-1">
          <label className={label} htmlFor={`p-hol-${key}`}>Holidays (optional, YYYY-MM-DD one per line)</label>
          <textarea id={`p-hol-${key}`} name="holidays" rows={2} className={area} defaultValue={(p.holidays ?? []).join("\n")} />
        </div>
        <div className="flex items-end pb-2">
          <label className="flex min-h-10 items-center gap-2 text-sm font-bold text-slate-800">
            <input type="checkbox" name="active" value="yes" defaultChecked={p.active ?? true} className="h-4 w-4 accent-[#0f5aab]" />
            Active
          </label>
        </div>
      </div>
      <p className="text-xs text-slate-500">Deadlines use business minutes in Europe/London, skipping non-working days, outside working hours and holiday dates. A job on hold pauses its SLA clock; resuming shifts outstanding deadlines by the paused time.</p>
    </>
  );
}

const overallPill = (state: string | undefined) => {
  if (!state) return null;
  const tone = state === "breached" ? "bg-rose-50 text-rose-800" : state === "due_soon" ? "bg-amber-50 text-amber-800" : state === "met" ? "bg-emerald-50 text-emerald-700" : "bg-sky-50 text-sky-800";
  return <span className={`${pill} ${tone}`}>{state === "breached" ? "SLA breached" : state === "due_soon" ? "SLA due soon" : state === "met" ? "SLA met" : "SLA on track"}</span>;
};

export async function DispatchTab({ view }: { view?: string }) {
  const now = new Date();
  const board = ["list", "kanban", "calendar", "timeline", "workload", "coverage", "partners"].includes(view ?? "") ? view! : "list";
  const [jobs, partnerQueue, policies, weights, engineers, orgs, alertUsers, alertSetting] = await Promise.all([
    prisma.fieldJob.findMany({
      where: { OR: [{ status: { notIn: ["completed", "cancelled"] } }, { startsAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } }] },
      orderBy: { startsAt: "asc" }, take: 120,
      select: {
        id: true, number: true, title: true, status: true, startsAt: true, durationMinutes: true, payPence: true, travelPence: true,
        town: true, postcodeDistrict: true, engineerId: true, engineerName: true, createdAt: true,
        Offer: { where: { status: "open", expiresAt: { gt: now } }, select: { id: true } },
        Skill: { include: { Skill: { select: { id: true, name: true } } } },
        WorkOrder: { select: { number: true, Organisation: { select: { name: true } }, Site: { select: { town: true } } } },
        Commercial: { select: { customerChargePence: true } },
      },
    }),
    prisma.partnerWorkOrder.findMany({
      where: { status: { in: ["submitted", "awaiting_quotation", "quoted", "awaiting_customer_approval", "approved"] } },
      orderBy: { createdAt: "asc" }, take: 30,
      include: { Organisation: { select: { name: true } }, Site: { select: { name: true, town: true } } },
    }),
    prisma.fieldSlaPolicy.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }] }),
    getMatchingWeights(),
    prisma.engineerProfile.findMany({
      where: { status: "approved" }, take: 500,
      select: { id: true, town: true, postcodeDistrict: true, availability: true, User: { select: { name: true, email: true } }, Skill: { where: { verifiedAt: { not: null } }, include: { Skill: { select: { name: true } } } } },
    }),
    prisma.partnerOrganisation.findMany({ where: { status: { not: "closed" } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.user.findMany({ where: { active: true, role: { in: ["ADMIN", "SUPER_ADMIN"] } }, orderBy: [{ name: "asc" }, { email: "asc" }], select: { id: true, name: true, email: true } }),
    prisma.fieldMatchingSetting.findUnique({ where: { id: "default" }, select: { slaAlertUserIds: true } }),
  ]);
  const alertIds = new Set(alertSetting?.slaAlertUserIds ?? []);
  const slaMap = await slaStatusesForJobs(jobs.map((j) => j.id), now);
  const unassigned = jobs.filter((j) => ["draft", "offered"].includes(j.status) && !j.engineerId);
  const recommendations: { job: (typeof jobs)[number]; candidates: Awaited<ReturnType<typeof rankedCandidatesFor>>["candidates"] }[] = [];
  for (const job of unassigned.slice(0, 5)) {
    const ranked = await rankedCandidatesFor({
      skills: job.Skill.map((s) => s.Skill), startsAt: job.startsAt, durationMinutes: job.durationMinutes,
      payPence: job.payPence, travelPence: job.travelPence, postcodeDistrict: job.postcodeDistrict,
    });
    recommendations.push({ job, candidates: ranked.candidates });
  }
  const breached = jobs.filter((j) => slaMap.get(j.id)?.overall === "breached").length;
  const dueSoon = jobs.filter((j) => slaMap.get(j.id)?.overall === "due_soon").length;
  const active = jobs.filter((j) => HELD_STATUSES.includes(j.status) && j.status !== "report_submitted");
  const review = jobs.filter((j) => j.status === "report_submitted");
  const figures = [
    { label: "Unassigned jobs", value: unassigned.length, href: "/admin/field-services?tab=jobs&view=unassigned" },
    { label: "With an engineer", value: active.length, href: "/admin/field-services?tab=jobs&view=held" },
    { label: "Reports to check", value: review.length, href: "/admin/field-services?tab=jobs&view=review" },
    { label: "SLA breached", value: breached, href: "/admin/field-services?tab=dispatch" },
    { label: "SLA due soon", value: dueSoon, href: "/admin/field-services?tab=dispatch" },
    { label: "Partner requests to action", value: partnerQueue.length, href: "/admin/field-services?tab=dispatch&view=partners" },
  ];
  const areas = new Map<string, { count: number; accepting: number; skills: Set<string> }>();
  for (const e of engineers) {
    const a = /^[A-Z]+/.exec(e.postcodeDistrict ?? "")?.[0] ?? "Unknown";
    const row = areas.get(a) ?? { count: 0, accepting: 0, skills: new Set<string>() };
    row.count += 1;
    if (readAvailability(e.availability).accepting) row.accepting += 1;
    for (const s of e.Skill) row.skills.add(s.Skill.name);
    areas.set(a, row);
  }
  const workload = engineers.map((e) => {
    const mine = jobs.filter((j) => j.engineerId === e.id && HELD_STATUSES.includes(j.status));
    return { e, active: mine.length, next: mine.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0] };
  }).sort((a, b) => b.active - a.active || (a.e.User.name ?? "").localeCompare(b.e.User.name ?? ""));

  return (
    <div className="space-y-6">
      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {figures.map((f) => (
          <div key={f.label} className={card}>
            <dt className="text-sm text-slate-600"><Link href={f.href} className={link}>{f.label}</Link></dt>
            <dd className="mt-2 font-outfit text-3xl font-black tabular-nums text-[#041635]">{f.value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <section className={`${card} space-y-3`} aria-labelledby="weights">
          <h2 id="weights" className={h2}>Matching weights</h2>
          <p className="text-sm leading-relaxed text-slate-600">Eligibility filters are absolute (approved, active, verified skills, available, no booking clash). Eligible engineers are then scored deterministically; limited history scores neutrally and declined offers are never counted.</p>
          <form action={saveMatchingWeightsAction} className="grid gap-3 sm:grid-cols-3">
            {([
              ["skillWeight", "Technical skill %", weights.skillWeightBp], ["geographicWeight", "Geographic %", weights.geographicWeightBp],
              ["availabilityWeight", "Availability %", weights.availabilityWeightBp], ["qualityWeight", "Quality %", weights.qualityWeightBp],
              ["commercialWeight", "Commercial %", weights.commercialWeightBp],
            ] as const).map(([name, text, bp]) => (
              <div key={name} className="space-y-1">
                <label className={label} htmlFor={`w-${name}`}>{text}</label>
                <input id={`w-${name}`} name={name} type="number" min={0} max={100} step="0.01" required defaultValue={(bp / 100).toFixed(2)} className={field} />
              </div>
            ))}
            <div className="flex items-end"><button type="submit" className={primaryButton}>Save weights</button></div>
          </form>
          <p className="text-xs text-slate-500">Defaults: {Object.values(DEFAULT_MATCHING_WEIGHTS).map((x) => `${x / 100}%`).join(", ")}. The total must be 100%.</p>
        </section>

        <section className={`${card} space-y-3`} aria-labelledby="sla-alerts">
          <h2 id="sla-alerts" className={h2}>SLA alert emails</h2>
          <p className="text-sm leading-relaxed text-slate-600">Choose the administrator accounts that receive an email when an SLA target is inside its warning lead time or has been breached. Nothing is sent while nobody is chosen. The daily field-services job checks alerts, and you can run the check now. On plans limited to daily crons a warning can arrive later than its lead time; a breach is still reported.</p>
          <form action={saveSlaAlertRecipientsAction} className="space-y-2">
            {alertUsers.length === 0 ? <p className="text-sm text-slate-600">There are no active administrator accounts.</p> : (
              <div className="grid gap-1 sm:grid-cols-2">
                {alertUsers.map((u) => (
                  <label key={u.id} className="flex min-h-9 items-start gap-2 text-sm text-slate-800">
                    <input type="checkbox" name="recipient" value={u.id} defaultChecked={alertIds.has(u.id)} className="mt-1 h-4 w-4 accent-[#0f5aab]" />
                    <span>{u.name ?? u.email}<span className="block text-xs text-slate-500">{u.email}</span></span>
                  </label>
                ))}
              </div>
            )}
            <button type="submit" className={primaryButton}>Save recipients</button>
          </form>
          <form action={runSlaAlertCheckAction} className="border-t border-slate-100 pt-3">
            <button type="submit" className={secondaryButton}>Check SLA alerts now</button>
            <p className="mt-1 text-xs text-slate-500">Queues the same alerts the daily job would, without waiting for tomorrow. Already-sent warnings are not repeated.</p>
          </form>
        </section>

        <section className={`${card} space-y-3`} aria-labelledby="recommendations">
          <h2 id="recommendations" className={h2}>Recommended engineers</h2>
          {recommendations.length === 0 ? <p className="text-sm text-slate-600">No unassigned jobs need matching.</p> : recommendations.map(({ job, candidates }) => {
            const eligible = candidates.filter((c) => c.eligible).slice(0, 3);
            const blocked = candidates.filter((c) => !c.eligible).slice(0, 2);
            return (
              <div key={job.id} className="rounded-xl border border-slate-200 p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={`/admin/field-services/jobs/${job.id}`} className={link}>{job.title}</Link>
                  <span className="text-xs text-slate-500">{jobReference(job.number)} · {jobWhen(job.startsAt)} · {job.town}, {job.postcodeDistrict}</span>
                </div>
                {eligible.length === 0 ? (
                  <p className="mt-2 text-amber-800">No eligible engineer. {blocked.length > 0 && `${blocked.map((b) => `${b.name}: ${b.problems.join(" ")}`).join("; ")}`}</p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {eligible.map((c) => (
                      <li key={c.id} className="rounded-lg bg-slate-50 p-2">
                        <p className="font-bold text-[#041635]">{c.name} <span className={`${pill} ml-1 bg-sky-50 text-sky-800`}>{c.score}/100</span></p>
                        <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
                          {c.breakdown.map((b) => (
                            <li key={b.key}><strong>{b.label} ({b.weightBp / 100}%):</strong> {b.score}/100 · +{b.contribution} — {b.explanation}</li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                )}
                {eligible.length > 0 && blocked.length > 0 && <p className="mt-1 text-xs text-slate-500">Not eligible: {blocked.map((b) => `${b.name} (${b.problems.join(" ")})`).join("; ")}</p>}
              </div>
            );
          })}
        </section>
      </div>

      <section className={`${card} space-y-3`} aria-labelledby="board">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="board" className={h2}>Dispatch board</h2>
          <nav aria-label="Dispatch views" className="flex flex-wrap gap-2">
            {([["list", "List"], ["kanban", "Kanban"], ["calendar", "Calendar"], ["timeline", "Timeline"], ["workload", "Workload"], ["coverage", "Coverage"], ["partners", "Partner queue"]] as const).map(([k, text]) => (
              <Link key={k} href={`/admin/field-services?tab=dispatch&view=${k}`} aria-current={board === k ? "page" : undefined} className={`${secondaryButton} ${board === k ? "border-[#2691F0]" : ""}`}>{text}</Link>
            ))}
          </nav>
        </div>
        <p className="text-xs text-slate-500">A geographic map is not shown because no mapping or routing provider is configured. Coverage is shown from real approved-engineer areas below; straight-line and journey distances are not calculated.</p>

        {board === "list" && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-200 text-left text-sm">
              <thead className="border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500">
                <tr><th className="px-3 py-2">Job</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Starts</th><th className="px-3 py-2">Engineer</th><th className="px-3 py-2">Where</th><th className="px-3 py-2">SLA</th><th className="px-3 py-2">Partner</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobs.map((j) => {
                  const sla = slaMap.get(j.id);
                  const late = j.startsAt < now && ["accepted", "en_route"].includes(j.status) && !sla?.milestones.arrivedAt;
                  return (
                    <tr key={j.id}>
                      <td className="px-3 py-2"><Link href={`/admin/field-services/jobs/${j.id}`} className={link}>{j.title}</Link><span className="block text-xs text-slate-500">{jobReference(j.number)} · {durationText(j.durationMinutes)}</span></td>
                      <td className="px-3 py-2 text-slate-700">{jobStatusLabel(j.status)}</td>
                      <td className="px-3 py-2 text-slate-600">{jobWhen(j.startsAt)}{late && <span className="block text-xs font-bold text-rose-700">Late arrival alert</span>}</td>
                      <td className="px-3 py-2 text-slate-600">{j.engineerName ?? (j.Offer.length ? `Offered to ${j.Offer.length}` : "Nobody")}</td>
                      <td className="px-3 py-2 text-slate-600">{j.town}, {j.postcodeDistrict}</td>
                      <td className="px-3 py-2">{sla ? <>{overallPill(sla.overall)}<span className="mt-1 block text-xs text-slate-500">{sla.policyName}{sla.pausedAt ? " · paused on hold" : ""}</span></> : <span className="text-xs text-slate-500">No SLA</span>}</td>
                      <td className="px-3 py-2 text-slate-600">{j.WorkOrder ? `${j.WorkOrder.Organisation.name} · ${workOrderReference(j.WorkOrder.number)}` : "Direct"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {board === "kanban" && (
          <div className="flex gap-4 overflow-x-auto pb-2">
            {["draft", "offered", "accepted", "en_route", "on_site", "in_progress", "on_hold", "work_done", "report_submitted", "rework_required"].map((st) => (
              <div key={st} className="min-w-64 flex-1 rounded-xl bg-slate-50 p-3">
                <p className="text-sm font-bold text-[#041635]">{jobStatusLabel(st)} <span className="text-slate-500">({jobs.filter((j) => j.status === st).length})</span></p>
                <ul className="mt-2 space-y-2 text-sm">
                  {jobs.filter((j) => j.status === st).map((j) => (
                    <li key={j.id} className="rounded-lg border border-slate-200 bg-white p-2">
                      <Link href={`/admin/field-services/jobs/${j.id}`} className={link}>{j.title}</Link>
                      <p className="text-xs text-slate-500">{jobReference(j.number)} · {jobWhen(j.startsAt)}</p>
                      <p className="text-xs text-slate-600">{j.engineerName ?? "Unassigned"} · {j.town}</p>
                      {slaMap.get(j.id) && <div className="mt-1">{overallPill(slaMap.get(j.id)!.overall)}</div>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}

        {board === "calendar" && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[...new Set(jobs.map((j) => londonParts(j.startsAt).date))].sort().map((date) => (
              <div key={date} className="rounded-xl border border-slate-200 p-3 text-sm">
                <p className="font-bold text-[#041635]">{new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`))}</p>
                <ul className="mt-2 space-y-1">
                  {jobs.filter((j) => londonParts(j.startsAt).date === date).map((j) => (
                    <li key={j.id}><span className="font-bold tabular-nums text-slate-600">{londonParts(j.startsAt).time}</span> <Link href={`/admin/field-services/jobs/${j.id}`} className={link}>{j.title}</Link> <span className="text-xs text-slate-500">· {j.engineerName ?? "Unassigned"}</span></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}

        {board === "timeline" && (
          <ol className="space-y-2 text-sm">
            {jobs.map((j) => (
              <li key={j.id} className="flex flex-wrap items-baseline gap-3 rounded-lg border border-slate-100 p-2">
                <span className="w-44 shrink-0 font-bold tabular-nums text-slate-600">{jobWhen(j.startsAt)}</span>
                <Link href={`/admin/field-services/jobs/${j.id}`} className={link}>{j.title}</Link>
                <span className="text-slate-500">{jobStatusLabel(j.status)} · {j.engineerName ?? "Unassigned"} · {j.town}, {j.postcodeDistrict}</span>
                {slaMap.get(j.id) && overallPill(slaMap.get(j.id)!.overall)}
              </li>
            ))}
          </ol>
        )}

        {board === "workload" && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-180 text-left text-sm">
              <thead className="border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2">Engineer</th><th className="px-3 py-2">Area</th><th className="px-3 py-2">Availability switch</th><th className="px-3 py-2">Held jobs</th><th className="px-3 py-2">Next job</th><th className="px-3 py-2">Verified skills</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {workload.map(({ e, active: n, next }) => {
                  const a = readAvailability(e.availability);
                  return (
                    <tr key={e.id}>
                      <td className="px-3 py-2"><Link href={`/admin/field-services/${e.id}`} className={link}>{e.User.name ?? e.User.email}</Link></td>
                      <td className="px-3 py-2 text-slate-600">{e.town ?? "Not given"}, {e.postcodeDistrict ?? "No area"}</td>
                      <td className="px-3 py-2"><span className={`${pill} ${a.accepting ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{a.accepting ? "Available" : "Not accepting"}</span></td>
                      <td className="px-3 py-2 tabular-nums text-slate-700">{n}</td>
                      <td className="px-3 py-2 text-slate-600">{next ? `${jobWhen(next.startsAt)} · ${next.title}` : "None"}</td>
                      <td className="px-3 py-2 text-xs text-slate-600">{e.Skill.map((s) => s.Skill.name).join(", ") || "None verified"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {board === "coverage" && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-160 text-left text-sm">
              <thead className="border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2">Postcode area</th><th className="px-3 py-2">Approved engineers</th><th className="px-3 py-2">Accepting work</th><th className="px-3 py-2">Verified skill coverage</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {[...areas.entries()].sort((a, b) => b[1].count - a[1].count).map(([code, row]) => (
                  <tr key={code}>
                    <td className="px-3 py-2 font-bold text-[#041635]">{code}</td>
                    <td className="px-3 py-2 tabular-nums text-slate-700">{row.count}</td>
                    <td className="px-3 py-2 tabular-nums text-slate-700">{row.accepting}</td>
                    <td className="px-3 py-2 text-xs text-slate-600">{[...row.skills].sort().join(", ") || "None verified"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {areas.size === 0 && <p className="text-sm text-slate-600">No approved engineers yet.</p>}
          </div>
        )}

        {board === "partners" && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-180 text-left text-sm">
              <thead className="border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2">Work order</th><th className="px-3 py-2">Partner</th><th className="px-3 py-2">Site</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Requested start</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {partnerQueue.map((w) => (
                  <tr key={w.id}>
                    <td className="px-3 py-2"><Link href={`/admin/field-services/partner-work-orders/${w.id}`} className={link}>{w.title}</Link><span className="block text-xs text-slate-500">{workOrderReference(w.number)} · {w.priority}</span></td>
                    <td className="px-3 py-2 text-slate-600">{w.Organisation.name}</td>
                    <td className="px-3 py-2 text-slate-600">{w.Site ? `${w.Site.name}, ${w.Site.town}` : "No site"}</td>
                    <td className="px-3 py-2 text-slate-700">{workOrderStatusLabel(w.status)}</td>
                    <td className="px-3 py-2 text-slate-600">{w.requestedStart ? jobWhen(w.requestedStart) : "Not specified"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {partnerQueue.length === 0 && <p className="text-sm text-slate-600">No partner work orders need action.</p>}
          </div>
        )}
      </section>

      <section className={`${card} space-y-4`} aria-labelledby="sla">
        <div>
          <h2 id="sla" className={h2}>SLA policies</h2>
          <p className="mt-1 max-w-4xl text-sm leading-relaxed text-slate-600">Policies are selected when a partner work order becomes a field job (most specific match wins) or can be applied manually while a job is a draft. The policy targets and calendar are snapshotted on the job; later policy changes do not alter an existing snapshot. Do not advertise a service level until engineers cover it.</p>
        </div>
        <details>
          <summary className="cursor-pointer text-sm font-bold text-[#0f5aab]">Add an SLA policy</summary>
          <form action={saveSlaPolicyAction} className="mt-3 space-y-4">
            <PolicyFields orgs={orgs} />
            <button type="submit" className={primaryButton}>Add SLA policy</button>
          </form>
        </details>
        {policies.length === 0 ? <p className="text-sm text-slate-600">No SLA policies configured. Jobs have no SLA clock until one is applied.</p> : (
          <div className="space-y-3">
            {policies.map((p) => (
              <details key={p.id} className="rounded-xl border border-slate-200 p-3">
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#041635]">{p.name} <span className="font-normal text-slate-500">· {p.country} · {p.workingDays.join(", ")} {p.startTime}–{p.endTime}</span></span>
                  <span className={`${pill} ${p.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{p.active ? "Active" : "Inactive"}</span>
                </summary>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">
                  Scope: {[p.serviceLevel && `service level "${p.serviceLevel}"`, p.partnerOrganisationId && `organisation ${orgs.find((o) => o.id === p.partnerOrganisationId)?.name ?? p.partnerOrganisationId}`, p.serviceCategory && `category "${p.serviceCategory}"`].filter(Boolean).join(", ") || "standard (all work)"}.
                  Targets: acknowledge {p.acknowledgeMinutes} min; acceptance {p.acceptMinutes} min; arrival +{p.arriveMinutes} min; restoration +{p.restoreMinutes} min; resolution +{p.resolveMinutes} min; warn {p.escalationMinutes} min before due.{p.holidays.length > 0 ? ` Holidays: ${p.holidays.join(", ")}.` : ""}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <form action={setSlaPolicyActiveAction}>
                    <input type="hidden" name="policyId" value={p.id} />
                    <input type="hidden" name="active" value={p.active ? "no" : "yes"} />
                    <button type="submit" className={secondaryButton}>{p.active ? "Deactivate policy" : "Activate policy"}</button>
                  </form>
                </div>
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm font-bold text-[#0f5aab]">Edit policy</summary>
                  <form action={saveSlaPolicyAction} className="mt-3 space-y-4">
                    <PolicyFields orgs={orgs} p={{ id: p.id, name: p.name, serviceLevel: p.serviceLevel, partnerOrganisationId: p.partnerOrganisationId, serviceCategory: p.serviceCategory, country: p.country, timeZone: p.timeZone, workingDays: p.workingDays, startTime: p.startTime, endTime: p.endTime, holidays: p.holidays, acknowledgeMinutes: p.acknowledgeMinutes, acceptMinutes: p.acceptMinutes, arriveMinutes: p.arriveMinutes, restoreMinutes: p.restoreMinutes, resolveMinutes: p.resolveMinutes, escalationMinutes: p.escalationMinutes, active: p.active }} />
                    <button type="submit" className={primaryButton}>Save SLA policy</button>
                  </form>
                </details>
              </details>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
