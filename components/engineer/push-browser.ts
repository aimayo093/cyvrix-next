/** Turning notifications on in this browser. Runs in the browser only. */
import type { PushDevice } from "@/lib/field-services/push-core";

/** Remembers the choice per engineer, because a phone may be shared. */
const choiceKey = (engineerId: string) => `cyvrix-engineer-push:${engineerId}`;

export function pushChosen(engineerId: string): boolean {
  try {
    return localStorage.getItem(choiceKey(engineerId)) === "on";
  } catch {
    return false;
  }
}

export function rememberPush(engineerId: string, on: boolean) {
  try {
    if (on) localStorage.setItem(choiceKey(engineerId), "on");
    else localStorage.removeItem(choiceKey(engineerId));
  } catch {
    // Storage is blocked: they are asked to turn it on again after signing in again.
  }
}

export const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function manager(): Promise<PushManager> {
  // `ready` waits for ever when the service worker could not be installed.
  const registration = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((done) => setTimeout(() => done(null), 10_000))]);
  if (!registration) throw new Error("no service worker");
  return registration.pushManager;
}

const toBytes = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => Boolean(a) && a!.byteLength === b.length && new Uint8Array(a!).every((x, i) => x === b[i]);

/** This browser's own address for messages. Made again if our key has changed, because the old one would no longer work. */
export async function subscribe(publicKey: string): Promise<PushDevice> {
  const push = await manager();
  const key = toBytes(publicKey);
  let subscription = await push.getSubscription();
  if (subscription && !same(subscription.options.applicationServerKey, key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await push.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = subscription.toJSON();
  return { endpoint: endpoint ?? "", p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "" };
}

/** Gives the address it had, so the server can forget it too. */
export async function unsubscribe(): Promise<string | null> {
  const subscription = await (await manager()).getSubscription();
  await subscription?.unsubscribe();
  return subscription?.endpoint ?? null;
}
