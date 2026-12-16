/**
 * The words of every field services email. Pure: the link base and facts come
 * in, text and HTML go out, so tests can read exactly what an engineer gets.
 *
 * No address, document, reason-for-rejection detail beyond what staff wrote for
 * the engineer, and no token other than the email-confirmation link.
 */
import type { EngineerStatus } from "./core";

export type EmailContent = { subject: string; text: string; html: string };

const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

type Block = { p: string } | { button: { label: string; url: string } };

/** One layout, plain enough to survive every mail client. Nothing is loaded from elsewhere, so nothing tracks opens. */
function render(subject: string, blocks: Block[]): EmailContent {
  const text = blocks.map((b) => ("p" in b ? b.p : `${b.button.label}:\n${b.button.url}`)).join("\n\n");
  const body = blocks
    .map((b) =>
      "p" in b
        ? `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#1e293b">${escape(b.p).replace(/\n/g, "<br>")}</p>`
        : `<p style="margin:0 0 20px"><a href="${escape(b.button.url)}" style="display:inline-block;background:#1678CC;color:#ffffff;font-weight:700;font-size:16px;text-decoration:none;padding:14px 22px;border-radius:12px">${escape(b.button.label)}</a></p>`
    )
    .join("");
  const html = `<!doctype html><html lang="en-GB"><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif"><div style="max-width:560px;margin:0 auto;padding:24px 16px"><div style="background:#041635;border-radius:16px 16px 0 0;padding:20px 28px;color:#ffffff;font-weight:800;font-size:18px;letter-spacing:.04em">CYVRIX <span style="color:#7ab8f4;font-weight:600">Engineer Network</span></div><div style="background:#ffffff;border-radius:0 0 16px 16px;padding:28px">${body}</div></div></body></html>`;
  return { subject, text, html };
}

const firstName = (name: string | null) => (name ?? "").trim().split(/\s+/)[0] || "there";
const SIGN_OFF = "Kind regards,\nCYVRIX Engineer Network\nCYVRIX Limited";
const installUrl = (site: string) => `${site}/engineer-app/install`;

export function welcomeEmail(i: { name: string | null; site: string; confirmUrl: string | null; supportEmail: string }): EmailContent {
  return render("Welcome to CYVRIX – install your engineer app", [
    { p: `Dear ${firstName(i.name)},` },
    { p: "Welcome to the CYVRIX Engineer Network. Your account has been created." },
    ...(i.confirmUrl
      ? ([
          { p: "First, confirm this email address is yours. The link works for 24 hours." },
          { button: { label: "Confirm my email address", url: i.confirmUrl } },
        ] satisfies Block[])
      : []),
    { p: "Then install Cyvrix Engineer on your phone. It comes directly from us, so there is nothing to find in an app store. You can also use it in your browser without installing it." },
    { button: { label: "Install Cyvrix Engineer", url: installUrl(i.site) } },
    { p: "Next, sign in and complete your application: your experience, skills, where you work and your CV." },
    { p: "A person at CYVRIX reviews every application. We may ask for more information or check a qualification, and we will email you with the decision. Registering is not a promise of work." },
    { p: `Questions? Write to ${i.supportEmail}. If you did not register, ignore this email and the account will be deleted.` },
    { p: SIGN_OFF },
  ]);
}

export function installReminderEmail(i: { name: string | null; site: string; last: boolean }): EmailContent {
  return render("Your Cyvrix Engineer app is ready to install", [
    { p: `Dear ${firstName(i.name)},` },
    { p: "You have registered with the CYVRIX Engineer Network, and we have not seen you open the installed app yet. It takes about a minute, and it is optional: the same pages work in your browser." },
    { button: { label: "Install Cyvrix Engineer", url: installUrl(i.site) } },
    { p: i.last ? "This is the last reminder we will send." : "To stop these reminders, open Profile in the app and switch them off." },
    { p: SIGN_OFF },
  ]);
}

/** Sent when someone registers with an address that already has an account, so the form itself never reveals it. */
export function accountExistsEmail(i: { name: string | null; site: string; engineer: boolean }): EmailContent {
  return render("You already have a CYVRIX account", [
    { p: `Dear ${firstName(i.name)},` },
    {
      p: i.engineer
        ? "Someone just tried to register as an engineer with this address, which already has an engineer account. Sign in to carry on with your application."
        : "Someone just tried to register as an engineer with this address, which already has a CYVRIX account of another kind. Please register with a different email address.",
    },
    ...(i.engineer
      ? ([
          { button: { label: "Sign in", url: `${i.site}/engineer-app/sign-in` } },
          { p: `Forgotten your password? Choose a new one at ${i.site}/forgot-password` },
        ] satisfies Block[])
      : []),
    { p: "If this was not you, there is nothing to do. No account was changed." },
    { p: SIGN_OFF },
  ]);
}

/** Null where no email goes out. Every status is listed, so a new one cannot be forgotten. */
const STATUS_WORDS: Record<EngineerStatus, { subject: string; body: string } | null> = {
  email_pending: null,
  draft: null,
  under_review: null,
  archived: null,
  submitted: { subject: "We have your application", body: "Your application has been submitted. A person at CYVRIX will review it and email you." },
  info_requested: { subject: "We need a little more information", body: "We have looked at your application and need something more before we can continue." },
  assessment_required: { subject: "Next step: a short assessment", body: "Your application has passed its first review. We would like to talk through some of your experience, and will contact you to arrange a time." },
  conditionally_approved: { subject: "Your application is conditionally approved", body: "Your application is approved subject to the points below." },
  approved: { subject: "Your application is approved", body: "Your application to the CYVRIX Engineer Network is approved. We will contact you when we have work that fits your skills and area. Approval is not a promise of work, and the terms of any job are agreed with you first." },
  suspended: { subject: "Your engineer account is suspended", body: "Your account with the CYVRIX Engineer Network has been suspended." },
  rejected: { subject: "The outcome of your application", body: "Thank you for applying to the CYVRIX Engineer Network. We are not able to accept your application." },
};

/** Null when that status is not one the engineer is emailed about. */
export function statusEmail(i: { name: string | null; site: string; status: EngineerStatus; reason: string | null; supportEmail: string }): EmailContent | null {
  const words = STATUS_WORDS[i.status];
  if (!words) return null;
  const decision = i.status === "rejected" || i.status === "suspended";
  return render(words.subject, [
    { p: `Dear ${firstName(i.name)},` },
    { p: words.body },
    ...(i.reason ? [{ p: `What our reviewer said:\n${i.reason}` }] : []),
    ...(decision
      ? [{ p: `If you think this is wrong, or something we hold about you is out of date, write to ${i.supportEmail}. A person will look at it again.` }]
      : [{ button: { label: "Open my application", url: `${i.site}/engineer-app` } }]),
    { p: SIGN_OFF },
  ]);
}

export const EMAILED_STATUSES = (Object.keys(STATUS_WORDS) as EngineerStatus[]).filter((s) => STATUS_WORDS[s] !== null);
