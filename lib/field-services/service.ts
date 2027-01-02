import "server-only";
import crypto from "node:crypto";
import { Prisma } from "@/generated/prisma";
import { hashPassword } from "@/lib/password";
import { prisma } from "@/lib/prisma";
import { ENGINEER_DOCUMENTS_BUCKET, removeDocument } from "@/lib/procurement/storage";
import { canReviewEngineers } from "@/lib/roles";
import type { UserRole } from "@/generated/prisma";
import {
  agreementFacts,
  APPLICATION_RETENTION_MONTHS,
  approvalProblems,
  canEditApplication,
  canEditAvailability,
  checkMove,
  CLOSED_STATUSES,
  deletionDue,
  INTERVIEW_MODES,
  leaveProblems,
  MAX_REFERENCES,
  readAvailability,
  STATUS_LABEL,
  submissionProblems,
  UNCONFIRMED_RETENTION_MS,
  UNFINISHED_STATUSES,
  type ActorKind,
  type AgreementFact,
  type Availability,
  type DocumentKindKey,
  type EngineerStatus,
  type InterviewMode,
  type LeavePeriod,
  type SkillLevel,
  type Verdict,
} from "./core";
import { EMAILED_STATUSES } from "./emails";
import { HELD_STATUSES, jobReference } from "./jobs-core";
import { queueEmail, queueWelcome } from "./outbox";
import { pushPrefsFromEnabled } from "./push-core";

/**
 * Field services operations. Each takes who is acting and checks what they may
 * do here, not only in the page that calls it.
 */

type Tx = Prisma.TransactionClient;
export const MAX_DOCUMENTS = 20;
export const MAX_CERTIFICATIONS = 30;

async function audit(tx: Tx, userId: string | null, action: string, entityId: string, metadata: Record<string, unknown> = {}, entityType = "EngineerProfile") {
  await tx.auditLog.create({
    data: { id: crypto.randomUUID(), userId, action, entityType, entityId, metadata: metadata as Prisma.InputJsonValue },
  });
}

/** One change to a record at a time: an approval cannot race an edit to what is being approved. */
async function lockProfile(tx: Tx, where: { id: string } | { userId: string }) {
  if ("id" in where) await tx.$queryRaw`SELECT 1 FROM "public"."EngineerProfile" WHERE "id" = ${where.id} FOR UPDATE`;
  else await tx.$queryRaw`SELECT 1 FROM "public"."EngineerProfile" WHERE "userId" = ${where.userId} FOR UPDATE`;
  return tx.engineerProfile.findUnique({
    where: "id" in where ? { id: where.id } : { userId: where.userId },
    include: {
      User: { select: { id: true, email: true, name: true, emailVerified: true, active: true } },
      Skill: true,
      Document: true,
      Certification: true,
      Reference: true,
      AgreementAcceptance: { select: { agreementId: true } },
    },
  });
}
type Locked = NonNullable<Awaited<ReturnType<typeof lockProfile>>>;

async function applicationFacts(tx: Tx, p: Locked) {
  const published = await tx.engineerAgreement.findMany({
    where: { status: "published" },
    orderBy: [{ key: "asc" }, { version: "desc" }],
    select: { id: true, key: true, title: true, version: true, required: true },
  });
  const agreements: AgreementFact[] = agreementFacts(published, p.AgreementAcceptance.map((a) => a.agreementId));
  return {
    ...p,
    skills: p.Skill,
    documents: p.Document,
    certifications: p.Certification,
    references: p.Reference,
    agreements,
  };
}
const NOT_FOUND: Verdict = { ok: false, reason: "That engineer record could not be found." };
const CLOSED: Verdict = { ok: false, reason: "This part cannot be changed at the moment. If something is wrong, write to support@cyvrix.co.uk." };

async function recordMove(
  tx: Tx,
  p: Locked,
  to: EngineerStatus,
  by: ActorKind,
  actorId: string | null,
  reason?: string | null,
  internalNote?: string | null
) {
  const now = new Date();
  const historyId = crypto.randomUUID();
  await tx.engineerProfile.update({
    where: { id: p.id },
    data: { status: to, statusChangedAt: now, ...(to === "submitted" ? { submittedAt: now } : {}) },
  });
  await tx.engineerStatusHistory.create({
    data: {
      id: historyId,
      profileId: p.id,
      fromStatus: p.status,
      toStatus: to,
      reason: reason?.trim() || null,
      internalNote: internalNote?.trim() || null,
      actorId,
      actorKind: by,
    },
  });
  // The reason stays on the history row; the audit log records that there was one.
  await audit(tx, actorId, "engineer.status_changed", p.id, { from: p.status, to, by, hasReason: Boolean(reason?.trim()) });
  if (EMAILED_STATUSES.includes(to)) {
    await queueEmail(tx, { dedupeKey: `status:${historyId}`, kind: "status_update", userId: p.userId, payload: { historyId } });
  }
}

// ── Registration ───────────────────────────────────────────────────────────

export type Registration = { name: string; email: string; phone: string; password: string; privacyVersionHash: string };

/**
 * Creates the account, or, when the address already has one, owes that address
 * an email saying so. The caller shows the same page either way, so the form
 * cannot be used to find out who has an account.
 */
