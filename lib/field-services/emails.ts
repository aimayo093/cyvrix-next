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
  approved: { subject: "Your application is approved", body: "Your application to the CYVRIX Engineer Network is approved. When we have work that fits your skills and area, we will email you and the offer will appear in the app. Approval is not a promise of work, and the terms of any job are agreed with you first." },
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

// ── Jobs ───────────────────────────────────────────────────────────────────
// Email is not private, so none of these names the customer, the site, a
// contact or an amount of money. Reasons and messages are typed freely and may
// do so, so they are left out too. The link leads to them, after signing in.

export function jobOfferEmail(i: { name: string | null; site: string; jobId: string; reference: string; title: string; town: string; when: string; duration: string; answerBy: string }): EmailContent {
  return render(`Job offer ${i.reference}: ${i.town}, ${i.when}`, [
    { p: `Dear ${firstName(i.name)},` },
    { p: "We would like to offer you a job." },
    { p: `${i.title}\n${i.town}\n${i.when}, about ${i.duration}` },
    { p: `Open it to see what it involves and what it pays, then accept or decline by ${i.answerBy}. It may have been offered to other engineers too, and goes to the first who accepts.` },
    { button: { label: "See the offer", url: `${i.site}/engineer-app/jobs/${i.jobId}` } },
    { p: "You can always say no, and you do not have to say why." },
    { p: SIGN_OFF },
  ]);
}

const JOB_UPDATE: Record<string, { subject: string; body: string }> = {
  released: { subject: "you are no longer on this job", body: "We have taken you off this job, so please do not attend. The reason is in the app." },
  site_changed: { subject: "site details changed", body: "The site details for this job have changed. Please read them before you travel." },
  report_returned: { subject: "your report needs changes", body: "We have read your report and need something more before we can approve it. Open the job to see what." },
  completed: { subject: "report approved", body: "Your report is approved and the job is complete. What we owe you for it is now under Earnings in the app." },
  assignment_completed: { subject: "report approved", body: "Your report is approved and your part in this job is complete. What we owe you for it is now under Earnings in the app." },
  cancelled: { subject: "job cancelled", body: "This job has been cancelled, so please do not attend. The reason is in the app." },
  paid: { subject: "payment recorded", body: "We have recorded a payment to you for this job. The details are under Earnings in the app. If it has not reached you, please tell us." },
  payment_corrected: { subject: "payment record corrected", body: "We recorded a payment to you for this job by mistake, and have put the record right. It shows as owed until we pay you." },
  expense_approved: { subject: "expense approved", body: "We have approved an expense you claimed for this job. It is now under Earnings in the app, with what we owe you." },
  expense_refused: { subject: "expense not approved", body: "We could not approve an expense you claimed for this job. The reason is in the app. You can claim again if something was missing." },
};

export const hasUpdateEmail = (kind: string) => Object.hasOwn(JOB_UPDATE, kind);

/** Null when that event is not one the engineer is emailed about. */
export function jobUpdateEmail(i: { name: string | null; site: string; jobId: string; reference: string; kind: string; supportEmail: string }): EmailContent | null {
  const words = JOB_UPDATE[i.kind];
  if (!words) return null;
  const money = ["completed", "assignment_completed", "paid", "payment_corrected", "expense_approved"].includes(i.kind);
  return render(`${i.reference}: ${words.subject}`, [
    { p: `Dear ${firstName(i.name)},` },
    { p: words.body },
    { button: money ? { label: "See my earnings", url: `${i.site}/engineer-app/earnings` } : { label: "Open the job", url: `${i.site}/engineer-app/jobs/${i.jobId}` } },
    ...(money ? [{ p: `Something wrong? Write to ${i.supportEmail}.` }] : []),
    { p: SIGN_OFF },
  ]);
}

/** To the engineer. What was written is read in the app. `path` is inside the app. */
export function messageEmail(i: { name: string | null; site: string; path: string; reference: string | null }): EmailContent {
  return render(i.reference ? `${i.reference}: new message from CYVRIX` : "New message from CYVRIX", [
    { p: `Dear ${firstName(i.name)},` },
    { p: `We have sent you a message${i.reference ? ` about job ${i.reference}` : ""}. Read it and reply in the app.` },
    { button: { label: "Read the message", url: `${i.site}${i.path}` } },
    { p: "Please do not reply to this email: we would not see it with the rest of the conversation." },
    { p: SIGN_OFF },
  ]);
}

