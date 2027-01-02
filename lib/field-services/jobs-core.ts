/**
 * Rules for field service jobs that need no database, so they can be tested on
 * their own. Who may move a job on, and when, is decided here; the service does
 * it under a lock, and the database backs up the parts that must never fail.
 */
import { DAYS, penceToPounds, type ActorKind, type Availability, type DayKey, type LeavePeriod, type Verdict } from "./core";

export const JOB_STATUSES = [
  "draft",
  "offered",
  "accepted",
  "en_route",
  "on_site",
  "in_progress",
  "on_hold",
  "work_done",
  "report_submitted",
  "rework_required",
  "completed",
  "cancelled",
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  draft: "Not offered",
  offered: "Offered",
  accepted: "Accepted",
  en_route: "On the way",
  on_site: "On site",
  in_progress: "Working",
  on_hold: "On hold",
  work_done: "Report needed",
  report_submitted: "Report being checked",
  rework_required: "Changes needed",
  completed: "Completed",
  cancelled: "Cancelled",
};
export const jobStatusLabel = (status: string) => (Object.hasOwn(JOB_STATUS_LABEL, status) ? JOB_STATUS_LABEL[status as JobStatus] : status);

/** Per-engineer assignment statuses add the two ways an engineer leaves a job. */
export const ASSIGNMENT_STATUS_LABEL: Record<string, string> = {
  ...JOB_STATUS_LABEL,
  released: "Taken off",
  cancelled: "Cancelled with the job",
};
export const assignmentStatusLabel = (status: string) => ASSIGNMENT_STATUS_LABEL[status] ?? status;

/**
 * The job-level status from its engineer assignments and open offers.
 * One assignment mirrors the old single-engineer status exactly. With several,
 * the most advanced active stage is shown, and the job is complete only when
 * every remaining assignment is complete.
 */
export function aggregateJobStatus(assignments: { status: string }[], openOfferCount: number, engineersRequired = 1): JobStatus {
  const statuses = assignments.map((a) => a.status);
  const active = statuses.filter((s) => HELD_STATUSES.includes(s));
  const completed = statuses.filter((s) => s === "completed").length;
  const required = Math.max(1, engineersRequired);
  if (active.length === 0) {
    if (completed >= required && completed > 0) return "completed";
    return openOfferCount > 0 ? "offered" : "draft";
  }
  const order: JobStatus[] = ["rework_required", "report_submitted", "work_done", "on_hold", "in_progress", "on_site", "en_route", "accepted"];
  return order.find((s) => active.includes(s)) ?? "accepted";
}

/** The visit is still to come or under way, so the engineer is not free at that time. */
export const VISIT_STATUSES: readonly string[] = ["accepted", "en_route", "on_site", "in_progress", "on_hold"] satisfies JobStatus[];
/** Waiting for the engineer to send a report, or send it again. */
export const REPORT_STATUSES: readonly string[] = ["work_done", "rework_required"] satisfies JobStatus[];
/** An engineer holds the job. */
export const HELD_STATUSES: readonly string[] = [...VISIT_STATUSES, ...REPORT_STATUSES, "report_submitted"];

export const jobReference = (number: number) => `CYV-FS-${10_000 + number}`;
/** The job a typed reference means ("CYV-FS-10001" or "10001"), or null. */
export function jobNumberOf(typed: string): number | null {
  const digits = /^(?:cyv-fs-)?(\d{5,9})$/i.exec(typed.trim())?.[1];
  return digits && Number(digits) > 10_000 ? Number(digits) - 10_000 : null;
}

// ── What the engineer can do on the day ────────────────────────────────────

type Step = { from: JobStatus; to: JobStatus; action: string; needsReason?: boolean };

/** In the order the buttons appear: the first for each status is the expected next step. */
const STEPS: Step[] = [
  { from: "accepted", to: "en_route", action: "I am on my way" },
  { from: "en_route", to: "on_site", action: "I have arrived" },
  { from: "on_site", to: "in_progress", action: "Start work" },
  { from: "on_site", to: "on_hold", action: "I cannot start", needsReason: true },
  { from: "in_progress", to: "work_done", action: "Work finished" },
  { from: "in_progress", to: "on_hold", action: "Pause work", needsReason: true },
  { from: "on_hold", to: "in_progress", action: "Carry on working" },
  { from: "on_hold", to: "work_done", action: "Leave site and report" },
  // Pressed too soon, or called back before leaving.
  { from: "work_done", to: "in_progress", action: "I have not finished" },
];

