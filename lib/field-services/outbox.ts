import "server-only";
import crypto from "node:crypto";
import { Prisma } from "@/generated/prisma";
import { issueVerificationLink } from "@/lib/email-verification";
import { prisma } from "@/lib/prisma";
import { sendEmail, type OutgoingEmail, type SendResult } from "@/lib/send-email";
import { SITE_URL } from "@/lib/structured-data";
import { isReminder, MAX_ATTEMPTS, REMINDERS, reminderSkipReason, retryDelayMs, type EngineerStatus } from "./core";
import { accountExistsEmail, installReminderEmail, statusEmail, welcomeEmail, type EmailContent } from "./emails";
import { fieldServicesEnabled, installRemindersEnabled } from "./switch";

/**
 * Emails owed to engineers.
 *
 * A row is written in the same transaction as the event that owes it, so
 * registration never fails because a mail server is down. Sending happens
 * afterwards: straight after the response, and again from the daily job for
 * anything left. The unique dedupeKey means an event owes one email, ever.
 */

type Tx = Prisma.TransactionClient;

export const SUPPORT_EMAIL = "support@cyvrix.co.uk";

export async function queueEmail(
  tx: Tx | typeof prisma,
  row: { dedupeKey: string; kind: string; userId: string; payload?: Record<string, string>; dueAt?: Date }
): Promise<boolean> {
  const result = await tx.outboxEmail.createMany({
    data: [
      { id: crypto.randomUUID(), dedupeKey: row.dedupeKey, kind: row.kind, userId: row.userId, payload: row.payload ?? {}, dueAt: row.dueAt ?? new Date() },
    ],
    skipDuplicates: true,
  });
  return result.count === 1;
}

/** The invitation now, and the three optional reminders for later. */
export async function queueWelcome(tx: Tx, userId: string, now: Date) {
  await queueEmail(tx, { dedupeKey: `welcome:${userId}`, kind: "welcome", userId, dueAt: now });
  for (const r of REMINDERS) {
    await queueEmail(tx, { dedupeKey: `${r.kind}:${userId}`, kind: r.kind, userId, dueAt: new Date(now.getTime() + r.afterMs) });
  }
}

type Claimed = { id: string; kind: string; userId: string; payload: unknown; attempts: number };

/**
 * Takes rows that are due, so two runs at once never send the same one. A row
 * left "sending" by a run that died is marked failed rather than retried: it
 * may have gone out, and a person can press Send again.
 */
async function claimDue(now: Date, limit: number): Promise<Claimed[]> {
  await prisma.outboxEmail.updateMany({
    where: { status: "sending", lockedAt: { lt: new Date(now.getTime() - 15 * 60_000) } },
    data: { status: "failed", lastError: "Interrupted while sending. It may have been delivered; send it again only if it was not." },
  });
  return prisma.$queryRaw<Claimed[]>`
    UPDATE "public"."OutboxEmail" SET "status" = 'sending', "lockedAt" = ${now}, "attempts" = "attempts" + 1
    WHERE "id" IN (
      SELECT "id" FROM "public"."OutboxEmail" WHERE "status" = 'pending' AND "dueAt" <= ${now}
      ORDER BY "dueAt" LIMIT ${limit} FOR UPDATE SKIP LOCKED
    )
    RETURNING "id", "kind", "userId", "payload", "attempts"`;
}

type Composed = { send: EmailContent; to: string } | { skip: string };

