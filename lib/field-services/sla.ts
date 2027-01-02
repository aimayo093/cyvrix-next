import "server-only";
import crypto from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";
import type { Staff } from "./jobs";
import type { Verdict } from "./core";
import {
  slaDeadlines, slaPolicyProblems, slaSnapshot, type SlaMilestones, type SlaPolicyInput, type SlaSnapshotFacts,
} from "./sla-core";

type Tx = Prisma.TransactionClient;
const OK: Verdict = { ok: true };
const no = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const REFUSED = no("Only an administrator can manage SLA policies.");

const audit = (tx: Tx, userId: string, action: string, entityId: string, metadata: Record<string, string | number> = {}) =>
  tx.auditLog.create({ data: { id: crypto.randomUUID(), userId, action: `field_sla.${action}`, entityType: "FieldSlaPolicy", entityId, metadata } });

const FACT_KEYS = [
  "timeZone", "workingDays", "startTime", "endTime", "holidays", "acknowledgeMinutes", "acceptMinutes",
  "arriveMinutes", "restoreMinutes", "resolveMinutes", "escalationMinutes",
] as const;

function factsOf(p: SlaSnapshotFacts): SlaSnapshotFacts {
  return {
    timeZone: p.timeZone, workingDays: [...p.workingDays], startTime: p.startTime, endTime: p.endTime,
    holidays: [...p.holidays], acknowledgeMinutes: p.acknowledgeMinutes, acceptMinutes: p.acceptMinutes,
    arriveMinutes: p.arriveMinutes, restoreMinutes: p.restoreMinutes, resolveMinutes: p.resolveMinutes,
    escalationMinutes: p.escalationMinutes,
  };
}

export async function saveSlaPolicy(staff: Staff, input: SlaPolicyInput, id?: string): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  const clean: SlaPolicyInput = {
    ...input,
    name: input.name.trim(), country: input.country.trim().toUpperCase(), serviceLevel: input.serviceLevel?.trim() || null,
    serviceCategory: input.serviceCategory?.trim() || null, partnerOrganisationId: input.partnerOrganisationId || null,
    workingDays: [...new Set(input.workingDays)], holidays: [...new Set(input.holidays.map((h) => h.trim()).filter(Boolean))],
  };
  const problems = slaPolicyProblems(clean);
  if (problems.length) return no(problems[0]);
  return prisma.$transaction(async (tx): Promise<{ ok: true; id: string } | { ok: false; reason: string }> => {
    if (clean.partnerOrganisationId) {
      const org = await tx.partnerOrganisation.findUnique({ where: { id: clean.partnerOrganisationId }, select: { id: true } });
      if (!org) return no("That partner organisation could not be found.");
    }
    const data = {
      name: clean.name, serviceLevel: clean.serviceLevel, partnerOrganisationId: clean.partnerOrganisationId,
      serviceCategory: clean.serviceCategory, country: clean.country, timeZone: clean.timeZone,
      workingDays: clean.workingDays, startTime: clean.startTime, endTime: clean.endTime, holidays: clean.holidays,
      acknowledgeMinutes: clean.acknowledgeMinutes, acceptMinutes: clean.acceptMinutes, arriveMinutes: clean.arriveMinutes,
      restoreMinutes: clean.restoreMinutes, resolveMinutes: clean.resolveMinutes, escalationMinutes: clean.escalationMinutes,
      active: clean.active,
    };
    if (id) {
      const existing = await tx.fieldSlaPolicy.findUnique({ where: { id }, select: { id: true } });
      if (!existing) return no("That SLA policy could not be found.");
      await tx.fieldSlaPolicy.update({ where: { id }, data });
      await audit(tx, staff.id, "policy_updated", id);
      return { ok: true as const, id };
    }
    const made = crypto.randomUUID();
    await tx.fieldSlaPolicy.create({ data: { id: made, ...data } });
    await audit(tx, staff.id, "policy_created", made);
    return { ok: true as const, id: made };
  });
}

