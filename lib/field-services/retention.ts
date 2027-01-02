import "server-only";
import crypto from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { canManageCommercial } from "@/lib/roles";
import { EXPENSE_RECEIPTS_BUCKET, JOB_PHOTOS_BUCKET, removeDocument } from "@/lib/procurement/storage";
import type { Staff } from "./jobs";
import { CLOSED_STATUSES } from "./core";
import {
  accountingRetentionDue,
  activeLegalHoldMatches,
  DEFAULT_RETENTION_SETTINGS,
  legalHoldProblems,
  locationRetentionDue,
  photoRetentionDue,
  retentionSettingProblems,
  workRetentionDue,
  type LegalHoldInput,
  type RetentionSettingsFacts,
} from "./retention-core";

/**
 * Proposed management retention policy pending final legal and data protection
 * review. This module implements the management proposal; it does not record
 * professional legal approval.
 */

export type RetentionMode = "dry_run" | "apply";

export type RetentionSummary = {
  dryRun: boolean;
  destructiveEnabled: boolean;
  settings: RetentionSettingsFacts;
  activeLegalHolds: number;
  jobsExamined: number;
  jobsHeld: number;
  jobsDue: number;
  jobsAnonymised: number;
  jobsFailed: number;
  photosDue: number;
  photosRemoved: number;
  photosFailed: number;
  reportsAnonymised: number;
  eventsAnonymised: number;
  conversationsAnonymised: number;
  messagesAnonymised: number;
  photosAnonymised: number;
  invoicesDue: number;
  invoicesHeld: number;
  invoicesAnonymised: number;
  expensesDue: number;
  expensesAnonymised: number;
  expenseReceiptsRemoved: number;
  earningsDue: number;
  earningsAnonymised: number;
  workOrdersDue: number;
  workOrdersHeld: number;
  workOrdersAnonymised: number;
  locationsDue: number;
  locationsCleared: number;
  failures: number;
  stoppedEarly: boolean;
};

const NO = (reason: string) => ({ ok: false as const, reason });
const REFUSED = NO("Only an administrator can manage retention settings and legal holds.");

function factsFromRow(row: {
  workRecordsYears: number;
  accountingYears: number;
  accountingYearEndMonth: number;
  accountingYearEndDay: number;
  photoMonths: number;
  locationDays: number;
  applicationMonths: number;
  unconfirmedDays: number;
  destructiveDeletionEnabled: boolean;
}): RetentionSettingsFacts {
  return {
    workRecordsYears: row.workRecordsYears,
    accountingYears: row.accountingYears,
    accountingYearEndMonth: row.accountingYearEndMonth,
    accountingYearEndDay: row.accountingYearEndDay,
    photoMonths: row.photoMonths,
    locationDays: row.locationDays,
    applicationMonths: row.applicationMonths,
    unconfirmedDays: row.unconfirmedDays,
    destructiveDeletionEnabled: row.destructiveDeletionEnabled,
  };
}

export async function getRetentionSettings(db: Prisma.TransactionClient | typeof prisma = prisma): Promise<RetentionSettingsFacts> {
  const row = await db.fieldRetentionSetting.findUnique({ where: { id: "default" } });
  return row ? factsFromRow(row) : { ...DEFAULT_RETENTION_SETTINGS };
}

const audit = (db: Prisma.TransactionClient | typeof prisma, userId: string | null, action: string, entityType: string, entityId: string | null, metadata: Record<string, string | number | boolean | null> = {}) =>
  db.auditLog.create({ data: { id: crypto.randomUUID(), userId, action, entityType, entityId, metadata } });

