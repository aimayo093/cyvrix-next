import "server-only";
import crypto from "node:crypto";
import type { Prisma, UserRole } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";
import { readAvailability, type ActorKind, type Verdict } from "./core";
import {
  aggregateJobStatus,
  canGiveUp,
  checkStep,
  eligibilityProblems,
  HELD_STATUSES,
  londonParts,
  OFFER_HOURS,
  offerEndedReason,
  offerExpiry,
  offerIsOpen,
  partPaymentProblem,
  REPORT_STATUSES,
  reportProblems,
  TAKEN_STATUSES,
  tellsEngineer,
  tellsStaff,
  VISIT_STATUSES,
  type EventKind,
  type JobStatus,
  type ReportInput,
  type Slot,
} from "./jobs-core";
import { checkCommercialOnJobEdit, commercialOfferProblem } from "./commercial";
import { canDiscuss } from "./messages-core";
import { queueEmail } from "./outbox";
import { refreshSlaForJobTx, resumeSlaTx, pauseSlaTx } from "./sla";
import { rankedCandidatesFor } from "./matching";
import { formFieldsForJob, minimumPhotosForJob } from "./report-forms";
import { cleanReportAnswers, signatureProblem } from "./report-forms-core";
import { workOrderStatusForJob } from "./partners-core";
import { fieldServicesEnabled } from "./switch";

/**
 * Jobs: creating, offering, accepting, doing, reporting and what is owed.
 * What an engineer may read is in job-views.ts.
 *
 * Every change locks the job first, then any engineer it concerns (in id
 * order), so two people pressing at once are dealt with one after the other.
 * Each function checks who is acting; the page that called it is not trusted.
 */

type Tx = Prisma.TransactionClient;
export type Staff = { id: string; role: UserRole };

const OK: Verdict = { ok: true };
const no = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const REFUSED = no("Only an administrator can manage jobs.");
const NO_JOB = no("That job could not be found.");

async function lockJob(tx: Tx, id: string, now: Date) {
  await tx.$queryRaw`SELECT 1 FROM "public"."FieldJob" WHERE "id" = ${id} FOR UPDATE`;
  await settleOffers(tx, id, now);
  return tx.fieldJob.findUnique({
    where: { id },
    include: { Skill: { include: { Skill: { select: { id: true, name: true } } } }, Offer: true, Assignment: { orderBy: { acceptedAt: "asc" } } },
  });
}
type Job = NonNullable<Awaited<ReturnType<typeof lockJob>>>;

const activeAssignments = <T extends { status: string }>(job: { Assignment: T[] }): T[] => job.Assignment.filter((a) => HELD_STATUSES.includes(a.status));
const occupiedAssignments = <T extends { status: string }>(job: { Assignment: T[] }): T[] => job.Assignment.filter((a) => !["released", "cancelled"].includes(a.status));

/**
 * Recomputes the job-level status and the primary engineer fields from the
 * assignments and current open offers. A cancelled job is left as cancelled.
 */
async function syncJobStatus(tx: Tx, jobId: string): Promise<JobStatus> {
  const job = await tx.fieldJob.findUnique({
    where: { id: jobId },
    select: {
      status: true, engineerId: true, engineersRequired: true,
      Assignment: { orderBy: { acceptedAt: "asc" }, select: { profileId: true, engineerName: true, status: true, acceptedAt: true } },
    },
  });
  if (!job) throw new Error("Job not found while syncing status.");
  if (job.status === "cancelled") return "cancelled";
  const now = new Date();
  const openOffers = await tx.fieldJobOffer.count({ where: { jobId, status: "open", expiresAt: { gt: now } } });
  const derived = aggregateJobStatus(job.Assignment, openOffers, job.engineersRequired);
  const current = job.Assignment.find((a) => a.profileId === job.engineerId && (HELD_STATUSES.includes(a.status) || a.status === "completed"));
  const active = job.Assignment.filter((a) => HELD_STATUSES.includes(a.status));
  const completed = job.Assignment.filter((a) => a.status === "completed");
  const primary = derived === "draft" || derived === "offered" || derived === "cancelled"
    ? null
    : (current ?? active[0] ?? completed[0] ?? null);
  await tx.fieldJob.update({
    where: { id: jobId },
    data: { status: derived, engineerId: primary?.profileId ?? null, engineerName: primary?.engineerName ?? null },
  });
  return derived;
}

/** Ends offers whose time is up and, when none is left, puts the job back to "not offered". */
async function settleOffers(tx: Tx, jobId: string, now: Date) {
  const ended = await tx.fieldJobOffer.updateMany({ where: { jobId, status: "open", expiresAt: { lte: now } }, data: { status: "expired" } });
  if (ended.count === 0) return;
  const back = await tx.fieldJob.updateMany({ where: { id: jobId, status: "offered", Offer: { none: { status: "open" } } }, data: { status: "draft" } });
  if (back.count) await tx.fieldJobEvent.create({ data: { id: crypto.randomUUID(), jobId, kind: "expired", toStatus: "draft", actorKind: "system" } });
}

const candidateSelect = {
  id: true,
  userId: true,
  status: true,
  availability: true,
  User: { select: { name: true, email: true, active: true } },
  Skill: { where: { verifiedAt: { not: null } }, select: { skillId: true } },
  Job: {
    where: { status: { in: [...VISIT_STATUSES] } },
    select: { startsAt: true, durationMinutes: true, Assignment: { select: { profileId: true, status: true } } },
  },
  Assignment: { where: { status: { in: [...VISIT_STATUSES] } }, select: { Job: { select: { startsAt: true, durationMinutes: true } } } },
} satisfies Prisma.EngineerProfileSelect;

