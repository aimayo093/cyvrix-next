"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { reportAppEvent } from "@/lib/field-services/actions";
import { turnOnPush } from "@/lib/field-services/push-actions";
import { pushChosen, pushSupported, subscribe } from "./push-browser";

/**
 * The parts of the installed app that need the browser: the service worker, a
 * connection notice, an update notice, telling the server once that the app is
 * really installed, and carrying on with notifications after signing in again.
 */

/** Chrome's install event, which TypeScript does not know about. */
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

let savedPrompt: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((fn) => fn());

export function isStandalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** The browser's own install prompt, when it has offered one. Null on iPhones and in browsers without it. */
export function useInstallPrompt() {
  const event = React.useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => savedPrompt,
    () => null
  );
  const install = React.useCallback(async () => {
    const prompt = savedPrompt;
    if (!prompt) return "unavailable" as const;
    // A prompt can be used once.
    savedPrompt = null;
    changed();
    await prompt.prompt();
    return (await prompt.userChoice).outcome;
  }, []);
  return event ? install : null;
}

const SENT_KEY = "cyvrix-engineer-reported";

/** Tells the server once per engineer in this browser, because a phone may be shared. Storage may be blocked, and then it is simply told again. */
function reportOnce(engineerId: string, event: "installed" | "standalone") {
  const key = `${SENT_KEY}:${engineerId}`;
  try {
    const sent = localStorage.getItem(key) ?? "";
    if (sent.includes(event)) return;
    void reportAppEvent(event)
      .then(() => localStorage.setItem(key, `${sent} ${event}`))
      .catch(() => {});
  } catch {
    void reportAppEvent(event).catch(() => {});
  }
}

type Props = {
  engineerId?: string;
  useWorker: boolean;
  /** Our public key when this engineer may have notifications and this sign-in does not have them yet. */
  resumePush?: string | null;
};

export function EngineerAppRuntime({ engineerId, useWorker, resumePush }: Props) {
  const online = React.useSyncExternalStore(
    (fn) => {
      window.addEventListener("online", fn);
      window.addEventListener("offline", fn);
      return () => {
        window.removeEventListener("online", fn);
        window.removeEventListener("offline", fn);
      };
    },
    () => navigator.onLine,
    () => true
  );
  const router = useRouter();
  const [waiting, setWaiting] = React.useState<ServiceWorker | null>(null);

  React.useEffect(() => {
    const onPrompt = (e: Event) => {
      // Kept for our own button, so nobody is interrupted by the browser's banner.
      e.preventDefault();
      savedPrompt = e as InstallPromptEvent;
      changed();
    };
    const onInstalled = () => {
      savedPrompt = null;
      changed();
      if (engineerId) reportOnce(engineerId, "installed");
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    if (engineerId && isStandalone()) reportOnce(engineerId, "standalone");
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [engineerId]);

  React.useEffect(() => {
    if (!useWorker || !("serviceWorker" in navigator)) return;
    let stopped = false;
    // Updated from another tab: there is nothing left to offer here.
    const onChange = () => setWaiting(null);
    navigator.serviceWorker.addEventListener("controllerchange", onChange);
    navigator.serviceWorker
      .register("/engineer-app/sw.js", { scope: "/engineer-app", updateViaCache: "none" })
      .then((registration) => {
        if (stopped) return;
        // Only when one is already running: the very first install is not an update.
        const offer = (worker: ServiceWorker | null) => {
          if (worker && navigator.serviceWorker.controller) setWaiting(worker);
        };
        offer(registration.waiting);
        registration.addEventListener("updatefound", () => {
          const next = registration.installing;
          next?.addEventListener("statechange", () => {
            if (next.state === "installed") offer(next);
          });
        });
      })
      .catch(() => {
        // The app works without it; only the offline page is lost.
      });
    return () => {
      stopped = true;
      navigator.serviceWorker.removeEventListener("controllerchange", onChange);
    };
  }, [useWorker]);

  // Turned on before, then signed out: the choice was theirs, so it comes back with them. Nobody is asked anything.
  React.useEffect(() => {
    if (!useWorker || !engineerId || !resumePush || !pushSupported() || Notification.permission !== "granted" || !pushChosen(engineerId)) return;
    void subscribe(resumePush)
      .then((device) => turnOnPush(device, true))
      .then(({ error }) => {
        if (error) throw new Error(error);
        router.refresh();
      })
      // Not worth interrupting anyone: Profile shows them as off, and emails still come.
      .catch((error) => console.warn("[engineer-app] notifications not turned back on", error instanceof Error ? error.message : "error"));
  }, [useWorker, engineerId, resumePush, router]);

  function update() {
    if (!waiting) return;
    // Reloads only because the engineer pressed Update, never by itself.
    navigator.serviceWorker.addEventListener("controllerchange", () => window.location.reload(), { once: true });
    waiting.postMessage("SKIP_WAITING");
  }

  if (online && !waiting) return null;
  return (
    <div role="status" className="sticky top-0 z-50 bg-amber-300 px-5 py-2.5 text-center text-sm font-bold text-[#041635]">
      {online ? (
        <>
          A new version is ready. Save what you are doing first.{" "}
          <button type="button" onClick={update} className="rounded underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-[#041635]">
            Update now
          </button>
        </>
      ) : (
        "You are offline. Nothing you enter will be saved until you are connected again."
      )}
    </div>
  );
}

const DISMISSED_KEY = "cyvrix-engineer-install-dismissed";
const COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;

function bannerWanted(): boolean {
  if (isStandalone()) return false;
  try {
    return Date.now() - Number(localStorage.getItem(DISMISSED_KEY) ?? 0) > COOLDOWN_MS;
  } catch {
    return true;
  }
}

/** A quiet offer to install, on the home screen only, and not again for two weeks once dismissed. */
export function InstallBanner() {
  const pathname = usePathname();
  const [closed, setClosed] = React.useState(false);
  const wanted = React.useSyncExternalStore(
    () => () => {},
    bannerWanted,
    () => false
  );
  if (!wanted || closed || pathname !== "/engineer-app") return null;
  return (
    <aside className="flex items-center gap-4 rounded-xl bg-[#17243a] p-4" aria-label="Install the app">
      {/* eslint-disable-next-line @next/next/no-img-element -- a fixed local icon */}
      <img src="/engineer-app/icon-192.png" alt="" width={44} height={44} className="shrink-0 rounded-xl" />
      <p className="flex-1 text-sm leading-relaxed text-slate-200">
        Keep this on your home screen.{" "}
        <a href="/engineer-app/install" className="font-bold text-[#7ab8f4] underline underline-offset-2">
          Install Cyvrix Engineer
        </a>
      </p>
      <button
        type="button"
        onClick={() => {
          try {
            localStorage.setItem(DISMISSED_KEY, String(Date.now()));
          } catch {
            // Storage is blocked: it is hidden until the page is loaded again.
          }
          setClosed(true);
        }}
        className="min-h-11 shrink-0 rounded-xl px-3 text-sm font-bold text-slate-300 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2691F0]"
      >
        Not now
      </button>
    </aside>
  );
}