export async function registerEngineer(input: Registration, now = new Date()): Promise<"created" | "exists"> {
  const email = input.email.trim().toLowerCase();
  // Hashed before the lookup, so both outcomes take about as long.
  const passwordHash = hashPassword(input.password);
  const find = () => prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true, active: true } });

  let holder = await find();
  if (!holder) {
    const userId = crypto.randomUUID();
    const profileId = crypto.randomUUID();
    try {
      await prisma.$transaction(async (tx) => {
        await tx.user.create({ data: { id: userId, email, name: input.name, passwordHash, role: "ENGINEER", updatedAt: now } });
        await tx.engineerProfile.create({
          data: { id: profileId, userId, phone: input.phone, privacyAcceptedAt: now, privacyVersionHash: input.privacyVersionHash },
        });
        await tx.engineerStatusHistory.create({
          data: { id: crypto.randomUUID(), profileId, toStatus: "email_pending", actorKind: "engineer", actorId: userId },
        });
        await queueWelcome(tx, userId, now);
        await audit(tx, userId, "engineer.registered", profileId);
      });
      return "created";
    } catch (error) {
      // Two submissions at once: the second finds the address taken.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
      holder = await find();
    }
  }
  // At most one such email a day, so the form cannot be used to flood someone.
  if (holder?.active) {
    await queueEmail(prisma, {
      dedupeKey: `account_exists:${holder.id}:${now.toISOString().slice(0, 10)}`,
      kind: "account_exists",
      userId: holder.id,
      dueAt: now,
    });
  }
  return "exists";
}

/** Once the address is confirmed the application opens. Called whenever the engineer arrives. */
export async function openConfirmedApplication(userId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const p = await lockProfile(tx, { userId });
    if (p?.status === "email_pending" && p.User.emailVerified) await recordMove(tx, p, "draft", "system", null);
  });
}

/** Deletes registrations nobody confirmed. Returns how many. */
export async function purgeUnconfirmed(now = new Date(), retentionDays = Math.round(UNCONFIRMED_RETENTION_MS / (24 * 3_600_000))): Promise<number> {
  const unconfirmed = { role: "ENGINEER", emailVerified: null, EngineerProfile: { status: "email_pending" } } as const;
  const stale = await prisma.user.findMany({
    where: { ...unconfirmed, createdAt: { lt: new Date(now.getTime() - retentionDays * 24 * 3_600_000) } },
    select: { id: true, EngineerProfile: { select: { id: true } } },
    take: 200,
  });
  if (stale.length === 0) return 0;
  const profileIds = stale.map((u) => u.EngineerProfile?.id).filter((id): id is string => Boolean(id));
  return prisma.$transaction(async (tx) => {
    // Recheck holds under the transaction before deleting anything.
    const active = await tx.fieldLegalHold.findMany({
      where: {
        releasedAt: null,
        OR: [
          { scope: "global" },
          ...(profileIds.length ? [{ scope: "engineer", targetId: { in: profileIds } }] : []),
        ],
      },
      select: { scope: true, targetId: true },
    });
    if (active.some((h) => h.scope === "global")) return 0;
    const held = new Set(active.filter((h) => h.scope === "engineer").map((h) => h.targetId));
    const ids = stale.filter((u) => !u.EngineerProfile || !held.has(u.EngineerProfile.id)).map((u) => u.id);
    if (ids.length === 0) return 0;
    await tx.verificationToken.deleteMany({ where: { userId: { in: ids } } });
    // Checked again in the delete: someone may have confirmed a moment ago.
    const deleted = await tx.user.deleteMany({ where: { ...unconfirmed, id: { in: ids } } });
    return deleted.count;
  });
}

/**
 * Deletes applications kept for their full time (deletionDue): the files, then
 * the account with everything on it. Each is checked again under its lock, so
 * one reopened a moment ago stays. If a file cannot be deleted the record stays
 * too, still naming it, and the next run tries again. An account we still owe
 * money to waits until it is paid. Job records, reports, payments and messages
 * about the job stay, with the name: they are business records
 * (docs/field-services/01-assessment.md). The general conversation goes with the
 * account through the database trigger.
 */
export async function purgeFinished(
  options: { now?: Date; stopAt?: number; remove?: typeof removeDocument; retentionMonths?: number } = {}
): Promise<{ deleted: number; failed: number }> {
  const now = options.now ?? new Date();
  const remove = options.remove ?? removeDocument;
  const retentionMonths = options.retentionMonths ?? APPLICATION_RETENTION_MONTHS;
  const result = { deleted: 0, failed: 0 };
  // A rough first pass; deletionDue decides. Nothing younger than one month less than the retention period can be due.
  const before = new Date(now.getTime() - Math.max(0, retentionMonths * 30 - 30) * 24 * 3_600_000);
  const candidates = await prisma.engineerProfile.findMany({
    where: {
      User: { role: "ENGINEER" },
      Earning: { none: { status: "owed" } },
      Expense: { none: { status: "claimed" } },
      Assignment: { none: { status: { in: [...HELD_STATUSES] } } },
      OR: [
        { status: { in: [...UNFINISHED_STATUSES] }, updatedAt: { lt: before } },
        { status: { in: [...CLOSED_STATUSES] }, History: { some: { toStatus: { in: [...CLOSED_STATUSES] }, createdAt: { lt: before } } } },
      ],
    },
    select: { id: true },
  });
  for (const { id } of candidates) {
    if (options.stopAt && Date.now() > options.stopAt) break;
    try {
      const gone = await prisma.$transaction(
        async (tx) => {
          const p = await lockProfile(tx, { id });
          if (!p) return false;
          const held = await tx.fieldLegalHold.findFirst({
            where: { releasedAt: null, OR: [{ scope: "global" }, { scope: "engineer", targetId: id }] },
            select: { id: true },
          });
          if (held) return false;
          const history = await tx.engineerStatusHistory.findMany({ where: { profileId: id }, select: { toStatus: true, createdAt: true } });
          const due = deletionDue({ ...p, history }, retentionMonths);
          if (!due || due > now) return false;
          const removed = await Promise.all(p.Document.map((d) => remove(d.storagePath, ENGINEER_DOCUMENTS_BUCKET)));
          if (removed.includes(false)) throw new Error("file not deleted");
          await tx.verificationToken.deleteMany({ where: { userId: p.userId } });
          await tx.user.delete({ where: { id: p.userId } });
          await audit(tx, null, "engineer.deleted_after_retention", id, { status: p.status, documents: p.Document.length });
          return true;
        },
        { timeout: 10_000 }
      );
      if (gone) result.deleted += 1;
    } catch (error) {
      result.failed += 1;
      console.error("[field-services] retention deletion failed", { profileId: id, error: error instanceof Error ? error.name : "error" });
    }
  }
  return result;
}

