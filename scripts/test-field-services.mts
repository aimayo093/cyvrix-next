/**
 * Field services rules that need no database: the launch switch, the status
 * machine, completeness and approval checks, input parsing, email wording and
 * what the service worker is allowed to store.
 * Run with: npm run test:field-services
 */
import fs from "node:fs";
import vm from "node:vm";
import sharp from "sharp";
import {
  agreementFacts,
  applicationSections,
  approvalProblems,
  canEditApplication,
  canEditAvailability,
  checkMove,
  completionPercent,
  ENGINEER_STATUSES,
  installState,
  leaveProblems,
  nextStatuses,
  normalisePhone,
  postcodeDistrict,
  poundsToPence,
  readAvailability,
  reminderSkipReason,
  retryDelayMs,
  submissionProblems,
  type ApplicationFacts,
  APPLICATION_RETENTION_MONTHS,
  deletionDue,
} from "../lib/field-services/core";
import {
  aggregateJobStatus, checkStep, durationText, eligibilityProblems, eventText, expenseLabel, expenseProblem, JOB_STATUSES, jobNumberOf, jobReference, jobStatusLabel, leaveDuring, londonInput, londonMonthStart, londonToUtc, money, nextSteps, offerExpiry, offerIsOpen,
  overlaps, partPaymentProblem, PHOTO_STATUSES, photoStageLabel, reportProblems, scheduleNotes, tellsEngineer, tellsStaff, type ReportInput,
} from "../lib/field-services/jobs-core";
import { preparePhoto } from "../lib/field-services/photo-image";
import { accountExistsEmail, EMAILED_STATUSES, installReminderEmail, interviewEmail, invoiceStaffEmail, invoiceUpdateEmail, jobOfferEmail, jobStaffEmail, jobUpdateEmail, messageEmail, messageStaffEmail, statusEmail, welcomeEmail } from "../lib/field-services/emails";
import { canInvoiceAs, cleanInvoice, cleanVatNumber, invoiceAddress, invoicePath, invoiceProblem, MAX_LINES, nextInvoiceNumber, ratePercent, staffInvoicePath, VAT_RATE_BP, vatOn } from "../lib/field-services/invoices-core";
import { canBeUrgent, canDiscuss, cleanMessage, lengthNote, messageProblem, staffThreadPath, threadPath, worthTelling } from "../lib/field-services/messages-core";
import { invoicePush, messagePush, offerPush, outboxLabel, pushCategoryFor, pushEndpointAllowed, pushKeys, pushKindFor, pushOf, pushPrefsFromEnabled, readPushPrefs, statusPush, updatePush, welcomePush } from "../lib/field-services/push-core";
import { fieldServicesEnabled, installRemindersEnabled, privacyNoticeCoversEngineers } from "../lib/field-services/switch";
import { slaAlertsFromStatuses, slaAlertStillApplies, slaAlertDedupeKey } from "../lib/field-services/sla-alerts-core";
import { slaAlertEmail } from "../lib/field-services/emails";
import { claimFindings } from "../lib/claim-rules";
import { canReviewEngineers, homePathFor, isAdminRole } from "../lib/roles";

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}

console.log("\n  Launch switch");
check("unset means off", fieldServicesEnabled({}), false);
check("only a clear yes turns it on", ["true", " ON ", "1", "yes", "false", ""].map((v) => fieldServicesEnabled({ FIELD_SERVICES_ENABLED: v })), [true, true, true, false, false, false]);
check("reminders are on unless switched off", [installRemindersEnabled({}), installRemindersEnabled({ FIELD_SERVICES_REMINDERS: "off" })], [true, false]);
const draft = fs.readFileSync("docs/field-services/privacy-notice-draft.md", "utf8");
check("the drafted privacy section opens registration once published", privacyNoticeCoversEngineers({ status: "PUBLISHED", body: draft }), true);
check("published with a note to the founder still in, it does not", privacyNoticeCoversEngineers({ status: "PUBLISHED", body: `${draft}\n[FOUNDER TO CONFIRM: a period]` }), false);
check("the wording gives the period the software uses", [APPLICATION_RETENTION_MONTHS, draft.replace(/\s+/g, " ").includes("documents six years after that")], [72, true]);
{
  const day = (s: string) => new Date(`${s}T09:00:00Z`);
  const due = (status: string, ...moves: [string, string][]) =>
    deletionDue({ status, updatedAt: day("2026-05-01"), history: moves.map(([toStatus, at]) => ({ toStatus, createdAt: day(at) })) })?.toISOString().slice(0, 10) ?? null;
  check("a refused application goes six years on", due("rejected", ["under_review", "2026-01-01"], ["rejected", "2026-02-01"]), "2032-02-01");
  check("29 February goes on the 28th", due("rejected", ["rejected", "2028-02-29"]), "2034-02-28");
  check("archiving it later does not restart the clock", due("archived", ["under_review", "2026-01-01"], ["rejected", "2026-02-01"], ["archived", "2026-08-01"]), "2032-02-01");
  check("reopening it does", due("archived", ["rejected", "2025-02-01"], ["under_review", "2025-03-01"], ["archived", "2026-08-01"]), "2032-08-01");
  check("an unfinished one goes six years after its last change", [due("draft"), due("info_requested")], ["2032-05-01", "2032-05-01"]);
  check("a live one is never due", ["submitted", "under_review", "assessment_required", "conditionally_approved", "approved", "suspended"].map((s) => due(s, ["rejected", "2020-01-01"], [s, "2020-02-01"])), Array(6).fill(null));
}
check("a heading may be numbered or marked up", ["## 5. Engineers who register with us\n", "<h2>Engineers who register with us</h2>"].map((h) => privacyNoticeCoversEngineers({ status: "PUBLISHED", body: h + "What we hold and why. ".repeat(12) })), [true, true]);
check("a heading with nothing under it is not enough", privacyNoticeCoversEngineers({ status: "PUBLISHED", body: "Engineers who register with us\nTo follow." }), false);
check("mentioning them in a sentence is not enough", privacyNoticeCoversEngineers({ status: "PUBLISHED", body: "We may email engineers who register with us." }), false);
check("a draft page does not", privacyNoticeCoversEngineers({ status: "DRAFT", body: draft }), false);
check("a policy without the section does not", privacyNoticeCoversEngineers({ status: "PUBLISHED", body: "We employ engineers." }), false);

console.log("\n  Roles");
check("an engineer is not staff", [isAdminRole("ENGINEER"), canReviewEngineers("ENGINEER")], [false, false]);
check("each role has one home", [homePathFor("ENGINEER"), homePathFor("CLIENT"), homePathFor("ADMIN")], ["/engineer-app", "/portal", "/admin"]);
check("only administrators review", (["SUPER_ADMIN", "ADMIN", "SUPPORT_AGENT", "SALES_CRM_USER", "CONTENT_MANAGER", "FINANCE_VIEWER", "CLIENT"] as const).map(canReviewEngineers), [true, true, false, false, false, false, false]);

