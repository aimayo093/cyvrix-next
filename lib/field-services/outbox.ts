import "server-only";
import crypto from "node:crypto";
import { Prisma, type UserRole } from "@/generated/prisma";
import { issueVerificationLink } from "@/lib/email-verification";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";
import { availableTransports, sendEmail, type OutgoingEmail, type SendResult } from "@/lib/send-email";
import { SITE_URL } from "@/lib/structured-data";
import { isReminder, MAX_ATTEMPTS, REMINDERS, reminderSkipReason, retryDelayMs, type EngineerStatus } from "./core";
import { accountExistsEmail, installReminderEmail, interviewEmail, invoiceStaffEmail, invoiceUpdateEmail, jobOfferEmail, jobStaffEmail, jobUpdateEmail, messageEmail, messageStaffEmail, slaAlertEmail, statusEmail, welcomeEmail, type EmailContent } from "./emails";
import { slaStatusForRow } from "./sla";
import { slaAlertDedupeKey, slaAlertStillApplies, type SlaAlertState } from "./sla-alerts-core";
import { invoicePath, staffInvoicePath } from "./invoices-core";
import { durationText, eventText, HELD_STATUSES, jobReference, jobWhen, offerIsOpen } from "./jobs-core";
import { canDiscuss, staffThreadPath, threadPath } from "./messages-core";
import { hasPushDevice, pushTo, type PushPost } from "./push";
import { invoicePush, messagePush, offerPush, PUSH_STALE_MS, pushCategoryFor, pushKeys, pushKindFor, pushOf, readPushPrefs, statusPush, updatePush, type PushMessage } from "./push-core";
import { fieldServicesEnabled, installRemindersEnabled } from "./switch";

/**
 * Emails owed to engineers, and to staff about their jobs, and the phone
 * notifications that go with some of them.
 *
 * A row is written in the same transaction as the event that owes it, so
 * registration never fails because a mail server is down. Sending happens
 * afterwards: straight after the response, and again from the daily job for
 * anything left. The unique dedupeKey means an event owes one email, ever.
 */

type Tx = Prisma.TransactionClient;

export const SUPPORT_EMAIL = "support@cyvrix.co.uk";

/** With a phone notification as well, for those that have one and engineers who turned them on. Each has its own row, so neither can hold up or repeat the other. */
export async function queueEmail(
  tx: Tx | typeof prisma,
  row: { dedupeKey: string; kind: string; userId: string; payload?: Record<string, string>; dueAt?: Date }
): Promise<boolean> {
  const common = { userId: row.userId, payload: row.payload ?? {}, dueAt: row.dueAt ?? new Date() };
  const pushKind = pushKeys() ? pushKindFor(row.kind) : null;
  if (pushKind && (await hasPushDevice(tx, row.userId))) {
    await tx.outboxEmail.createMany({ data: [{ id: crypto.randomUUID(), dedupeKey: `push:${row.dedupeKey}`, kind: pushKind, ...common }], skipDuplicates: true });
  }
  const result = await tx.outboxEmail.createMany({ data: [{ id: crypto.randomUUID(), dedupeKey: row.dedupeKey, kind: row.kind, ...common }], skipDuplicates: true });
  return result.count === 1;
}

/** The invitation now, and the three optional reminders for later. */
export async function queueWelcome(tx: Tx, userId: string, now: Date) {
  await queueEmail(tx, { dedupeKey: `welcome:${userId}`, kind: "welcome", userId, dueAt: now });
  for (const r of REMINDERS) {
    await queueEmail(tx, { dedupeKey: `${r.kind}:${userId}`, kind: r.kind, userId, dueAt: new Date(now.getTime() + r.afterMs) });
  }
}

type Claimed = { id: string; kind: string; userId: string; payload: unknown; attempts: number; dueAt: Date };

/**
 * A row left "sending" by a run that died is marked failed rather than retried:
 * it may have gone out, and a person can press Send again.
 */
async function failInterrupted(now: Date) {
  await prisma.outboxEmail.updateMany({
    where: { status: "sending", lockedAt: { lt: new Date(now.getTime() - 15 * 60_000) } },
    data: { status: "failed", lastError: "Interrupted while sending. It may have been delivered; send it again only if it was not." },
  });
}

