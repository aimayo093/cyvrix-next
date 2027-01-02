import "server-only";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";
import type { Verdict } from "./core";
import type { Staff } from "./jobs";
import { slaStatusForRow, type JobSlaRow } from "./sla";
import { slaAlertDedupeKey, slaAlertsFromStatuses } from "./sla-alerts-core";

type SlaEvent = { kind: string; toStatus: string; createdAt: Date };

/** Active administrator accounts configured to receive SLA warning and breach emails. */
export async function slaAlertUserIds(): Promise<string[]> {
  const row = await prisma.fieldMatchingSetting.findUnique({ where: { id: "default" }, select: { slaAlertUserIds: true } });
  return row?.slaAlertUserIds ?? [];
}

export async function saveSlaAlertRecipients(staff: Staff, rawIds: string[]): Promise<Verdict> {
  if (!canReviewEngineers(staff.role)) return { ok: false, reason: "Only an administrator can choose SLA alert recipients." };
  const ids = [...new Set(rawIds.map((id) => id.trim()).filter(Boolean))];
  if (ids.length > 20) return { ok: false, reason: "Choose up to 20 staff accounts." };
  if (ids.length > 0) {
    const eligible = await prisma.user.count({ where: { id: { in: ids }, active: true, role: { in: ["ADMIN", "SUPER_ADMIN"] } } });
    if (eligible !== ids.length) return { ok: false, reason: "Only active administrator accounts can receive SLA alerts." };
  }
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    const now = new Date();
    await tx.fieldMatchingSetting.upsert({
      where: { id: "default" },
      create: { id: "default", slaAlertUserIds: ids, updatedById: staff.id },
      update: { slaAlertUserIds: ids, updatedById: staff.id, updatedAt: now },
    });
    await tx.auditLog.create({
      data: {
        id: crypto.randomUUID(), userId: staff.id, action: "field_sla.alert_recipients_updated", entityType: "FieldMatchingSetting",
        entityId: "default", metadata: { recipients: ids.length },
      },
    });
    return { ok: true };
  });
}

/**
 * Queue one email per unmet SLA target per recipient in the warning lead time
 * or already breached. Pages through every active snapshot and bulk-inserts
 * outbox rows, so large datasets do not starve later jobs or exhaust the cron.
 * The outbox unique key makes repeated or overlapping runs safe.
 */
export async function scanSlaAlerts(now = new Date(), options: { stopAt?: number } = {}): Promise<{ checked: number; queued: number }> {
  const recipients = await slaAlertUserIds();
  if (recipients.length === 0) return { checked: 0, queued: 0 };
  let checked = 0;
  let queued = 0;
  let cursor: string | undefined;
  for (;;) {
    if (options.stopAt && Date.now() > options.stopAt) break;
    const rows = await prisma.fieldJobSla.findMany({
      where: { pausedAt: null, Job: { status: { notIn: ["draft", "completed", "cancelled"] } } },
      orderBy: { id: "asc" },
      take: 250,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (rows.length === 0) break;
    checked += rows.length;
    const ids = rows.map((r) => r.jobId);
    const events = await prisma.fieldJobEvent.findMany({
      where: { jobId: { in: ids } },
      orderBy: { createdAt: "asc" },
      select: { jobId: true, kind: true, toStatus: true, createdAt: true },
    });
    const byJob = new Map<string, SlaEvent[]>();
    for (const e of events) {
      const list = byJob.get(e.jobId) ?? [];
      list.push({ kind: e.kind, toStatus: e.toStatus, createdAt: e.createdAt });
      byJob.set(e.jobId, list);
    }
    const outbox: { id: string; dedupeKey: string; kind: string; userId: string; payload: { jobId: string; targetKey: string; state: string }; dueAt: Date }[] = [];
    for (const row of rows as JobSlaRow[]) {
      const status = slaStatusForRow(row, byJob.get(row.jobId) ?? [], now);
      for (const alert of slaAlertsFromStatuses(status.targets)) {
        for (const userId of recipients) {
          outbox.push({
            id: crypto.randomUUID(),
            dedupeKey: slaAlertDedupeKey(row.jobId, alert.targetKey, alert.state, userId),
            kind: "sla_alert",
            userId,
            payload: { jobId: row.jobId, targetKey: alert.targetKey, state: alert.state },
            dueAt: now,
          });
        }
      }
    }
    if (outbox.length > 0) {
      const created = await prisma.outboxEmail.createMany({ data: outbox, skipDuplicates: true });
      queued += created.count;
    }
    if (rows.length < 250) break;
    cursor = rows[rows.length - 1].id;
  }
  return { checked, queued };
}