// ── The engineer's own application ─────────────────────────────────────────

export type ProfessionalInput = { professionalTitle: string; yearsExperience: number; summary: string };
export type TermsInput = {
  engagementPreference: string;
  expectedHourlyPence: number | null;
  expectedDailyPence: number | null;
  vatRegistered: boolean;
  businessName: string | null;
  companyNumber: string | null;
};
export type CoverageInput = {
  town: string;
  postcodeDistrict: string;
  travelRadiusMiles: number;
  ownTransport: boolean;
  overnightTravel: boolean;
  availability: Omit<Availability, "accepting" | "leave">;
};

async function editOwn(
  userId: string,
  allowed: (status: string) => boolean,
  change: (tx: Tx, p: Locked) => Promise<Verdict | void>
): Promise<Verdict> {
  return prisma.$transaction(async (tx) => {
    const p = await lockProfile(tx, { userId });
    if (!p) return NOT_FOUND;
    if (!allowed(p.status)) return CLOSED;
    const verdict = (await change(tx, p)) ?? { ok: true };
    // Skills, certifications and documents are rows of their own. An unfinished
    // application is kept for a time after its last change, so they count as one.
    if (verdict.ok) await tx.engineerProfile.update({ where: { id: p.id }, data: { updatedAt: new Date() } });
    return verdict;
  });
}

export const saveProfessional = (userId: string, data: ProfessionalInput) =>
  editOwn(userId, canEditApplication, async (tx, p) => void (await tx.engineerProfile.update({ where: { id: p.id }, data })));

export const saveTerms = (userId: string, data: TermsInput) =>
  editOwn(userId, canEditApplication, async (tx, p) => void (await tx.engineerProfile.update({ where: { id: p.id }, data })));

export const saveCoverage = (userId: string, data: CoverageInput) =>
  editOwn(userId, canEditAvailability, async (tx, p) => {
    // The weekly form does not show the accepting switch or leave periods; keep both.
    const current = readAvailability(p.availability);
    const availability: Availability = { ...data.availability, accepting: current.accepting, leave: current.leave };
    await tx.engineerProfile.update({ where: { id: p.id }, data: { ...data, availability } });
  });

/** Add a one-off leave period. Expired periods are dropped so they do not use up the list or clutter the schedule. */
export async function addLeave(userId: string, input: { from: string; to: string; note: string | null }): Promise<Verdict> {
  return editOwn(userId, canEditAvailability, async (tx, p) => {
    const now = new Date();
    const current = readAvailability(p.availability);
    const active = current.leave.filter((period) => Date.parse(period.to) > now.getTime());
    const note = input.note?.trim() ? input.note.trim().slice(0, 120) : null;
    const problem = leaveProblems(input.from, input.to, note, active.length, now);
    if (problem) return { ok: false, reason: problem };
    const next: LeavePeriod = { id: crypto.randomUUID(), from: new Date(input.from).toISOString(), to: new Date(input.to).toISOString(), note };
    const leave = [...active, next].sort((a, b) => a.from.localeCompare(b.from));
    await tx.engineerProfile.update({ where: { id: p.id }, data: { availability: { ...(p.availability as Prisma.JsonObject), leave } } });
    await audit(tx, userId, "engineer.leave_added", p.id, { leaveId: next.id, from: next.from, to: next.to });
  });
}

export async function removeLeave(userId: string, id: string): Promise<Verdict> {
  return editOwn(userId, canEditAvailability, async (tx, p) => {
    const current = readAvailability(p.availability);
    const kept = current.leave.filter((period) => period.id !== id);
    if (kept.length === current.leave.length) return { ok: false, reason: "That leave period could not be found." };
    await tx.engineerProfile.update({ where: { id: p.id }, data: { availability: { ...(p.availability as Prisma.JsonObject), leave: kept } } });
    await audit(tx, userId, "engineer.leave_removed", p.id, { leaveId: id });
  });
}

/** Save which categories of phone notification the engineer wants. Emails still cover every category. */
export async function savePushPrefs(userId: string, enabled: string[]): Promise<Verdict> {
  return editOwn(userId, () => true, async (tx, p) => {
    const prefs = pushPrefsFromEnabled(enabled);
    await tx.engineerProfile.update({ where: { id: p.id }, data: { pushPrefs: prefs as Prisma.InputJsonValue } });
    await audit(tx, userId, "engineer.notification_prefs_updated", p.id, { categories: Object.entries(prefs).filter(([, on]) => on).map(([key]) => key).join(",") });
  });
}

/** The "available for work" switch on the app's home page. */
export const setAccepting = (userId: string, accepting: boolean) =>
  editOwn(userId, canEditAvailability, async (tx, p) => {
    await tx.engineerProfile.update({ where: { id: p.id }, data: { availability: { ...(p.availability as Prisma.JsonObject), accepting } } });
  });

