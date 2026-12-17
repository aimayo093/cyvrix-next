import "server-only";
import crypto from "node:crypto";
import { cache } from "react";
import { sendNotification, WebPushError } from "web-push";
import { prisma } from "@/lib/prisma";
import type { Verdict } from "./core";
import { pushKeys, validPushDevice, type PushDevice, type PushMessage } from "./push-core";

/**
 * Notifications on engineers' phones. They add to the emails and never replace
 * them. The message is encrypted for the phone before it leaves here, so the
 * browser's maker, which delivers it, sees only that there is one.
 */

/** Who may be asked about problems with our messages. Part of the standard. */
const CONTACT = "mailto:support@cyvrix.co.uk";
const KEEP_TRYING_SECONDS = 12 * 3600;
const MAX_DEVICES = 10;

/** Signing out, or ending the session from anywhere, stops them. Being signed out by time does not. */
const working = (userId: string) => ({ userId, Session: { revokedAt: null } });

/** Hands one message to the phone's push service. Gives its HTTP status, or 0 when there was no answer. */
export type PushPost = (device: PushDevice, message: PushMessage) => Promise<number>;

const post: PushPost = async (device, message) => {
  const keys = pushKeys();
  if (!keys) return 0;
  try {
    const sent = await sendNotification(
      { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
      JSON.stringify(message),
      { vapidDetails: { subject: CONTACT, ...keys }, TTL: KEEP_TRYING_SECONDS, urgency: "high", timeout: 10_000 }
    );
    return sent.statusCode;
  } catch (error) {
    return error instanceof WebPushError ? error.statusCode : 0;
  }
};

export type PushResult = { sent: number; failed: number };

/** Sends to every phone this person turned them on for, or to one of them. A phone that has since turned them off is forgotten. */
export async function pushTo(userId: string, message: PushMessage, { send = post, endpoint }: { send?: PushPost; endpoint?: string } = {}): Promise<PushResult> {
  const devices = await prisma.engineerPushDevice.findMany({ where: { ...working(userId), ...(endpoint ? { endpoint } : {}) }, select: { id: true, endpoint: true, p256dh: true, auth: true } });
  const statuses = await Promise.all(devices.map((d) => send(d, message)));
  const gone = devices.filter((_, i) => statuses[i] === 404 || statuses[i] === 410);
  if (gone.length) await prisma.engineerPushDevice.deleteMany({ where: { id: { in: gone.map((d) => d.id) } } });
  const sent = statuses.filter((s) => s >= 200 && s < 300).length;
  const failed = devices.length - gone.length - sent;
  // The status only: the address identifies a phone.
  if (failed) console.error("[field-services] push not accepted", { statuses: statuses.filter((s) => s < 200 || (s >= 300 && s !== 404 && s !== 410)) });
  return { sent, failed };
}

export const hasPushDevice = async (tx: Pick<typeof prisma, "engineerPushDevice">, userId: string) => (await tx.engineerPushDevice.count({ where: working(userId) })) > 0;

/** Asked by the layout and the page; looked up once for both. */
export const pushOnHere = cache(async (sessionId: string | null) => Boolean(sessionId && (await prisma.engineerPushDevice.count({ where: { sessionId } }))));

/** Remembers the browser this session is in. One browser has one row, so it belongs to whoever asked last. */
export async function savePushDevice(userId: string, sessionId: string, device: PushDevice): Promise<Verdict> {
  if (!pushKeys()) return { ok: false, reason: "Notifications are not available at the moment." };
  if (!validPushDevice(device)) return { ok: false, reason: "We cannot send notifications to this browser. We will keep emailing you." };
  const { endpoint, p256dh, auth } = device;
  await prisma.$transaction(async (tx) => {
    // This browser's earlier address, if it has been given a new one, and phones that were signed out.
    await tx.engineerPushDevice.deleteMany({ where: { endpoint: { not: endpoint }, OR: [{ sessionId }, { userId, Session: { revokedAt: { not: null } } }] } });
    // Dated afresh each time, so the one dropped below is the one longest out of use.
    const createdAt = new Date();
    await tx.engineerPushDevice.upsert({ where: { endpoint }, create: { id: crypto.randomUUID(), userId, sessionId, endpoint, p256dh, auth, createdAt }, update: { userId, sessionId, p256dh, auth, createdAt } });
    const extra = await tx.engineerPushDevice.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, skip: MAX_DEVICES, select: { id: true } });
    if (extra.length) await tx.engineerPushDevice.deleteMany({ where: { id: { in: extra.map((d) => d.id) } } });
  });
  return { ok: true };
}

/** By session, and by address too: it may have been turned on from an earlier sign-in. */
export async function removePushDevice(userId: string, sessionId: string, endpoint: string | null) {
  await prisma.engineerPushDevice.deleteMany({ where: { userId, OR: [{ sessionId }, ...(endpoint ? [{ endpoint }] : [])] } });
}

export const forgetPushOnSignOut = (sessionId: string) => prisma.engineerPushDevice.deleteMany({ where: { sessionId } });