async function lockEngineer(tx: Tx, where: { id: string } | { userId: string }) {
  if ("id" in where) await tx.$queryRaw`SELECT 1 FROM "public"."EngineerProfile" WHERE "id" = ${where.id} FOR UPDATE`;
  else await tx.$queryRaw`SELECT 1 FROM "public"."EngineerProfile" WHERE "userId" = ${where.userId} FOR UPDATE`;
  return tx.engineerProfile.findUnique({ where: "id" in where ? { id: where.id } : { userId: where.userId }, select: candidateSelect });
}
type Engineer = NonNullable<Awaited<ReturnType<typeof lockEngineer>>>;

const asCandidate = (e: Engineer) => {
  const availability = readAvailability(e.availability);
  return {
    status: e.status,
    active: e.User.active,
    accepting: availability.accepting,
    verifiedSkillIds: e.Skill.map((s) => s.skillId),
    visits: [
      ...e.Job.filter((j) => j.Assignment.length === 0).map(({ startsAt, durationMinutes }) => ({ startsAt, durationMinutes })),
      ...e.Assignment.map((a) => a.Job),
    ],
    leave: availability.leave,
  };
};
type NeedsSkills = Slot & { Skill: { Skill: { id: string; name: string } }[] };
const needs = (job: NeedsSkills) => ({ startsAt: job.startsAt, durationMinutes: job.durationMinutes, skills: job.Skill.map((s) => s.Skill) });
const nameOf = (e: Engineer) => e.User.name?.trim() || e.User.email;

type EventInput = {
  kind: EventKind;
  toStatus: JobStatus;
  by: ActorKind;
  actorId: string;
  engineer?: { id: string; userId: string } | null;
  note?: string | null;
  internalNote?: string | null;
  /** Already told some other way, such as one email about a whole invoice. */
  quiet?: boolean;
};

/** Writes the history line, the audit entry and any email it owes, all in the caller's transaction. */
export async function record(tx: Tx, job: { id: string; createdById: string }, e: EventInput, metadata: Record<string, string | number> = {}): Promise<string> {
  const id = crypto.randomUUID();
  await tx.fieldJobEvent.create({
    data: {
      id, jobId: job.id, kind: e.kind, toStatus: e.toStatus, actorKind: e.by, actorId: e.actorId, profileId: e.engineer?.id ?? null,
      note: e.note?.trim() || null, internalNote: e.internalNote?.trim() || null,
    },
  });
  // Words stay on the job; the audit log records that something happened and who did it.
  await tx.auditLog.create({
    data: { id: crypto.randomUUID(), userId: e.actorId, action: `field_job.${e.kind}`, entityType: "FieldJob", entityId: job.id, metadata: { to: e.toStatus, ...metadata } },
  });
  // Keep a linked partner work order's visible state in step with the real job.
  if (e.toStatus) {
    const linked = await tx.partnerWorkOrder.findUnique({ where: { jobId: job.id }, select: { id: true, status: true } });
    if (linked && !["closed", "cancelled"].includes(linked.status)) {
      const next = workOrderStatusForJob(e.toStatus);
      if (next !== linked.status) {
        await tx.partnerWorkOrder.update({ where: { id: linked.id }, data: { status: next } });
        await tx.partnerWorkOrderEvent.create({
          data: { id: crypto.randomUUID(), workOrderId: linked.id, kind: "job_status", fromStatus: linked.status, toStatus: next, actorKind: "system" },
        });
      }
    }
  }
  const what = { kind: e.kind, toStatus: e.toStatus, actorKind: e.by };
  if (e.quiet) return id;
  if (e.engineer && tellsEngineer(what)) await queueEmail(tx, { dedupeKey: `job:${id}`, kind: "job_update", userId: e.engineer.userId, payload: { eventId: id } });
  if (tellsStaff(what)) await queueEmail(tx, { dedupeKey: `job_staff:${id}`, kind: "job_staff", userId: job.createdById, payload: { eventId: id } });
  return id;
}

export async function manage(staff: Staff, jobId: string, change: (tx: Tx, job: Job, now: Date) => Promise<Verdict>): Promise<Verdict> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const job = await lockJob(tx, jobId, now);
    return job ? change(tx, job, now) : NO_JOB;
  });
}

export const holder = (tx: Tx, id: string) => tx.engineerProfile.findUniqueOrThrow({ where: { id }, select: { id: true, userId: true } });

// ── Staff: the job itself ──────────────────────────────────────────────────

export type JobInput = {
  title: string;
  description: string;
  requirements: string | null;
  terms: string;
  town: string;
  postcodeDistrict: string;
  startsAt: Date;
  durationMinutes: number;
  payPence: number;
  travelPence: number;
  customerName: string;
  siteAddress: string;
  contactName: string | null;
  contactPhone: string | null;
  instructions: string | null;
  internalNote: string | null;
  skillIds: string[];
  /** How many engineers are needed. Omitted means one (the single-engineer default). */
  engineersRequired?: number;
};