/** Replaces the skill list. A skill kept at the same level keeps its verification; a changed one is declared again. */
export const saveSkills = (userId: string, skills: { skillId: string; level: SkillLevel }[]) =>
  editOwn(userId, canEditApplication, async (tx, p): Promise<Verdict | void> => {
    const wanted = new Map(skills.map((s) => [s.skillId, s.level]));
    const held = new Map(p.Skill.map((s) => [s.skillId, s]));
    const fresh = [...wanted.keys()].filter((id) => !held.has(id));
    // A retired skill can stay on a record that already has it, but cannot be added.
    const known = await tx.skillCatalogueItem.count({ where: { id: { in: fresh }, active: true } });
    if (known !== fresh.length) return { ok: false, reason: "One of those skills is no longer offered. Reload the page and try again." };
    await tx.engineerSkill.deleteMany({ where: { profileId: p.id, skillId: { notIn: [...wanted.keys()] } } });
    for (const [skillId, level] of wanted) {
      const current = held.get(skillId);
      if (!current) {
        await tx.engineerSkill.create({ data: { id: crypto.randomUUID(), profileId: p.id, skillId, level } });
      } else if (current.level !== level) {
        await tx.engineerSkill.update({ where: { id: current.id }, data: { level, verifiedAt: null, verifiedById: null, verifiedHow: null } });
      }
    }
  });

export type CertificationInput = { name: string; issuer: string; reference: string | null; issuedOn: Date | null; expiresOn: Date | null };

export const addCertification = (userId: string, data: CertificationInput) =>
  editOwn(userId, canEditApplication, async (tx, p): Promise<Verdict | void> => {
    if (p.Certification.length >= MAX_CERTIFICATIONS) return { ok: false, reason: `You can list up to ${MAX_CERTIFICATIONS} certifications.` };
    await tx.engineerCertification.create({ data: { id: crypto.randomUUID(), profileId: p.id, ...data } });
  });

export const removeCertification = (userId: string, id: string) =>
  editOwn(userId, canEditApplication, async (tx, p): Promise<Verdict | void> => {
    const gone = await tx.engineerCertification.deleteMany({ where: { id, profileId: p.id } });
    if (gone.count === 0) return { ok: false, reason: "That certification could not be found." };
  });

// ── References ──────────────────────────────────────────────────────────────

export type ReferenceInput = {
  name: string;
  organisation: string;
  relationship: string;
  email: string | null;
  phone: string | null;
};

export const addReference = (userId: string, data: ReferenceInput) =>
  editOwn(userId, canEditApplication, async (tx, p): Promise<Verdict | void> => {
    if (p.Reference.length >= MAX_REFERENCES) return { ok: false, reason: `You can list up to ${MAX_REFERENCES} references.` };
    await tx.engineerReference.create({ data: { id: crypto.randomUUID(), profileId: p.id, ...data } });
    await audit(tx, userId, "engineer.reference_added", p.id, { organisation: data.organisation });
  });

export const removeReference = (userId: string, id: string) =>
  editOwn(userId, canEditApplication, async (tx, p): Promise<Verdict | void> => {
    const ref = p.Reference.find((r) => r.id === id);
    if (!ref) return { ok: false, reason: "That reference could not be found." };
    if (ref.status !== "declared") {
      return { ok: false, reason: "References we have already checked stay on your record. Write to support@cyvrix.co.uk if one needs changing." };
    }
    await tx.engineerReference.delete({ where: { id } });
    await audit(tx, userId, "engineer.reference_removed", p.id, { referenceId: id });
  });

// ── Agreements ──────────────────────────────────────────────────────────────

export type AgreementDraftInput = { key: string; title: string; body: string; required: boolean };

const agreementKey = (raw: string, title: string) => {
  const given = raw.trim().toLowerCase();
  if (given) return /^[a-z][a-z0-9_]{1,60}$/.test(given) ? given : null;
  const derived = title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
  return /^[a-z][a-z0-9_]{1,60}$/.test(derived) ? derived : null;
};

