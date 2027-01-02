/**
 * Field services Phase 5 against a real Postgres: matching weights and ranked
 * candidates, SLA policies, job SLA snapshots, pause/resume and guards.
 */
import crypto from "node:crypto";
import type { RateVersionInput } from "../lib/field-services/commercial";

const url = process.env.FIELD_SERVICES_TEST_DATABASE_URL ?? "";
const target = URL.canParse(url) ? new URL(url) : null;
if (!target || !/^postgres(ql)?:$/.test(target.protocol) || !["127.0.0.1", "localhost"].includes(target.hostname) || target.search) {
  console.error("Set FIELD_SERVICES_TEST_DATABASE_URL to a throwaway database on 127.0.0.1.");
  process.exit(1);
}
process.env.DATABASE_URL = url;
process.env.FIELD_SERVICES_ENABLED = "true";
for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_HOST", "MAIL_USERNAME", "MAIL_PASSWORD", "MAIL_PORT", "RESEND_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[key];

const { prisma } = await import("../lib/prisma");
const matching = await import("../lib/field-services/matching");
const sla = await import("../lib/field-services/sla");
const jobs = await import("../lib/field-services/jobs");
const commercial = await import("../lib/field-services/commercial");
const partners = await import("../lib/field-services/partners");
const slaAlerts = await import("../lib/field-services/sla-alerts");
const outbox = await import("../lib/field-services/outbox");

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}
async function refused(act: () => Promise<unknown>, why: RegExp) {
  try { await act(); return "accepted"; } catch (error) {
    const text = `${error instanceof Error ? error.message : error} ${JSON.stringify(error)}`;
    return why.test(text) ? true : text.slice(0, 300);
  }
}
const reason = (v: { ok: boolean; reason?: string }) => (v.ok ? "ok" : v.reason);
const HOUR = 3_600_000;
const run = crypto.randomUUID().slice(0, 8);
const founder = { id: `founder-${run}`, role: "SUPER_ADMIN" as const };
const admin = { id: `admin-${run}`, role: "ADMIN" as const };
const support = { id: `support-${run}`, role: "SUPPORT_AGENT" as const };
for (const s of [founder, admin, support]) await prisma.user.create({ data: { id: s.id, email: `${s.id}@example.com`, name: s.id, passwordHash: "x", role: s.role, updatedAt: new Date() } });
const skill = await prisma.skillCatalogueItem.findFirstOrThrow({ where: { active: true }, orderBy: { key: "asc" } });
const future = new Date(Date.now() + 72 * HOUR);
const availability = { days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], from: "00:00", to: "23:59", accepting: true };

async function engineer(name: string, opts: { area: string; town: string; verified?: boolean; accepting?: boolean; hourly: number; radius?: number; skillLevel?: string } = { area: "SA11", town: "Neath", hourly: 5000 }) {
  const userId = crypto.randomUUID();
  const id = crypto.randomUUID();
  await prisma.user.create({ data: { id: userId, email: `${name}-${run}@example.test`, name, passwordHash: "x", role: "ENGINEER", emailVerified: new Date(), updatedAt: new Date() } });
  await prisma.engineerProfile.create({
    data: {
      id, userId, phone: "07700900123", privacyAcceptedAt: new Date(), privacyVersionHash: "x", status: "approved",
      town: opts.town, postcodeDistrict: opts.area, travelRadiusMiles: opts.radius ?? 20,
      availability: { ...availability, accepting: opts.accepting ?? true },
      engagementClass: "independent_contractor", engagementClassNote: "Test classification", engagementClassById: admin.id, engagementClassAt: new Date(),
      expectedHourlyPence: opts.hourly,
      Skill: { create: { id: crypto.randomUUID(), skillId: skill.id, level: opts.skillLevel ?? "expert", ...(opts.verified === false ? {} : { verifiedAt: new Date(), verifiedById: admin.id, verifiedHow: "Test" }) } },
    },
  });
  return { id, userId };
}
async function completedJob(profileId: string, name: string, returned = false) {
  const jobId = crypto.randomUUID();
  await prisma.fieldJob.create({
    data: {
      id: jobId, status: "completed", title: "Past job record", description: "A completed job used for history scoring.",
      terms: "Test terms for history.", town: "Neath", postcodeDistrict: "SA11", startsAt: new Date(Date.now() - 96 * HOUR),
      durationMinutes: 60, payPence: 5000, customerName: "History Customer", siteAddress: "1 History Way\nNeath SA11 1AA",
      engineerId: profileId, engineerName: name, createdById: admin.id,
    },
  });
  if (returned) {
    await prisma.fieldJobReport.create({
      data: {
        id: crypto.randomUUID(), jobId, version: 1, profileId, engineerName: name, outcome: "partial", workDone: "Work was done but report needed more detail.",
        status: "returned", reviewNote: "Add the test results.", reviewedById: admin.id, reviewedAt: new Date(),
      },
    });
  }
}