function engineersRequiredProblem(value: number | undefined): string | null {
  if (value === undefined) return null;
  return Number.isInteger(value) && value >= 1 && value <= 20 ? null : "Enter how many engineers the job needs, between 1 and 20.";
}
export type SiteInput = Pick<JobInput, "siteAddress" | "contactName" | "contactPhone" | "instructions" | "internalNote">;

/** An offer goes to people who may not take the job, so it must not say who the customer is or where the site is. */
export function offerTextProblem(i: Pick<JobInput, "title" | "description" | "requirements" | "terms" | "town" | "customerName" | "siteAddress" | "contactName" | "contactPhone">): string | null {
  const shown = [i.title, i.description, i.requirements ?? "", i.terms, i.town].join("\n").toLowerCase();
  const hidden = [
    ["the customer", i.customerName],
    ["the site contact", i.contactName],
    ["the contact's phone number", i.contactPhone],
    ["the site address", i.siteAddress.split(/[\n,]/)[0]],
  ] as const;
  const leak = hidden.find(([, v]) => v && v.trim().length >= 4 && shown.includes(v.trim().toLowerCase()));
  return leak ? `The part engineers see before accepting mentions ${leak[0]}. Keep that in the site details.` : null;
}

async function skillsProblem(tx: Tx, skillIds: string[], held: string[] = []): Promise<string | null> {
  if (skillIds.length === 0) return "Choose at least one skill the job needs.";
  const fresh = skillIds.filter((id) => !held.includes(id));
  const known = await tx.skillCatalogueItem.count({ where: { id: { in: fresh }, active: true } });
  return known === fresh.length ? null : "One of those skills is no longer offered. Reload the page and try again.";
}

export async function createJob(staff: Staff, input: JobInput): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  const { skillIds: chosen, engineersRequired, ...data } = input;
  const skillIds = [...new Set(chosen)];
  return prisma.$transaction(async (tx) => {
    const problem = offerTextProblem(input) ?? engineersRequiredProblem(engineersRequired) ?? (await skillsProblem(tx, skillIds));
    if (problem) return no(problem);
    const id = crypto.randomUUID();
    const job = await tx.fieldJob.create({
      data: { id, ...data, engineersRequired: engineersRequired ?? 1, createdById: staff.id, Skill: { create: skillIds.map((skillId) => ({ skillId })) } },
    });
    await record(tx, job, { kind: "created", toStatus: "draft", by: "staff", actorId: staff.id });
    return { ok: true as const, id };
  });
}

/**
 * Creates a job and lets a caller add linked records (commercial snapshot,
 * partner work order) in the same transaction. If the hook refuses, nothing is kept.
 */
export async function createJobWithHook(
  staff: Staff,
  input: JobInput,
  hook: (tx: Tx, job: { id: string; createdById: string }, now: Date) => Promise<Verdict>
): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  const { skillIds: chosen, engineersRequired, ...data } = input;
  const skillIds = [...new Set(chosen)];
  class HookRefused extends Error {}
  try {
    return await prisma.$transaction(async (tx) => {
      const problem = offerTextProblem(input) ?? engineersRequiredProblem(engineersRequired) ?? (await skillsProblem(tx, skillIds));
      if (problem) return no(problem);
      const id = crypto.randomUUID();
      const job = await tx.fieldJob.create({
        data: { id, ...data, engineersRequired: engineersRequired ?? 1, createdById: staff.id, Skill: { create: skillIds.map((skillId) => ({ skillId })) } },
      });
      await record(tx, job, { kind: "created", toStatus: "draft", by: "staff", actorId: staff.id });
      const result = await hook(tx, job, new Date());
      if (!result.ok) throw new HookRefused(result.reason);
      return { ok: true as const, id };
    });
  } catch (error) {
    if (error instanceof HookRefused) return no(error.message);
    throw error;
  }
}

/** Everything can change until it is offered. While an offer is open nothing can: engineers are deciding on what they were shown. */
export const updateJob = (staff: Staff, jobId: string, input: JobInput) =>
  manage(staff, jobId, async (tx, job) => {
    if (job.status === "offered") return no("This job is being offered. Withdraw the offers before changing it.");
    if (job.status !== "draft") return no("An engineer has accepted this job, or it is over, so its terms cannot change.");
    const { skillIds: chosen, engineersRequired, ...data } = input;
    const skillIds = [...new Set(chosen)];
    const problem = offerTextProblem(input) ?? engineersRequiredProblem(engineersRequired) ?? (await skillsProblem(tx, skillIds, job.Skill.map((s) => s.skillId)));
    if (problem) return no(problem);
    const commercial = await checkCommercialOnJobEdit(tx, jobId,
      { payPence: job.payPence, travelPence: job.travelPence, engineersRequired: job.engineersRequired, startsAt: job.startsAt, durationMinutes: job.durationMinutes, postcodeDistrict: job.postcodeDistrict },
      { payPence: data.payPence, travelPence: data.travelPence, engineersRequired: engineersRequired ?? job.engineersRequired, startsAt: data.startsAt, durationMinutes: data.durationMinutes, postcodeDistrict: data.postcodeDistrict });
    if (!commercial.ok) return no(commercial.reason);
    await tx.fieldJobSkill.deleteMany({ where: { jobId } });
    const updated = await tx.fieldJob.update({
      where: { id: jobId },
      data: { ...data, ...(engineersRequired !== undefined ? { engineersRequired } : {}), Skill: { create: skillIds.map((skillId) => ({ skillId })) } },
    });
    if (commercial.update) await tx.fieldJobCommercial.update({ where: { jobId }, data: commercial.update });
    const derived = await syncJobStatus(tx, jobId);
    await refreshSlaForJobTx(tx, { id: updated.id, createdAt: updated.createdAt, startsAt: updated.startsAt, status: derived });
    await record(tx, job, { kind: "edited", toStatus: derived, by: "staff", actorId: staff.id });
    return OK;
  });