export async function createAgreementDraft(reviewer: Reviewer, input: AgreementDraftInput): Promise<Verdict> {
  if (!canReviewEngineers(reviewer.role)) return REFUSED;
  const key = agreementKey(input.key, input.title);
  const title = input.title.trim();
  const body = input.body.trim();
  if (!key) return { ok: false, reason: "Give the agreement a key of lowercase letters, numbers or underscores (2 to 61 characters), or a title that makes one." };
  if (title.length < 3) return { ok: false, reason: "Give the agreement a title." };
  if (body.length < 20) return { ok: false, reason: "The agreement wording is too short. Paste the full text (at least 20 characters)." };
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    // Serialise version allocation per agreement key across concurrent drafts.
    await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${key}))) AS _lock`;
    const latest = await tx.engineerAgreement.findFirst({ where: { key }, orderBy: { version: "desc" }, select: { version: true } });
    const version = (latest?.version ?? 0) + 1;
    const id = crypto.randomUUID();
    await tx.engineerAgreement.create({
      data: { id, key, title, body, version, required: input.required, createdById: reviewer.id },
    });
    await audit(tx, reviewer.id, "agreement.draft_created", id, { key, version, required: input.required }, "EngineerAgreement");
    return { ok: true };
  });
}

export async function updateAgreementDraft(reviewer: Reviewer, id: string, input: { title: string; body: string; required: boolean }): Promise<Verdict> {
  if (!canReviewEngineers(reviewer.role)) return REFUSED;
  const title = input.title.trim();
  const body = input.body.trim();
  if (title.length < 3) return { ok: false, reason: "Give the agreement a title." };
  if (body.length < 20) return { ok: false, reason: "The agreement wording is too short. Paste the full text (at least 20 characters)." };
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    const agreement = await tx.engineerAgreement.findFirst({ where: { id, status: "draft" }, select: { id: true } });
    if (!agreement) return { ok: false, reason: "Only draft agreements can be edited. Create a new version instead." };
    await tx.engineerAgreement.update({ where: { id }, data: { title, body, required: input.required } });
    await audit(tx, reviewer.id, "agreement.draft_updated", id, { required: input.required }, "EngineerAgreement");
    return { ok: true };
  });
}

export async function publishAgreement(reviewer: Reviewer, id: string): Promise<Verdict> {
  if (!canReviewEngineers(reviewer.role)) return REFUSED;
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    const agreement = await tx.engineerAgreement.findFirst({ where: { id }, select: { id: true, key: true, status: true, title: true, body: true } });
    if (!agreement) return { ok: false, reason: "That agreement could not be found." };
    if (agreement.status !== "draft") return { ok: false, reason: "Only a draft can be published." };
    if (agreement.title.trim().length < 3 || agreement.body.trim().length < 20) return { ok: false, reason: "Finish the title and wording before publishing." };
    await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${agreement.key}))) AS _lock`;
    const latest = await tx.engineerAgreement.findFirst({ where: { key: agreement.key }, orderBy: { version: "desc" }, select: { version: true } });
    if (latest && latest.version !== (await tx.engineerAgreement.findFirstOrThrow({ where: { id }, select: { version: true } })).version) {
      return { ok: false, reason: "A newer version exists for this agreement key. Publish the latest version instead." };
    }
    const now = new Date();
    await tx.engineerAgreement.updateMany({ where: { key: agreement.key, status: "published", id: { not: id } }, data: { status: "retired", retiredAt: now } });
    await tx.engineerAgreement.update({ where: { id }, data: { status: "published", publishedAt: now } });
    await audit(tx, reviewer.id, "agreement.published", id, { key: agreement.key }, "EngineerAgreement");
    return { ok: true };
  });
}

export async function retireAgreement(reviewer: Reviewer, id: string): Promise<Verdict> {
  if (!canReviewEngineers(reviewer.role)) return REFUSED;
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    const agreement = await tx.engineerAgreement.findFirst({ where: { id, status: "published" }, select: { id: true } });
    if (!agreement) return { ok: false, reason: "That published agreement could not be found." };
    await tx.engineerAgreement.update({ where: { id }, data: { status: "retired", retiredAt: new Date() } });
    await audit(tx, reviewer.id, "agreement.retired", id, {}, "EngineerAgreement");
    return { ok: true };
  });
}

export async function acceptAgreement(userId: string, agreementId: string): Promise<Verdict> {
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    const p = await lockProfile(tx, { userId });
    if (!p) return NOT_FOUND;
    if (!canEditAvailability(p.status)) return CLOSED;
    const agreement = await tx.engineerAgreement.findFirst({
      where: { id: agreementId, status: "published" },
      select: { id: true, key: true, title: true, version: true, body: true },
    });
    if (!agreement) return { ok: false, reason: "That agreement is no longer open for acceptance. Reload the page." };
    const already = await tx.engineerAgreementAcceptance.findFirst({ where: { profileId: p.id, agreementId }, select: { id: true } });
    if (already) return { ok: true };
    const acceptedByName = (p.User.name ?? "").trim() || p.User.email;
    await tx.engineerAgreementAcceptance.create({
      data: {
        id: crypto.randomUUID(),
        profileId: p.id,
        agreementId: agreement.id,
        agreementKey: agreement.key,
        title: agreement.title,
        version: agreement.version,
        bodyHash: crypto.createHash("sha256").update(agreement.body.trim()).digest("hex"),
        acceptedByName,
      },
    });
    await tx.engineerProfile.update({ where: { id: p.id }, data: { updatedAt: new Date() } });
    await audit(tx, userId, "engineer.agreement_accepted", p.id, { agreementId: agreement.id, key: agreement.key, version: agreement.version });
    return { ok: true };
  });
}

// ── Interviews ──────────────────────────────────────────────────────────────

export type InterviewInput = { startsAt: Date; durationMinutes: number; mode: string; details: string | null };

export async function proposeInterview(reviewer: Reviewer, profileId: string, input: InterviewInput): Promise<Verdict> {
  if (!canReviewEngineers(reviewer.role)) return REFUSED;
  if (Number.isNaN(input.startsAt.getTime()) || input.startsAt.getTime() <= Date.now()) {
    return { ok: false, reason: "Choose an interview time in the future." };
  }
  if (!Number.isInteger(input.durationMinutes) || input.durationMinutes < 15 || input.durationMinutes > 240) {
    return { ok: false, reason: "The interview can last between 15 and 240 minutes." };
  }
  if (!Object.hasOwn(INTERVIEW_MODES, input.mode)) return { ok: false, reason: "Choose phone, video or in person." };
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    const p = await lockProfile(tx, { id: profileId });
    if (!p) return NOT_FOUND;
    if (!canEditAvailability(p.status)) return { ok: false, reason: "That application is closed or not open yet." };
    const id = crypto.randomUUID();
    await tx.engineerInterview.create({
      data: {
        id,
        profileId: p.id,
        startsAt: input.startsAt,
        durationMinutes: input.durationMinutes,
        mode: input.mode as InterviewMode,
        details: input.details?.trim() || null,
        proposedById: reviewer.id,
      },
    });
    await queueEmail(tx, { dedupeKey: `interview_proposed:${id}`, kind: "interview_proposed", userId: p.userId, payload: { interviewId: id } });
    await audit(tx, reviewer.id, "engineer.interview_proposed", p.id, { interviewId: id, startsAt: input.startsAt.toISOString(), mode: input.mode });
    return { ok: true };
  });
}

