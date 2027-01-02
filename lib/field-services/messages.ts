import "server-only";
import * as React from "react";
import crypto from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";
import type { Verdict } from "./core";
import { manage, offerTextProblem, onJobIDiscuss, type Staff } from "./jobs";
import { jobNumberOf, TAKEN_STATUSES } from "./jobs-core";
import { canBeUrgent, canDiscuss, messageProblem, worthTelling } from "./messages-core";
import { queueEmail } from "./outbox";
import { fieldServicesEnabled } from "./switch";

/**
 * Messages between an engineer and CYVRIX. Engineers never write to each other
 * or to a customer, and see our side only as "CYVRIX".
 *
 * Every change to a conversation holds the lock on the engineer's record, taken
 * after the job's when it is about one (as everywhere in jobs.ts).
 */

type Tx = Prisma.TransactionClient;
export type NewMessage = { id: string; body: string; urgent?: boolean };

const OK: Verdict = { ok: true };
const no = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const REFUSED = no("Only an administrator can answer engineers.");
const NO_ENGINEER = no("That engineer could not be found.");

const who = { id: true, userId: true, status: true, User: { select: { active: true } } } satisfies Prisma.EngineerProfileSelect;
type Who = Prisma.EngineerProfileGetPayload<{ select: typeof who }>;

async function lockWho(tx: Tx, where: { id: string } | { userId: string }): Promise<Who | null> {
  const found = await tx.engineerProfile.findUnique({ where: "id" in where ? { id: where.id } : { userId: where.userId }, select: { id: true } });
  if (!found) return null;
  await tx.$queryRaw`SELECT 1 FROM "public"."EngineerProfile" WHERE "id" = ${found.id} FOR UPDATE`;
  return tx.engineerProfile.findUnique({ where: { id: found.id }, select: who });
}

async function conversation(tx: Tx, profileId: string, jobId: string | null) {
  const found = await tx.engineerConversation.findFirst({ where: { profileId, jobId } });
  if (found) return found;
  const profile = await tx.engineerProfile.findUnique({ where: { id: profileId }, select: { User: { select: { name: true, email: true } } } });
  const engineerName = profile ? (profile.User.name ?? profile.User.email) : "Deleted engineer";
  return tx.engineerConversation.create({ data: { id: crypto.randomUUID(), profileId, jobId, engineerName } });
}

/** Null for a message we do not have. Sent again after a lost connection, it is already done; any other use of its id is refused. */
async function already(tx: Tx, m: NewMessage, profileId: string, jobId: string | null, authorId: string): Promise<Verdict | null> {
  const before = await tx.engineerMessage.findUnique({ where: { id: m.id }, include: { Conversation: { select: { profileId: true, jobId: true } } } });
  if (!before) return null;
  const same = before.Conversation.profileId === profileId && before.Conversation.jobId === jobId && before.authorId === authorId && before.body === m.body;
  return same ? OK : no("That message could not be sent. Reload the page and try again.");
}

/** Adds the message, and says whether the other side should be told. */
async function add(tx: Tx, c: { id: string }, m: NewMessage, from: { staff: boolean; userId: string }, now: Date): Promise<boolean> {
  const unread = await tx.engineerMessage.findMany({ where: { conversationId: c.id, fromStaff: from.staff, readAt: null }, orderBy: { createdAt: "desc" }, take: 50, select: { createdAt: true, urgent: true } });
  await tx.engineerMessage.create({ data: { id: m.id, conversationId: c.id, fromStaff: from.staff, authorId: from.userId, body: m.body, urgent: Boolean(m.urgent), createdAt: now } });
  return worthTelling(unread, Boolean(m.urgent), now);
}

/** Who answers: for a job whoever created it, otherwise whoever last wrote to this engineer. Failing those, and for anything urgent, every administrator. */
async function answerers(tx: Tx, c: { id: string }, job: { createdById: string } | null, urgent: boolean): Promise<string[]> {
  const admins = (await tx.user.findMany({ where: { active: true, role: { in: ["ADMIN", "SUPER_ADMIN"] } }, select: { id: true } })).map((u) => u.id);
  if (urgent) return admins;
  const usual = job?.createdById ?? (await tx.engineerMessage.findFirst({ where: { conversationId: c.id, fromStaff: true }, orderBy: { createdAt: "desc" }, select: { authorId: true } }))?.authorId;
  return usual && admins.includes(usual) ? [usual] : admins;
}