console.log("\n  Status machine");
check("an engineer can only submit or withdraw from a draft", nextStatuses("draft", "engineer").map((m) => m.to), ["submitted", "archived"]);
check("an engineer can never approve themselves", ENGINEER_STATUSES.filter((s) => checkMove(s, "approved", "engineer").ok), []);
check("approval comes only after review", ENGINEER_STATUSES.filter((s) => checkMove(s, "approved", "staff").ok), ["under_review", "conditionally_approved", "suspended"]);
check("a submitted application cannot skip review", [checkMove("submitted", "approved", "staff").ok, checkMove("submitted", "rejected", "staff", "Not enough experience").ok], [false, false]);
check("rejecting and suspending need a reason", [checkMove("under_review", "rejected", "staff").ok, checkMove("under_review", "rejected", "staff", "too short").ok, checkMove("under_review", "rejected", "staff", "No on-site experience yet.").ok, checkMove("approved", "suspended", "staff", "").ok], [false, false, true, false]);
check("a rejection can be looked at again", checkMove("rejected", "under_review", "staff").ok, true);
check("an unknown status is refused", checkMove("draft", "active", "engineer").ok, false);
check("job status follows one assignment exactly as before", [
  aggregateJobStatus([], 0), aggregateJobStatus([], 1), aggregateJobStatus([{ status: "accepted" }], 0),
  aggregateJobStatus([{ status: "rework_required" }], 0), aggregateJobStatus([{ status: "completed" }], 0),
  aggregateJobStatus([{ status: "released" }], 0),
], ["draft", "offered", "accepted", "rework_required", "completed", "draft"]);
check("several assignments aggregate: active stages win, completed only when all are done", [
  aggregateJobStatus([{ status: "completed" }, { status: "work_done" }], 0),
  aggregateJobStatus([{ status: "en_route" }, { status: "accepted" }], 0),
  aggregateJobStatus([{ status: "completed" }, { status: "completed" }], 0),
  aggregateJobStatus([{ status: "completed" }, { status: "released" }], 0),
  aggregateJobStatus([{ status: "on_hold" }, { status: "in_progress" }], 0),
], ["work_done", "en_route", "completed", "completed", "on_hold"]);
check("a multi-engineer job needs every required place finished before it completes", [
  aggregateJobStatus([{ status: "completed" }, { status: "released" }], 0, 2),
  aggregateJobStatus([{ status: "completed" }], 0, 2),
  aggregateJobStatus([{ status: "completed" }, { status: "completed" }], 0, 2),
  aggregateJobStatus([{ status: "completed" }], 0, 1),
], ["draft", "draft", "completed", "completed"]);
{
  const reachable = new Set<string>(["email_pending"]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const from of [...reachable]) {
      for (const by of ["engineer", "staff", "system"] as const) {
        for (const m of nextStatuses(from, by)) if (!reachable.has(m.to)) { reachable.add(m.to); grew = true; }
      }
    }
  }
  check("every status can be reached", ENGINEER_STATUSES.filter((s) => !reachable.has(s)), []);
}
check("an application is fixed once submitted", ENGINEER_STATUSES.filter(canEditApplication), ["draft", "info_requested"]);
check("availability stays editable while the record is live", ENGINEER_STATUSES.filter((s) => !canEditAvailability(s)), ["email_pending", "suspended", "rejected", "archived"]);

console.log("\n  Completeness and approval");
const empty: ApplicationFacts = {
  professionalTitle: null, yearsExperience: null, summary: null, town: null, postcodeDistrict: null, travelRadiusMiles: null,
  availability: {}, engagementPreference: null, skills: [], documents: [], certifications: [], references: [], agreements: [],
};
const full: ApplicationFacts = {
  professionalTitle: "Field engineer", yearsExperience: 0, summary: "Laptop and server work across offices in Swansea.", town: "Neath", postcodeDistrict: "SA11",
  travelRadiusMiles: 30, availability: { days: ["mon"], from: "08:00", to: "18:00" }, engagementPreference: "unsure",
  skills: [{ verifiedAt: null }], documents: [{ kind: "cv", status: "uploaded" }], certifications: [],
  references: [{ status: "declared" }, { status: "declared" }], agreements: [],
};
check("an empty application has only agreements complete when none are published", completionPercent(empty), 14);
check("a full one is 100%, and no experience is an answer", [completionPercent(full), submissionProblems(full)], [100, []]);
check("a rejected CV counts as missing", submissionProblems({ ...full, documents: [{ kind: "cv", status: "rejected" }] }), ["your CV"]);
check("two references are needed and unverified ones do not count", [submissionProblems({ ...full, references: [] }), submissionProblems({ ...full, references: [{ status: "verified" }, { status: "not_verified" }] })], [["2 references"], ["2 references"]]);
{
  const terms = { id: "a1", key: "terms", title: "Subcontractor terms", version: 1, required: true, accepted: false };
  check("published agreements map to acceptance state", agreementFacts([{ id: "a1", key: "terms", title: "Subcontractor terms", version: 1, required: true }], []), [terms]);
  check("an unaccepted required agreement blocks submission", submissionProblems({ ...full, agreements: [terms] }), ["acceptance of Subcontractor terms (version 1)"]);
  const accepted = { ...terms, accepted: true };
  check("accepting it clears the check", [submissionProblems({ ...full, agreements: [accepted] }), approvalProblems({ ...full, agreements: [accepted], skills: [{ verifiedAt: new Date() }], documents: [{ kind: "cv", status: "accepted" }], emailVerified: true, engagementClass: "independent_contractor" })], [[], []]);
  check("optional agreements do not block", submissionProblems({ ...full, agreements: [{ ...terms, required: false }] }), []);
}
check("every section except agreements names what it lacks", applicationSections(empty).filter((s) => s.key !== "agreements").every((s) => s.missing.length > 0), true);
const reviewed = { ...full, skills: [{ verifiedAt: new Date() }], documents: [{ kind: "cv", status: "accepted" }], emailVerified: true, engagementClass: "independent_contractor" };
check("a checked application can be approved", approvalProblems(reviewed), []);
check("uploads and declarations alone cannot", approvalProblems({ ...full, emailVerified: true, engagementClass: null }).length, 4);
check("one unreviewed document stops it", approvalProblems({ ...reviewed, documents: [...reviewed.documents, { kind: "insurance", status: "uploaded" }] }), ["1 document is still waiting for review."]);
check("no classification, no approval", approvalProblems({ ...reviewed, engagementClass: null }), ["The founder has not recorded an engagement classification."]);
{
  const due = new Date("2027-01-05T10:00:00Z");
  const target = (key: "acknowledge" | "arrive", state: "met" | "on_track" | "due_soon" | "breached", metAt: Date | null = null) => ({ key, label: key === "acknowledge" ? "Acknowledgement" : "Arrival", dueAt: due, metAt, state, minutesLate: state === "breached" ? 4 : 0, minutesLeft: state === "due_soon" ? 12 : null });
  const alerts = slaAlertsFromStatuses([target("acknowledge", "met", due), target("arrive", "due_soon"), target("acknowledge", "breached"), target("arrive", "on_track")]);
  check("only unmet due-soon and breached targets alert", alerts.map((a) => `${a.targetKey}:${a.state}`), ["arrive:due_soon", "acknowledge:breached"]);
  check("a warning that became a breach is skipped, not sent late", [slaAlertStillApplies("breached", "due_soon"), slaAlertStillApplies("breached", "breached"), slaAlertStillApplies("due_soon", "due_soon"), slaAlertStillApplies("met", "breached")], [false, true, true, false]);
  check("the alert dedupe key is stable per job, target, state and recipient", slaAlertDedupeKey("j1", "arrive", "due_soon", "u1"), "sla_alert:j1:arrive:due_soon:u1");
  const mail = slaAlertEmail({ site: "https://www.cyvrix.co.uk", jobId: "j1", reference: "CYV-FS-10001", title: "Switch swap", policy: "Standard", target: "Arrival", state: "breached", dueAt: "Tuesday 5 January, 10:00", minutesLate: 4 });
  check("SLA alert email names the breach and links to the job", [mail.subject, mail.text.includes("breached by 4 minutes"), mail.text.includes("/admin/field-services/jobs/j1")], ["SLA breach: CYV-FS-10001 Arrival", true, true]);
}
check("interview emails are worded for each event", [
  interviewEmail({ name: "Sam Jones", site: "https://www.cyvrix.co.uk", what: "proposed", when: "Monday 5 January, 10:00", reason: null })?.subject,
  interviewEmail({ name: "Sam Jones", site: "https://www.cyvrix.co.uk", what: "scheduled", when: "Monday 5 January, 10:00", reason: null })?.subject,
  interviewEmail({ name: "Sam Jones", site: "https://www.cyvrix.co.uk", what: "cancelled", when: "Monday 5 January, 10:00", reason: "Interviewer unavailable" })?.text.includes("Interviewer unavailable"),
], ["Interview invitation: choose a time", "Interview confirmed", true]);