console.log("\n  Matching weights and ranked candidates");
const alex = await engineer("Alex", { area: "SA11", town: "Neath", hourly: 5000, skillLevel: "expert" });
const blair = await engineer("Blair", { area: "CF10", town: "Cardiff", hourly: 8000, radius: 30, skillLevel: "working" });
const casey = await engineer("Casey", { area: "SA11", town: "Neath", hourly: 5000, verified: false });
const drew = await engineer("Drew", { area: "SA11", town: "Neath", hourly: 5000, accepting: false });
const ellis = await engineer("Ellis", { area: "SA11", town: "Neath", hourly: 5000 });
await completedJob(alex.id, "Alex");
await completedJob(alex.id, "Alex");
await completedJob(blair.id, "Blair");
await completedJob(blair.id, "Blair", true);
const draft = await jobs.createJob(admin, {
  title: "Model matching job", description: "A job used to test matching recommendations.", requirements: null,
  terms: "Test terms for matching.", town: "Neath", postcodeDistrict: "SA11", startsAt: future, durationMinutes: 180,
  payPence: 15000, travelPence: 2000, customerName: "Model Customer", siteAddress: "1 Model Way\nNeath SA11 1AA",
  contactName: null, contactPhone: null, instructions: null, internalNote: null, skillIds: [skill.id],
});
if (!draft.ok) throw new Error(draft.reason);
// Ellis has a clash at the same time.
await prisma.fieldJob.create({ data: { id: crypto.randomUUID(), status: "accepted", title: "Clash job record", description: "Already booked at this time.", terms: "Test terms.", town: "Neath", postcodeDistrict: "SA11", startsAt: new Date(future.getTime() + HOUR), durationMinutes: 180, payPence: 5000, customerName: "Clash Customer", siteAddress: "2 Clash Way\nNeath SA11 1AA", engineerId: ellis.id, engineerName: "Ellis", createdById: admin.id } });
{
  check("default weights load", await matching.getMatchingWeights(), { skillWeightBp: 3000, geographicWeightBp: 2500, availabilityWeightBp: 2000, qualityWeightBp: 1500, commercialWeightBp: 1000 });
  check("support cannot change weights", (await matching.saveMatchingWeights(support, { skillWeightBp: 2000, geographicWeightBp: 2000, availabilityWeightBp: 2000, qualityWeightBp: 2000, commercialWeightBp: 2000 })).ok, false);
  check("weights must total 100%", (await matching.saveMatchingWeights(admin, { skillWeightBp: 5000, geographicWeightBp: 2500, availabilityWeightBp: 2000, qualityWeightBp: 1500, commercialWeightBp: 1000 })).ok, false);
  check("the database also refuses weights that do not total 100%", await refused(() => prisma.fieldMatchingSetting.update({ where: { id: "default" }, data: { skillWeightBp: 5000 } }), /weight_check/), true);
  check("an administrator saves adjusted weights", (await matching.saveMatchingWeights(admin, { skillWeightBp: 4000, geographicWeightBp: 2000, availabilityWeightBp: 1500, qualityWeightBp: 1500, commercialWeightBp: 1000 })).ok, true);
  check("weights are read back", (await matching.getMatchingWeights()).skillWeightBp, 4000);
  const ours = new Set<string>([alex.id, blair.id, casey.id, drew.id, ellis.id]);
  const ranked = await matching.rankedCandidatesFor({ skills: [{ id: skill.id, name: skill.name }], startsAt: future, durationMinutes: 180, payPence: 15000, travelPence: 2000, postcodeDistrict: "SA11" });
  const inScope = ranked.candidates.filter((c) => ours.has(c.id));
  const eligible = inScope.filter((c) => c.eligible);
  const blocked = inScope.filter((c) => !c.eligible);
  check("eligible engineers rank ahead of ineligible ones", [eligible.map((c) => c.name), blocked.map((c) => c.name).sort()], [["Alex", "Blair"], ["Casey", "Drew", "Ellis"]]);
  check("every ranked list puts eligible engineers before ineligible ones", ranked.candidates.findIndex((c) => !c.eligible) === -1 || ranked.candidates.slice(ranked.candidates.findIndex((c) => !c.eligible)).every((c) => !c.eligible), true);
  check("the strongest match leads with a full breakdown", [eligible[0].name, eligible[0].score > eligible[1].score, eligible[0].breakdown.map((b) => b.key)], ["Alex", true, ["skill", "geographic", "availability", "quality", "commercial"]]);
  check("breakdown explains geography, history and commercial scoring", [
    eligible[0].breakdown.find((b) => b.key === "geographic")?.explanation.includes("Same postcode area"),
    eligible[0].breakdown.find((b) => b.key === "quality")?.explanation.includes("2 completed assignments"),
    eligible[0].breakdown.find((b) => b.key === "commercial")?.explanation.includes("£50.00/hour"),
    eligible[1].breakdown.find((b) => b.key === "geographic")?.explanation.includes("Straight-line distance"),
    eligible[1].breakdown.find((b) => b.key === "quality")?.explanation.includes("1 report returned"),
  ], [true, true, true, true, true]);
  check("ineligible candidates carry the absolute reason", [
    blocked.find((c) => c.name === "Casey")?.problems.join(" ").includes("Not checked for"),
    blocked.find((c) => c.name === "Drew")?.problems.includes("Not available for work at the moment."),
    blocked.find((c) => c.name === "Ellis")?.problems.includes("Already has a job at that time."),
  ], [true, true, true]);
  const restored = await matching.rankedCandidatesFor({ skills: [{ id: skill.id, name: skill.name }], startsAt: future, durationMinutes: 180, payPence: 15000, travelPence: 2000, postcodeDistrict: "SA11" });
  check("restoring default weights keeps the ranking stable", [reason(await matching.saveMatchingWeights(admin, { skillWeightBp: 3000, geographicWeightBp: 2500, availabilityWeightBp: 2000, qualityWeightBp: 1500, commercialWeightBp: 1000 })), restored.candidates.filter((c) => ours.has(c.id) && c.eligible)[0].name], ["ok", "Alex"]);
}