export async function saveRetentionSettings(staff: Staff, input: RetentionSettingsFacts): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!canManageCommercial(staff.role)) return REFUSED;
  const problems = retentionSettingProblems(input);
  if (problems.length) return NO(problems[0]!);
  try {
    await prisma.$transaction(async (tx) => {
      const existing = await tx.fieldRetentionSetting.findUnique({ where: { id: "default" } });
      const before = existing ? factsFromRow(existing) : null;
      const changed = !before || (Object.keys(input) as (keyof RetentionSettingsFacts)[]).some((key) => key !== "destructiveDeletionEnabled" && before[key] !== input[key]);
      const data = {
        workRecordsYears: input.workRecordsYears,
        accountingYears: input.accountingYears,
        accountingYearEndMonth: input.accountingYearEndMonth,
        accountingYearEndDay: input.accountingYearEndDay,
        photoMonths: input.photoMonths,
        locationDays: input.locationDays,
        applicationMonths: input.applicationMonths,
        unconfirmedDays: input.unconfirmedDays,
        updatedById: staff.id,
      };
      await tx.fieldRetentionSetting.upsert({
        where: { id: "default" },
        create: { id: "default", ...data, destructiveDeletionEnabled: false, settingsRevision: 1 },
        update: { ...data, ...(changed ? { destructiveDeletionEnabled: false, settingsRevision: { increment: 1 } } : {}) },
      });
      await audit(tx, staff.id, "field_retention.settings_updated", "FieldRetentionSetting", "default", {
        workRecordsYears: input.workRecordsYears,
        accountingYears: input.accountingYears,
        accountingYearEndMonth: input.accountingYearEndMonth,
        accountingYearEndDay: input.accountingYearEndDay,
        photoMonths: input.photoMonths,
        locationDays: input.locationDays,
        applicationMonths: input.applicationMonths,
        unconfirmedDays: input.unconfirmedDays,
        destructiveDisabled: changed && Boolean(existing?.destructiveDeletionEnabled),
      });
    });
    return { ok: true };
  } catch (error) {
    console.error("[field-services] saving retention settings failed", error instanceof Error ? error.name : "error");
    return NO("The retention settings could not be saved. Try again.");
  }
}

export async function enableDestructiveRetention(staff: Staff, confirmation: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!canManageCommercial(staff.role)) return REFUSED;
  if (confirmation.trim().toUpperCase() !== "ENABLE DESTRUCTIVE RETENTION") {
    return NO("Type ENABLE DESTRUCTIVE RETENTION to confirm.");
  }
  try {
    const outcome = await prisma.$transaction(async (tx): Promise<{ ok: true } | { ok: false; reason: string }> => {
      const row = await tx.fieldRetentionSetting.findUnique({ where: { id: "default" } });
      if (!row) return NO("Save retention settings and run a dry run before enabling destructive deletion.");
      const dry = await tx.fieldRetentionRun.findFirst({
        where: { mode: "dry_run", status: "completed", settingsRevision: row.settingsRevision },
        orderBy: { startedAt: "desc" },
      });
      if (!dry) return NO("Run a dry run after the latest settings change before enabling destructive deletion.");
      const summary = (dry.summary ?? {}) as { failures?: number };
      if ((summary.failures ?? 0) > 0) return NO("The latest dry run reported failures. Resolve them before enabling destructive deletion.");
      await tx.fieldRetentionSetting.update({ where: { id: "default" }, data: { destructiveDeletionEnabled: true, updatedById: staff.id } });
      await audit(tx, staff.id, "field_retention.destructive_enabled", "FieldRetentionSetting", "default", { dryRunId: dry.id });
      return { ok: true };
    });
    return outcome;
  } catch (error) {
    console.error("[field-services] enabling destructive retention failed", error instanceof Error ? error.name : "error");
    return NO("Destructive deletion could not be enabled. Try again.");
  }
}

export async function disableDestructiveRetention(staff: Staff): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!canManageCommercial(staff.role)) return REFUSED;
  await prisma.$transaction(async (tx) => {
    await tx.fieldRetentionSetting.updateMany({ where: { id: "default" }, data: { destructiveDeletionEnabled: false, updatedById: staff.id } });
    await audit(tx, staff.id, "field_retention.destructive_disabled", "FieldRetentionSetting", "default");
  });
  return { ok: true };
}