/** The engineer is told when something they can see has changed, and not about a staff note. */
export const updateSite = (staff: Staff, jobId: string, input: SiteInput) =>
  manage(staff, jobId, async (tx, job) => {
    const active = activeAssignments(job);
    if (active.length === 0) return no("Site details are changed here only while an engineer holds the job.");
    const seen = (["siteAddress", "contactName", "contactPhone", "instructions"] as const).some((k) => input[k] !== job[k]);
    await tx.fieldJob.update({ where: { id: jobId }, data: input });
    if (seen) {
      for (const assignment of active) {
        if (!assignment.profileId) continue;
        await record(tx, job, { kind: "site_changed", toStatus: job.status as JobStatus, by: "staff", actorId: staff.id, engineer: await holder(tx, assignment.profileId) });
      }
    }
    return OK;
  });

// ── Staff: offers ──────────────────────────────────────────────────────────

/**
 * Offers a job to chosen engineers. More than one may hold an offer; the first
 * to accept gets the job. The pay is the same for all and nobody bids.
 */
export const offerJob = (staff: Staff, jobId: string, profileIds: string[], hours: number) =>
  manage(staff, jobId, async (tx, job, now) => {
    if (!fieldServicesEnabled()) return no("Field services is switched off, so engineers could not see or answer an offer.");
    if (job.status === "completed" || job.status === "cancelled") return no("This job already has an engineer, or is over.");
    const held = occupiedAssignments(job).length;
    if (held >= job.engineersRequired) return no("This job already has enough engineers.");
    if (job.startsAt <= now) return no("The start time has passed. Change it first.");
    if (!(OFFER_HOURS as readonly number[]).includes(hours)) return no("Choose how long they have to answer.");
    const chosen = [...new Set(profileIds)].sort();
    if (chosen.length === 0) return no("Choose at least one engineer.");
    const commercialProblem = await commercialOfferProblem(tx, jobId);
    if (commercialProblem) return no(commercialProblem);
    // All are checked before anything is written, so it is every one of them or none.
    const engineers: Engineer[] = [];
    for (const id of chosen) {
      const e = await lockEngineer(tx, { id });
      if (!e) return no("One of those engineers could not be found.");
      if (job.Offer.some((o) => o.profileId === id && o.status === "open")) return no(`${nameOf(e)} already has this offer.`);
      if (job.Assignment.some((a) => a.profileId === id && !["released", "cancelled"].includes(a.status))) return no(`${nameOf(e)} is already on this job.`);
      const problems = eligibilityProblems(needs(job), asCandidate(e), "offering");
      if (problems.length) return no(`Nobody was offered the job. ${nameOf(e)}: ${problems.join(" ")}`);
      engineers.push(e);
    }
    const expiresAt = offerExpiry(hours, job.startsAt, now);
    const offers: { id: string; engineer: Engineer }[] = [];
    for (const e of engineers) {
      const id = crypto.randomUUID();
      await tx.fieldJobOffer.create({ data: { id, jobId, profileId: e.id, payPence: job.payPence, travelPence: job.travelPence, expiresAt, offeredById: staff.id } });
      await queueEmail(tx, { dedupeKey: `job_offer:${id}`, kind: "job_offer", userId: e.userId, payload: { offerId: id } });
      offers.push({ id, engineer: e });
    }
    // A job with no active engineer moves to offered as soon as offers exist,
    // including a partly completed job waiting for a replacement.
    const eventStatus = activeAssignments(job).length === 0 ? "offered" : (await syncJobStatus(tx, jobId));
    if (activeAssignments(job).length === 0) await tx.fieldJob.update({ where: { id: jobId }, data: { status: "offered" } });
    for (const { id, engineer } of offers) {
      await record(tx, job, { kind: "offered", toStatus: eventStatus, by: "staff", actorId: staff.id, engineer }, { offerId: id });
    }
    return OK;
  });

export const withdrawOffers = (staff: Staff, jobId: string) =>
  manage(staff, jobId, async (tx, job, now) => {
    if (!job.Offer.some((o) => o.status === "open")) return no("There is no open offer to withdraw.");
    await tx.fieldJobOffer.updateMany({ where: { jobId, status: "open" }, data: { status: "withdrawn", respondedAt: now } });
    const derived = await syncJobStatus(tx, jobId);
    await record(tx, job, { kind: "withdrawn", toStatus: derived, by: "staff", actorId: staff.id });
    return OK;
  });

// ── Staff: ending a job early ──────────────────────────────────────────────