/**
 * Takes one row that is due, so two runs at once never send the same one, and a
 * run that is cut off strands at most the email it was sending. Notifications go
 * first: they are quick, and are no use behind a queue of slow emails.
 *
 * "=" and not "IN": with IN, Postgres may run the inner query once for every
 * row of a small table, which takes them all and sends only the first.
 */
async function claimNext(now: Date, emails: boolean): Promise<Claimed | undefined> {
  const rows = await prisma.$queryRaw<Claimed[]>`
    UPDATE "public"."OutboxEmail" SET "status" = 'sending', "lockedAt" = ${now}, "attempts" = "attempts" + 1
    WHERE "id" = (
      SELECT "id" FROM "public"."OutboxEmail" WHERE "status" = 'pending' AND "dueAt" <= ${now}
        AND (${emails} OR starts_with("kind", 'push_'))
      ORDER BY starts_with("kind", 'push_') DESC, "dueAt" LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    RETURNING "id", "kind", "userId", "payload", "attempts", "dueAt"`;
  return rows[0];
}

type Composed = { send: EmailContent; to: string; push?: PushMessage | null } | { skip: string };

/** Read when it is sent, so a late retry never offers a job that has gone or sends someone to one that is off. */
async function composeJob(row: Claimed, user: { email: string; name: string | null; active: boolean }, profile: { id: string; status: string }): Promise<Composed> {
  if (!user.active) return { skip: "The account is closed." };
  const { offerId = "", eventId = "" } = (row.payload ?? {}) as { offerId?: string; eventId?: string };
  if (row.kind === "job_offer") {
    const offer = await prisma.fieldJobOffer.findUnique({ where: { id: offerId }, include: { Job: true } });
    if (!offer || offer.profileId !== profile.id) return { skip: "The offer could not be found." };
    if (!offerIsOpen(offer, new Date()) || ["completed", "cancelled"].includes(offer.Job.status) || profile.status !== "approved") return { skip: "The offer is no longer open." };
    return {
      to: user.email,
      push: offerPush({ jobId: offer.jobId, answerBy: jobWhen(offer.expiresAt) }),
      send: jobOfferEmail({
        name: user.name, site: SITE_URL, jobId: offer.jobId, reference: jobReference(offer.Job.number), title: offer.Job.title, town: offer.Job.town,
        when: jobWhen(offer.Job.startsAt), duration: durationText(offer.Job.durationMinutes), answerBy: jobWhen(offer.expiresAt),
      }),
    };
  }
  const event = await prisma.fieldJobEvent.findUnique({ where: { id: eventId }, include: { Job: { select: { number: true, status: true, engineerId: true } } } });
  if (!event || event.profileId !== profile.id) return { skip: "The job update could not be found." };
  const activeAssignment = await prisma.fieldJobAssignment.count({ where: { jobId: event.jobId, profileId: profile.id, status: { in: [...HELD_STATUSES] } } });
  const activeAfterEvent = await prisma.fieldJobAssignment.count({
    where: { jobId: event.jobId, profileId: profile.id, acceptedAt: { gt: event.createdAt } },
  });
  const legacyHolder = event.Job.engineerId === profile.id && HELD_STATUSES.includes(event.Job.status);
  if (event.kind === "site_changed" && activeAssignment === 0 && !legacyHolder) return { skip: "The engineer is no longer on the job." };
  if (event.kind === "report_returned") {
    if (activeAfterEvent > 0) return { skip: "The job has moved on since." };
    const returned = await prisma.fieldJobAssignment.count({ where: { jobId: event.jobId, profileId: profile.id, status: "rework_required" } });
    if (returned === 0 && !(event.Job.engineerId === profile.id && event.Job.status === "rework_required")) return { skip: "The job has moved on since." };
  }
  // Taken off and then given the job again: "please do not attend" would now be wrong.
  if (event.kind === "released" && (activeAfterEvent > 0 || activeAssignment > 0 || (event.Job.engineerId === profile.id && HELD_STATUSES.includes(event.Job.status)))) {
    return { skip: "The engineer has the job again." };
  }
  if (event.kind === "paid" && !(await prisma.fieldJobEarning.count({ where: { jobId: event.jobId, profileId: profile.id, status: "paid" } }))) return { skip: "The payment record was corrected." };
  const send = jobUpdateEmail({ name: user.name, site: SITE_URL, jobId: event.jobId, reference: jobReference(event.Job.number), kind: event.kind, supportEmail: SUPPORT_EMAIL });
  return send
    ? { to: user.email, send, push: updatePush({ jobId: event.jobId, kind: event.kind }) }
    : { skip: "No email goes out for this update." };
}

