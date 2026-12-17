"use client";

import * as React from "react";
import Link from "next/link";
import { turnOffPush, turnOnPush } from "@/lib/field-services/push-actions";
import { isStandalone } from "./EngineerAppRuntime";
import { pushSupported, rememberPush, subscribe, unsubscribe } from "./push-browser";
import { secondaryClass, textLinkClass } from "./ui";

type Browser = "checking" | "ready" | "blocked" | "install_first" | "unsupported";

function look(): Browser {
  if (pushSupported()) return Notification.permission === "denied" ? "blocked" : "ready";
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return ios && !isStandalone() ? "install_first" : "unsupported";
}

/** Looked at again on coming back to the app: they may have been to the phone's settings. */
function onReturn(changed: () => void) {
  document.addEventListener("visibilitychange", changed);
  window.addEventListener("focus", changed);
  return () => {
    document.removeEventListener("visibilitychange", changed);
    window.removeEventListener("focus", changed);
  };
}
const useBrowser = () => React.useSyncExternalStore<Browser>(onReturn, look, () => "checking");

/** Points to the setting, only where it can be turned on. */
export function PushNudge() {
  if (useBrowser() !== "ready") return null;
  return (
    <p className="text-base leading-relaxed text-slate-300">
      Want to hear about offers straight away? <Link href="/engineer-app/profile#notifications" className={textLinkClass}>Turn on notifications</Link>.
    </p>
  );
}

const CANNOT: Partial<Record<Browser, string>> = {
  blocked: "Notifications from this app are blocked on this phone. Allow them in your phone's or browser's settings, then come back here.",
  install_first: "On an iPhone or iPad, install the app first, then open it from your home screen and turn notifications on here.",
  unsupported: "This browser cannot show notifications. We will keep emailing you.",
};

/** On or off for this phone only. The browser asks for permission when the button is pressed, never before. */
export function PushSetting({ engineerId, publicKey, initiallyOn }: { engineerId: string; publicKey: string; initiallyOn: boolean }) {
  const [on, setOn] = React.useState(initiallyOn);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const browser = useBrowser();
  // Blocked since they were turned on: nothing arrives, whatever we have saved.
  const cannot = CANNOT[browser];
  const arriving = on && !cannot;

  async function change(next: boolean) {
    setBusy(true);
    setProblem(null);
    try {
      if (next) {
        if ((await Notification.requestPermission()) !== "granted") return setProblem("You did not allow notifications, so they are still off.");
        const { error } = await turnOnPush(await subscribe(publicKey), false);
        if (error) return setProblem(error);
      } else {
        // The server first: if the browser then fails, nothing is sent anyway.
        rememberPush(engineerId, false);
        const { error } = await turnOffPush(null);
        if (error) return setProblem(error);
        setOn(false);
        const endpoint = await unsubscribe();
        if (endpoint) await turnOffPush(endpoint);
        return;
      }
      rememberPush(engineerId, true);
      setOn(true);
    } catch {
      setProblem(next ? "Notifications could not be turned on. Check your connection and try again." : "That did not finish. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div id="notifications" className="space-y-3 border-t border-white/10 pt-4">
      <h3 className="text-base font-bold">Notifications on this phone</h3>
      <p className="text-base leading-relaxed text-slate-300">
        {arriving ? "On. We notify you here as well as by email." : "Hear about job offers and changes to your jobs straight away. We email you as well."} They never show the customer, the place or the pay. Signing out stops them.
      </p>
      {cannot && <p className="text-base leading-relaxed text-slate-300">{cannot}</p>}
      {problem && <p role="alert" className="rounded-xl border border-rose-400/25 bg-rose-400/10 p-4 text-base font-semibold leading-relaxed text-rose-200">{problem}</p>}
      {(on || !cannot) && <button type="button" onClick={() => change(!on)} disabled={busy || browser === "checking"} className={`${secondaryClass} disabled:opacity-60`}>{busy ? "One moment" : on ? "Turn notifications off" : "Turn notifications on"}</button>}
      <p role="status" className="sr-only">{arriving ? "Notifications are on" : "Notifications are off"}</p>
    </div>
  );
}