/** Ends one engineer's part in a job and records what they are still owed for it, if anything. Returns what is wrong, or the engineer. */
async function letGo(
  tx: Tx,
  staffId: string,
  job: Job,
  owedPence: number | null,
  holderId: string | undefined,
  now: Date,
  finalStatus: "released" | "cancelled",
  reason: string
): Promise<string | { id: string; userId: string }> {
  const active = activeAssignments(job);
  if (active.length === 0) return "This job has no engineer.";
  const wanted = holderId ? active.find((a) => a.profileId === holderId) : active.length === 1 ? active[0] : undefined;
  // The page was loaded when nobody, or somebody else, held the job. What was entered is not about this engineer.
  if (!wanted || owedPence === null) return "The engineer on this job has changed since you opened the page. Reload it and say what they are owed.";
  const problem = partPaymentProblem(owedPence, wanted.payPence + wanted.travelPence);
  if (problem) return problem;
  if (!wanted.profileId) return "This engineer's account has been deleted, so the job cannot be ended from here.";
  if (!wanted.offerId) return "This engineer's offer is no longer on record, so the job cannot be ended from here.";
  const engineer = await holder(tx, wanted.profileId);
  await tx.fieldJobReport.updateMany({
    where: {
      jobId: job.id, status: "submitted",
      OR: [{ assignmentId: wanted.id }, { assignmentId: null, profileId: wanted.profileId }],
    },
    data: { status: "returned", reviewNote: "The job ended before this report was approved.", reviewedById: staffId, reviewedAt: now },
  });
  await tx.fieldJobOffer.updateMany({ where: { id: wanted.offerId, status: "accepted" }, data: { status: "released" } });
  await tx.fieldJobAssignment.update({
    where: { id: wanted.id },
    data: { status: finalStatus, releasedAt: now, releasedReason: reason.trim(), statusChangedAt: now },
  });
  if (owedPence > 0) {
    await tx.fieldJobEarning.create({
      data: { id: crypto.randomUUID(), jobId: job.id, offerId: wanted.offerId, profileId: engineer.id, engineerName: wanted.engineerName, kind: "part", payPence: owedPence, createdById: staffId },
    });
  }
  return engineer;
}

const shortReason = (reason: string) => (reason.trim().length < 10 ? "Give a reason of at least 10 characters. The engineer will see it." : null);

/** Takes one engineer off the job so the place can be offered again. */
export const releaseJob = (staff: Staff, jobId: string, reason: string, owedPence: number | null, holderId?: string) =>
  manage(staff, jobId, async (tx, job, now) => {
    if (activeAssignments(job).length === 0) return no("Nobody holds this job.");
    const short = shortReason(reason);
    if (short) return no(short);
    const engineer = await letGo(tx, staff.id, job, owedPence, holderId, now, "released", reason);
    if (typeof engineer === "string") return no(engineer);
    if (job.status === "on_hold") {
      const stillOnHold = await tx.fieldJobAssignment.count({ where: { jobId, status: "on_hold" } });
      if (stillOnHold === 0) await resumeSlaTx(tx, jobId, now);
    }
    const derived = await syncJobStatus(tx, jobId);
    await record(tx, job, { kind: "released", toStatus: derived, by: "staff", actorId: staff.id, engineer, note: reason }, { owedPence: owedPence ?? 0 });
    return OK;
  });

export const cancelJob = (staff: Staff, jobId: string, reason: string, owedPence: number | null, holderId?: string) =>
  manage(staff, jobId, async (tx, job, now) => {
    if (job.status === "completed" || job.status === "cancelled") return no("This job is already over.");
    const short = shortReason(reason);
    if (short) return no(short);
    const active = activeAssignments(job);
    if (active.length > 1) return no("Take the other engineers off before cancelling the job, so each person's pay is recorded separately.");
    const engineer = active.length === 1 ? await letGo(tx, staff.id, job, owedPence, holderId, now, "cancelled", reason) : null;
    if (typeof engineer === "string") return no(engineer);
    await tx.fieldJobOffer.updateMany({ where: { jobId, status: "open" }, data: { status: "withdrawn", respondedAt: now } });
    await tx.fieldJob.update({ where: { id: jobId }, data: { status: "cancelled" } });
    await record(tx, job, { kind: "cancelled", toStatus: "cancelled", by: "staff", actorId: staff.id, engineer, note: reason }, engineer ? { owedPence: owedPence ?? 0 } : {});
    return OK;
  });

// ── Staff: reports and payment ─────────────────────────────────────────────

/** Approving one engineer's report completes their assignment and records their pay as owed. It pays nobody. */
export const reviewReport = (staff: Staff, jobId: string, reportId: string, approve: boolean, note: string) =>
  manage(staff, jobId, async (tx, job, now) => {
    const report = await tx.fieldJobReport.findFirst({ where: { id: reportId, jobId, status: "submitted" } });
    const assignment = report
      ? (report.assignmentId
          ? job.Assignment.find((a) => a.id === report.assignmentId)
          : job.Assignment.find((a) => a.profileId === report.profileId && a.status === "report_submitted"))
      : undefined;
    if (!report || !assignment || assignment.status !== "report_submitted") return no("That report has already been dealt with. Reload the page.");
    if (!approve && note.trim().length < 10) return no("Say what needs changing, in at least 10 characters. The engineer will see it.");
    await tx.fieldJobReport.update({
      where: { id: reportId },
      data: { status: approve ? "approved" : "returned", reviewNote: note.trim() || null, reviewedById: staff.id, reviewedAt: now },
    });
    if (approve) {
      await tx.fieldJobAssignment.update({
        where: { id: assignment.id },
        data: { status: "completed", completedAt: now, statusChangedAt: now },
      });
      const alreadyOwed = assignment.offerId ? await tx.fieldJobEarning.findUnique({ where: { offerId: assignment.offerId }, select: { id: true } }) : null;
      if (!alreadyOwed) {
        await tx.fieldJobEarning.create({
          data: {
            id: crypto.randomUUID(), jobId, offerId: assignment.offerId, profileId: assignment.profileId, engineerName: assignment.engineerName, kind: "job",
            payPence: assignment.payPence, travelPence: assignment.travelPence, createdById: staff.id,
          },
        });
      }
    } else {
      await tx.fieldJobAssignment.update({ where: { id: assignment.id }, data: { status: "rework_required", statusChangedAt: now } });
    }
    const derived = await syncJobStatus(tx, jobId);
    const engineer = assignment.profileId ? await holder(tx, assignment.profileId) : null;
    const kind = approve ? (derived === "completed" ? "completed" : "assignment_completed") : "report_returned";
    await record(tx, job, { kind, toStatus: derived, by: "staff", actorId: staff.id, engineer, note }, { version: report.version });
    return OK;
  });