async function compose(row: Claimed): Promise<Composed> {
  const user = await prisma.user.findUnique({
    where: { id: row.userId },
    select: { id: true, email: true, name: true, role: true, active: true, emailVerified: true, EngineerProfile: true },
  });
  if (!user) return { skip: "The account no longer exists." };
  const profile = user.EngineerProfile;

  if (row.kind === "account_exists") {
    return { to: user.email, send: accountExistsEmail({ name: user.name, site: SITE_URL, engineer: user.role === "ENGINEER" }) };
  }
  if (!profile) return { skip: "There is no engineer record for this account." };

  if (row.kind === "welcome") {
    if (!user.active) return { skip: "The account is closed." };
    const confirmUrl = user.emailVerified ? null : await issueVerificationLink(user.id, user.email, SITE_URL);
    return { to: user.email, send: welcomeEmail({ name: user.name, site: SITE_URL, confirmUrl, supportEmail: SUPPORT_EMAIL }) };
  }
  if (isReminder(row.kind)) {
    const skip = reminderSkipReason({ ...profile, active: user.active, remindersEnabled: installRemindersEnabled() });
    if (skip) return { skip };
    return { to: user.email, send: installReminderEmail({ name: user.name, site: SITE_URL, last: row.kind === REMINDERS[REMINDERS.length - 1].kind }) };
  }
  if (row.kind === "status_update") {
    const historyId = (row.payload as { historyId?: string } | null)?.historyId ?? "";
    const change = await prisma.engineerStatusHistory.findUnique({
      where: { id: historyId },
      select: { toStatus: true, reason: true, profileId: true },
    });
    if (!change || change.profileId !== profile.id) return { skip: "The status change could not be found." };
    const send = statusEmail({
      name: user.name,
      site: SITE_URL,
      status: change.toStatus as EngineerStatus,
      reason: change.reason,
      supportEmail: SUPPORT_EMAIL,
    });
    return send ? { to: user.email, send } : { skip: "No email goes out for this status." };
  }
  return { skip: `Unknown email kind: ${row.kind}.` };
}

export type DrainResult = { sent: number; skipped: number; retrying: number; failed: number };

/** Sends what is due. Never throws for one bad email; each outcome is on its row. */
export async function drainOutbox(
  options: { now?: Date; limit?: number; send?: (email: OutgoingEmail) => Promise<SendResult> } = {}
): Promise<DrainResult> {
  const out: DrainResult = { sent: 0, skipped: 0, retrying: 0, failed: 0 };
  if (!fieldServicesEnabled()) return out;
  const now = options.now ?? new Date();
  const send = options.send ?? sendEmail;

  for (const row of await claimDue(now, options.limit ?? 20)) {
    let problem: string;
    let delivered = false;
    try {
      const composed = await compose(row);
      if ("skip" in composed) {
        await prisma.outboxEmail.update({ where: { id: row.id }, data: { status: "cancelled", lastError: composed.skip, lockedAt: null } });
        out.skipped += 1;
        continue;
      }
      const result = await send({ to: composed.to, subject: composed.send.subject, text: composed.send.text, html: composed.send.html });
      if (result.sent) {
        delivered = true;
        await prisma.outboxEmail.update({ where: { id: row.id }, data: { status: "sent", sentAt: new Date(), lastError: null, lockedAt: null } });
        out.sent += 1;
        continue;
      }
      problem = result.detail;
    } catch (error) {
      // The name only: a message can carry the address.
      problem = error instanceof Error ? error.name : "error";
    }
    // Delivered but not recorded: leave it "sending", which later becomes
    // "failed, may have been delivered". Retrying would send it twice.
    if (delivered) {
      out.failed += 1;
      continue;
    }
    const final = row.attempts >= MAX_ATTEMPTS;
    await prisma.outboxEmail
      .update({
        where: { id: row.id },
        data: {
          status: final ? "failed" : "pending",
          lastError: problem.slice(0, 500),
          lockedAt: null,
          ...(final ? {} : { dueAt: new Date(now.getTime() + retryDelayMs(row.attempts)) }),
        },
      })
      .catch((error) => console.error("[field-services] outbox row not updated", error instanceof Error ? error.name : "error"));
    if (final) out.failed += 1;
    else out.retrying += 1;
  }
  return out;
}

/** For next/server's after(): a send problem is recorded on the row, never shown to the person who submitted a form. */
export async function drainQuietly() {
  await drainOutbox().catch((error) => console.error("[field-services] outbox run failed", error instanceof Error ? error.name : "error"));
}