async function composeJobStaff(row: Claimed, user: { email: string; role: UserRole; active: boolean }): Promise<Composed> {
  if (!user.active || !canReviewEngineers(user.role)) return { skip: "This person no longer manages jobs." };
  const event = await prisma.fieldJobEvent.findUnique({ where: { id: (row.payload as { eventId?: string } | null)?.eventId ?? "" }, include: { Job: { select: { number: true, title: true } } } });
  if (!event) return { skip: "The job update could not be found." };
  const engineer = event.profileId ? await prisma.engineerProfile.findUnique({ where: { id: event.profileId }, select: { User: { select: { name: true } } } }) : null;
  return {
    to: user.email,
    send: jobStaffEmail({
      site: SITE_URL, jobId: event.jobId, reference: jobReference(event.Job.number), title: event.Job.title, what: eventText(event),
      engineer: engineer?.User.name ?? "no longer on record", hasNote: Boolean(event.note),
    }),
  };
}

/** Read afresh, so an invoice withdrawn or dealt with since is not announced. */
async function composeInvoice(row: Claimed, user: { email: string; name: string | null; role: UserRole; active: boolean }, profile: { id: string } | null): Promise<Composed> {
  if (!user.active) return { skip: "The account is closed." };
  const { invoiceId = "", what = "" } = (row.payload ?? {}) as { invoiceId?: string; what?: string };
  const invoice = await prisma.engineerInvoice.findUnique({ where: { id: invoiceId }, select: { id: true, number: true, engineerName: true, profileId: true, status: true } });
  if (!invoice) return { skip: "The invoice could not be found." };
  if (row.kind === "invoice_staff") {
    if (!canReviewEngineers(user.role)) return { skip: "This person no longer deals with invoices." };
    if (invoice.status !== "received") return { skip: "The invoice has already been dealt with." };
    return { to: user.email, send: invoiceStaffEmail({ site: SITE_URL, path: staffInvoicePath(invoice.id), number: invoice.number, engineer: invoice.engineerName }) };
  }
  if (!profile || invoice.profileId !== profile.id) return { skip: "The invoice could not be found." };
  if (invoice.status !== (what === "payment_corrected" ? "accepted" : what)) return { skip: "The invoice has changed since." };
  const path = invoicePath(invoice.id);
  const send = invoiceUpdateEmail({ name: user.name, site: SITE_URL, path, number: invoice.number, what, supportEmail: SUPPORT_EMAIL });
  return send ? { to: user.email, send, push: invoicePush(path) } : { skip: "No email goes out for this." };
}

