import "server-only";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";
import type { Verdict } from "./core";
import type { Staff } from "./jobs";
import { queueEmail } from "./outbox";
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
 * or already breached. The outbox unique key makes repeated runs safe.
 */
export async function scanSlaAlerts(now = new Date()): Promise<{ checked: number; queued: number }> {
  const recipients = await slaAlertUserIds();
  if (recipients.length === 0) return { checked: 0, queued: 0 };
  const rows = await prisma.fieldJobSla.findMany({
    where: { pausedAt: null, Job: { status: { notIn: ["draft", "completed", "cancelled"] } } },
    orderBy: { createdAt: "asc" },
    take: 500,
  });
  if (rows.length === 0) return { checked: 0, queued: 0 };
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
  let queued = 0;
  for (const row of rows as JobSlaRow[]) {
    const status = slaStatusForRow(row, byJob.get(row.jobId) ?? [], now);
    for (const alert of slaAlertsFromStatuses(status.targets)) {
      for (const userId of recipients) {
        const made = await queueEmail(prisma, {
          dedupeKey: slaAlertDedupeKey(row.jobId, alert.targetKey, alert.state, userId),
          kind: "sla_alert",
          userId,
          payload: { jobId: row.jobId, targetKey: alert.targetKey, state: alert.state },
        });
        if (made) queued += 1;
      }
    }
  }
  return { checked: rows.length, queued };
}