console.log("\n  Input");
check("only the outward postcode is kept", ["SA11 1AA", "sa111aa", "SA11", "W1A 1AA", "M1 1AE", "EC1A 1BB", "CF10 3AT"].map(postcodeDistrict), ["SA11", "SA11", "SA11", "W1A", "M1", "EC1A", "CF10"]);
check("a street address is not a postcode", ["12 High Street", "", "SA", "90210"].map(postcodeDistrict), [null, null, null, null]);
check("pounds become whole pence", ["25", "£25.50", "£ 25.50", "1,250.5", "0.10"].map(poundsToPence), [2500, 2550, 2550, 125050, 10]);
check("a misplaced comma is refused", ["1,2", "12,34.50"].map(poundsToPence), ["invalid", "invalid"]);
check("bad amounts are refused, blank is blank", ["abc", "-5", "1.234", "0", ""].map(poundsToPence), ["invalid", "invalid", "invalid", "invalid", null]);
check("phone numbers", ["07700 900123", "+44 (0)7700 900-123", "12345", "call me"].map(normalisePhone), ["07700900123", "+4407700900123", null, null]);
check("availability ignores rubbish", readAvailability({ days: ["mon", "funday", 3], from: "25:00", nights: "yes" }), { days: ["mon"], from: "08:00", to: "18:00", nights: false, emergency: false, accepting: true, leave: [] });
check("only a clear no means not available", [readAvailability({ accepting: false }).accepting, readAvailability({ accepting: "no" }).accepting], [false, true]);
{
  const parsed = readAvailability({ leave: [
    { id: "b", from: "2027-01-10T09:00:00Z", to: "2027-01-10T17:00:00Z", note: "  Dentist  " },
    { id: "bad", from: "2027-01-10T18:00:00Z", to: "2027-01-10T09:00:00Z" },
    { id: "a", from: "2026-12-24T00:00:00Z", to: "2027-01-02T00:00:00Z", note: null },
  ] });
  check("leave periods are tidied, sorted and invalid ones ignored", parsed.leave.map((l) => [l.id, l.from, l.note]), [["a", "2026-12-24T00:00:00.000Z", null], ["b", "2027-01-10T09:00:00.000Z", "Dentist"]]);
  const now = new Date("2026-12-17T12:00:00Z");
  check("leave validation covers dates, future, duration and limits", [
    leaveProblems("not-a-date", "2026-12-20T09:00:00Z", null, 0, now),
    leaveProblems("2026-12-20T09:00:00Z", "2026-12-20T09:00:00Z", null, 0, now),
    leaveProblems("2026-12-01T09:00:00Z", "2026-12-02T09:00:00Z", null, 0, now),
    leaveProblems("2026-12-20T09:00:00Z", "2027-03-20T09:00:00Z", null, 0, now),
    leaveProblems("2026-12-20T09:00:00Z", "2026-12-21T09:00:00Z", null, 20, now),
    leaveProblems("2026-12-20T09:00:00Z", "2026-12-21T09:00:00Z", "x".repeat(121), 0, now),
    leaveProblems("2026-12-20T09:00:00Z", "2026-12-21T09:00:00Z", "Family trip", 0, now),
  ], [
    "Enter a valid start and end date and time.",
    "The leave must end after it starts.",
    "The end of leave must be in the future.",
    "Leave can be up to 60 days at a time.",
    "You can record up to 20 leave periods. Remove one first.",
    "Keep the leave note to 120 characters.",
    null,
  ]);
  check("leave overlaps a job slot only when the times intersect", [
    leaveDuring({ startsAt: new Date("2026-12-24T10:00:00Z"), durationMinutes: 60 }, parsed.leave)?.id ?? null,
    leaveDuring({ startsAt: new Date("2027-01-05T10:00:00Z"), durationMinutes: 60 }, parsed.leave),
  ], ["a", null]);
}