export async function setSlaPolicyActive(staff: Staff, id: string, active: boolean): Promise<Verdict> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  return prisma.$transaction(async (tx) => {
    const changed = await tx.fieldSlaPolicy.updateMany({ where: { id }, data: { active } });
    if (changed.count === 0) return no("That SLA policy could not be found.");
    await audit(tx, staff.id, active ? "policy_activated" : "policy_deactivated", id);
    return OK;
  });
}

const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/** Choose the most specific active SLA policy matching a work order/job context. */
export async function matchSlaPolicyFor(tx: Prisma.TransactionClient | typeof prisma, context: {
  country?: string | null; partnerOrganisationId?: string | null; serviceCategory?: string | null; serviceLevel?: string | null;
}) {
  const country = (context.country ?? "GB").toUpperCase();
  const policies = await tx.fieldSlaPolicy.findMany({ where: { active: true, country }, orderBy: { name: "asc" } });
  const matches = policies.filter((p) => {
    if (p.serviceLevel !== null && !same(p.serviceLevel, context.serviceLevel)) return false;
    if (p.partnerOrganisationId !== null && p.partnerOrganisationId !== (context.partnerOrganisationId ?? null)) return false;
    if (p.serviceCategory !== null && !same(p.serviceCategory, context.serviceCategory)) return false;
    return true;
  });
  const score = (p: (typeof matches)[number]) => Number(p.serviceLevel !== null) + Number(p.partnerOrganisationId !== null) + Number(p.serviceCategory !== null);
  matches.sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
  return matches[0] ?? null;
}

export async function applySlaPolicyTx(tx: Tx, actorId: string, job: { id: string; createdAt: Date; startsAt: Date }, policy: SlaPolicyInput & { id?: string | null; name: string }) {
  const facts = factsOf(policy);
  const deadlines = slaDeadlines(job, facts);
  const existing = await tx.fieldJobSla.findUnique({ where: { jobId: job.id }, select: { id: true } });
  const data = {
    policyId: policy.id ?? null, policyName: policy.name, ...facts, ...deadlines, pausedAt: null,
  };
  if (existing) await tx.fieldJobSla.update({ where: { id: existing.id }, data });
  else await tx.fieldJobSla.create({ data: { id: crypto.randomUUID(), jobId: job.id, ...data } });
  await audit(tx, actorId, "job_policy_applied", job.id, { policy: policy.name });
  return deadlines;
}

