/**
 * Phone notifications: the parts that need no database, so they can be tested
 * on their own. A notification shows on a locked screen, so its words say less
 * than the email: no place, title, customer, amount or decision.
 */
import { hasUpdateEmail } from "./emails";

export type PushMessage = { title: string; body: string; /** Inside the app. */ path: string };
export type PushKeys = { publicKey: string; privateKey: string };

/** Phone notification categories an engineer can switch off independently. Emails are unaffected. */
export const PUSH_CATEGORIES = {
  job_offer: "Job offers",
  job_update: "Changes to your jobs",
  status_update: "Application updates",
  message: "Messages from CYVRIX",
  invoice_update: "Invoice updates",
} as const;
export type PushCategory = keyof typeof PUSH_CATEGORIES;
export type PushPrefs = Record<PushCategory, boolean>;

export function readPushPrefs(value: unknown): PushPrefs {
  const v = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  return Object.fromEntries(Object.keys(PUSH_CATEGORIES).map((key) => [key, v[key] !== false])) as PushPrefs;
}

export function pushPrefsFromEnabled(enabled: string[]): PushPrefs {
  const set = new Set(enabled);
  return Object.fromEntries(Object.keys(PUSH_CATEGORIES).map((key) => [key, set.has(key)])) as PushPrefs;
}

export function pushCategoryFor(kind: string): PushCategory | null {
  return Object.hasOwn(PUSH_CATEGORIES, kind) ? (kind as PushCategory) : null;
}

const bytes = (s: string | undefined) => (s && /^[A-Za-z0-9_-]+$/.test(s) ? Buffer.from(s, "base64url") : null);
const isPoint = (b: Buffer | null) => b?.length === 65 && b[0] === 4;

/** Our own key pair, or null when it is not set up, and then notifications are not offered. Half a pair, or a mistyped one, counts as none. */
export function pushKeys(env: Record<string, string | undefined> = process.env): PushKeys | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  return publicKey && privateKey && isPoint(bytes(publicKey)) && bytes(privateKey)?.length === 32 ? { publicKey, privateKey } : null;
}

/**
 * The services browsers use: Chrome and most Android browsers, Firefox, Safari
 * and Edge. The address comes from the phone, so anything else is refused;
 * otherwise our server could be told to call any address at all.
 */
export function pushEndpointAllowed(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (raw.length > 1000 || url.protocol !== "https:" || url.port || url.username || url.password) return false;
  const host = url.hostname;
  return host === "fcm.googleapis.com" || host === "updates.push.services.mozilla.com" || host.endsWith(".push.apple.com") || host.endsWith(".notify.windows.com");
}

export type PushDevice = { endpoint: string; p256dh: string; auth: string };

export const validPushDevice = (d: PushDevice) => pushEndpointAllowed(d.endpoint) && isPoint(bytes(d.p256dh)) && bytes(d.auth)?.length === 16;

/** Emails that also go to the phone. The email always goes too: a notification can be missed or turned off. */
const PUSHED = Object.keys(PUSH_CATEGORIES);
const PREFIX = "push_";
export const pushKindFor = (kind: string) => (PUSHED.includes(kind) ? `${PREFIX}${kind}` : null);
/** The email a notification goes with, or null when the row is an email itself. */
export const pushOf = (kind: string) => (kind.startsWith(PREFIX) ? kind.slice(PREFIX.length) : null);
/** How the admin lists a row of the outbox. */
export const outboxLabel = (kind: string) => `${pushOf(kind) ? "phone notification: " : ""}${(pushOf(kind) ?? kind).replace(/_/g, " ")}`;

/** Not worth a buzz once this old. The email is still there. */
export const PUSH_STALE_MS = 24 * 3_600_000;

export const offerPush = (i: { jobId: string; answerBy: string }): PushMessage => ({ title: "New job offer", body: `Open the app to read it. Answer by ${i.answerBy}.`, path: `/engineer-app/jobs/${i.jobId}` });

/** The same words whatever happened, good or bad. Null when that event is not one the engineer is told about. */
export const updatePush = (i: { jobId: string; kind: string }): PushMessage | null =>
  hasUpdateEmail(i.kind) ? { title: "Cyvrix Engineer", body: "There is an update to one of your jobs. Open the app to read it.", path: `/engineer-app/jobs/${i.jobId}` } : null;

export const messagePush = (path: string): PushMessage => ({ title: "New message", body: "CYVRIX has sent you a message. Open the app to read it.", path });

export const invoicePush = (path: string): PushMessage => ({ title: "Cyvrix Engineer", body: "There is news about an invoice you sent. Open the app to read it.", path });

/** Whatever the decision was, the lock screen does not say. */
export const statusPush: PushMessage = { title: "Cyvrix Engineer", body: "There is news about your account. Open the app to read it.", path: "/engineer-app" };
export const welcomePush: PushMessage = { title: "Notifications are on", body: "We will tell you here about job offers, changes to your jobs, invoices and messages.", path: "/engineer-app/profile" };
