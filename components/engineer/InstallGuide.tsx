"use client";

import * as React from "react";
import { isStandalone, useInstallPrompt } from "./EngineerAppRuntime";
import { cardClass, primaryClass } from "./ui";

/** Which instructions this browser needs. Worked out on the device; nothing is sent anywhere. */
type Device = "installed" | "in_app" | "ios_safari" | "ios_other" | "android" | "desktop" | "unknown";

function detect(): Device {
  if (isStandalone()) return "installed";
  const ua = navigator.userAgent;
  // Links opened inside another app get that app's own browser, which cannot install anything.
  if (/FBAN|FBAV|Instagram|LinkedInApp|WhatsApp|; wv\)|GSA\//i.test(ua)) return "in_app";
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios) return /CriOS|FxiOS|EdgiOS/.test(ua) ? "ios_other" : "ios_safari";
  return /Android/.test(ua) ? "android" : "desktop";
}

const STEPS: Record<Device, { title: string; steps: string[] }> = {
  unknown: { title: "Checking your browser", steps: ["One moment."] },
  installed: { title: "You are using the installed app", steps: ["There is nothing more to do."] },
  in_app: {
    title: "Open this page in your own browser first",
    steps: [
      "You have opened this link inside another app, which cannot install it.",
      "Open that app's menu (often three dots or a share icon) and choose Open in browser, Open in Safari or Open in Chrome.",
      "Or type cyvrix.co.uk/engineer-app/install into Safari or Chrome.",
    ],
  },
  ios_safari: {
    title: "On an iPhone or iPad",
    steps: ["Tap the Share button: the square with an arrow pointing up.", "Scroll down and tap Add to Home Screen.", "Tap Add. Cyvrix Engineer appears with your other apps."],
  },
  ios_other: {
    title: "On an iPhone or iPad",
    steps: [
      "Tap the Share button in your browser's address bar or menu.",
      "Choose Add to Home Screen, then Add.",
      "If you do not see Add to Home Screen, open this page in Safari and try there.",
    ],
  },
  android: {
    title: "On Android",
    steps: ["Open your browser's menu: usually three dots.", "Tap Install app, or Add to Home screen.", "Confirm. Cyvrix Engineer appears with your other apps."],
  },
  desktop: {
    title: "On a computer",
    steps: [
      "The app is made for your phone: open cyvrix.co.uk/engineer-app/install there.",
      "To install it on this computer, look for the install icon in the address bar, or Install in the browser's menu. Some browsers do not offer it.",
    ],
  },
};

export function InstallGuide() {
  const device = React.useSyncExternalStore<Device>(
    () => () => {},
    detect,
    () => "unknown"
  );
  const install = useInstallPrompt();
  const [outcome, setOutcome] = React.useState<string | null>(null);
  // The prompt works once, but the button stays so that focus is not lost.
  const [pressed, setPressed] = React.useState(false);

  if ((install || pressed) && device !== "installed" && device !== "in_app") {
    return (
      <section className={`${cardClass} space-y-4`}>
        <h2 className="font-outfit text-xl font-black">Install with one tap</h2>
        <p className="text-base leading-relaxed text-slate-300">Your browser will ask you to confirm.</p>
        <button
          type="button"
          aria-disabled={pressed}
          className={`${primaryClass} aria-disabled:opacity-60`}
          onClick={async () => {
            if (!install || pressed) return;
            setPressed(true);
            const result = await install();
            setOutcome(result === "accepted" ? "Installing. Look for Cyvrix Engineer with your other apps." : "Not installed. You can carry on in the browser, or install it later from your browser's menu.");
          }}
        >
          Install app
        </button>
        <p role="status" className="text-base font-semibold text-emerald-200">{outcome}</p>
      </section>
    );
  }
  const { title, steps } = STEPS[device];
  return (
    <section className={`${cardClass} space-y-4`}>
      <h2 className="font-outfit text-xl font-black">{title}</h2>
      <ol className="list-decimal space-y-2 pl-5 text-base leading-relaxed text-slate-300 marker:font-bold marker:text-[#7ab8f4]">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </section>
  );
}