console.log("\n  Reminders and retries");
const base = { remindersEnabled: true, remindersOff: false, active: true, status: "draft", appInstalledAt: null, appStandaloneSeenAt: null };
check("sent while the app is not known to be installed", reminderSkipReason(base), null);
check(
  "stopped by each reason",
  [{ remindersEnabled: false }, { remindersOff: true }, { active: false }, { status: "email_pending" }, { status: "rejected" }, { appStandaloneSeenAt: new Date() }, { appInstalledAt: new Date() }].map((x) => reminderSkipReason({ ...base, ...x }) !== null),
  [true, true, true, true, true, true, true]
);
check("installation is never guessed", [installState(base), installState({ ...base, appInstalledAt: new Date() }), installState({ ...base, appStandaloneSeenAt: new Date() })], ["Not known to be installed", "Browser reported an install", "Opened as an installed app"]);
check("retries back off", [1, 2, 3, 4, 5, 9].map((n) => retryDelayMs(n) / 60_000), [5, 30, 120, 720, 1440, 1440]);

console.log("\n  Emails");
const site = "https://cyvrix.co.uk";
const welcome = welcomeEmail({ name: "Sam <b>Jones</b>", site, confirmUrl: `${site}/verify-email?token=abc`, supportEmail: "support@cyvrix.co.uk" });
check("the welcome email has both links", [welcome.text.includes(`${site}/engineer-app/install`), welcome.text.includes("/verify-email?token=abc")], [true, true]);
check("the install link carries no token or address", /engineer-app\/install[?#]/.test(welcome.text + welcome.html), false);
{
  const { html } = welcomeEmail({ name: "<img/src=x>", site, confirmUrl: null, supportEmail: "a@b.c" });
  check("names are escaped in HTML", [html.includes("<img"), html.includes("&lt;img/src=x&gt;")], [false, true]);
}
check("nothing is loaded from elsewhere, so opening is not tracked", /<img|url\(|<link/i.test(welcome.html), false);
check("a confirmed address gets no confirmation link", welcomeEmail({ name: null, site, confirmUrl: null, supportEmail: "a@b.c" }).text.includes("confirm this email"), false);
check("the last reminder says so", [false, true].map((last) => installReminderEmail({ name: null, site, last }).text.includes("last reminder")), [false, true]);
check("a client with the same address is not told it is an engineer account", accountExistsEmail({ name: null, site, engineer: false }).text.includes("/engineer-app"), false);
check("every emailed status has words, and quiet ones have none", [EMAILED_STATUSES.every((s) => statusEmail({ name: "A", site, status: s, reason: null, supportEmail: "a@b.c" })), statusEmail({ name: "A", site, status: "under_review", reason: null, supportEmail: "a@b.c" })], [true, null]);
const no = statusEmail({ name: "A", site, status: "rejected", reason: "We need on-site experience.", supportEmail: "support@cyvrix.co.uk" })!;
check("a rejection gives the reason and a way to ask again", [no.text.includes("We need on-site experience."), no.text.includes("look at it again")], [true, true]);
const everything = [welcome, no, ...EMAILED_STATUSES.map((s) => statusEmail({ name: "A", site, status: s, reason: null, supportEmail: "a@b.c" })!)].map((e) => e.text).join("\n");
check("no email breaks the claims rule", claimFindings(everything), []);

console.log("\n  Jobs");
{
  check("an engineer can only take the next step", nextSteps("accepted").map((s) => s.to), ["en_route"]);
  check("and never approves, cancels or completes", JOB_STATUSES.flatMap((s) => nextSteps(s).map((x) => x.to)).filter((to) => ["draft", "offered", "accepted", "report_submitted", "completed", "cancelled"].includes(to)), []);
  check("a finished job has no next step", [nextSteps("completed"), nextSteps("cancelled"), nextSteps("report_submitted")], [[], [], []]);
  check("stopping needs a reason", [checkStep("in_progress", "on_hold", "no").ok, checkStep("in_progress", "on_hold", "No access to the room").ok], [false, true]);
  check("references", jobReference(482), "CYV-FS-10482");

  const at = (s: string) => new Date(s);
  const slot = { startsAt: at("2026-12-21T09:00:00Z"), durationMinutes: 180 };
  check("back to back is not a clash", [overlaps(slot, { startsAt: at("2026-12-21T12:00:00Z"), durationMinutes: 60 }), overlaps(slot, { startsAt: at("2026-12-21T11:59:00Z"), durationMinutes: 60 })], [false, true]);
  const job = { ...slot, skills: [{ id: "a", name: "Cabling" }] };
  const fit = { status: "approved", active: true, accepting: true, verifiedSkillIds: ["a"], visits: [] };
  check("a suitable engineer has no problems", eligibilityProblems(job, fit, "offering"), []);
  check("each rule stops it on its own", [{ status: "suspended" }, { active: false }, { accepting: false }, { verifiedSkillIds: ["b"] }, { visits: [slot] }].map((x) => eligibilityProblems(job, { ...fit, ...x }, "offering").length), [1, 1, 1, 1, 1]);
  check("accepting settles being available", eligibilityProblems(job, { ...fit, accepting: false }, "accepting"), []);
  const leave = [{ id: "l1", from: "2026-12-21T10:00:00.000Z", to: "2026-12-21T11:00:00.000Z", note: null }];
  check("leave blocks an offer and acceptance", [eligibilityProblems(job, { ...fit, leave }, "offering"), eligibilityProblems(job, { ...fit, leave }, "accepting")], [["Is on leave at that time."], ["Is on leave at that time."]]);
  const week = { days: ["tue" as const], from: "10:00", to: "18:00", nights: false, emergency: false, accepting: true, leave: [] };
  check("odd days and hours are pointed out", scheduleNotes(slot, week), ["Does not usually work on a Monday.", "Usually works 10:00 to 18:00."]);
  check("leave is also noted in matching availability", scheduleNotes(slot, { ...week, leave }), ["Is on leave during this time.", "Does not usually work on a Monday.", "Usually works 10:00 to 18:00."]);

  const now = at("2026-12-20T10:00:00Z");
  check("an offer never outlives the start", [offerExpiry(4, slot.startsAt, now).toISOString(), offerExpiry(72, slot.startsAt, now).toISOString()], ["2026-12-20T14:00:00.000Z", "2026-12-21T09:00:00.000Z"]);
  check("an offer ends on time even if nothing marked it", [offerIsOpen({ status: "open", expiresAt: now }, now), offerIsOpen({ status: "open", expiresAt: slot.startsAt }, now)], [false, true]);

  check("UK time, winter and summer", [londonToUtc("2026-01-10T09:00"), londonToUtc("2026-07-10T09:00")].map((d) => d?.toISOString()), ["2026-01-10T09:00:00.000Z", "2026-07-10T08:00:00.000Z"]);
  check("the hour the clocks skip, and rubbish", [londonToUtc("2026-03-29T01:30"), londonToUtc("2026-13-01T09:00"), londonToUtc("2026-02-30T09:00"), londonToUtc("")], [null, null, null, null]);
  check("back again", londonInput(at("2026-07-10T08:00:00Z")), "2026-07-10T09:00");
  check("the month starts at midnight in London", londonMonthStart(at("2026-06-30T23:30:00Z")).toISOString(), "2026-06-30T23:00:00.000Z");
  check("money and time read well", [money(15000), money(125050), money(123456789), money(5), durationText(180), durationText(90), durationText(45)], ["£150.00", "£1,250.50", "£1,234,567.89", "£0.05", "3 hours", "1 hour 30 minutes", "45 minutes"]);

  const r: ReportInput = { outcome: "complete", workDone: "Replaced both switches.", findings: null, equipment: null, materials: null, testing: "Pinged them", outstanding: null, acknowledgedBy: null };
  check("a full report passes", reportProblems(r), []);
  check("what is missing is named", [reportProblems({ ...r, workDone: "Done", testing: null }).length, reportProblems({ ...r, outcome: "partial" }), reportProblems({ ...r, outcome: "not_done", testing: null, outstanding: "Needs a key holder" })], [2, ["Say what is still to be done."], []]);
  check("part payment is never more than agreed", [0, 17000, 17001, -1, 1.5].map((p) => partPaymentProblem(p, 17000) === null), [true, true, false, false, false]);

  check("people are not emailed about what they did", [tellsEngineer({ kind: "released", actorKind: "engineer" }), tellsEngineer({ kind: "released", actorKind: "staff" }), tellsStaff({ kind: "released", toStatus: "draft", actorKind: "staff" }), tellsStaff({ kind: "progress", toStatus: "on_site", actorKind: "engineer" })], [false, true, false, false]);
  const updates = ["released", "site_changed", "report_returned", "completed", "cancelled", "paid", "payment_corrected", "expense_approved", "expense_refused"].filter((kind) => tellsEngineer({ kind, actorKind: "staff" })).map((kind) => jobUpdateEmail({ name: "Sam", site, jobId: "j", reference: "CYV-FS-10001", kind, supportEmail: "support@example.com" }));
  check("every update that is emailed has words", [updates.length, updates.every(Boolean)], [9, true]);
  const mail = [jobOfferEmail({ name: "Sam", site, jobId: "j", reference: "CYV-FS-10001", title: "Switch swap", town: "Neath", when: "Mon 21 Dec, 09:00", duration: "3 hours", answerBy: "Sun 20 Dec, 10:00" }), ...updates.map((u) => u!), jobStaffEmail({ site, jobId: "j", reference: "CYV-FS-10001", title: "<b>hi</b>", what: eventText({ kind: "accepted", toStatus: "accepted", actorKind: "engineer" }), engineer: "Sam", hasNote: true })];
  check("no job email has an amount, a claim or live markup", [/£/.test(mail.map((m) => m.text).join()), claimFindings(mail.map((m) => m.text).join("\n")), mail.some((m) => m.html.includes("<b>hi"))], [false, [], false]);

  // The engineer's pages may only read jobs through job-views.ts, which picks its fields by name.
  const read = (p: string) => fs.readFileSync(p, "utf8");
  const under = (dir: string) => (fs.readdirSync(dir, { recursive: true }) as string[]).filter((p) => /\.tsx?$/.test(p)).map((p) => `${dir}/${p.replaceAll("\\", "/")}`);
  const pages = [...under("app/engineer-app"), ...under("components/engineer")];
  const direct = pages.filter((p) => /\bprisma\.fieldJob|field-services\/(jobs|expenses|photos|staff-job-actions)"/.test(read(p)));
  check("engineer pages never query jobs themselves", [pages.length > 15, direct], [true, []]);
  check("a status that is not one has no label", [jobStatusLabel("constructor"), jobStatusLabel("on_site")], ["constructor", "On site"]);
  const viewsSource = read("lib/field-services/job-views.ts");
  check("and nothing they read names a staff note", viewsSource.includes("internalNote"), false);
  check("no customer charge is stored anywhere", /charge|margin|billing/i.test(read("prisma/schema.prisma").split("model FieldJob {")[1].split("model OutboxEmail")[0].replace(/\/\/\/.*/g, "")), false);
}

console.log("\n  Photos");
{
  check("photos can be added from arriving until the report is sent", JOB_STATUSES.filter((s) => PHOTO_STATUSES.includes(s)), ["on_site", "in_progress", "on_hold", "work_done", "rework_required"]);
  check("an unknown label is shown as it is", [photoStageLabel("before"), photoStageLabel("constructor")], ["Before", "constructor"]);
  const plain = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: "#336699" } });
  const taken = await plain(60, 30).jpeg().withExif({ IFD0: { Make: "SecretPhone" }, IFD3: { GPSLatitude: "51/1 39/1 0/1", GPSLatitudeRef: "N" } }).withMetadata({ orientation: 6 }).toBuffer();
  const before = await sharp(taken).metadata();
  const kept = await preparePhoto(taken);
  const after = kept && (await sharp(kept.buffer).metadata());
  check("the test photo really carries metadata", [Boolean(before.exif), taken.includes("SecretPhone"), before.orientation], [true, true, 6]);
  check("what we keep carries none", [after?.format, after?.exif === undefined, after?.xmp === undefined, kept?.buffer.includes("SecretPhone")], ["jpeg", true, true, false]);
  check("and is the right way up", [kept?.width, kept?.height], [30, 60]);
  const big = await preparePhoto(await plain(4000, 1000).png().toBuffer());
  check("a large picture is made smaller", [big?.width, big?.height], [2048, 512]);
  check("the same photo gives the same file, so a repeat is recognised", (await preparePhoto(taken))?.sha256, kept?.sha256);
  const trailing = await preparePhoto(Buffer.concat([taken, Buffer.from("<script>alert(1)</script>")]));
  check("anything attached to the file is dropped", trailing?.buffer.includes("script"), false);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
  check("what is not a photo is refused", await Promise.all([Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), Buffer.from("%PDF-1.7"), Buffer.alloc(0), Buffer.concat([jpeg, Buffer.from("not really")])].map(preparePhoto)), [null, null, null, null]);
}