export const nextSteps = (from: string): Step[] => STEPS.filter((s) => s.from === from);

export function checkStep(from: string, to: string, reason?: string | null): Verdict {
  const step = STEPS.find((s) => s.from === from && s.to === to);
  if (!step) return { ok: false, reason: "The job has moved on since this page was opened. Check where it is now." };
  if (step.needsReason && (reason ?? "").trim().length < 10) return { ok: false, reason: "Say what is stopping you, in at least 10 characters." };
  return { ok: true };
}

/** Before the visit only. Once travelling, staff decide what happens and what is owed. */
export const canGiveUp = (status: string) => status === "accepted";

// ── Offers ─────────────────────────────────────────────────────────────────

export const OFFER_HOURS = [4, 12, 24, 48, 72] as const;

export const OFFER_LABEL: Record<string, string> = {
  open: "Waiting for an answer",
  accepted: "Accepted",
  declined: "Declined",
  withdrawn: "Withdrawn",
  expired: "Ran out",
  closed: "Taken by someone else",
  released: "Accepted, then ended",
};

/** Offers that were accepted, whether or not the engineer still has the job. */
export const TAKEN_STATUSES: readonly string[] = ["accepted", "released"];

/** An offer past its time is over, whether or not anything has marked it yet. */
export const offerIsOpen = (o: { status: string; expiresAt: Date }, now: Date) => o.status === "open" && o.expiresAt > now;

/** Never later than the job itself. */
export const offerExpiry = (hours: number, startsAt: Date, now: Date) => new Date(Math.min(now.getTime() + hours * 3_600_000, startsAt.getTime()));

/** Why an offer can no longer be accepted. */
export function offerEndedReason(status: string): string {
  if (status === "closed") return "Another engineer has already taken this job.";
  if (status === "withdrawn") return "We have withdrawn this offer.";
  if (status === "declined") return "You declined this offer.";
  if (status === "released") return "You are no longer on this job.";
  return "This offer has run out.";
}

export type Slot = { startsAt: Date; durationMinutes: number };
const ends = (s: Slot) => s.startsAt.getTime() + s.durationMinutes * 60_000;
export const overlaps = (a: Slot, b: Slot) => a.startsAt.getTime() < ends(b) && b.startsAt.getTime() < ends(a);

export type Candidate = {
  status: string;
  active: boolean;
  accepting: boolean;
  /** Skills a person has checked. Declared ones do not count. */
  verifiedSkillIds: string[];
  /** Jobs they hold whose visit is still to come or under way. */
  visits: Slot[];
  /** Recorded leave periods; a job during leave cannot be offered or accepted. */
  leave?: LeavePeriod[];
};

/** The leave period overlapping this job slot, if any. */
export function leaveDuring(slot: Slot, leave: LeavePeriod[] = []): LeavePeriod | null {
  const start = slot.startsAt.getTime();
  const end = ends(slot);
  return leave.find((period) => {
    const from = Date.parse(period.from);
    const to = Date.parse(period.to);
    return Number.isFinite(from) && Number.isFinite(to) && from < end && start < to;
  }) ?? null;
}

/**
 * What stops this engineer taking this job. Every one is absolute: nothing
 * else can outweigh it. Being available matters when offering; saying yes to a
 * job settles it.
 */
export function eligibilityProblems(job: Slot & { skills: { id: string; name: string }[] }, c: Candidate, when: "offering" | "accepting"): string[] {
  const out: string[] = [];
  if (c.status !== "approved") out.push("Not an approved engineer.");
  if (!c.active) out.push("The account is closed.");
  if (when === "offering" && !c.accepting) out.push("Not available for work at the moment.");
  const lacking = job.skills.filter((s) => !c.verifiedSkillIds.includes(s.id)).map((s) => s.name);
  if (lacking.length) out.push(`Not checked for: ${lacking.join(", ")}.`);
  if (c.visits.some((v) => overlaps(job, v))) out.push("Already has a job at that time.");
  if (leaveDuring(job, c.leave)) out.push("Is on leave at that time.");
  return out;
}