export type Owed = { id: string; jobId: string; profileId: string | null; status: string };

async function onEarning(founder: Staff, earningId: string, change: (tx: Tx, e: Owed) => Promise<Verdict>): Promise<Verdict> {
  if (founder.role !== "SUPER_ADMIN") return no("Only the founder can record payments.");
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "public"."FieldJobEarning" WHERE "id" = ${earningId} FOR UPDATE`;
    const e = await tx.fieldJobEarning.findUnique({ where: { id: earningId }, select: { id: true, jobId: true, profileId: true, status: true } });
    if (!e) return no("That amount could not be found.");
    // The invoice may have VAT on top, so the two are recorded together or they stop matching.
    const line = await tx.engineerInvoiceLine.findFirst({ where: { earningId, live: true }, select: { Invoice: { select: { number: true } } } });
    if (line) return no(`That amount is on the engineer's invoice ${line.Invoice.number}. Open the invoice to record the payment, or to correct one.`);
    return change(tx, e);
  });
}

export async function recordPayment(tx: Tx, founder: Staff, e: Pick<Owed, "jobId" | "profileId">, kind: "paid" | "payment_corrected", internalNote: string, quiet = false) {
  const job = await tx.fieldJob.findUniqueOrThrow({ where: { id: e.jobId }, select: { id: true, createdById: true, status: true } });
  await record(tx, job, { kind, toStatus: job.status as JobStatus, by: "staff", actorId: founder.id, engineer: e.profileId ? await holder(tx, e.profileId) : null, internalNote, quiet });
}