/** Skipped once it has been read: opening the app is quicker than the post. */
async function composeMessage(row: Claimed, user: { email: string; name: string | null; role: UserRole; active: boolean }, profile: { id: string; status: string } | null): Promise<Composed> {
  if (!user.active) return { skip: "The account is closed." };
  const message = await prisma.engineerMessage.findUnique({
    where: { id: (row.payload as { messageId?: string } | null)?.messageId ?? "" },
    include: { Conversation: { include: { Job: { select: { number: true, Offer: { select: { profileId: true, status: true, expiresAt: true } } } }, Profile: { select: { User: { select: { name: true } } } } } } },
  });
  if (!message) return { skip: "The message could not be found." };
  if (message.readAt) return { skip: "It has already been read in the app." };
  const { profileId, jobId, Job, Profile } = message.Conversation;
  const reference = Job ? jobReference(Job.number) : null;
  if (row.kind === "message_staff") {
    if (!canReviewEngineers(user.role)) return { skip: "This person no longer answers engineers." };
    if (!profileId || !Profile) return { skip: "The engineer account no longer exists." };
    return { to: user.email, send: messageStaffEmail({ site: SITE_URL, path: staffThreadPath(profileId, jobId), reference, engineer: Profile.User.name ?? "an engineer", urgent: message.urgent }) };
  }
  if (profileId !== profile?.id) return { skip: "The message could not be found." };
  if (jobId && profile.status !== "approved") return { skip: "The engineer cannot open their jobs at the moment." };
  if (Job && !canDiscuss(Job.Offer.filter((o) => o.profileId === profileId), new Date())) return { skip: "The offer has ended, so the conversation is closed." };
  const path = threadPath(jobId);
  return { to: user.email, send: messageEmail({ name: user.name, site: SITE_URL, path, reference }), push: messagePush(path) };
}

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
  if (row.kind === "job_staff") return composeJobStaff(row, user);
  if (row.kind === "sla_alert") {
    if (!user.active || !canReviewEngineers(user.role)) return { skip: "This person no longer receives SLA alerts." };
    const { jobId = "", targetKey = "", state = "" } = (row.payload ?? {}) as { jobId?: string; targetKey?: string; state?: string };
    if (state !== "due_soon" && state !== "breached") return { skip: "Unknown SLA alert state." };
    const setting = await prisma.fieldMatchingSetting.findUnique({ where: { id: "default" }, select: { slaAlertUserIds: true } });
    if (!setting?.slaAlertUserIds.includes(user.id)) return { skip: "This person no longer receives SLA alerts." };
    const snapshot = await prisma.fieldJobSla.findUnique({
      where: { jobId },
      include: { Job: { select: { id: true, number: true, title: true, status: true } } },
    });
    if (!snapshot || snapshot.pausedAt || ["draft", "completed", "cancelled"].includes(snapshot.Job.status)) return { skip: "The job is no longer under SLA." };
    const events = await prisma.fieldJobEvent.findMany({ where: { jobId }, orderBy: { createdAt: "asc" }, select: { kind: true, toStatus: true, createdAt: true } });
    const current = slaStatusForRow(snapshot, events, new Date());
    const target = current.targets.find((t) => t.key === targetKey);
    if (!target) return { skip: "The SLA state has changed since." };
    if (state === "due_soon" && target.state === "breached") {
      // The warning crossed its deadline while waiting: create the breach row
      // and cancel this warning so the administrator gets the correct alert.
      await prisma.outboxEmail.createMany({
        data: [{
          id: crypto.randomUUID(),
          dedupeKey: slaAlertDedupeKey(jobId, targetKey, "breached", user.id),
          kind: "sla_alert",
          userId: user.id,
          payload: { jobId, targetKey, state: "breached" },
          dueAt: new Date(),
        }],
        skipDuplicates: true,
      });
      return { skip: "The SLA target is now breached; a breach alert takes over." };
    }
    if (!slaAlertStillApplies(target.state, state as SlaAlertState)) return { skip: "The SLA state has changed since." };
    return {
      to: user.email,
      send: slaAlertEmail({
        site: SITE_URL, jobId, reference: jobReference(snapshot.Job.number), title: snapshot.Job.title,
        policy: snapshot.policyName, target: target.label, state, dueAt: jobWhen(target.dueAt), minutesLate: target.minutesLate,
      }),
    };
  }
  if (row.kind === "message" || row.kind === "message_staff") return composeMessage(row, user, profile);
  if (row.kind === "invoice_staff" || row.kind === "invoice_update") return composeInvoice(row, user, profile);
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
  if (row.kind === "interview_proposed" || row.kind === "interview_update") {
    if (!user.active) return { skip: "The account is closed." };
    const { interviewId = "", what = "proposed" } = (row.payload ?? {}) as { interviewId?: string; what?: string };
    const interview = await prisma.engineerInterview.findFirst({ where: { id: interviewId, profileId: profile.id } });
    if (!interview) return { skip: "The interview could not be found." };
    if (row.kind === "interview_proposed" && interview.status !== "proposed") return { skip: "The interview has changed since." };
    if (row.kind === "interview_update" && !["scheduled", "cancelled"].includes(what)) return { skip: "No email goes out for this update." };
    if (row.kind === "interview_update" && interview.status !== what) return { skip: "The interview has changed since." };
    const whenText = jobWhen(interview.startsAt);
    const send = interviewEmail({
      name: user.name,
      site: SITE_URL,
      what: row.kind === "interview_proposed" ? "proposed" : (what as "scheduled" | "cancelled"),
      when: whenText,
      reason: interview.cancelReason,
    });
    return send ? { to: user.email, send } : { skip: "No email goes out for this update." };
  }
  if (row.kind === "job_offer" || row.kind === "job_update") return composeJob(row, user, profile);
  if (row.kind === "status_update") {
    const historyId = (row.payload as { historyId?: string } | null)?.historyId ?? "";
    const change = await prisma.engineerStatusHistory.findUnique({
      where: { id: historyId },
      select: { toStatus: true, reason: true, profileId: true },
    });
    if (!change || change.profileId !== profile.id) return { skip: "The status change could not be found." };
    // A late retry must not say "approved" to someone since suspended.
    if (change.toStatus !== profile.status) return { skip: "The status has changed since." };
    const send = statusEmail({
      name: user.name,
      site: SITE_URL,
      status: change.toStatus as EngineerStatus,
      reason: change.reason,
      supportEmail: SUPPORT_EMAIL,
    });
    // They have just submitted it themselves, with the phone in their hand.
    return send ? { to: user.email, send, push: change.toStatus === "submitted" ? null : statusPush } : { skip: "No email goes out for this status." };
  }
  return { skip: `Unknown email kind: ${row.kind}.` };
}