/** Things to weigh before offering. They do not stop an offer: these are the hours the engineer usually works. */
export function scheduleNotes(slot: Slot, a: Availability): string[] {
  const start = londonParts(slot.startsAt);
  const end = londonParts(new Date(ends(slot)));
  const out: string[] = [];
  if (leaveDuring(slot, a.leave)) out.push("Is on leave during this time.");
  if (!a.days.includes(start.day)) out.push(`Does not usually work on a ${DAYS[start.day]}.`);
  if (start.time < a.from || end.time > a.to || end.date !== start.date) out.push(`Usually works ${a.from} to ${a.to}${a.nights ? ", and takes night work" : ""}.`);
  return out;
}

// ── Time ───────────────────────────────────────────────────────────────────

const LONDON = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

/** A moment as a clock on a UK wall shows it. */
export function londonParts(at: Date): { date: string; time: string; day: DayKey } {
  const p = Object.fromEntries(LONDON.formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, day: p.weekday.toLowerCase() as DayKey };
}

/** What a date-and-time form field should show for a moment. */
export function londonInput(at: Date): string {
  const p = londonParts(at);
  return `${p.date}T${p.time}`;
}

/** "2026-07-01T09:00" typed in the UK, as a moment. Null when it is not a time, or falls in the hour the clocks skip. */
export function londonToUtc(raw: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) return null;
  const asUtc = new Date(`${raw}:00Z`);
  if (Number.isNaN(asUtc.getTime())) return null;
  return [0, 1].map((h) => new Date(asUtc.getTime() - h * 3_600_000)).find((d) => londonInput(d) === raw) ?? null;
}

/** Midnight in London on the first of this month. */
export const londonMonthStart = (now: Date) => londonToUtc(`${londonParts(now).date.slice(0, 7)}-01T00:00`)!;

const WHEN = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const jobWhen = (at: Date) => WHEN.format(at);

export function durationText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h} hour${h === 1 ? "" : "s"}` : "", m ? `${m} minutes` : ""].filter(Boolean).join(" ");
}

/** £1,250.00 */
export const money = (pence: number) => `£${penceToPounds(pence).replace(/\B(?=(\d{3})+\.)/g, ",")}`;

// ── Reports and money ──────────────────────────────────────────────────────

export const OUTCOMES = {
  complete: "All the work is done",
  partial: "Some of the work is done",
  not_done: "The work could not be done",
} as const;
export type Outcome = keyof typeof OUTCOMES;

/** When photos can be added: from reaching the site until the report is sent, and again if it comes back. */
export const PHOTO_STATUSES: readonly string[] = ["on_site", "in_progress", "on_hold", ...REPORT_STATUSES];
/** Waiting to go with one report. */
export const MAX_PHOTOS = 20;
export const PHOTO_STAGES = { before: "Before", after: "After", detail: "Close-up or label" } as const;
export type PhotoStage = keyof typeof PHOTO_STAGES;
export const photoStageLabel = (stage: string) => (Object.hasOwn(PHOTO_STAGES, stage) ? PHOTO_STAGES[stage as PhotoStage] : stage);

export type ReportInput = {
  outcome: Outcome;
  workDone: string;
  findings: string | null;
  equipment: string | null;
  materials: string | null;
  testing: string | null;
  outstanding: string | null;
  acknowledgedBy: string | null;
  /** Answers to configured service report fields. */
  answers?: Record<string, unknown>;
  /** Optional drawn customer signature as a small PNG data URL. */
  signaturePng?: string | null;
};

/** What a report still needs. The engineer is told; nothing is filled in for them. */
export function reportProblems(r: ReportInput): string[] {
  const out: string[] = [];
  if (r.workDone.trim().length < 20) out.push(r.outcome === "not_done" ? "Say what happened, in at least 20 characters." : "Say what you did, in at least 20 characters.");
  if (r.outcome === "complete" && (r.testing ?? "").trim().length < 5) out.push("Say how you checked the work.");
  if (r.outcome !== "complete" && (r.outstanding ?? "").trim().length < 10) out.push("Say what is still to be done.");
  return out;
}

/** What may be owed when a job stops before a report is approved: up to what was agreed, never more. */
export function partPaymentProblem(pence: number, agreedPence: number): string | null {
  if (!Number.isInteger(pence) || pence < 0) return "Enter the amount owed to the engineer, or 0.";
  if (pence > agreedPence) return `That is more than the ${money(agreedPence)} agreed for the job.`;
  return null;
}

/** Costs an engineer may claim back, when the terms of the job allow them. */
export const EXPENSE_CATEGORIES = {
  parking: "Parking and tolls",
  travel: "Travel",
  parts: "Parts and materials",
  hire: "Tool or equipment hire",
  stay: "Overnight stay",
  other: "Something else",
} as const;
export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;
export const expenseLabel = (category: string) => (Object.hasOwn(EXPENSE_CATEGORIES, category) ? EXPENSE_CATEGORIES[category as ExpenseCategory] : category);
export const EXPENSE_STATUS_LABEL: Record<string, string> = { claimed: "Being checked", approved: "Approved", refused: "Not approved", withdrawn: "Withdrawn" };
/** Catches a slipped decimal point. Anything larger is a conversation, not a form. */
export const MAX_EXPENSE_PENCE = 500_000;
/** Waiting for an answer on one job. */
export const MAX_OPEN_EXPENSES = 20;

export type ExpenseInput = { category: ExpenseCategory; amountPence: number; spentOn: string; description: string; noReceipt: string | null };

/** What is wrong with a claim, or null. `today` and `earliest` are dates in London. */
export function expenseProblem(e: ExpenseInput, hasReceipt: boolean, today: string, earliest: string): string | null {
  if (!Number.isInteger(e.amountPence) || e.amountPence <= 0) return "Enter what you spent, in pounds.";
  if (e.amountPence > MAX_EXPENSE_PENCE) return `Claims here go up to ${money(MAX_EXPENSE_PENCE)}. Check the amount, or write to support@cyvrix.co.uk.`;
  const date = new Date(`${e.spentOn}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== e.spentOn) return "Enter the date you spent it.";
  if (e.spentOn > today) return "That date is in the future.";
  if (e.spentOn < earliest) return "That date is before this job was arranged. Check it.";
  if (e.description.trim().length < 5) return "Say what it was for.";
  if (!hasReceipt && (e.noReceipt ?? "").trim().length < 10) return "Add a photo of the receipt, or say why you do not have one.";
  return null;
}