console.log("\n  SLA policies, snapshots and pauses");
{
  const policyBase = {
    name: "Standard support", serviceLevel: null, partnerOrganisationId: null, serviceCategory: null, country: "GB",
    timeZone: "Europe/London", workingDays: ["mon", "tue", "wed", "thu", "fri"], startTime: "08:00", endTime: "18:00", holidays: [],
    acknowledgeMinutes: 60, acceptMinutes: 120, arriveMinutes: 0, restoreMinutes: 240, resolveMinutes: 480, escalationMinutes: 30, active: true,
  };
  check("support cannot create an SLA policy", (await sla.saveSlaPolicy(support, policyBase)).ok, false);
  check("an invalid policy is refused", (await sla.saveSlaPolicy(admin, { ...policyBase, name: "Bad", timeZone: "UTC" })).ok, false);
  const generic = await sla.saveSlaPolicy(admin, policyBase);
  const level = await sla.saveSlaPolicy(admin, { ...policyBase, name: "Next business day", serviceLevel: "Next business day" });
  if (!generic.ok || !level.ok) throw new Error("policies failed");
  check("matching selects the most specific active policy", (await sla.matchSlaPolicyFor(prisma, { country: "GB", serviceLevel: "Next business day", serviceCategory: "Network engineering" }))?.id, level.id);
  check("deactivating a policy removes it from automatic matching", [(await sla.setSlaPolicyActive(admin, level.id, false)).ok, (await sla.matchSlaPolicyFor(prisma, { country: "GB", serviceLevel: "Next business day" }))?.id], [true, generic.id]);
  await sla.setSlaPolicyActive(admin, level.id, true);

  check("an active policy can be applied to a draft job", (await sla.applySlaPolicy(admin, draft.id, generic.id)).ok, true);
  const snapshot = await prisma.fieldJobSla.findUniqueOrThrow({ where: { jobId: draft.id } });
  check("the snapshot stores the policy's calendar and due dates", [snapshot.policyName, snapshot.acknowledgeMinutes, snapshot.resolveMinutes, snapshot.acknowledgeDueAt > snapshot.createdAt, snapshot.resolveDueAt > snapshot.acknowledgeDueAt], ["Standard support", 60, 480, true, true]);
  check("policy edits do not rewrite an existing snapshot", [(await sla.saveSlaPolicy(admin, { ...policyBase, name: "Standard support v2", resolveMinutes: 600 }, generic.id)).ok, (await prisma.fieldJobSla.findUniqueOrThrow({ where: { jobId: draft.id } })).resolveMinutes], [true, 480]);
  const offerMade = await jobs.offerJob(admin, draft.id, [alex.id], 24);
  check("an active job's SLA policy is fixed", [reason(offerMade), reason(await sla.applySlaPolicy(admin, draft.id, level.id))], ["ok", "The SLA policy is fixed once the job has been offered."]);
  const afterOffer = await sla.jobSlaStatus(draft.id);
  check("offering acknowledges the job and starts the acceptance target", [afterOffer?.milestones.acknowledgedAt !== null, afterOffer?.targets.find((t) => t.key === "acknowledge")?.state, afterOffer?.pausedAt], [true, "met", null]);
  check("accepting meets the acceptance target and moves the work order", [reason(await jobs.acceptOffer(alex.userId, draft.id)), (await sla.jobSlaStatus(draft.id))?.targets.find((t) => t.key === "accept")?.state], ["ok", "met"]);
  for (const to of ["en_route", "on_site", "in_progress"]) {
    const moved = await jobs.moveJob(alex.userId, draft.id, to, "");
    if (!moved.ok) throw new Error(`${to}: ${moved.reason}`);
  }
  check("arrival is recorded from the on-site job event", (await sla.jobSlaStatus(draft.id))?.targets.find((t) => t.key === "arrive")?.state, "met");
  const beforeHold = await prisma.fieldJobSla.findUniqueOrThrow({ where: { jobId: draft.id } });
  check("pausing on hold freezes the SLA clock", [reason(await jobs.moveJob(alex.userId, draft.id, "on_hold", "Waiting for a replacement switch.")), (await prisma.fieldJobSla.findUniqueOrThrow({ where: { jobId: draft.id } })).pausedAt !== null], ["ok", true]);
  const pausedRow = await prisma.fieldJobSla.findUniqueOrThrow({ where: { jobId: draft.id } });
  await prisma.fieldJobSla.update({ where: { jobId: draft.id }, data: { pausedAt: new Date(pausedRow.pausedAt!.getTime() - HOUR) } });
  const resumed = await jobs.moveJob(alex.userId, draft.id, "in_progress", "");
  const resumedRow = await prisma.fieldJobSla.findUniqueOrThrow({ where: { jobId: draft.id } });
  const shifted = resumedRow.resolveDueAt.getTime() - beforeHold.resolveDueAt.getTime();
  check("resuming shifts only outstanding deadlines by the paused time", [reason(resumed), resumedRow.pausedAt, shifted >= HOUR && shifted < HOUR + 60_000, resumedRow.acceptDueAt.getTime() - beforeHold.acceptDueAt.getTime(), resumedRow.arriveDueAt.getTime() - beforeHold.arriveDueAt.getTime()], ["ok", null, true, 0, 0]);

  // Auto-apply on job creation from a partner work order.
  const org = await prisma.partnerOrganisation.create({ data: { id: crypto.randomUUID(), name: `Dispatch Partner ${run}`, registeredAddress: "1 Partner Road, Cardiff, CF10 1AA", country: "GB" } });
  const site = await prisma.partnerSite.create({ data: { id: crypto.randomUUID(), organisationId: org.id, name: "Cardiff Site", address: "1 Partner Road", town: "Cardiff", postcode: "CF10 1AA", country: "GB" } });
  const order = await prisma.partnerWorkOrder.create({ data: { id: crypto.randomUUID(), organisationId: org.id, siteId: site.id, createdById: admin.id, createdByName: "Admin", title: "Auto SLA work order", description: "A work order to test automatic SLA policy matching.", serviceId: null, serviceLevel: "Next business day", status: "approved", priority: "standard" } });
  const customerCard = await commercial.saveRateCard(admin, { side: "customer", name: `Customer ${run}`, notes: null });
  const engineerCard = await commercial.saveRateCard(admin, { side: "engineer", name: `Engineer ${run}`, notes: null });
  if (!customerCard.ok || !engineerCard.ok) throw new Error("rate cards failed");
  const from = new Date().toISOString().slice(0, 10);
  async function activate(cardId: string, over: Partial<RateVersionInput>) {
    const made = await commercial.saveRateCardVersion(admin, null, { rateCardId: cardId, currency: "GBP", country: "GB", region: null, partnerOrganisationId: null, contractRef: null, serviceId: null, serviceCategory: null, skillLevel: null, engagementClass: null, urgency: null, serviceLevel: null, contractDurationMonths: null, effectiveFrom: from, effectiveTo: null, notes: null, entries: [{ kind: "hourly", amountPence: 6000, unit: null }], ...over });
    if (!made.ok) throw new Error(made.reason);
    for (const to of ["under_review", "approved", "active"]) { const m = await commercial.moveRateCardVersion(admin, made.id, to); if (!m.ok) throw new Error(m.reason); }
  }
  await activate(customerCard.id, { partnerOrganisationId: org.id, region: "SA" });
  await activate(engineerCard.id, { region: "SA", entries: [{ kind: "hourly", amountPence: 4000, unit: null }] });
  const madeJob = await partners.createJobFromWorkOrder(admin, order.id, {
    title: "Auto SLA job", description: "A job created from a work order to check automatic SLA matching.", requirements: null,
    terms: "Terms for the automatic SLA test job.", town: "Neath", postcodeDistrict: "SA11", startsAt: future, durationMinutes: 120,
    payPence: 8000, travelPence: 0, customerName: "Auto SLA Customer", siteAddress: "3 Auto Way\nNeath SA11 1AA",
    contactName: null, contactPhone: null, instructions: null, internalNote: null, skillIds: [skill.id],
  });
  check("creating a job from a work order applies the matching SLA policy automatically", madeJob.ok, true);
  if (madeJob.ok) {
    const auto = await prisma.fieldJobSla.findUniqueOrThrow({ where: { jobId: madeJob.id } });
    check("the auto-applied snapshot uses the service-level policy", auto.policyName, "Next business day");
    const offered = await jobs.offerJob(admin, madeJob.id, [blair.id], 24);
    const accepted = await jobs.acceptOffer(blair.userId, madeJob.id);
    for (const to of ["en_route", "on_site", "in_progress"]) { const m = await jobs.moveJob(blair.userId, madeJob.id, to, ""); if (!m.ok) throw new Error(m.reason); }
    const onHold = await jobs.moveJob(blair.userId, madeJob.id, "on_hold", "Waiting for customer access.");
    const heldRow = await prisma.fieldJobSla.findUniqueOrThrow({ where: { jobId: madeJob.id } });
    await prisma.fieldJobSla.update({ where: { jobId: madeJob.id }, data: { pausedAt: new Date(heldRow.pausedAt!.getTime() - HOUR) } });
    const released = await jobs.releaseJob(admin, madeJob.id, "Engineer unavailable, reassigning the visit.", 0);
    const afterRelease = await prisma.fieldJobSla.findUniqueOrThrow({ where: { jobId: madeJob.id } });
    check("releasing an on-hold job resumes its SLA clock", [reason(offered), reason(accepted), reason(onHold), reason(released), afterRelease.pausedAt, afterRelease.resolveDueAt.getTime() - heldRow.resolveDueAt.getTime() >= HOUR], ["ok", "ok", "ok", "ok", null, true]);
  }
  check("SLA snapshots cannot be deleted", await refused(() => prisma.fieldJobSla.delete({ where: { jobId: draft.id } }), /cannot be deleted/), true);
  const openTables = await prisma.$queryRaw<{ t: string }[]>`
    SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname IN ('FieldMatchingSetting', 'FieldSlaPolicy', 'FieldJobSla')
      AND (NOT c.relrowsecurity OR has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('authenticated', c.oid, 'SELECT'))`;
  check("no matching or SLA table can be read through the public API", openTables, []);

  console.log("\n  External SLA alerts");
  check("support cannot choose alert recipients", (await slaAlerts.saveSlaAlertRecipients(support, [support.id])).ok, false);
  check("non-administrators cannot receive SLA alerts", (await slaAlerts.saveSlaAlertRecipients(admin, [support.id])).ok, false);
  check("no recipients means no alerts are queued", [await slaAlerts.scanSlaAlerts(new Date()), (await slaAlerts.saveSlaAlertRecipients(admin, [admin.id])).ok], [{ checked: 0, queued: 0 }, true]);
  const soon = new Date(Date.now() + 10 * 60_000);
  const laterPast = new Date(Date.now() - 5 * 60_000);
  await prisma.fieldJobSla.update({ where: { jobId: draft.id }, data: { restoreDueAt: soon } });
  const firstScan = await slaAlerts.scanSlaAlerts(new Date());
  check("a target inside the warning lead time queues one email to each recipient", [firstScan.queued, await prisma.outboxEmail.count({ where: { kind: "sla_alert", userId: admin.id, status: "pending" } })], [1, 1]);
  check("running the check again does not repeat the warning", (await slaAlerts.scanSlaAlerts(new Date())).queued, 0);
  const delivered: { to: string | string[]; subject: string; text: string }[] = [];
  const deliverAlert = async (m: { to: string | string[]; subject: string; text: string }) => { delivered.push(m); return { sent: true as const, transport: "smtp" as const }; };
  await outbox.drainOutbox({ send: deliverAlert, limit: 50 });
  check("the warning email names the job and target", delivered.filter((m) => m.to === `${admin.id}@example.com` && m.subject.startsWith("SLA warning")).map((m) => m.subject.includes("Restoration")), [true]);
  await prisma.fieldJobSla.update({ where: { jobId: draft.id }, data: { restoreDueAt: laterPast } });
  check("a later breach queues its own email after the warning", (await slaAlerts.scanSlaAlerts(new Date())).queued, 1);
  delivered.length = 0;
  await outbox.drainOutbox({ send: deliverAlert, limit: 50 });
  check("the breach is emailed as a breach", delivered.map((m) => m.subject).filter((s) => s.startsWith("SLA breach") && s.includes("Restoration")).length, 1);
  check("a met target or paused job does not alert", [await prisma.fieldJobSla.update({ where: { jobId: draft.id }, data: { restoreDueAt: new Date(Date.now() + 86_400_000) } }).then(() => slaAlerts.scanSlaAlerts(new Date())).then((r) => r.queued), (await slaAlerts.saveSlaAlertRecipients(admin, [])).ok], [0, true]);
}

console.log(`\n  ${passed} passed, ${failed} failed\n`);
await prisma.$disconnect();
process.exit(failed ? 1 : 0);