export async function placeLegalHold(staff: Staff, input: LegalHoldInput): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  if (!canManageCommercial(staff.role)) return { ok: false, reason: REFUSED.reason };
  const problems = legalHoldProblems(input);
  if (problems.length) return NO(problems[0]!);
  const targetId = input.scope === "global" ? null : input.targetId?.trim() ?? null;
  if (targetId) {
    const exists =
      input.scope === "job" ? await prisma.fieldJob.findUnique({ where: { id: targetId }, select: { id: true } }) :
      input.scope === "work_order" ? await prisma.partnerWorkOrder.findUnique({ where: { id: targetId }, select: { id: true } }) :
      input.scope === "invoice" ? await prisma.customerInvoice.findUnique({ where: { id: targetId }, select: { id: true } }) :
      input.scope === "partner" ? await prisma.partnerOrganisation.findUnique({ where: { id: targetId }, select: { id: true } }) :
      input.scope === "engineer" ? await prisma.engineerProfile.findUnique({ where: { id: targetId }, select: { id: true } }) :
      null;
    if (!exists) return NO("That record could not be found.");
  }
  const id = crypto.randomUUID();
  try {
    await prisma.$transaction(async (tx) => {
      await tx.fieldLegalHold.create({
        data: {
          id, scope: input.scope, targetId, category: input.category,
          reason: input.reason.trim(), note: input.note?.trim() || null, placedById: staff.id,
        },
      });
      await audit(tx, staff.id, "field_legal_hold.placed", "FieldLegalHold", id, {
        scope: input.scope, targetId: targetId ?? "", category: input.category,
      });
    });
    return { ok: true, id };
  } catch (error) {
    console.error("[field-services] placing legal hold failed", error instanceof Error ? error.name : "error");
    return { ok: false, reason: "The legal hold could not be placed. Try again." };
  }
}

export async function releaseLegalHold(staff: Staff, holdId: string, reason: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!canManageCommercial(staff.role)) return REFUSED;
  if (!/^[0-9a-f-]{36}$/i.test(holdId)) return NO("That legal hold could not be found.");
  const why = reason.trim();
  if (why.length < 3 || why.length > 500) return NO("Enter a short reason for releasing the hold.");
  try {
    const done = await prisma.$transaction(async (tx) => {
      const updated = await tx.fieldLegalHold.updateMany({
        where: { id: holdId, releasedAt: null },
        data: { releasedAt: new Date(), releasedById: staff.id, releaseReason: why },
      });
      if (updated.count === 0) return false;
      await audit(tx, staff.id, "field_legal_hold.released", "FieldLegalHold", holdId, {});
      return true;
    });
    return done ? { ok: true } : NO("That legal hold is already released or could not be found.");
  } catch (error) {
    console.error("[field-services] releasing legal hold failed", error instanceof Error ? error.name : "error");
    return NO("The legal hold could not be released. Try again.");
  }
}

export type LegalHoldRow = {
  id: string;
  scope: string;
  targetId: string | null;
  category: string;
  reason: string;
  note: string | null;
  placedById: string;
  placedAt: Date;
  releasedById: string | null;
  releasedAt: Date | null;
  releaseReason: string | null;
};

function emptySummary(settings: RetentionSettingsFacts, dryRun: boolean, activeLegalHolds: number): RetentionSummary {
  return {
    dryRun, destructiveEnabled: settings.destructiveDeletionEnabled, settings, activeLegalHolds,
    jobsExamined: 0, jobsHeld: 0, jobsDue: 0, jobsAnonymised: 0, jobsFailed: 0,
    photosDue: 0, photosRemoved: 0, photosFailed: 0,
    reportsAnonymised: 0, eventsAnonymised: 0, conversationsAnonymised: 0, messagesAnonymised: 0, photosAnonymised: 0,
    invoicesDue: 0, invoicesHeld: 0, invoicesAnonymised: 0,
    expensesDue: 0, expensesAnonymised: 0, expenseReceiptsRemoved: 0,
    earningsDue: 0, earningsAnonymised: 0,
    workOrdersDue: 0, workOrdersHeld: 0, workOrdersAnonymised: 0,
    locationsDue: 0, locationsCleared: 0,
    failures: 0, stoppedEarly: false,
  };
}

type JobCandidate = Prisma.FieldJobGetPayload<{
  include: {
    Event: { select: { createdAt: true } };
    Photo: { select: { id: true, storagePath: true, removedAt: true, anonymisedAt: true } };
    Expense: { select: { id: true, status: true, storagePath: true, anonymisedAt: true, spentOn: true, createdAt: true } };
    Earning: { select: { id: true, status: true, anonymisedAt: true, paidOn: true, createdAt: true } };
    CustomerInvoice: { select: { id: true, status: true, issuedOn: true, createdAt: true, totalPence: true, anonymisedAt: true, Dispute: { select: { id: true } }, Payment: { select: { amountPence: true } } } };
    WorkOrder: { select: { id: true, organisationId: true } };
    Assignment: { select: { profileId: true, anonymisedAt: true } };
    SigningLink: { select: { id: true, anonymisedAt: true } };
  };
}>;

function invoiceBalance(inv: { totalPence: number; Payment: { amountPence: number }[] }): number {
  return inv.totalPence - inv.Payment.reduce((sum, payment) => sum + payment.amountPence, 0);
}