// ── History ────────────────────────────────────────────────────────────────

export type EventKind =
  | "created" | "edited" | "offered" | "declined" | "withdrawn" | "expired" | "accepted" | "progress" | "released"
  | "site_changed" | "report_submitted" | "report_returned" | "completed" | "assignment_completed" | "cancelled" | "paid" | "payment_corrected"
  | "expense_claimed" | "expense_withdrawn" | "expense_approved" | "expense_refused";

const EVENT_TEXT: Record<Exclude<EventKind, "progress" | "released">, string> = {
  created: "Job created",
  edited: "Job details changed",
  offered: "Offered to an engineer",
  declined: "Offer declined",
  withdrawn: "Offers withdrawn",
  expired: "Offers ran out",
  accepted: "Accepted",
  site_changed: "Site details changed",
  report_submitted: "Report sent",
  report_returned: "Report sent back for changes",
  completed: "Report approved, job completed",
  assignment_completed: "Report approved, engineer's part complete",
  cancelled: "Cancelled",
  paid: "Payment recorded",
  payment_corrected: "Payment record corrected",
  expense_claimed: "Expense claimed",
  expense_withdrawn: "Expense claim withdrawn",
  expense_approved: "Expense approved",
  expense_refused: "Expense not approved",
};

/** One line for a history entry. */
export function eventText(e: { kind: string; toStatus: string; actorKind: string }): string {
  if (e.kind === "released") return e.actorKind === "engineer" ? "Given up by the engineer" : "Taken back by CYVRIX";
  return (EVENT_TEXT as Record<string, string>)[e.kind] ?? jobStatusLabel(e.toStatus);
}

/** Who is emailed about what. What someone did themselves is not news to them. */
export const tellsEngineer = (e: { kind: string; actorKind: ActorKind }) =>
  e.actorKind === "staff" && ["released", "site_changed", "report_returned", "completed", "assignment_completed", "cancelled", "paid", "payment_corrected", "expense_approved", "expense_refused"].includes(e.kind);
export const tellsStaff = (e: { kind: string; toStatus: string; actorKind: ActorKind }) =>
  e.actorKind === "engineer" && (["accepted", "declined", "released", "report_submitted", "expense_claimed"].includes(e.kind) || (e.kind === "progress" && e.toStatus === "on_hold"));
