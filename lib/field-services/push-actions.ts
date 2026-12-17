"use server";

import { currentSessionId } from "@/lib/auth";
import { enforceRateLimit, RateLimitError } from "@/lib/rate-limit";
import { pushTo, removePushDevice, savePushDevice } from "./push";
import { welcomePush, type PushDevice } from "./push-core";
import { requireEngineer } from "./session";

/** Turning phone notifications on and off. Called from the browser, which is not trusted: the address it gives is checked in push.ts. */

type Answer = { error: string | null };

async function here(): Promise<{ userId: string; sessionId: string } | string> {
  const { user } = await requireEngineer();
  const sessionId = await currentSessionId();
  return sessionId ? { userId: user.id, sessionId } : "You have been signed out. Sign in again first.";
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** `again` is the app quietly carrying on after signing in again, so nothing is announced. */
export async function turnOnPush(device: PushDevice, again: boolean): Promise<Answer> {
  const me = await here();
  if (typeof me === "string") return { error: me };
  // Turning them off has no limit: nobody is made to keep them.
  try {
    await enforceRateLimit(`engineer-push:${me.userId}`, { limit: 20, windowMs: 600_000 });
  } catch (error) {
    if (error instanceof RateLimitError) return { error: "That is a lot of changes at once. Wait a few minutes and try again." };
    throw error;
  }
  const saved = await savePushDevice(me.userId, me.sessionId, { endpoint: str(device?.endpoint), p256dh: str(device?.p256dh), auth: str(device?.auth) });
  if (!saved.ok) return { error: saved.reason };
  if (again === true) return { error: null };
  // The first one proves that they arrive, so nobody relies on something that does not work.
  const { sent } = await pushTo(me.userId, welcomePush, { endpoint: str(device.endpoint) }).catch(() => ({ sent: 0 }));
  if (sent > 0) return { error: null };
  await removePushDevice(me.userId, me.sessionId, str(device.endpoint));
  return { error: "Your phone's notification service did not accept our message, so they are still off. Please try again later. We will keep emailing you." };
}

export async function turnOffPush(endpoint: string | null): Promise<Answer> {
  const me = await here();
  if (typeof me === "string") return { error: me };
  await removePushDevice(me.userId, me.sessionId, str(endpoint) || null);
  return { error: null };
}