console.log("\n  Expenses");
{
  const e = { category: "parking" as const, amountPence: 450, spentOn: "2026-12-15", description: "Car park", noReceipt: null };
  const ask = (over = {}, receipt = true) => expenseProblem({ ...e, ...over }, receipt, "2026-12-17", "2026-12-10");
  check("a claim with a receipt passes", [ask(), ask({ noReceipt: "The machine was broken" }, false)], [null, null]);
  check("each thing wrong with it is named", [{ amountPence: 0 }, { amountPence: 500_001 }, { spentOn: "2026-02-30" }, { spentOn: "2026-12-18" }, { spentOn: "2026-12-09" }, { description: "x" }].map((o) => ask(o)?.split(/[.,]/)[0]), [
    "Enter what you spent", "Claims here go up to £5", "Enter the date you spent it", "That date is in the future", "That date is before this job was arranged", "Say what it was for",
  ]);
  check("no receipt needs a real reason", [ask({}, false) === null, ask({ noReceipt: "lost" }, false) === null], [false, false]);
  check("an unknown category is shown as it is", [expenseLabel("parts"), expenseLabel("toString")], ["Parts and materials", "toString"]);
}

console.log("\n  Invoices");
{
  check("only people working for themselves are asked for one", ["independent_contractor", "subcontract_company", "agency_worker", "employee", "toString", null].map(canInvoiceAs), [true, true, false, false, false, false]);
  check("none can be sent until the address is set", [invoiceAddress({}), invoiceAddress({ FIELD_SERVICES_INVOICE_ADDRESS: "  " }), invoiceAddress({ FIELD_SERVICES_INVOICE_ADDRESS: "Neath" }), invoiceAddress({ FIELD_SERVICES_INVOICE_ADDRESS: "1 Test Street, Testham,  TE1 1ST" }), invoiceAddress({ FIELD_SERVICES_INVOICE_ADDRESS: "1 Test Street\nTestham\nTE1 1ST\n" })], [null, null, null, "1 Test Street\nTestham\nTE1 1ST", "1 Test Street\nTestham\nTE1 1ST"]);
  check("VAT is to the nearest penny, and nothing at no rate", [vatOn(17000, VAT_RATE_BP), vatOn(1002, VAT_RATE_BP), vatOn(1003, VAT_RATE_BP), vatOn(1, VAT_RATE_BP), vatOn(3, VAT_RATE_BP), vatOn(17000, 0), ratePercent(VAT_RATE_BP), ratePercent(1750)], [3400, 200, 201, 0, 1, 0, "20%", "17.5%"]);
  check("a VAT number is read however it is written", ["123 4567 89", "GB123456789", "gb 123-456-789", "123456789001", "12345678", "FR123456789", "GB12345678X"].map(cleanVatNumber), ["GB123456789", "GB123456789", "GB123456789", "GB123456789001", null, null, null]);
  check("the next number is suggested", ["INV-009", "2026/99", "7", "A", "INV-001a", null, "INV-1999999999", "9".repeat(30)].map(nextInvoiceNumber), ["INV-010", "2026/100", "8", "", "", "INV-001", "INV-2000000000", ""]);
  const i = { id: "i", earningIds: ["b", "a", "b"], number: " INV-1 ", fromName: "Sam  Lee", fromAddress: " 2 Test Road \r\n\r\n Testham ", vatNumber: null as string | null };
  check("it is tidied, and a job is not listed twice", cleanInvoice({ ...i, vatNumber: "123 4567 89" }), { id: "i", earningIds: ["a", "b"], number: "INV-1", fromName: "Sam Lee", fromAddress: "2 Test Road\nTestham", vatNumber: "GB123456789" });
  const ask = (over: Partial<typeof i> = {}) => invoiceProblem(cleanInvoice({ ...i, ...over }));
  check("a good one passes", [ask(), ask({ vatNumber: "GB123456789" })], [null, null]);
  check("each thing wrong is named", [ask({ earningIds: [] }), ask({ earningIds: Array.from({ length: MAX_LINES + 1 }, (_, n) => `${n}`) }), ask({ number: " " }), ask({ number: "<b>" }), ask({ number: "1".repeat(31) }), ask({ fromName: "x" }), ask({ fromAddress: "Neath" }), ask({ fromAddress: "x".repeat(401) }), ask({ vatNumber: "" })].map((p) => p?.split(/[.,:]/)[0]), [
    "Choose at least one job to invoice for", "Choose up to 50 jobs", "Enter your invoice number", "Use up to 30 letters", "Use up to 30 letters", "Enter the name you trade under", "Enter your full business address", "Enter your full business address", "Enter your VAT number",
  ]);
  const site = "https://cyvrix.co.uk";
  const updates = ["returned", "paid", "payment_corrected"].map((what) => invoiceUpdateEmail({ name: "Sam", site, path: invoicePath("i"), number: "<b>7", what, supportEmail: "support@example.com" }));
  check("every update has words, and nothing unknown does", [updates.every(Boolean), invoiceUpdateEmail({ name: "Sam", site, path: "/", number: "7", what: "toString", supportEmail: "x" })], [true, null]);
  const mail = [...updates.map((u) => u!), invoiceStaffEmail({ site, path: staffInvoicePath("i"), number: "7", engineer: "<b>Sam</b>" })];
  check("the emails lead to the invoice, with no amount, claim or live markup", [new Set(mail.map((m) => m.text.match(/https:\S+/)![0])).size, /£/.test(mail.map((m) => m.text).join()), claimFindings(mail.map((m) => m.text).join("\n")), mail.some((m) => m.html.includes("<b>"))], [2, false, [], false]);
  check("the phone says there is news, not what", [pushKindFor("invoice_update"), pushKindFor("invoice_staff"), /paid|sent back|£/i.test(JSON.stringify(invoicePush(invoicePath("i")))), invoicePush(invoicePath("i")).path], ["push_invoice_update", null, false, "/engineer-app/earnings/invoices/i"]);
}