export async function respondInterview(userId: string, interviewId: string, accept: boolean): Promise<Verdict> {
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    const p = await lockProfile(tx, { userId });
    if (!p) return NOT_FOUND;
    if (!canEditAvailability(p.status)) return CLOSED;
    const interview = await tx.engineerInterview.findFirst({ where: { id: interviewId, profileId: p.id } });
    if (!interview) return { ok: false, reason: "That interview could not be found." };
    if (interview.status !== "proposed") return { ok: false, reason: "That interview has already been answered or cancelled." };
    const now = new Date();
    if (accept && interview.startsAt.getTime() <= now.getTime()) {
      return { ok: false, reason: "That time has passed. Decline it and ask us for another time." };
    }
    if (accept) {
      await tx.engineerInterview.updateMany({
        where: { profileId: p.id, status: "proposed", id: { not: interview.id } },
        data: { status: "cancelled", cancelledAt: now, cancelReason: "Another time was chosen.", respondedAt: now },
      });
      await tx.engineerInterview.update({ where: { id: interview.id }, data: { status: "scheduled", respondedAt: now } });
      await queueEmail(tx, { dedupeKey: `interview_scheduled:${interview.id}`, kind: "interview_update", userId: p.userId, payload: { interviewId: interview.id, what: "scheduled" } });
    } else {
      await tx.engineerInterview.update({ where: { id: interview.id }, data: { status: "declined", respondedAt: now } });
    }
    await tx.engineerProfile.update({ where: { id: p.id }, data: { updatedAt: now } });
    await audit(tx, userId, accept ? "engineer.interview_accepted" : "engineer.interview_declined", p.id, { interviewId: interview.id });
    return { ok: true };
  });
}

export async function cancelInterview(reviewer: Reviewer, profileId: string, interviewId: string, reason: string | null): Promise<Verdict> {
  if (!canReviewEngineers(reviewer.role)) return REFUSED;
  if ((reason ?? "").trim().length < 5) return { ok: false, reason: "Say why the interview is cancelled. The engineer will see it." };
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    const p = await lockProfile(tx, { id: profileId });
    if (!p) return NOT_FOUND;
    const interview = await tx.engineerInterview.findFirst({ where: { id: interviewId, profileId: p.id } });
    if (!interview) return { ok: false, reason: "That interview could not be found." };
    if (interview.status !== "proposed" && interview.status !== "scheduled") {
      return { ok: false, reason: "Only a proposed or scheduled interview can be cancelled." };
    }
    await tx.engineerInterview.update({
      where: { id: interview.id },
      data: { status: "cancelled", cancelledAt: new Date(), cancelReason: reason!.trim() },
    });
    await queueEmail(tx, { dedupeKey: `interview_cancelled:${interview.id}`, kind: "interview_update", userId: p.userId, payload: { interviewId: interview.id, what: "cancelled" } });
    await audit(tx, reviewer.id, "engineer.interview_cancelled", p.id, { interviewId: interview.id });
    return { ok: true };
  });
}

export async function completeInterview(reviewer: Reviewer, profileId: string, interviewId: string, note: string): Promise<Verdict> {
  if (!canReviewEngineers(reviewer.role)) return REFUSED;
  if (note.trim().length < 5) return { ok: false, reason: "Record a short outcome note for the interview." };
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    const p = await lockProfile(tx, { id: profileId });
    if (!p) return NOT_FOUND;
    const interview = await tx.engineerInterview.findFirst({ where: { id: interviewId, profileId: p.id, status: "scheduled" } });
    if (!interview) return { ok: false, reason: "Only a scheduled interview can be marked complete." };
    await tx.engineerInterview.update({
      where: { id: interview.id },
      data: { status: "completed", completedAt: new Date(), outcomeNote: note.trim() },
    });
    await audit(tx, reviewer.id, "engineer.interview_completed", p.id, { interviewId: interview.id });
    return { ok: true };
  });
}

export type DocumentInput = {
  id: string;
  kind: DocumentKindKey;
  filename: string;
  storagePath: string;
  sha256: string;
  sizeBytes: number;
  scan: Record<string, unknown>;
  expiresOn: Date | null;
};

export const recordDocument = (userId: string, data: DocumentInput) =>
  editOwn(userId, canEditApplication, async (tx, p): Promise<Verdict | void> => {
    if (p.Document.length >= MAX_DOCUMENTS) return { ok: false, reason: `You can keep up to ${MAX_DOCUMENTS} documents. Remove one first.` };
    if (p.Document.some((d) => d.sha256 === data.sha256 && d.kind === data.kind && d.status !== "rejected")) {
      return { ok: false, reason: "You have already uploaded that file." };
    }
    await tx.engineerDocument.create({ data: { ...data, scan: data.scan as Prisma.InputJsonValue, profileId: p.id } });
    await audit(tx, userId, "engineer.document_uploaded", p.id, { documentId: data.id, kind: data.kind, sha256: data.sha256 });
  });

/**
 * An engineer may take back a document nobody has accepted. The file is
 * deleted first, under the record's lock, so it cannot be accepted meanwhile
 * and a failed deletion leaves the record saying it is still held. If the
 * record then fails to go, removing it again works: deleting a file that is
 * already gone succeeds.
 */