/** What is wrong with the details of a payment, or the day it was made. */
export function paymentDetails(paidOn: string, reference: string): { ok: false; reason: string } | { ok: true; date: Date; reference: string } {
  const date = new Date(`${paidOn}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== paidOn) return no("Enter the date you paid it.");
  if (paidOn > londonParts(new Date()).date) return no("That date is in the future. Record a payment once you have made it.");
  if (reference.trim().length < 3) return no("Enter the payment reference from your bank.");
  return { ok: true, date, reference: reference.trim() };
}

/** Records a payment the founder has already made at the bank. The site itself moves no money. */
export const markPaid = (founder: Staff, earningId: string, paidOn: string, reference: string) =>
  onEarning(founder, earningId, async (tx, e) => {
    if (e.status !== "owed") return no("That is already recorded as paid.");
    const paid = paymentDetails(paidOn, reference);
    if (!paid.ok) return paid;
    await tx.fieldJobEarning.update({ where: { id: e.id }, data: { status: "paid", paidOn: paid.date, paidReference: paid.reference, paidById: founder.id } });
    await recordPayment(tx, founder, e, "paid", `Paid on ${paidOn}, reference ${paid.reference}.`);
    return OK;
  });

/** For a payment recorded by mistake. Both entries stay in the history. */
export const undoPaid = (founder: Staff, earningId: string, reason: string) =>
  onEarning(founder, earningId, async (tx, e) => {
    if (e.status !== "paid") return no("That is not recorded as paid.");
    if (!e.profileId) return no("This engineer's account has been deleted, so the record is closed.");
    if (reason.trim().length < 10) return no("Say why, in at least 10 characters.");
    await tx.fieldJobEarning.update({ where: { id: e.id }, data: { status: "owed", paidOn: null, paidReference: null, paidById: null } });
    await recordPayment(tx, founder, e, "payment_corrected", reason);
    return OK;
  });

// ── The engineer ───────────────────────────────────────────────────────────

export async function acceptOffer(userId: string, jobId: string): Promise<Verdict> {
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    const now = new Date();
    const job = await lockJob(tx, jobId, now);
    const me = await lockEngineer(tx, { userId });
    const mine = job?.Offer.filter((o) => o.profileId === me?.id).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    // The same answer whether the job does not exist or was never theirs to see.
    if (!job || !me || !mine) return NO_JOB;
    // Pressed twice, or sent again after a lost connection.
    if (mine.status === "accepted" && job.Assignment.some((a) => a.offerId === mine.id)) return OK;
    if (!offerIsOpen(mine, now)) return no(offerEndedReason(mine.status));
    if (job.status === "completed" || job.status === "cancelled") return no("This job is no longer open.");
    if (job.Assignment.some((a) => a.profileId === me.id && a.offerId !== mine.id && !["released", "cancelled"].includes(a.status))) {
      return no("You are already on this job.");
    }
    if (occupiedAssignments(job).length >= job.engineersRequired) return no(offerEndedReason("closed"));
    if (me.status !== "approved") return no("Your account is not approved for work at the moment.");
    const problems = eligibilityProblems(needs(job), asCandidate(me), "accepting");
    if (problems.length) return no(`You cannot take this job. ${problems.join(" ")} Write to support@cyvrix.co.uk if that is wrong.`);
    await tx.fieldJobOffer.update({ where: { id: mine.id }, data: { status: "accepted", respondedAt: now } });
    await tx.fieldJobAssignment.create({
      data: {
        id: crypto.randomUUID(), jobId, profileId: me.id, offerId: mine.id, engineerName: nameOf(me), status: "accepted",
        payPence: mine.payPence, travelPence: mine.travelPence, acceptedAt: now, statusChangedAt: now,
      },
    });
    const acceptedCount = occupiedAssignments(job).length + 1;
    if (acceptedCount >= job.engineersRequired) {
      await tx.fieldJobOffer.updateMany({ where: { jobId, status: "open", id: { not: mine.id } }, data: { status: "closed" } });
    }
    const derived = await syncJobStatus(tx, jobId);
    await record(tx, job, { kind: "accepted", toStatus: derived, by: "engineer", actorId: userId, engineer: me }, { offerId: mine.id });
    return OK;
  });
}

/** Saying no needs no reason, and nothing here counts it against anyone. */
export async function declineOffer(userId: string, jobId: string, reason: string): Promise<Verdict> {
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    const now = new Date();
    const job = await lockJob(tx, jobId, now);
    const me = await tx.engineerProfile.findUnique({ where: { userId }, select: { id: true, userId: true } });
    const offer = job?.Offer.find((o) => o.profileId === me?.id && o.status === "open");
    if (!job || !me || !offer) return no("That offer is no longer open.");
    await tx.fieldJobOffer.update({ where: { id: offer.id }, data: { status: "declined", respondedAt: now, declineReason: reason.trim() || null } });
    const derived = await syncJobStatus(tx, jobId);
    await record(tx, job, { kind: "declined", toStatus: derived, by: "engineer", actorId: userId, engineer: me, note: reason }, { offerId: offer.id });
    return OK;
  });
}

type OwnChange = (tx: Tx, job: Job, me: Engineer) => Promise<Verdict>;

async function asEngineer(userId: string, jobId: string, theirs: (job: Job, me: Engineer) => boolean, change: OwnChange): Promise<Verdict> {
  return prisma.$transaction(async (tx) => {
    const job = await lockJob(tx, jobId, new Date());
    const me = await lockEngineer(tx, { userId });
    if (!job || !me || !theirs(job, me)) return NO_JOB;
    if (me.status !== "approved" || !me.User.active) return no("Your account is not approved for work at the moment. Write to support@cyvrix.co.uk.");
    return change(tx, job, me);
  });
}

/** For an engineer with an active assignment on the job. The job status seen by the callback is theirs. */
export const onMyJob = (userId: string, jobId: string, change: OwnChange) =>
  asEngineer(
    userId,
    jobId,
    (job, me) => job.Assignment.some((a) => a.profileId === me.id && HELD_STATUSES.includes(a.status)),
    async (tx, job, me) => {
      const mine = job.Assignment
        .filter((a) => a.profileId === me.id && HELD_STATUSES.includes(a.status))
        .sort((a, b) => b.acceptedAt.getTime() - a.acceptedAt.getTime())[0];
      return change(tx, { ...job, status: mine.status, engineerId: mine.profileId, engineerName: mine.engineerName }, me);
    }
  );

/** Also for one who held it and was taken off: they may have spent money on it. */
export const onJobIHeld = (userId: string, jobId: string, change: OwnChange) =>
  asEngineer(userId, jobId, (job, me) => job.Offer.some((o) => o.profileId === me.id && TAKEN_STATUSES.includes(o.status)), change);

/** For asking about it: while it is offered to them, and from accepting it onwards. */
export const onJobIDiscuss = (userId: string, jobId: string, change: OwnChange) =>
  asEngineer(userId, jobId, (job, me) => canDiscuss(job.Offer.filter((o) => o.profileId === me.id), new Date()), change);

export const moveJob = (userId: string, jobId: string, to: string, reason: string) =>
  onMyJob(userId, jobId, async (tx, job, me) => {
    if (job.status === to) return OK;
    const verdict = checkStep(job.status, to, reason);
    if (!verdict.ok) return verdict;
    const mine = job.Assignment
      .filter((a) => a.profileId === me.id && HELD_STATUSES.includes(a.status))
      .sort((a, b) => b.acceptedAt.getTime() - a.acceptedAt.getTime())[0];
    if (!mine) return NO_JOB;
    const now = new Date();
    const from = mine.status;
    await tx.fieldJobAssignment.update({ where: { id: mine.id }, data: { status: to, statusChangedAt: now } });
    if (to === "on_hold") await pauseSlaTx(tx, jobId, now);
    else {
      const stillOnHold = await tx.fieldJobAssignment.count({ where: { jobId, status: "on_hold" } });
      if (stillOnHold === 0) await resumeSlaTx(tx, jobId, now);
    }
    const derived = await syncJobStatus(tx, jobId);
    await record(tx, job, { kind: "progress", toStatus: derived, by: "engineer", actorId: userId, engineer: me, note: reason }, { from });
    return OK;
  });

export const giveUpJob = (userId: string, jobId: string, reason: string) =>
  onMyJob(userId, jobId, async (tx, job, me) => {
    if (!canGiveUp(job.status)) return no("You have already set off. Write to support@cyvrix.co.uk and we will sort it out with you.");
    if (reason.trim().length < 10) return no("Say why, in at least 10 characters, so we can find someone else.");
    const mine = job.Assignment
      .filter((a) => a.profileId === me.id && HELD_STATUSES.includes(a.status))
      .sort((a, b) => b.acceptedAt.getTime() - a.acceptedAt.getTime())[0];
    if (!mine) return NO_JOB;
    const now = new Date();
    await tx.fieldJobAssignment.update({
      where: { id: mine.id },
      data: { status: "released", releasedAt: now, releasedReason: reason.trim(), statusChangedAt: now },
    });
    if (mine.offerId) await tx.fieldJobOffer.updateMany({ where: { id: mine.offerId, status: "accepted" }, data: { status: "released" } });
    const derived = await syncJobStatus(tx, jobId);
    await record(tx, job, { kind: "released", toStatus: derived, by: "engineer", actorId: userId, engineer: me, note: reason });
    return OK;
  });

export const submitReport = (userId: string, jobId: string, input: ReportInput) =>
  onMyJob(userId, jobId, async (tx, job, me) => {
    if (job.status === "report_submitted") return no("We already have your report for this job. Press Back to the job to see it.");
    if (!REPORT_STATUSES.includes(job.status)) return no("Finish the visit before you send a report.");
    const problems = reportProblems(input);
    if (problems.length) return no(problems.join(" "));
    const fields = await formFieldsForJob(jobId, tx);
    const cleaned = cleanReportAnswers(fields, input.answers ?? {});
    if (!cleaned.ok) return no(cleaned.problems.join(" "));
    const signaturePng = input.signaturePng?.trim() || null;
    const signature = signatureProblem(input.acknowledgedBy, signaturePng);
    if (signature) return no(signature);
    const minimumPhotos = await minimumPhotosForJob(jobId, tx);
    if (minimumPhotos > 0) {
      const photos = await tx.fieldJobPhoto.count({ where: { jobId, profileId: me.id, reportId: null, removedAt: null } });
      if (photos < minimumPhotos) {
        return no(`This service needs at least ${minimumPhotos} photo${minimumPhotos === 1 ? "" : "s"} with the report. Add ${minimumPhotos - photos} more before sending it.`);
      }
    }
    const mine = job.Assignment
      .filter((a) => a.profileId === me.id && HELD_STATUSES.includes(a.status))
      .sort((a, b) => b.acceptedAt.getTime() - a.acceptedAt.getTime())[0];
    if (!mine) return NO_JOB;
    const version = (await tx.fieldJobReport.count({ where: { jobId } })) + 1;
    const id = crypto.randomUUID();
    await tx.fieldJobReport.create({
      data: {
        id, jobId, version, profileId: me.id, assignmentId: mine.id, engineerName: mine.engineerName || nameOf(me),
        outcome: input.outcome, workDone: input.workDone, findings: input.findings, equipment: input.equipment,
        materials: input.materials, testing: input.testing, outstanding: input.outstanding, acknowledgedBy: input.acknowledgedBy,
        answers: cleaned.answers as Prisma.InputJsonValue, signaturePng,
      },
    });
    // Only this engineer's own: someone who held the job before may have left some.
    const photos = await tx.fieldJobPhoto.updateMany({ where: { jobId, profileId: me.id, reportId: null, removedAt: null }, data: { reportId: id } });
    await tx.fieldJobAssignment.update({ where: { id: mine.id }, data: { status: "report_submitted", statusChangedAt: new Date() } });
    const derived = await syncJobStatus(tx, jobId);
    await record(tx, job, { kind: "report_submitted", toStatus: derived, by: "engineer", actorId: userId, engineer: me }, { version, photos: photos.count });
    return OK;
  });

// ── Choosing an engineer ───────────────────────────────────────────────────

/** Approved engineers for a job: eligibility first, then the explainable matching score. A person decides. */
export async function candidatesFor(job: NeedsSkills & { postcodeDistrict: string; payPence: number; travelPence: number }) {
  const { candidates } = await rankedCandidatesFor({
    skills: job.Skill.map((s) => s.Skill), startsAt: job.startsAt, durationMinutes: job.durationMinutes,
    payPence: job.payPence, travelPence: job.travelPence, postcodeDistrict: job.postcodeDistrict,
  });
  return candidates;
}

/** Marks offers that ran out, so the admin's lists are right. Accepting checks the time itself and does not rely on this. */
export async function expireOffers({ now = new Date(), stopAt = Infinity }: { now?: Date; stopAt?: number } = {}): Promise<number> {
  const due = await prisma.fieldJobOffer.findMany({ where: { status: "open", expiresAt: { lte: now } }, distinct: ["jobId"], select: { jobId: true }, take: 200 });
  let done = 0;
  for (const { jobId } of due) {
    if (Date.now() > stopAt) break;
    await prisma.$transaction((tx) => lockJob(tx, jobId, now));
    done += 1;
  }
  return done;
}
