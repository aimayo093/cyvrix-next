"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { noReplyNeededAction, readAsEngineer, readAsStaff, sendAsEngineer, sendAsStaff, type SendInput } from "@/lib/field-services/message-actions";
import { MAX_MESSAGE, messageLength } from "@/lib/field-services/messages-core";

/** The parts of a conversation that need the browser, for the engineer's app and the admin. The look is passed in. */

type Look = { input: string; label: string; hint: string; button: string; error: string; check?: string };

type BoxProps = {
  side: "engineer" | "staff";
  about: SendInput["about"];
  label: string;
  hint?: string;
  /** The engineer has the job in hand. */
  canBeUrgent?: boolean;
  look: Look;
};

export function MessageBox({ side, about, label, hint, canBeUrgent = false, look }: BoxProps) {
  const router = useRouter();
  const [body, setBody] = React.useState("");
  const [urgent, setUrgent] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [sent, setSent] = React.useState(false);
  const [pending, start] = React.useTransition();
  // The same message keeps its id until it is sent or altered, so trying again after a lost connection cannot send it twice.
  const attempt = React.useRef<{ id: string; of: string } | null>(null);
  const box = React.useRef<HTMLTextAreaElement>(null);
  const left = MAX_MESSAGE - messageLength(body);

  function send(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    if (!body.trim()) {
      setError("Write a message first.");
      box.current?.focus();
      return;
    }
    setError(null);
    setSent(false);
    start(async () => {
      let problem: string | null;
      try {
        const of = `${urgent}:${body}`;
        if (attempt.current?.of !== of) attempt.current = { id: crypto.randomUUID(), of };
        ({ error: problem } = await (side === "staff" ? sendAsStaff : sendAsEngineer)({ id: attempt.current.id, about, body, urgent }));
      } catch {
        problem = "Not sent. Check your connection and press Send again. What you wrote is still here.";
      }
      if (problem) {
        setError(problem);
        return;
      }
      attempt.current = null;
      setBody("");
      setUrgent(false);
      setSent(true);
      box.current?.focus();
      router.refresh();
    });
  }

  return (
    <form onSubmit={send} className="space-y-3">
      <div className="space-y-2">
        <label htmlFor="message" className={look.label}>{label}</label>
        {hint && <p id="message-hint" className={look.hint}>{hint}</p>}
        <textarea
          ref={box}
          id="message"
          rows={3}
          value={body}
          // Not disabled while sending: that would drop the keyboard on a phone.
          readOnly={pending}
          onChange={(e) => {
            setBody(e.target.value);
            setError(null);
            setSent(false);
          }}
          className={look.input}
          aria-describedby={[hint && "message-hint", error && "message-error"].filter(Boolean).join(" ") || undefined}
          aria-invalid={error ? true : undefined}
        />
        {/* No limit on the box itself: that would cut off the end of something pasted without saying so. */}
        {left < 200 && <p className={look.hint}>{left >= 0 ? `${left} characters left` : `${-left} characters too long`}</p>}
      </div>
      {canBeUrgent && (
        <label className={look.check}>
          <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} className="h-5 w-5 shrink-0 accent-[#2691F0]" />
          <span>Urgent: I need an answer to carry on</span>
        </label>
      )}
      {error && <p id="message-error" role="alert" className={look.error}>{error}</p>}
      <button type="submit" aria-disabled={pending} className={`${look.button} aria-disabled:opacity-60`}>{pending ? "Sending" : "Send"}</button>
      <p role="status" className="sr-only">{sent ? "Message sent" : ""}</p>
    </form>
  );
}

const EVERY_MS = 20_000;

/**
 * Opens a conversation at its newest message, looks for new ones while the page
 * is in front of someone, and marks what they can see as read. That is done here
 * and not when the page is made, because the app may make a page before anyone
 * opens it. Give this and the box a key for each conversation, so that a draft
 * never follows someone into another one.
 */
export function ThreadWatch({ side, lastSeenId }: { side: "engineer" | "staff" | "list"; lastSeenId?: string }) {
  const router = useRouter();
  React.useEffect(() => {
    const look = () => {
      if (document.visibilityState === "visible" && navigator.onLine) router.refresh();
    };
    const timer = setInterval(look, EVERY_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [router]);

  React.useEffect(() => {
    document.querySelector("[role=log] > :last-child")?.scrollIntoView({ block: "center" });
  }, []);

  React.useEffect(() => {
    if (side === "list" || !lastSeenId) return;
    let done = false;
    const mark = () => {
      if (done || document.visibilityState !== "visible") return;
      done = true;
      (side === "staff" ? readAsStaff : readAsEngineer)(lastSeenId)
        // The count in the menu is now out of date.
        .then((changed) => changed && router.refresh())
        // Still unread, so it is tried again when they come back.
        .catch(() => (done = false));
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [side, lastSeenId, router]);
  return null;
}

/** For a "thank you" that needs no answer. */
export function NoReplyNeeded({ conversationId, lastSeenId, className, errorClass }: { conversationId: string; lastSeenId: string; className: string; errorClass: string }) {
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <div className="space-y-2">
      <button
        type="button"
        aria-disabled={pending}
        className={`${className} aria-disabled:opacity-60`}
        onClick={() =>
          !pending &&
          start(async () => {
            const result = await noReplyNeededAction(conversationId, lastSeenId).catch(() => ({ error: "That did not work. Check your connection and try again." }));
            setError(result.error);
            router.refresh();
          })
        }
      >
        No reply needed
      </button>
      {error && <p role="alert" className={errorClass}>{error}</p>}
    </div>
  );
}