export const withdrawDocument = (userId: string, id: string, remove = removeDocument) =>
  editOwn(userId, canEditApplication, async (tx, p): Promise<Verdict | void> => {
    const doc = p.Document.find((d) => d.id === id);
    if (!doc) return { ok: false, reason: "That document could not be found." };
    if (doc.status === "accepted") {
      return { ok: false, reason: "That document has been accepted and stays on your record. Write to support@cyvrix.co.uk if it needs to be removed." };
    }
    if (!(await remove(doc.storagePath, ENGINEER_DOCUMENTS_BUCKET))) {
      return { ok: false, reason: "The file could not be deleted just now. Nothing was changed; try again." };
    }
    await tx.engineerDocument.delete({ where: { id } });
    await audit(tx, userId, "engineer.document_removed", p.id, { documentId: id, kind: doc.kind });
  });

export async function submitApplication(userId: string): Promise<Verdict> {
  return prisma.$transaction(async (tx) => {
    const p = await lockProfile(tx, { userId });
    if (!p) return NOT_FOUND;
    const move = checkMove(p.status, "submitted", "engineer");
    if (!move.ok) return move;
    const missing = submissionProblems(await applicationFacts(tx, p));
    if (missing.length) return { ok: false, reason: `Before you submit, add ${missing.join(", ")}.` };
    await recordMove(tx, p, "submitted", "engineer", userId);
    return { ok: true };
  });
}

export async function withdrawApplication(userId: string): Promise<Verdict> {
  return prisma.$transaction(async (tx) => {
    const p = await lockProfile(tx, { userId });
    if (!p) return NOT_FOUND;
    const move = checkMove(p.status, "archived", "engineer");
    if (!move.ok) return move;
    await recordMove(tx, p, "archived", "engineer", userId, "Withdrawn by the applicant.");
    return { ok: true };
  });
}

export async function setReminders(userId: string, off: boolean): Promise<void> {
  await prisma.engineerProfile.updateMany({ where: { userId }, data: { remindersOff: off } });
}

/** Records only what the browser reported, once, and never un-records it. */
export async function recordAppEvent(userId: string, event: "installed" | "standalone", now = new Date()): Promise<void> {
  if (event === "installed") {
    await prisma.engineerProfile.updateMany({ where: { userId, appInstalledAt: null }, data: { appInstalledAt: now } });
  } else {
    await prisma.engineerProfile.updateMany({ where: { userId, appStandaloneSeenAt: null }, data: { appStandaloneSeenAt: now } });
  }
}

// ── Review by CYVRIX staff ─────────────────────────────────────────────────

export type Reviewer = { id: string; role: UserRole };
const REFUSED: Verdict = { ok: false, reason: "Only an administrator can review engineers." };

async function review(reviewer: Reviewer, profileId: string, change: (tx: Tx, p: Locked) => Promise<Verdict | void>): Promise<Verdict> {
  if (!canReviewEngineers(reviewer.role)) return REFUSED;
  return prisma.$transaction(async (tx) => {
    const p = await lockProfile(tx, { id: profileId });
    if (!p) return NOT_FOUND;
    return (await change(tx, p)) ?? { ok: true };
  });
}

/** What was used to check something, so "verified" always says how. */
const howProblem = (how: string): Verdict | null =>
  how.trim().length < 5
    ? { ok: false, reason: "Say how it was checked (for example: the issuer's online register, or a technical interview)." }
    : null;

export const changeStatus = (reviewer: Reviewer, profileId: string, to: string, reason: string | null, internalNote: string | null) =>
  review(reviewer, profileId, async (tx, p): Promise<Verdict | void> => {
    const move = checkMove(p.status, to, "staff", reason);
    if (!move.ok) return move;
    // Withdrawn while still a draft: nothing was ever submitted to review.
    if (p.status === "archived" && to === "under_review" && !p.submittedAt) {
      return { ok: false, reason: `This application was never submitted. Choose "${STATUS_LABEL.draft}" so the engineer can finish it.` };
    }
    // And one that was submitted goes back through review, never straight to editing.
    if (p.status === "archived" && to === "draft" && p.submittedAt) {
      return { ok: false, reason: `This application has been submitted before. Choose "${STATUS_LABEL.under_review}".` };
    }
    // Closing a record ends in its deletion, so nobody can be part way through a job. Suspending is always possible.
    if (CLOSED_STATUSES.includes(to)) {
      const jobs = await tx.fieldJob.findMany({
        where: {
          OR: [
            { Assignment: { some: { profileId: p.id, status: { in: [...HELD_STATUSES] } } } },
            { engineerId: p.id, status: { in: [...HELD_STATUSES] }, Assignment: { none: {} } },
          ],
        },
        select: { number: true },
      });
      if (jobs.length) return { ok: false, reason: `This engineer still holds ${jobs.map((j) => jobReference(j.number)).join(", ")}. Take the job back or cancel it first.` };
    }
    if (to === "approved" || to === "conditionally_approved") {
      const problems = approvalProblems({ ...(await applicationFacts(tx, p)), emailVerified: Boolean(p.User.emailVerified) });
      // A conditional approval is for what is still outstanding; only a full one needs everything.
      if (to === "approved" && problems.length) return { ok: false, reason: `Not approved. ${problems.join(" ")}` };
      if (!p.User.active) return { ok: false, reason: "This account is closed." };
    }
    await recordMove(tx, p, to as EngineerStatus, "staff", reviewer.id, reason, internalNote);
  });