/**
 * Runs the retention job. In dry_run mode it only records what would happen.
 * In apply mode it requires destructive deletion to have been enabled after a
 * clean dry run. File removals that fail leave the record untouched for the
 * next run; item failures are counted and the run is marked failed.
 */
export async function runRetention(options: {
  now?: Date;
  mode: RetentionMode;
  trigger?: "cron" | "admin";
  actorId?: string | null;
  stopAt?: number;
  remove?: typeof removeDocument;
}): Promise<{ ok: true; runId: string; summary: RetentionSummary } | { ok: false; reason: string; runId?: string; summary?: RetentionSummary }> {
  const now = options.now ?? new Date();
  const mode = options.mode;
  const trigger = options.trigger ?? "cron";
  const actorId = options.actorId ?? null;
  const remove = options.remove ?? removeDocument;
  const settingRow = await prisma.fieldRetentionSetting.findUnique({ where: { id: "default" } });
  const settings = settingRow ? factsFromRow(settingRow) : { ...DEFAULT_RETENTION_SETTINGS };
  if (mode === "apply" && !settings.destructiveDeletionEnabled) {
    return NO("Destructive retention deletion is disabled. Run a dry run and enable it after review.");
  }
  const runId = crypto.randomUUID();
  await prisma.fieldRetentionRun.create({
    data: { id: runId, startedAt: now, mode, trigger, actorId, settingsRevision: settingRow?.settingsRevision ?? 0, status: "running", summary: {} },
  });
  const holds = await prisma.fieldLegalHold.findMany({ where: { releasedAt: null }, select: { scope: true, targetId: true } });
  const summary = emptySummary(settings, mode === "dry_run", holds.length);
  const failed = (error: unknown) => {
    summary.failures += 1;
    console.error("[field-services] retention item failed", error instanceof Error ? error.name : "error");
  };
  const stop = () => Boolean(options.stopAt && Date.now() > options.stopAt!);
  try {
    let jobCursor: string | undefined;
    while (!stop()) {
      const jobs = await prisma.fieldJob.findMany({
        where: {
          status: { in: ["completed", "cancelled"] },
          OR: [
            { anonymisedAt: null },
            { Photo: { some: { OR: [{ removedAt: null }, { anonymisedAt: null }] } } },
            { Expense: { some: { anonymisedAt: null } } },
            { Earning: { some: { anonymisedAt: null } } },
            { CustomerInvoice: { some: { anonymisedAt: null, status: { in: ["issued", "void"] } } } },
            { Assignment: { some: { anonymisedAt: null } } },
            { SigningLink: { some: { anonymisedAt: null } } },
          ],
        },
        include: {
          Event: { where: { toStatus: { in: ["completed", "cancelled"] } }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
          Photo: { select: { id: true, storagePath: true, removedAt: true, anonymisedAt: true } },
          Expense: { select: { id: true, status: true, storagePath: true, anonymisedAt: true, spentOn: true, createdAt: true } },
          Earning: { select: { id: true, status: true, anonymisedAt: true, paidOn: true, createdAt: true } },
          CustomerInvoice: {
            select: {
              id: true, status: true, issuedOn: true, createdAt: true, totalPence: true, anonymisedAt: true,
              Dispute: { where: { status: "open" }, select: { id: true } },
              Payment: { where: { reversedAt: null }, select: { amountPence: true } },
            },
          },
          WorkOrder: { select: { id: true, organisationId: true } },
          Assignment: { select: { profileId: true, anonymisedAt: true } },
          SigningLink: { select: { id: true, anonymisedAt: true } },
        },
        orderBy: { id: "asc" },
        take: 200,
        ...(jobCursor ? { cursor: { id: jobCursor }, skip: 1 } : {}),
      });
      if (jobs.length === 0) break;
      for (const job of jobs as JobCandidate[]) {
      if (stop()) { summary.stoppedEarly = true; break; }
      summary.jobsExamined += 1;
      const closedAt = job.Event[0]?.createdAt ?? job.updatedAt;
      const invoiceIds = job.CustomerInvoice.map((inv) => inv.id);
      const autoDispute = job.CustomerInvoice.some((inv) => inv.Dispute.length > 0);
      const autoOutstanding = job.CustomerInvoice.some((inv) => inv.status === "issued" && invoiceBalance(inv) > 0)
        || job.Earning.some((e) => e.status === "owed")
        || job.Expense.some((e) => e.status === "claimed");
      const engineerIds = [...new Set([job.engineerId, ...job.Assignment.map((a) => a.profileId)].filter((id): id is string => Boolean(id)))];
      const holdTargets = { jobId: job.id, workOrderId: job.WorkOrder?.id, partnerId: job.WorkOrder?.organisationId, invoiceIds };
      const held = activeLegalHoldMatches(holds, holdTargets)
        || engineerIds.some((engineerId) => activeLegalHoldMatches(holds, { ...holdTargets, engineerId }))
        || autoDispute || autoOutstanding;
      const photoDueAt = photoRetentionDue(closedAt, settings);
      const workDue = workRetentionDue(closedAt, settings);
      const pendingAssignments = job.Assignment.some((a) => a.anonymisedAt === null);
      const pendingSigningLinks = job.SigningLink.some((l) => l.anonymisedAt === null);
      const hasDue =
        (job.anonymisedAt === null && workDue <= now) ||
        pendingAssignments || pendingSigningLinks ||
        (job.Photo.some((p) => p.removedAt === null) && photoDueAt <= now) ||
        job.CustomerInvoice.some((inv) => ["issued", "void"].includes(inv.status) && inv.anonymisedAt === null && accountingRetentionDue(inv.issuedOn ?? inv.createdAt, settings) <= now) ||
        job.Expense.some((x) => x.anonymisedAt === null && accountingRetentionDue(x.spentOn ?? x.createdAt, settings) <= now) ||
        job.Earning.some((e) => e.anonymisedAt === null && accountingRetentionDue(e.paidOn ?? e.createdAt, settings) <= now);
      if (!hasDue) continue;
      if (held) { summary.jobsHeld += 1; continue; }

      // Catch personal fields in assignments or signing records added after the job itself was anonymised.
      if (job.anonymisedAt !== null && (pendingAssignments || pendingSigningLinks)) {
        summary.jobsDue += 1;
        if (mode === "apply") {
          try {
            await prisma.$transaction(async (tx) => {
              await tx.fieldJobAssignment.updateMany({
                where: { jobId: job.id, anonymisedAt: null },
                data: { anonymisedAt: now, engineerName: "Anonymised engineer", profileId: null, releasedReason: null },
              });
              await tx.fieldReportSigningLink.updateMany({
                where: { jobId: job.id, anonymisedAt: null },
                data: { anonymisedAt: now, signerName: null, signaturePng: null, revokedAt: now },
              });
              await audit(tx, actorId, "field_retention.job_children_anonymised", "FieldJob", job.id, {});
            });
          } catch (error) {
            summary.jobsFailed += 1;
            failed(error);
          }
        }
      }

      // 1. Non-essential photo files are removed after the shorter photo period.
      let photoFailure = false;
      for (const photo of job.Photo) {
        if (photo.removedAt !== null) continue;
        if (photoDueAt > now) continue;
        summary.photosDue += 1;
        if (mode !== "apply") continue;
        try {
          const removed = await remove(photo.storagePath, JOB_PHOTOS_BUCKET);
          if (!removed) { photoFailure = true; summary.photosFailed += 1; summary.failures += 1; continue; }
          await prisma.fieldJobPhoto.update({
            where: { id: photo.id },
            data: { removedAt: now, removedById: actorId ?? "retention-job", removeReason: "Retention period expired", note: null },
          });
          summary.photosRemoved += 1;
        } catch (error) {
          photoFailure = true;
          summary.photosFailed += 1;
          failed(error);
        }
      }
      if (photoFailure) continue;

      // 2. Essential work record: only anonymise after the full work-record period, and never with active photos.
      if (workDue <= now && job.anonymisedAt === null) {
        if (mode === "apply") {
          const activePhotos = await prisma.fieldJobPhoto.count({ where: { jobId: job.id, removedAt: null } });
          if (activePhotos > 0) {
            summary.jobsFailed += 1;
            summary.failures += 1;
            continue;
          }
        }
        summary.jobsDue += 1;
        if (mode === "apply") {
          try {
            const counts = await prisma.$transaction(async (tx) => {
              const reports = await tx.fieldJobReport.updateMany({
                where: { jobId: job.id, anonymisedAt: null },
                data: {
                  anonymisedAt: now, engineerName: "Anonymised engineer", profileId: null,
                  workDone: "[redacted]", findings: null, equipment: null, materials: null, testing: null, outstanding: null,
                  acknowledgedBy: null, signaturePng: null, answers: {},
                },
              });
              const events = await tx.fieldJobEvent.updateMany({
                where: { jobId: job.id, anonymisedAt: null },
                data: { anonymisedAt: now, note: null, internalNote: null, actorId: null, profileId: null },
              });
              await tx.fieldReportSigningLink.updateMany({
                where: { jobId: job.id, anonymisedAt: null },
                data: { anonymisedAt: now, signerName: null, signaturePng: null, revokedAt: now },
              });
              await tx.fieldJobAssignment.updateMany({
                where: { jobId: job.id, anonymisedAt: null },
                data: { anonymisedAt: now, engineerName: "Anonymised engineer", profileId: null, releasedReason: null },
              });
              const conversations = await tx.engineerConversation.updateMany({
                where: { jobId: job.id, anonymisedAt: null },
                data: {
                  anonymisedAt: now, profileId: null, engineerName: "Anonymised engineer",
                  waitingSince: null, urgent: false,
                },
              });
              const messages = await tx.engineerMessage.updateMany({
                where: { anonymisedAt: null, Conversation: { jobId: job.id } },
                data: { anonymisedAt: now, body: "[redacted]", authorId: "retention" },
              });
              const photos = await tx.fieldJobPhoto.updateMany({
                where: { jobId: job.id, anonymisedAt: null },
                data: { anonymisedAt: now, engineerName: "Anonymised engineer", profileId: null, note: null },
              });
              await tx.fieldJob.update({
                where: { id: job.id },
                data: {
                  anonymisedAt: now, title: "Anonymised work record", description: "[redacted]", requirements: null,
                  terms: "[redacted]", town: "Anonymised", postcodeDistrict: "XX0",
                  customerName: "[redacted]", siteAddress: "[redacted]", contactName: null, contactPhone: null,
                  instructions: null, internalNote: null, engineerName: "Anonymised engineer", engineerId: null,
                },
              });
              await audit(tx, actorId, "field_retention.job_anonymised", "FieldJob", job.id, {
                reports: reports.count, events: events.count, conversations: conversations.count, messages: messages.count, photos: photos.count,
              });
              return { reports: reports.count, events: events.count, conversations: conversations.count, messages: messages.count, photos: photos.count };
            }, { timeout: 20_000 });
            summary.jobsAnonymised += 1;
            summary.reportsAnonymised += counts.reports;
            summary.eventsAnonymised += counts.events;
            summary.conversationsAnonymised += counts.conversations;
            summary.messagesAnonymised += counts.messages;
            summary.photosAnonymised += counts.photos;
          } catch (error) {
            summary.jobsFailed += 1;
            failed(error);
          }
        }
      }

      // 3. Accounting records: retained for accountingYears after the end of the relevant financial year.
      for (const expense of job.Expense) {
        if (expense.anonymisedAt !== null) continue;
        const due = accountingRetentionDue(expense.spentOn ?? expense.createdAt, settings);
        if (due > now) continue;
        summary.expensesDue += 1;
        if (mode !== "apply") continue;
        try {
          if (expense.storagePath) {
            const removed = await remove(expense.storagePath, EXPENSE_RECEIPTS_BUCKET);
            if (!removed) { summary.failures += 1; continue; }
            summary.expenseReceiptsRemoved += 1;
          }
          await prisma.$transaction(async (tx) => {
            await tx.fieldJobExpense.update({
              where: { id: expense.id },
              data: {
                anonymisedAt: now, engineerName: "Anonymised engineer", profileId: null, description: "[redacted]",
                noReceipt: "Receipt removed under retention policy", storagePath: null, sha256: null, sizeBytes: null, width: null, height: null,
              },
            });
            await audit(tx, actorId, "field_retention.expense_anonymised", "FieldJobExpense", expense.id, {});
          });
          summary.expensesAnonymised += 1;
        } catch (error) {
          failed(error);
        }
      }
      for (const earning of job.Earning) {
        if (earning.anonymisedAt !== null) continue;
        const due = accountingRetentionDue(earning.paidOn ?? earning.createdAt, settings);
        if (due > now) continue;
        summary.earningsDue += 1;
        if (mode !== "apply") continue;
        try {
          await prisma.$transaction(async (tx) => {
            await tx.fieldJobEarning.update({
              where: { id: earning.id },
              data: { anonymisedAt: now, engineerName: "Anonymised engineer", profileId: null },
            });
            await audit(tx, actorId, "field_retention.earning_anonymised", "FieldJobEarning", earning.id, {});
          });
          summary.earningsAnonymised += 1;
        } catch (error) {
          failed(error);
        }
      }
      }
      if (summary.stoppedEarly) break;
      if (jobs.length < 200) break;
      jobCursor = jobs[jobs.length - 1]!.id;
    }

    // 3. Accounting records: every issued or void invoice, including work-order-only invoices.
    let invoiceCursor: string | undefined;
    while (!stop()) {
      const invoices = await prisma.customerInvoice.findMany({
        where: { status: { in: ["issued", "void"] }, anonymisedAt: null },
        include: {
          Dispute: { where: { status: "open" }, select: { id: true } },
          Payment: { where: { reversedAt: null }, select: { amountPence: true } },
          Job: {
            select: {
              id: true, engineerId: true,
              Earning: { where: { status: "owed" }, select: { id: true }, take: 1 },
              Expense: { where: { status: "claimed" }, select: { id: true }, take: 1 },
              WorkOrder: { select: { id: true, organisationId: true } },
            },
          },
          WorkOrder: { select: { id: true, organisationId: true } },
        },
        orderBy: { id: "asc" },
        take: 200,
        ...(invoiceCursor ? { cursor: { id: invoiceCursor }, skip: 1 } : {}),
      });
      if (invoices.length === 0) break;
      for (const inv of invoices) {
        if (stop()) { summary.stoppedEarly = true; break; }
        const due = accountingRetentionDue(inv.issuedOn ?? inv.createdAt, settings);
        if (due > now) continue;
        const autoBlocked =
          inv.Dispute.length > 0 ||
          (inv.status === "issued" && invoiceBalance(inv) > 0) ||
          Boolean(inv.Job?.Earning.length) ||
          Boolean(inv.Job?.Expense.length);
        const held = activeLegalHoldMatches(holds, {
          invoiceIds: [inv.id],
          jobId: inv.jobId ?? inv.Job?.id,
          workOrderId: inv.workOrderId ?? inv.WorkOrder?.id ?? inv.Job?.WorkOrder?.id,
          partnerId: inv.organisationId ?? inv.WorkOrder?.organisationId ?? inv.Job?.WorkOrder?.organisationId,
          engineerId: inv.Job?.engineerId,
        });
        if (autoBlocked || held) { summary.invoicesHeld += 1; continue; }
        summary.invoicesDue += 1;
        if (mode !== "apply") continue;
        try {
          await prisma.$transaction(async (tx) => {
            await tx.customerInvoice.update({
              where: { id: inv.id },
              data: { anonymisedAt: now, billToName: "[redacted]", billToAddress: "[redacted]", billToEmail: null, purchaseOrderReference: null, notes: null },
            });
            await audit(tx, actorId, "field_retention.invoice_anonymised", "CustomerInvoice", inv.id, {});
          });
          summary.invoicesAnonymised += 1;
        } catch (error) {
          failed(error);
        }
      }
      if (summary.stoppedEarly) break;
      if (invoices.length < 200) break;
      invoiceCursor = invoices[invoices.length - 1]!.id;
    }

    // 4. Partner work orders: essential contractual records for six years from final closure.
    let woCursor: string | undefined;
    while (!stop()) {
      const workOrders = await prisma.partnerWorkOrder.findMany({
        where: { status: { in: ["closed", "cancelled"] }, anonymisedAt: null },
        include: {
          Event: { where: { toStatus: { in: ["closed", "cancelled"] } }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
          CustomerInvoice: {
            select: {
              id: true, status: true, issuedOn: true, createdAt: true, totalPence: true, anonymisedAt: true,
              Dispute: { where: { status: "open" }, select: { id: true } },
              Payment: { where: { reversedAt: null }, select: { amountPence: true } },
            },
          },
        },
        orderBy: { id: "asc" },
        take: 200,
        ...(woCursor ? { cursor: { id: woCursor }, skip: 1 } : {}),
      });
      if (workOrders.length === 0) break;
      for (const wo of workOrders) {
      if (stop()) { summary.stoppedEarly = true; break; }
      const closedAt = wo.Event[0]?.createdAt ?? wo.updatedAt;
      const due = workRetentionDue(closedAt, settings);
      if (due > now) continue;
      const held = activeLegalHoldMatches(holds, {
        workOrderId: wo.id, jobId: wo.jobId, partnerId: wo.organisationId, invoiceIds: wo.CustomerInvoice.map((i) => i.id),
      }) || wo.CustomerInvoice.some((inv) => inv.Dispute.length > 0 || (inv.status === "issued" && invoiceBalance(inv) > 0));
      if (held) { summary.workOrdersHeld += 1; continue; }
      summary.workOrdersDue += 1;
      if (mode !== "apply" || wo.anonymisedAt !== null) continue;
      try {
        await prisma.$transaction(async (tx) => {
          const events = await tx.partnerWorkOrderEvent.updateMany({
            where: { workOrderId: wo.id, anonymisedAt: null },
            data: { anonymisedAt: now, note: null, actorId: null },
          });
          await tx.partnerWorkOrder.update({
            where: { id: wo.id },
            data: {
              anonymisedAt: now, title: "Anonymised work order", description: "[redacted]", externalReference: null,
              endCustomerReference: null, requirements: null, requiredCertifications: null, requiredTools: null,
              equipmentDetails: null, purchaseOrderReference: null, serviceLevel: null, cancelledReason: null, createdByName: "Anonymised",
            },
          });
          await audit(tx, actorId, "field_retention.work_order_anonymised", "PartnerWorkOrder", wo.id, { events: events.count });
        });
        summary.workOrdersAnonymised += 1;
      } catch (error) {
        failed(error);
      }
      }
      if (summary.stoppedEarly) break;
      if (workOrders.length < 200) break;
      woCursor = workOrders[workOrders.length - 1]!.id;
    }

    // 5. Routine location fields on closed applications are cleared sooner.
    let profileCursor: string | undefined;
    while (!stop()) {
      const profiles = await prisma.engineerProfile.findMany({
        where: {
          status: { in: [...CLOSED_STATUSES] },
          locationClearedAt: null,
          OR: [{ town: { not: null } }, { postcodeDistrict: { not: null } }, { travelRadiusMiles: { not: null } }, { overnightTravel: true }],
        },
        select: {
          id: true, updatedAt: true,
          History: { select: { toStatus: true, createdAt: true } },
        },
        orderBy: { id: "asc" },
        take: 200,
        ...(profileCursor ? { cursor: { id: profileCursor }, skip: 1 } : {}),
      });
      if (profiles.length === 0) break;
      for (const profile of profiles) {
        if (stop()) { summary.stoppedEarly = true; break; }
        let closedAt = profile.updatedAt;
        for (const h of [...profile.History].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())) {
          if (!CLOSED_STATUSES.includes(h.toStatus)) break;
          closedAt = h.createdAt;
        }
        if (locationRetentionDue(closedAt, settings) > now) continue;
        if (activeLegalHoldMatches(holds, { engineerId: profile.id })) continue;
        summary.locationsDue += 1;
        if (mode !== "apply") continue;
        try {
          await prisma.$transaction(async (tx) => {
            await tx.engineerProfile.update({
              where: { id: profile.id },
              data: { town: null, postcodeDistrict: null, travelRadiusMiles: null, overnightTravel: false, locationClearedAt: now },
            });
            await audit(tx, actorId, "field_retention.location_cleared", "EngineerProfile", profile.id, {});
          });
          summary.locationsCleared += 1;
        } catch (error) {
          failed(error);
        }
      }
      if (summary.stoppedEarly) break;
      if (profiles.length < 200) break;
      profileCursor = profiles[profiles.length - 1]!.id;
    }

    const status = summary.failures > 0 ? "failed" : "completed";
    await prisma.fieldRetentionRun.update({
      where: { id: runId },
      data: {
        finishedAt: new Date(), status, summary,
        errorSummary: summary.failures > 0 ? `${summary.failures} item(s) could not be processed; see the summary.` : null,
      },
    });
    return { ok: true, runId, summary };
  } catch (error) {
    const reason = "The retention job failed unexpectedly. Check the server logs.";
    console.error("[field-services] retention run failed", error instanceof Error ? error.name : "error");
    await prisma.fieldRetentionRun.update({
      where: { id: runId },
      data: { finishedAt: new Date(), status: "failed", summary, errorSummary: error instanceof Error ? error.name.slice(0, 80) : "error" },
    }).catch(() => undefined);
    return { ok: false, reason, runId, summary };
  }
}