console.log("\n  Phone notifications");
{
  const pair = { VAPID_PUBLIC_KEY: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString("base64url"), VAPID_PRIVATE_KEY: Buffer.alloc(32, 2).toString("base64url") };
  check("off until both keys are there and whole", [pushKeys({}), pushKeys({ VAPID_PUBLIC_KEY: pair.VAPID_PUBLIC_KEY }), pushKeys({ ...pair, VAPID_PRIVATE_KEY: "abc" }), pushKeys({ VAPID_PUBLIC_KEY: pair.VAPID_PRIVATE_KEY, VAPID_PRIVATE_KEY: pair.VAPID_PUBLIC_KEY }), Boolean(pushKeys(pair))], [null, null, null, null, true]);
  check("the browsers' own services are allowed", ["https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/abc", "https://web.push.apple.com/abc", "https://wns2-par02p.notify.windows.com/w/?token=abc"].map(pushEndpointAllowed), [true, true, true, true]);
  check("nothing else is", ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.test/x", "https://evil.test/fcm.googleapis.com", "https://push.apple.com.evil.test/", "https://evilpush.apple.com/", "https://127.0.0.1/", "https://fcm.googleapis.com:8443/x", "https://a:b@fcm.googleapis.com/x", "nonsense", ""].filter(pushEndpointAllowed), []);
  check("offers, job updates and decisions go to the phone; the rest does not", ["job_offer", "job_update", "status_update", "welcome", "install_reminder_24h", "account_exists", "job_staff"].map((k) => pushKindFor(k) !== null), [true, true, true, false, false, false, false]);
  check("phone notification categories can be chosen independently and default on", [
    readPushPrefs(null), readPushPrefs({ job_offer: false, message: false }),
    pushPrefsFromEnabled(["job_update"]),
    pushCategoryFor("invoice_update"), pushCategoryFor("welcome"),
  ], [
    { job_offer: true, job_update: true, status_update: true, message: true, invoice_update: true },
    { job_offer: false, job_update: true, status_update: true, message: false, invoice_update: true },
    { job_offer: false, job_update: true, status_update: false, message: false, invoice_update: false },
    "invoice_update", null,
  ]);
  check("a row knows which email it goes with", [pushOf("push_job_offer"), pushOf("job_offer"), outboxLabel("push_job_offer"), outboxLabel("job_offer")], ["job_offer", null, "phone notification: job offer", "job offer"]);
  const kinds = ["released", "site_changed", "report_returned", "completed", "cancelled", "paid", "payment_corrected", "expense_approved", "expense_refused"];
  const all = [offerPush({ jobId: "j", answerBy: "Sun 20 Dec, 10:00" }), ...kinds.map((kind) => updatePush({ jobId: "j", kind })), statusPush, welcomePush];
  check("every update has words, and nothing unknown does", [all.every(Boolean), updatePush({ jobId: "j", kind: "offered" }), updatePush({ jobId: "j", kind: "toString" })], [true, null, null]);
  check("all stay inside the app and name no amount or claim", [all.every((m) => m!.path.startsWith("/engineer-app")), claimFindings(all.map((m) => m!.body).join("\n")), /£/.test(JSON.stringify(all))], [true, [], false]);
  check("a decision, or which job, is not shown on a locked screen", [new Set(kinds.map((kind) => JSON.stringify(updatePush({ jobId: "j", kind })))).size, all.filter((m) => /approv|reject|suspend|accept|cancel|paid|CYV-FS/i.test(m!.title + m!.body))], [1, []]);
}

console.log("\n  Public pages");
for (const page of ["field-services", "engineer-network", "partner-registration"]) {
  const source = fs.readFileSync(`app/(public)/${page}/page.tsx`, "utf8");
  check(`/${page} makes no unevidenced claim`, claimFindings(source), []);
}
{
  // The marketing pages are public for discovery. Registration and the partner
  // portal remain gated by FIELD_SERVICES_ENABLED and the privacy policy.
  const fieldServices = fs.readFileSync("app/(public)/field-services/page.tsx", "utf8");
  check("/field-services is public and links to partner registration", [fieldServices.includes("notFound"), fieldServices.includes('href="/partner-registration"')], [false, true]);
  const engineerNetwork = fs.readFileSync("app/(public)/engineer-network/page.tsx", "utf8");
  check("/engineer-network can be read while switched off", engineerNetwork.includes("notFound"), false);
  check("/engineer-network states the six-year retention defaults", [engineerNetwork.includes("Non-essential photographs are kept for six years after closure"), engineerNetwork.includes("routine location fields on a closed application are kept with it until then"), engineerNetwork.includes("cleared sooner"), engineerNetwork.includes("deleted 12 months")], [true, true, false, false]);
  const footer = fs.readFileSync("components/nav-main/Footer.tsx", "utf8");
  check("footer links to field services, partner registration and staff sign in", ["/field-services", "/partner-registration", "/login?next=%2Fadmin%2Ffield-services"].map((href) => footer.includes(href)), [true, true, true]);
  const engines = fs.readFileSync("lib/service-engines.ts", "utf8");
  check("the field engineering card links to field services and partner registration", [engines.includes('href: "/field-services"'), engines.includes('secondaryHref: "/partner-registration"')], [true, true]);
  const sitemap = fs.readFileSync("app/sitemap.ts", "utf8");
  check("both public pages are in the sitemap", ['route("/field-services"', 'route("/partner-registration"'].map((path) => sitemap.includes(path)), [true, true]);
}
{
  const source = fs.readFileSync("app/(public)/engineer-network/page.tsx", "utf8");
  check("the register link is only offered when registration is open", [source.split("/engineer-app/register").length - 1, /if \(open\) \{\n((?! {2}\}\n).*\n)*.*\/engineer-app\/register/.test(source.replace(/\r\n/g, "\n"))], [1, true]);
  check("the app preview shows no pay, jobs or rating", /£|\/ 5|Completed jobs/.test(source.slice(source.indexOf("function AppPreview"))), false);
  const home = fs.readFileSync("app/engineer-app/(app)/page.tsx", "utf8");
  const work = home.slice(home.indexOf("const work = ["), home.indexOf("];", home.indexOf("const work = [")));
  check("the app home page reads its figures from the records", [[...work.matchAll(/value: ([^}]*) }/g)].map((m) => m[1].includes("summary.") || m[1]), /£\s*\d/.test(home)], [[true, true, true, '"None yet"'], false]);
}