/** The founder's own decision: it carries employment-law consequences, so no other role records it. */
export const recordEngagementClass = (reviewer: Reviewer, profileId: string, engagementClass: string, note: string) =>
  review(reviewer, profileId, async (tx, p): Promise<Verdict | void> => {
    if (reviewer.role !== "SUPER_ADMIN") return { ok: false, reason: "Only the founder can record an engagement classification." };
    if (note.trim().length < 10) return { ok: false, reason: "Record the basis for the decision (at least 10 characters)." };
    await tx.engineerProfile.update({
      where: { id: p.id },
      data: { engagementClass, engagementClassNote: note.trim(), engagementClassById: reviewer.id, engagementClassAt: new Date() },
    });
    await audit(tx, reviewer.id, "engineer.engagement_classified", p.id, { from: p.engagementClass, to: engagementClass });
  });

export const verifySkill = (reviewer: Reviewer, profileId: string, skillRowId: string, verified: boolean, how: string) =>
  review(reviewer, profileId, async (tx, p): Promise<Verdict | void> => {
    const skill = p.Skill.find((s) => s.id === skillRowId);
    if (!skill) return { ok: false, reason: "That skill is no longer on the record." };
    const problem = verified ? howProblem(how) : null;
    if (problem) return problem;
    await tx.engineerSkill.update({
      where: { id: skill.id },
      data: verified
        ? { verifiedAt: new Date(), verifiedById: reviewer.id, verifiedHow: how.trim() }
        : { verifiedAt: null, verifiedById: null, verifiedHow: null },
    });
    await audit(tx, reviewer.id, verified ? "engineer.skill_verified" : "engineer.skill_unverified", p.id, { skillId: skill.skillId });
  });

export const checkCertification = (reviewer: Reviewer, profileId: string, id: string, status: "verified" | "not_verified", how: string) =>
  review(reviewer, profileId, async (tx, p): Promise<Verdict | void> => {
    if (!p.Certification.some((c) => c.id === id)) return { ok: false, reason: "That certification is no longer on the record." };
    const problem = howProblem(how);
    if (problem) return problem;
    await tx.engineerCertification.update({ where: { id }, data: { status, checkedAt: new Date(), checkedById: reviewer.id, checkedHow: how.trim() } });
    await audit(tx, reviewer.id, "engineer.certification_checked", p.id, { certificationId: id, status });
  });

export const checkReference = (reviewer: Reviewer, profileId: string, id: string, status: "verified" | "not_verified", how: string) =>
  review(reviewer, profileId, async (tx, p): Promise<Verdict | void> => {
    if (!p.Reference.some((r) => r.id === id)) return { ok: false, reason: "That reference is no longer on the record." };
    const problem = howProblem(how);
    if (problem) return problem;
    await tx.engineerReference.update({ where: { id }, data: { status, checkedAt: new Date(), checkedById: reviewer.id, checkedHow: how.trim() } });
    await audit(tx, reviewer.id, "engineer.reference_checked", p.id, { referenceId: id, status });
  });

export const reviewDocument = (reviewer: Reviewer, profileId: string, id: string, status: "accepted" | "rejected", note: string | null) =>
  review(reviewer, profileId, async (tx, p): Promise<Verdict | void> => {
    if (!p.Document.some((d) => d.id === id)) return { ok: false, reason: "That document is no longer on the record." };
    if (status === "rejected" && (note ?? "").trim().length < 5) {
      return { ok: false, reason: "Say why the document was not accepted. The engineer will see it." };
    }
    await tx.engineerDocument.update({
      where: { id },
      data: { status, reviewNote: note?.trim() || null, reviewedAt: new Date(), reviewedById: reviewer.id },
    });
    await audit(tx, reviewer.id, "engineer.document_reviewed", p.id, { documentId: id, status });
  });

/** Puts one email back in the queue. A person asked for it, so the one-per-event rule steps aside. */
export async function resendEmail(reviewer: Reviewer, outboxId: string): Promise<Verdict> {
  if (!canReviewEngineers(reviewer.role)) return REFUSED;
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    const row = await tx.outboxEmail.findUnique({
      where: { id: outboxId },
      select: { kind: true, User: { select: { EngineerProfile: { select: { id: true } } } } },
    });
    const profileId = row?.User.EngineerProfile?.id;
    if (!row || !profileId) return { ok: false, reason: "That email could not be found." };
    const moved = await tx.outboxEmail.updateMany({
      where: { id: outboxId, status: { not: "sending" } },
      data: { status: "pending", attempts: 0, dueAt: new Date(), lockedAt: null, lastError: null },
    });
    if (moved.count === 0) return { ok: false, reason: "That email is being sent right now." };
    await audit(tx, reviewer.id, "engineer.email_resent", profileId, { outboxId, kind: row.kind });
    return { ok: true };
  });
}

export async function addCatalogueSkill(reviewer: Reviewer, name: string, category: string): Promise<Verdict> {
  if (!canReviewEngineers(reviewer.role)) return REFUSED;
  const key = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
  if (key.length < 2) return { ok: false, reason: "Give the skill a name." };
  const id = crypto.randomUUID();
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    const made = await tx.skillCatalogueItem.createMany({ data: [{ id, key, name, category }], skipDuplicates: true });
    if (made.count === 0) return { ok: false, reason: "That skill is already in the catalogue." };
    await audit(tx, reviewer.id, "skill_catalogue.added", id, { key, category }, "SkillCatalogueItem");
    return { ok: true };
  });
}

export async function setCatalogueSkillActive(reviewer: Reviewer, id: string, active: boolean): Promise<Verdict> {
  if (!canReviewEngineers(reviewer.role)) return REFUSED;
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    const r = await tx.skillCatalogueItem.updateMany({ where: { id }, data: { active } });
    if (r.count === 0) return { ok: false, reason: "That skill could not be found." };
    await audit(tx, reviewer.id, active ? "skill_catalogue.restored" : "skill_catalogue.retired", id, {}, "SkillCatalogueItem");
    return { ok: true };
  });
}
