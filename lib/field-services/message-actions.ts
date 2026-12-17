"use server";

import { after } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { enforceRateLimit, RateLimitError } from "@/lib/rate-limit";
import { engineerHasRead, noReplyNeeded, staffHaveRead, writeToEngineer, writeToUs } from "./messages";
import { drainQuietly } from "./outbox";
import { requireEngineer } from "./session";

/**
 * Sending and reading messages, for engineers and for administrators. Each
 * answers in place, so what someone is typing is never lost. Who may write to
 * whom is checked again in messages.ts.
 */

export type SendInput = { /** Made by the browser, so pressing Send again cannot send it twice. */ id: string; about: { profileId?: string; jobId: string | null }; body: string; urgent: boolean };
export type SendResult = { error: string | null };

const isId = (v: unknown): v is string => z.uuid().safeParse(v).success;
/** Line breaks stay; other control characters go. Nothing is cut short: a message that is too long is refused. */
const clean = (v: unknown) => (typeof v === "string" ? v.slice(0, 20_000).replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").trim() : "");
const BAD: SendResult = { error: "That message could not be sent. Reload the page and try again." };

/** True when someone is sending far too many. */
async function tooMany(key: string, limit: number) {
  try {
    await enforceRateLimit(key, { limit, windowMs: 600_000 });
    return false;
  } catch (error) {
    if (error instanceof RateLimitError) return true;
    throw error;
  }
}

export async function sendAsEngineer(input: SendInput): Promise<SendResult> {
  const { user } = await requireEngineer();
  if (!isId(input?.id) || !(input.about?.jobId === null || isId(input.about?.jobId))) return BAD;
  if (await tooMany(`engineer-message:${user.id}`, 30)) return { error: "That is a lot of messages at once. Wait a few minutes and try again. In an emergency, call 999." };
  const result = await writeToUs(user.id, input.about.jobId, { id: input.id, body: clean(input.body), urgent: input.urgent === true });
  if (!result.ok) return { error: result.reason };
  after(drainQuietly);
  return { error: null };
}

export async function sendAsStaff(input: SendInput): Promise<SendResult> {
  const user = await requireAdmin();
  if (!isId(input?.id) || !isId(input.about?.profileId) || !(input.about.jobId === null || isId(input.about.jobId))) return BAD;
  const result = await writeToEngineer({ id: user.id, role: user.role }, input.about.profileId, input.about.jobId, { id: input.id, body: clean(input.body) });
  if (!result.ok) return { error: result.reason };
  after(drainQuietly);
  return { error: null };
}

/** Called by the page once the messages are on screen. Answers whether anything changed. */
export async function readAsEngineer(lastSeenId: string): Promise<boolean> {
  const { user } = await requireEngineer();
  return isId(lastSeenId) && (await engineerHasRead(user.id, lastSeenId)) > 0;
}

export async function readAsStaff(lastSeenId: string): Promise<boolean> {
  const user = await requireAdmin();
  return isId(lastSeenId) && (await staffHaveRead({ id: user.id, role: user.role }, lastSeenId)) > 0;
}

export async function noReplyNeededAction(conversationId: string, lastSeenId: string): Promise<SendResult> {
  const user = await requireAdmin();
  if (!isId(conversationId) || !isId(lastSeenId)) return { error: "That conversation could not be found." };
  const result = await noReplyNeeded({ id: user.id, role: user.role }, conversationId, lastSeenId);
  return { error: result.ok ? null : result.reason };
}