/**
 * One notification, tried once. Trying again later would mean a phone buzzing
 * about old news, and the email carries the same message. It is read afresh like
 * the email, so a job that has gone is not announced.
 */
async function sendPushRow(row: Claimed, emailKind: string, now: Date, post?: PushPost): Promise<{ status: "sent" | "failed" | "cancelled"; detail: string | null }> {
  if (now.getTime() - row.dueAt.getTime() > PUSH_STALE_MS) return { status: "cancelled", detail: "Too late to be worth a notification. The email is separate." };
  const category = pushCategoryFor(emailKind);
  if (category) {
    const profile = await prisma.engineerProfile.findUnique({ where: { userId: row.userId }, select: { pushPrefs: true } });
    if (!readPushPrefs(profile?.pushPrefs)[category]) return { status: "cancelled", detail: "Phone notifications for this category are turned off. The email is separate." };
  }
  const composed = await compose({ ...row, kind: emailKind });
  if ("skip" in composed) return { status: "cancelled", detail: composed.skip };
  if (!composed.push) return { status: "cancelled", detail: "There is no notification for this." };
  const result = await pushTo(row.userId, composed.push, { send: post });
  if (result.sent > 0) return { status: "sent", detail: null };
  return result.failed ? { status: "failed", detail: "The phone's notification service did not accept it. The email is separate." } : { status: "cancelled", detail: "Notifications are turned off." };
}

export type DrainResult = { sent: number; skipped: number; retrying: number; failed: number };

/** Sends what is due, up to `limit` and until `stopAt`. Never throws for one bad email; each outcome is on its row. */
export async function drainOutbox(
  options: { now?: Date; limit?: number; stopAt?: number; send?: (email: OutgoingEmail) => Promise<SendResult>; push?: PushPost } = {}
): Promise<DrainResult> {
  const out: DrainResult = { sent: 0, skipped: 0, retrying: 0, failed: 0 };
  if (!fieldServicesEnabled()) return out;
  const now = options.now ?? new Date();
  const send = options.send ?? sendEmail;

  await failInterrupted(now);
  // No email can be sent, so none is tried: an attempt would count towards
  // giving up, and a welcome would end a confirmation link already delivered.
  // The admin's Emails tab and the daily job both say so.
  const emails = Boolean(options.send) || availableTransports().length > 0;
  for (let n = 0; n < (options.limit ?? 20); n += 1) {
    if (options.stopAt && Date.now() > options.stopAt) break;
    const row = await claimNext(now, emails);
    if (!row) break;
    const emailKind = pushOf(row.kind);
    if (emailKind) {
      const { status, detail } = await sendPushRow(row, emailKind, now, options.push).catch(() => ({ status: "failed" as const, detail: "Something went wrong on our side. The email is separate." }));
      await prisma.outboxEmail
        .update({ where: { id: row.id }, data: { status, lastError: detail, lockedAt: null, ...(status === "sent" ? { sentAt: new Date() } : {}) } })
        .catch((error) => console.error("[field-services] outbox row not updated", error instanceof Error ? error.name : "error"));
      out[status === "cancelled" ? "skipped" : status] += 1;
      continue;
    }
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