export async function applySlaPolicy(staff: Staff, jobId: string, policyId: string): Promise<Verdict> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "public"."FieldJob" WHERE "id" = ${jobId} FOR UPDATE`;
    const job = await tx.fieldJob.findUnique({ where: { id: jobId }, select: { id: true, status: true, createdAt: true, startsAt: true } });
    if (!job) return no("That job could not be found.");
    if (job.status !== "draft") return no("The SLA policy is fixed once the job has been offered.");
    const policy = await tx.fieldSlaPolicy.findUnique({ where: { id: policyId } });
    if (!policy) return no("That SLA policy could not be found.");
    if (!policy.active) return no("That SLA policy is not active.");
    await applySlaPolicyTx(tx, staff.id, job, policy);
    return OK;
  });
}

/** Recalculate a draft job's deadlines if its start time changes. */
export async function refreshSlaForJobTx(tx: Tx, job: { id: string; createdAt: Date; startsAt: Date; status: string }) {
  if (job.status !== "draft") return;
  const row = await tx.fieldJobSla.findUnique({ where: { jobId: job.id } });
  if (!row) return;
  if (row.pausedAt) return;
  const deadlines = slaDeadlines(job, factsOf(row));
  await tx.fieldJobSla.update({ where: { id: row.id }, data: deadlines });
}

export async function pauseSlaTx(tx: Tx, jobId: string, now: Date) {
  await tx.fieldJobSla.updateMany({ where: { jobId, pausedAt: null }, data: { pausedAt: now } });
}

export async function resumeSlaTx(tx: Tx, jobId: string, now: Date) {
  const row = await tx.fieldJobSla.findUnique({ where: { jobId } });
  if (!row?.pausedAt) return;
  const pauseMs = Math.max(0, now.getTime() - row.pausedAt.getTime());
  if (pauseMs === 0) { await tx.fieldJobSla.update({ where: { jobId }, data: { pausedAt: null } }); return; }
  const events = await tx.fieldJobEvent.findMany({ where: { jobId }, orderBy: { createdAt: "asc" }, select: { kind: true, toStatus: true, createdAt: true } });
  const met = milestonesFromEvents(events);
  const shift = (d: Date) => new Date(d.getTime() + pauseMs);
  const shiftIfOpen = (d: Date, metAt: Date | null) => (metAt ? d : shift(d));
  await tx.fieldJobSla.update({
    where: { jobId },
    data: {
      acknowledgeDueAt: shiftIfOpen(row.acknowledgeDueAt, met.acknowledgedAt),
      acceptDueAt: shiftIfOpen(row.acceptDueAt, met.acceptedAt),
      arriveDueAt: shiftIfOpen(row.arriveDueAt, met.arrivedAt),
      restoreDueAt: shiftIfOpen(row.restoreDueAt, met.restoredAt),
      resolveDueAt: shiftIfOpen(row.resolveDueAt, met.resolvedAt),
      pausedAt: null,
    },
  });
}

type SlaEvent = { kind: string; toStatus: string; createdAt: Date };

export function milestonesFromEvents(events: SlaEvent[]): SlaMilestones {
  const sorted = [...events].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const first = (pred: (e: SlaEvent) => boolean) => sorted.find(pred)?.createdAt ?? null;
  const ack = first((e) => e.kind === "offered") ?? first((e) => e.kind === "accepted");
  return {
    acknowledgedAt: ack,
    acceptedAt: first((e) => e.kind === "accepted"),
    arrivedAt: first((e) => e.kind === "progress" && e.toStatus === "on_site"),
    restoredAt: first((e) => e.kind === "progress" && e.toStatus === "work_done"),
    resolvedAt: first((e) => e.kind === "completed" && e.toStatus === "completed"),
  };
}

export type JobSlaRow = Prisma.FieldJobSlaGetPayload<object>;

export function slaStatusForRow(row: JobSlaRow, events: SlaEvent[], now = new Date()) {
  const milestones = milestonesFromEvents(events);
  const deadlines = {
    acknowledgeDueAt: row.acknowledgeDueAt, acceptDueAt: row.acceptDueAt, arriveDueAt: row.arriveDueAt,
    restoreDueAt: row.restoreDueAt, resolveDueAt: row.resolveDueAt,
  };
  // While on hold the clock is frozen: status is assessed at the pause instant.
  const assessedAt = row.pausedAt ?? now;
  return { policyName: row.policyName, pausedAt: row.pausedAt, milestones, deadlineRow: row, ...slaSnapshot(deadlines, milestones, assessedAt, row.escalationMinutes) };
}

export async function slaStatusesForJobs(jobIds: string[], now = new Date()) {
  const map = new Map<string, ReturnType<typeof slaStatusForRow>>();
  if (jobIds.length === 0) return map;
  const [rows, events] = await Promise.all([
    prisma.fieldJobSla.findMany({ where: { jobId: { in: jobIds } } }),
    prisma.fieldJobEvent.findMany({ where: { jobId: { in: jobIds } }, orderBy: { createdAt: "asc" }, select: { jobId: true, kind: true, toStatus: true, createdAt: true } }),
  ]);
  const eventMap = new Map<string, SlaEvent[]>();
  for (const e of events) { const list = eventMap.get(e.jobId) ?? []; list.push(e); eventMap.set(e.jobId, list); }
  for (const row of rows) map.set(row.jobId, slaStatusForRow(row, eventMap.get(row.jobId) ?? [], now));
  return map;
}

export async function jobSlaStatus(jobId: string, now = new Date()) {
  const rows = await slaStatusesForJobs([jobId], now);
  return rows.get(jobId) ?? null;
}

export { FACT_KEYS };