async function fromEngineer(tx: Tx, me: { id: string; userId: string }, job: { id: string; createdById: string; engineerId: string | null; status: string; Assignment?: { profileId: string | null; status: string }[] } | null, m: NewMessage): Promise<Verdict> {
  const done = await already(tx, m, me.id, job?.id ?? null, me.userId);
  if (done) return done;
  const now = new Date();
  const urgent = Boolean(m.urgent) && canBeUrgent(job, me.id);
  const c = await conversation(tx, me.id, job?.id ?? null);
  const tell = await add(tx, c, { ...m, urgent }, { staff: false, userId: me.userId }, now);
  await tx.engineerConversation.update({ where: { id: c.id }, data: { lastMessageAt: now, waitingSince: c.waitingSince ?? now, urgent: c.urgent || urgent } });
  if (tell) {
    for (const userId of await answerers(tx, c, job, urgent)) {
      await queueEmail(tx, { dedupeKey: `message_staff:${m.id}:${userId}`, kind: "message_staff", userId, payload: { messageId: m.id } });
    }
  }
  return OK;
}

/** From the engineer. About a job only while approved and offered it or after taking it; in general at any stage of their application. */
export async function writeToUs(userId: string, jobId: string | null, m: NewMessage): Promise<Verdict> {
  if (!fieldServicesEnabled()) return no("Messages are switched off at the moment. Write to support@cyvrix.co.uk.");
  const problem = messageProblem(m.body);
  if (problem) return no(problem);
  if (jobId) return onJobIDiscuss(userId, jobId, (tx, job, me) => fromEngineer(tx, me, job, m));
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    const me = await lockWho(tx, { userId });
    if (!me || !me.User.active || me.status === "email_pending") return no("Your message could not be sent. Write to support@cyvrix.co.uk.");
    return fromEngineer(tx, me, null, m);
  });
}

/** From us. The engineer is told by email, and on their phone if they asked for that. */
export async function writeToEngineer(staff: Staff, profileId: string, jobId: string | null, m: NewMessage): Promise<Verdict> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  const problem = messageProblem(m.body);
  if (problem) return no(problem);
  const send = async (tx: Tx, to: Who): Promise<Verdict> => {
    const done = await already(tx, m, to.id, jobId, staff.id);
    if (done) return done;
    const now = new Date();
    const c = await conversation(tx, to.id, jobId);
    const tell = await add(tx, c, { id: m.id, body: m.body }, { staff: true, userId: staff.id }, now);
    await tx.engineerConversation.update({ where: { id: c.id }, data: { lastMessageAt: now, waitingSince: null, urgent: false } });
    if (tell) await queueEmail(tx, { dedupeKey: `message:${m.id}`, kind: "message", userId: to.userId, payload: { messageId: m.id } });
    // The words stay in the conversation.
    await audit(tx, staff.id, "engineer_message.sent", c.id, { profileId: to.id, ...(jobId ? { jobId } : {}) });
    return OK;
  };
  if (!jobId) {
    return prisma.$transaction(async (tx): Promise<Verdict> => {
      const to = await lockWho(tx, { id: profileId });
      if (!to) return NO_ENGINEER;
      if (!to.User.active || to.status === "email_pending") return no("This engineer cannot read messages: their account is closed or their email address is not confirmed.");
      return send(tx, to);
    });
  }
  return manage(staff, jobId, async (tx, job, now) => {
    const to = await lockWho(tx, { id: profileId });
    if (!to) return NO_ENGINEER;
    if (!to.User.active || to.status !== "approved") return no("This engineer is not approved at the moment, so they cannot open their jobs. Write in their general conversation instead.");
    if (!canDiscuss(job.Offer.filter((o) => o.profileId === to.id), now)) return no("This engineer is not on the job and has no open offer for it. Write in their general conversation instead.");
    // The same rule as the offer itself: the customer and the site stay private until they accept.
    const hidden = { customerName: job.customerName, siteAddress: job.siteAddress, contactName: job.contactName, contactPhone: job.contactPhone, town: job.town };
    const holdsJob = job.Assignment.some((a) => a.profileId === to.id)
      || job.Offer.some((o) => o.profileId === to.id && TAKEN_STATUSES.includes(o.status))
      || (job.Assignment.length === 0 && job.engineerId === to.id);
    if (!holdsJob && offerTextProblem({ title: m.body, description: "", requirements: null, terms: "", ...hidden })) {
      return no("This engineer does not have the job, and your message names the customer, the site or the contact. Take that out.");
    }
    return send(tx, to);
  });
}

const audit = (tx: Tx, userId: string, action: string, entityId: string, metadata: Record<string, string>) =>
  tx.auditLog.create({ data: { id: crypto.randomUUID(), userId, action, entityType: "EngineerConversation", entityId, metadata } });