/** Interview invitations, confirmations and cancellations. Details stay in the app. */
export function interviewEmail(i: { name: string | null; site: string; what: "proposed" | "scheduled" | "cancelled"; when: string; reason: string | null }): EmailContent | null {
  const words =
    i.what === "proposed"
      ? { subject: "Interview invitation: choose a time", body: `We would like to talk through your experience. We have proposed an interview at ${i.when}. Open the app to accept or decline it.` }
      : i.what === "scheduled"
        ? { subject: "Interview confirmed", body: `Your interview is confirmed for ${i.when}. The details are in the app.` }
        : i.what === "cancelled"
          ? { subject: "Interview cancelled", body: "Your interview has been cancelled. We will contact you if we propose another time." }
          : null;
  if (!words) return null;
  return render(words.subject, [
    { p: `Dear ${firstName(i.name)},` },
    { p: words.body },
    ...(i.what === "cancelled" && i.reason ? [{ p: `What we said:\n${i.reason}` }] : []),
    { button: { label: i.what === "cancelled" ? "Open the app" : "See interview times", url: `${i.site}/engineer-app/interviews` } },
    { p: SIGN_OFF },
  ]);
}

/** To whoever answers engineers. */
export function messageStaffEmail(i: { site: string; path: string; reference: string | null; engineer: string; urgent: boolean }): EmailContent {
  const about = i.reference ? ` about ${i.reference}` : "";
  return render(`${i.urgent ? "Urgent: message" : "Message"} from ${i.engineer}${about}`, [
    { p: `${i.engineer} has sent a message${about}.${i.urgent ? " They are on the job and marked it urgent." : ""}` },
    { button: { label: "Read and reply", url: `${i.site}${i.path}` } },
    { p: "More messages in the same conversation do not send another email until this one has been read, or 12 hours have passed. Urgent ones do." },
  ]);
}

const INVOICE_UPDATE: Record<string, { subject: string; body: string }> = {
  returned: { subject: "please correct your invoice", body: "We have sent your invoice back because something on it needs putting right. The reason is in the app. What we owe you has not changed: send a corrected invoice when you are ready." },
  paid: { subject: "payment recorded", body: "We have recorded a payment to you for this invoice. The details are in the app. If it has not reached you, please tell us." },
  payment_corrected: { subject: "payment record corrected", body: "We recorded a payment to you for this invoice by mistake, and have put the record right. It shows as owed until we pay you." },
};

/** Null when that is not something the engineer is emailed about. `path` is inside the app. */
export function invoiceUpdateEmail(i: { name: string | null; site: string; path: string; number: string; what: string; supportEmail: string }): EmailContent | null {
  const words = Object.hasOwn(INVOICE_UPDATE, i.what) ? INVOICE_UPDATE[i.what] : null;
  if (!words) return null;
  return render(`Invoice ${i.number}: ${words.subject}`, [
    { p: `Dear ${firstName(i.name)},` },
    { p: words.body },
    { button: { label: "Open the invoice", url: `${i.site}${i.path}` } },
    { p: `Something wrong? Write to ${i.supportEmail}. Please do not email bank details.` },
    { p: SIGN_OFF },
  ]);
}

/** To each administrator. */
export function invoiceStaffEmail(i: { site: string; path: string; number: string; engineer: string }): EmailContent {
  return render(`Invoice ${i.number} from ${i.engineer}`, [
    { p: `${i.engineer} has sent an invoice, number ${i.number}. Check it, then accept it or send it back.` },
    { button: { label: "Open the invoice", url: `${i.site}${i.path}` } },
    { p: "The jobs on it were already recorded as owed. Sending it back does not change what we owe." },
  ]);
}

/** To configured administrators when an SLA target is due soon or breached. */
export function slaAlertEmail(i: {
  site: string;
  jobId: string;
  reference: string;
  title: string;
  policy: string;
  target: string;
  state: "due_soon" | "breached";
  dueAt: string;
  minutesLate: number;
}): EmailContent {
  const breach = i.state === "breached";
  const statusLine = breach
    ? `This target is breached by ${i.minutesLate} minute${i.minutesLate === 1 ? "" : "s"}.`
    : "This target is inside the warning lead time and is not met yet.";
  return render(`${breach ? "SLA breach" : "SLA warning"}: ${i.reference} ${i.target}`, [
    { p: `${i.reference}: ${i.title}` },
    { p: `SLA policy: ${i.policy}\nTarget: ${i.target}\nDue: ${i.dueAt}\n${statusLine}` },
    { button: { label: "Open the job", url: `${i.site}/admin/field-services/jobs/${i.jobId}` } },
    { p: "This is an automated alert from CYVRIX Field services. Change who receives these in Dispatch." },
  ]);
}

/** To the member of staff who created the job. */
export function jobStaffEmail(i: { site: string; jobId: string; reference: string; title: string; what: string; engineer: string; hasNote: boolean }): EmailContent {
  return render(`${i.reference}: ${i.what}`, [
    { p: `${i.reference}, ${i.title}` },
    { p: `${i.what}. Engineer: ${i.engineer}.` },
    ...(i.hasNote ? [{ p: "They left a message. Open the job to read it." }] : []),
    { button: { label: "Open the job", url: `${i.site}/admin/field-services/jobs/${i.jobId}` } },
  ]);
}
