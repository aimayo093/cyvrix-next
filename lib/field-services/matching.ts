import "server-only";
import crypto from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";
import type { Staff } from "./jobs";
import { readAvailability, type Verdict } from "./core";
import { VISIT_STATUSES } from "./jobs-core";
import {
  DEFAULT_MATCHING_WEIGHTS, matchingWeightProblems, rankCandidates, type MatchCandidate, type MatchJob,
  type MatchResult, type MatchingWeights,
} from "./matching-core";

type Tx = Prisma.TransactionClient;
const OK: Verdict = { ok: true };
const no = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const REFUSED = no("Only an administrator can manage matching weights.");

const audit = (tx: Tx, userId: string, action: string, entityId: string, metadata: Record<string, string | number> = {}) =>
  tx.auditLog.create({ data: { id: crypto.randomUUID(), userId, action: `field_matching.${action}`, entityType: "FieldMatchingSetting", entityId, metadata } });

export async function getMatchingWeights(tx?: Tx): Promise<MatchingWeights> {
  const db = tx ?? prisma;
  const row = await db.fieldMatchingSetting.findUnique({ where: { id: "default" } });
  return row ? {
    skillWeightBp: row.skillWeightBp, geographicWeightBp: row.geographicWeightBp,
    availabilityWeightBp: row.availabilityWeightBp, qualityWeightBp: row.qualityWeightBp, commercialWeightBp: row.commercialWeightBp,
  } : DEFAULT_MATCHING_WEIGHTS;
}

export async function saveMatchingWeights(staff: Staff, input: MatchingWeights): Promise<Verdict> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  const problems = matchingWeightProblems(input);
  if (problems.length) return no(problems[0]);
  return prisma.$transaction(async (tx) => {
    await tx.fieldMatchingSetting.upsert({
      where: { id: "default" },
      create: { id: "default", ...input, updatedById: staff.id },
      update: { ...input, updatedById: staff.id, updatedAt: new Date() },
    });
    await audit(tx, staff.id, "weights_updated", "default");
    return OK;
  });
}

export type RankedCandidate = MatchResult & {
  town: string | null;
  postcodeDistrict: string | null;
  travelRadiusMiles: number | null;
  expectedHourlyPence: number | null;
  expectedDailyPence: number | null;
  sameArea: boolean;
};

/** Real approved engineers, filtered by absolute eligibility and scored with the configured weights. */
export async function rankedCandidatesFor(job: MatchJob): Promise<{ weights: MatchingWeights; candidates: RankedCandidate[] }> {
  const weights = await getMatchingWeights();
  const rows = await prisma.engineerProfile.findMany({
    where: { status: "approved" },
    orderBy: { User: { name: "asc" } },
    take: 500,
    select: {
      id: true, status: true, town: true, postcodeDistrict: true, travelRadiusMiles: true, availability: true,
      expectedHourlyPence: true, expectedDailyPence: true,
      User: { select: { name: true, email: true, active: true } },
      Skill: { where: { verifiedAt: { not: null } }, select: { skillId: true, level: true } },
      Job: {
        where: { status: { in: [...VISIT_STATUSES] } },
        select: { startsAt: true, durationMinutes: true, Assignment: { select: { profileId: true, status: true } } },
      },
      Assignment: { where: { status: { in: [...VISIT_STATUSES] } }, select: { Job: { select: { startsAt: true, durationMinutes: true } } } },
    },
  });
  const ids = rows.map((r) => r.id);
  const [completedAssignments, legacyCompleted, returned] = ids.length === 0 ? [[], [], []] : await Promise.all([
    prisma.fieldJobAssignment.groupBy({ by: ["profileId"], where: { profileId: { in: ids }, status: "completed" }, _count: true }),
    prisma.fieldJob.groupBy({ by: ["engineerId"], where: { engineerId: { in: ids }, status: "completed", Assignment: { none: {} } }, _count: true }),
    prisma.fieldJobReport.groupBy({ by: ["profileId"], where: { profileId: { in: ids }, status: "returned" }, _count: true }),
  ]);
  const completedMap = new Map<string, number>();
  for (const c of completedAssignments) if (c.profileId) completedMap.set(c.profileId, (completedMap.get(c.profileId) ?? 0) + c._count);
  for (const c of legacyCompleted) if (c.engineerId) completedMap.set(c.engineerId, (completedMap.get(c.engineerId) ?? 0) + c._count);
  const returnedMap = new Map(returned.map((r) => [r.profileId, r._count]));
  const area = (district: string | null) => /^[A-Z]+/.exec(district ?? "")?.[0] ?? null;
  const candidates: MatchCandidate[] = rows.map((r) => ({
    id: r.id,
    name: r.User.name?.trim() || r.User.email,
    status: r.status,
    active: r.User.active,
    accepting: readAvailability(r.availability).accepting,
    verifiedSkillIds: r.Skill.map((s) => s.skillId),
    skillLevels: Object.fromEntries(r.Skill.map((s) => [s.skillId, s.level])),
    availability: r.availability,
    // Compatibility engineerId links only count when the job has no assignments;
    // otherwise that engineer's active assignment supplies the visit slot.
    visits: [
      ...r.Job.filter((j) => j.Assignment.length === 0).map(({ startsAt, durationMinutes }) => ({ startsAt, durationMinutes })),
      ...r.Assignment.map((a) => a.Job),
    ],
    town: r.town,
    postcodeDistrict: r.postcodeDistrict,
    travelRadiusMiles: r.travelRadiusMiles,
    expectedHourlyPence: r.expectedHourlyPence,
    expectedDailyPence: r.expectedDailyPence,
    completedJobs: completedMap.get(r.id) ?? 0,
    returnedReports: returnedMap.get(r.id) ?? 0,
  }));
  const ranked = rankCandidates(job, candidates, weights);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    weights,
    candidates: ranked.map((r) => {
      const row = byId.get(r.id)!;
      return {
        ...r,
        town: row.town, postcodeDistrict: row.postcodeDistrict, travelRadiusMiles: row.travelRadiusMiles,
        expectedHourlyPence: row.expectedHourlyPence, expectedDailyPence: row.expectedDailyPence,
        sameArea: area(row.postcodeDistrict) === area(job.postcodeDistrict),
      };
    }),
  };
}