/** Takes a conversation off the waiting list without writing anything, for a "thank you". Refused if something newer has arrived than the person saw. */
export async function noReplyNeeded(staff: Staff, conversationId: string, lastSeenId: string): Promise<Verdict> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    const found = await tx.engineerConversation.findUnique({ where: { id: conversationId }, select: { profileId: true } });
    if (!found?.profileId || !(await lockWho(tx, { id: found.profileId }))) return no("That conversation could not be found.");
    const c = await tx.engineerConversation.findUniqueOrThrow({ where: { id: conversationId }, include: { Message: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { id: true } } } });
    if (!c.waitingSince) return OK;
    if (c.Message[0]?.id !== lastSeenId) return no("They have written again since you opened this. Read it first.");
    await tx.engineerConversation.update({ where: { id: c.id }, data: { waitingSince: null, urgent: false } });
    await audit(tx, staff.id, "engineer_message.no_reply_needed", c.id, { ...(c.profileId ? { profileId: c.profileId } : {}) });
    return OK;
  });
}

/** Marks what was on screen as read: everything from the other side up to the message named. Anything later stays unread. */
async function markRead(where: Prisma.EngineerConversationWhereInput, fromStaff: boolean, lastSeenId: string) {
  const seen = await prisma.engineerMessage.findFirst({ where: { id: lastSeenId, Conversation: where }, select: { conversationId: true, createdAt: true } });
  if (!seen) return 0;
  const { count } = await prisma.engineerMessage.updateMany({ where: { conversationId: seen.conversationId, fromStaff, readAt: null, OR: [{ createdAt: { lt: seen.createdAt } }, { createdAt: seen.createdAt, id: { lte: lastSeenId } }] }, data: { readAt: new Date() } });
  return count;
}

export const engineerHasRead = (userId: string, lastSeenId: string) => markRead({ Profile: { userId } }, true, lastSeenId);
export const staffHaveRead = async (staff: Staff, lastSeenId: string) => (canReviewEngineers(staff.role) ? markRead({}, false, lastSeenId) : 0);

// ── Reading ────────────────────────────────────────────────────────────────

type Viewer = { id: string; status: string };
/** Like the rest of a job, its messages are closed to someone who is not approved. */
const readable = (me: Viewer): Prisma.EngineerConversationWhereInput => ({ profileId: me.id, ...(me.status === "approved" ? {} : { jobId: null }) });

/** How many messages a page shows at a time. */
export const THREAD_PAGE = 100;
const LAST = { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { body: true, fromStaff: true } } satisfies Prisma.EngineerConversation$MessageArgs;
const JOB = { select: { id: true, number: true, title: true } } as const;

/** Shared by the page and the menu in one request. */
export const unreadForEngineer = React.cache((profileId: string, approved: boolean) =>
  prisma.engineerMessage.count({ where: { fromStaff: true, readAt: null, Conversation: readable({ id: profileId, status: approved ? "approved" : "" }) } })
);

export const unreadAboutJob = (me: Viewer, jobId: string) => prisma.engineerMessage.count({ where: { fromStaff: true, readAt: null, Conversation: { AND: [readable(me), { jobId }] } } });

export const myConversations = (me: Viewer) =>
  prisma.engineerConversation.findMany({
    where: readable(me),
    orderBy: { lastMessageAt: "desc" },
    take: 100,
    select: { id: true, jobId: true, lastMessageAt: true, Job: JOB, Message: LAST, _count: { select: { Message: { where: { fromStaff: true, readAt: null } } } } },
  });