console.log("\n  Service worker");
{
  // Runs the real file with a pretend browser and sees what it stores and answers.
  type Handler = (event: unknown) => void;
  const handlers: Record<string, Handler> = {};
  const stored: string[] = [];
  const source = fs.readFileSync("public/engineer-app/sw.js", "utf8");
  let online = true;
  const notes: string[][] = [];
  const opened: string[] = [];
  let windows: { url: string; focus: () => void }[] = [];
  vm.runInNewContext(source, {
    self: {
      addEventListener: (t: string, h: Handler) => void (handlers[t] = h),
      clients: { claim: async () => {}, matchAll: async () => windows, openWindow: async (url: string) => void opened.push(url) },
      skipWaiting: () => {},
      location: { origin: site },
      registration: { showNotification: async (title: string, options: { body: string; data: { path: string } }) => void notes.push([title, options.body, options.data.path]) },
    },
    caches: {
      open: async () => ({ addAll: async (list: { url: string }[]) => void stored.push(...list.map((r) => r.url)) }),
      keys: async () => [],
      match: async (k: string) => `stored ${k}`,
      delete: async () => true,
    },
    fetch: async () => {
      if (!online) throw new TypeError("offline");
      return "from the network";
    },
    Request: class { constructor(public url: string) {} },
    Response: { error: () => "network error" },
    URL,
  });
  let installing: Promise<unknown> = Promise.resolve();
  handlers.install({ waitUntil: (p: Promise<unknown>) => void (installing = p) });
  await installing;
  check("it stores two files, the same for everyone", stored, ["/engineer-app/offline.html", "/engineer-app/icon-192.png"]);
  check("and has no way to store anything else", /\.put\(|\.add\(/.test(source), false);
  check("both exist", stored.map((f) => fs.existsSync(`public${f}`)), [true, true]);
  const ask = async (url: string, over: Record<string, unknown> = {}) => {
    let answer: unknown = "left to the browser";
    handlers.fetch({ request: { url: `${site}${url}`, method: "GET", mode: "cors", ...over }, respondWith: (r: unknown) => void (answer = r) });
    return await answer;
  };
  check("opening a page goes to the network", await ask("/engineer-app/profile", { mode: "navigate" }), "from the network");
  for (const [what, url, over] of [
    ["a page's data", "/engineer-app/profile?_rsc=abc", {}],
    ["an API response", "/api/engineer/documents/1", {}],
    ["a submitted form", "/engineer-app/application", { method: "POST", mode: "navigate" }],
  ] as const) check(`${what} is left to the browser`, await ask(url, over), "left to the browser");
  check("a page outside the app is not answered", await ask("/engineer-apples", { mode: "navigate" }), "left to the browser");
  online = false;
  check("with no connection, opening a page shows the offline page", await ask("/engineer-app/profile", { mode: "navigate" }), "stored /engineer-app/offline.html");
  check("a form sent with no connection gets no answer, so it cannot look sent", await ask("/engineer-app/application", { method: "POST", mode: "navigate" }), "left to the browser");
  const wait = async (type: string, event: object) => {
    let done: Promise<unknown> = Promise.resolve();
    handlers[type]({ ...event, waitUntil: (p: Promise<unknown>) => void (done = p) });
    await done;
  };
  await wait("push", { data: { json: () => ({ title: "New job offer", body: "Open the app.", path: "/engineer-app/jobs/1" }) } });
  await wait("push", { data: { json: () => { throw new Error("not JSON"); } } });
  await wait("push", { data: null });
  for (const path of ["https://evil.test/", "//evil.test", "/engineer-apples", "/engineer-app/../admin", "/engineer-app/%2e%2e/admin", "/admin", 7]) await wait("push", { data: { json: () => ({ title: "T", body: "B", path }) } });
  check("a notification shows its words, and always shows something", notes.slice(0, 3), [["New job offer", "Open the app.", "/engineer-app/jobs/1"], ["Cyvrix Engineer", "There is something new in the app.", "/engineer-app"], ["Cyvrix Engineer", "There is something new in the app.", "/engineer-app"]]);
  check("it only ever leads into the app", notes.slice(3).map((n) => n[2]), Array(7).fill("/engineer-app"));
  let focused = 0;
  const tap = (path: string) => wait("notificationclick", { notification: { close: () => {}, data: { path } } });
  windows = [{ url: `${site}/engineer-app/jobs/2/report`, focus: () => void (focused += 1) }];
  await tap("/engineer-app/jobs/1");
  windows.push({ url: `${site}/engineer-app/jobs/1`, focus: () => void (focused += 10) });
  await tap("/engineer-app/jobs/1");
  check("tapping opens the job, or goes to it if open, and leaves a half-written report alone", [opened, focused], [[`${site}/engineer-app/jobs/1`], 10]);
  const offline = fs.readFileSync("public/engineer-app/offline.html", "utf8");
  check("the offline page needs nothing else from the network", [...offline.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]), ["/engineer-app/icon-192.png", "/engineer-app"]);
}

console.log("\n  Messages");
{
  const now = new Date("2026-12-17T12:00:00Z");
  const soon = new Date(now.getTime() + 3_600_000), past = new Date(now.getTime() - 1);
  const ask = (status: string, expiresAt = soon) => canDiscuss([{ status, expiresAt }], now);
  check("a job can be discussed while offered and from accepting it on", [ask("open"), ask("accepted", past), ask("released", past), ask("open", past), ask("declined"), ask("closed"), ask("withdrawn"), canDiscuss([], now)], [true, true, true, false, false, false, false, false]);
  check("a typed reference finds its job", ["CYV-FS-10001", " cyv-fs-10042 ", "10001", "10000", "1", "parking"].map(jobNumberOf), [1, 42, 1, null, null, null]);
  check("urgent is for someone with the job in hand", [canBeUrgent({ engineerId: "a", status: "on_site" }, "a"), canBeUrgent({ engineerId: "b", status: "on_site" }, "a"), canBeUrgent({ engineerId: "a", status: "completed" }, "a"), canBeUrgent(null, "a")], [true, false, false, false]);
  check("a message must say something, and fit", [messageProblem(" \n ") === null, messageProblem("Hi"), messageProblem("x".repeat(2000)), messageProblem("x".repeat(2001)) === null, messageProblem("👍".repeat(2000))], [false, null, null, false, null]);
  check("the count is of what would be sent", ["hello", "x".repeat(1801), "x".repeat(2005), "x".repeat(1500) + " ".repeat(900), "👍".repeat(1900), "x".repeat(20_001)].map(lengthNote), [null, "199 characters left", "5 characters too long", null, "100 characters left", "Far too long. Send it in parts."]);
  check("line breaks stay, other control characters go", [cleanMessage("  one\r\ntwo\u0000\tthree\u0085four \n"), cleanMessage(null)], ["one\ntwo three four", ""]);
  check("a message is refused, never cut short", messageProblem(cleanMessage("start" + " ".repeat(30_000) + "end")) === null, false);
  const ago = (minutes: number, urgent = false) => [{ createdAt: new Date(now.getTime() - minutes * 60_000), urgent }];
  check("one email while unread, then another after 12 hours", [worthTelling([], false, now), worthTelling(ago(5), false, now), worthTelling(ago(12 * 60 + 1), false, now)], [true, false, true]);
  check("an urgent one is told even so, but not again within ten minutes", [worthTelling(ago(5), true, now), worthTelling(ago(5, true), true, now), worthTelling(ago(11, true), true, now)], [true, false, true]);
  const mail = [messageEmail({ name: "Sam", site: "https://cyvrix.co.uk", path: threadPath("j"), reference: "CYV-FS-10001" }), messageEmail({ name: null, site: "https://cyvrix.co.uk", path: threadPath(null), reference: null }), messageStaffEmail({ site: "https://cyvrix.co.uk", path: staffThreadPath("p", "j"), reference: "CYV-FS-10001", engineer: "<b>Sam</b>", urgent: true })];
  check("the emails lead to the right conversation", mail.map((m) => m.text.match(/https:\S+/)![0]), ["https://cyvrix.co.uk/engineer-app/messages/j", "https://cyvrix.co.uk/engineer-app/messages/general", "https://cyvrix.co.uk/admin/field-services/messages/p?job=j"]);
  check("with no live markup or claims", [mail.some((m) => m.html.includes("<b>Sam")), claimFindings(mail.map((m) => m.text).join("\n"))], [false, []]);
  check("the phone is told there is one, and nothing else", [pushKindFor("message"), pushKindFor("message_staff"), messagePush(threadPath(null))], ["push_message", null, { title: "New message", body: "CYVRIX has sent you a message. Open the app to read it.", path: "/engineer-app/messages/general" }]);
}

console.log(`\n  ${passed} passed, ${failed} failed\n`);
if (failed) process.exit(1);
