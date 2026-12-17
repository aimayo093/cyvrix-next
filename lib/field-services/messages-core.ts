/**
 * Messages between an engineer and CYVRIX: the parts that need no database, so
 * pages and tests can use them on their own.
 */
import { HELD_STATUSES, offerIsOpen, TAKEN_STATUSES } from "./jobs-core";

/** The database refuses more. */
export const MAX_MESSAGE = 2000;
/** The address of the conversation that is about no job. */
export const GENERAL = "general";

/** Counted as the database does, so an emoji is one character. */
export const messageLength = (body: string) => [...body].length;

export function messageProblem(body: string): string | null {
  if (!body.trim()) return "Write a message first.";
  return messageLength(body) > MAX_MESSAGE ? `Keep it under ${MAX_MESSAGE} characters. Send the rest as a second message.` : null;
}

type Offer = { status: string; expiresAt: Date };

/** A job can be asked about while its offer is open, and from accepting it onwards, even after they are off it: there may be pay or an expense to settle. */
export const canDiscuss = (offers: Offer[], now: Date) => offers.some((o) => TAKEN_STATUSES.includes(o.status) || offerIsOpen(o, now));

/** Only for someone with the job in hand. Everyone else can wait for a reply. */
export const canBeUrgent = (job: { engineerId: string | null; status: string } | null, profileId: string) => job !== null && job.engineerId === profileId && HELD_STATUSES.includes(job.status);

/** One email is enough while nothing has been read, for this long. */
export const NOTICE_GAP_MS = 12 * 3_600_000;
export const URGENT_GAP_MS = 10 * 60_000;

/** Whether to tell the other side, given their unread messages from this sender in the same conversation. */
export const worthTelling = (unread: { createdAt: Date; urgent: boolean }[], urgent: boolean, now: Date) =>
  !unread.some((m) => (urgent ? m.urgent && now.getTime() - m.createdAt.getTime() < URGENT_GAP_MS : now.getTime() - m.createdAt.getTime() < NOTICE_GAP_MS));

export const threadPath = (jobId: string | null) => `/engineer-app/messages/${jobId ?? GENERAL}`;
export const staffThreadPath = (profileId: string, jobId: string | null) => `/admin/field-services/messages/${profileId}${jobId ? `?job=${jobId}` : ""}`;