/** The newest page, or the one before a message. A message that is not in this conversation gives the newest. */
async function messages(conversationId: string | undefined, beforeId?: string) {
  if (!conversationId) return { list: [], more: false, earlier: false };
  const before = beforeId ? await prisma.engineerMessage.findFirst({ where: { id: beforeId, conversationId }, select: { id: true, createdAt: true } }) : null;
  const rows = await prisma.engineerMessage.findMany({
    where: { conversationId, ...(before ? { OR: [{ createdAt: { lt: before.createdAt } }, { createdAt: before.createdAt, id: { lt: before.id } }] } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: THREAD_PAGE + 1,
  });
  return { list: rows.slice(0, THREAD_PAGE).reverse(), more: rows.length > THREAD_PAGE, earlier: before !== null };
}

/** One conversation as the engineer may see it, or null. Which of us wrote is left out. */
export async function threadForEngineer(me: Viewer, jobId: string | null, before?: string, now = new Date()) {
  if (jobId && me.status !== "approved") return null;
  const [job, c] = await Promise.all([
    jobId ? prisma.fieldJob.findUnique({ where: { id: jobId }, select: { ...JOB.select, status: true, engineerId: true, Offer: { where: { profileId: me.id }, select: { status: true, expiresAt: true } }, Assignment: { where: { profileId: me.id }, select: { profileId: true, status: true } } } }) : null,
    prisma.engineerConversation.findFirst({ where: { profileId: me.id, jobId }, select: { id: true } }),
  ]);
  if (jobId && !job?.Offer.length) return null;
  const { list, more, earlier } = await messages(c?.id, before);
  return {
    job: job && { id: job.id, number: job.number, title: job.title },
    open: job ? canDiscuss(job.Offer, now) : me.status !== "email_pending",
    urgent: canBeUrgent(job, me.id),
    messages: list.map((m) => ({ id: m.id, fromStaff: m.fromStaff, body: m.body, urgent: m.urgent, createdAt: m.createdAt, readAt: m.readAt })),
    more,
    earlier,
  };
}

/** For administrators. `waiting` is the list to work through, urgent and longest first. */
export function staffConversations(view: "waiting" | "all", q: string) {
  const number = jobNumberOf(q);
  return prisma.engineerConversation.findMany({
    where: {
      ...(view === "waiting" ? { waitingSince: { not: null }, profileId: { not: null } } : {}),
      ...(q
        ? {
            OR: [
              { Profile: { is: { User: { name: { contains: q, mode: "insensitive" } } } } },
              { Message: { some: { body: { contains: q, mode: "insensitive" } } } },
              { Job: { title: { contains: q, mode: "insensitive" } } },
              ...(number ? [{ Job: { number } }] : []),
            ],
          }
        : {}),
    },
    orderBy: view === "waiting" ? [{ urgent: "desc" }, { waitingSince: "asc" }] : { lastMessageAt: "desc" },
    take: 200,
    select: {
      id: true, jobId: true, engineerName: true, lastMessageAt: true, waitingSince: true, urgent: true, Job: JOB, Message: LAST,
      Profile: { select: { id: true, User: { select: { name: true, email: true } } } },
      _count: { select: { Message: { where: { fromStaff: false, readAt: null } } } },
    },
  });
}

export const waitingConversations = () => prisma.engineerConversation.count({ where: { waitingSince: { not: null }, profileId: { not: null } } });

/** One conversation for administrators, with who of us wrote what. Null when there is no such engineer, or they were never offered the job. */
export async function threadForStaff(profileId: string, jobId: string | null, before?: string, now = new Date()) {
  const [profile, job, c, others] = await Promise.all([
    prisma.engineerProfile.findUnique({ where: { id: profileId }, select: { id: true, status: true, User: { select: { name: true, email: true, active: true } } } }),
    jobId ? prisma.fieldJob.findUnique({ where: { id: jobId }, select: { ...JOB.select, status: true, engineerId: true, Offer: { where: { profileId }, select: { status: true, expiresAt: true } }, Assignment: { where: { profileId }, select: { profileId: true, status: true } } } }) : null,
    prisma.engineerConversation.findFirst({ where: { profileId, jobId }, select: { id: true, waitingSince: true, urgent: true } }),
    prisma.engineerConversation.findMany({ where: { profileId, ...(jobId ? { OR: [{ jobId: null }, { jobId: { not: jobId } }] } : { jobId: { not: null } }) }, orderBy: { lastMessageAt: "desc" }, take: 20, select: { id: true, jobId: true, waitingSince: true, Job: JOB } }),
  ]);
  if (!profile || (jobId && !job?.Offer.length)) return null;
  const { list, more, earlier } = await messages(c?.id, before);
  const authors = await prisma.user.findMany({ where: { id: { in: [...new Set(list.filter((m) => m.fromStaff).map((m) => m.authorId))] } }, select: { id: true, name: true, email: true } });
  const names = new Map(authors.map((u) => [u.id, u.name ?? u.email]));
  const closed = !profile.User.active || profile.status === "email_pending"
    ? "They cannot read messages: their account is closed or their email address is not confirmed."
    : job && (profile.status !== "approved" || !canDiscuss(job.Offer, now))
      ? "They cannot read new messages about this job, because they are not approved, or are not on it and have no open offer. Write in their general conversation instead."
      : null;
  return { profile, job, conversation: c, others, closed, messages: list.map((m) => ({ ...m, author: m.fromStaff ? (names.get(m.authorId) ?? "CYVRIX") : null })), more, earlier };
}
