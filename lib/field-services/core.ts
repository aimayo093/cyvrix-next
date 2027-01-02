/**
 * Field services rules with no database or framework in them, so
 * `npm run test:field-services` covers them directly.
 */

// ── Application status ─────────────────────────────────────────────────────

export const ENGINEER_STATUSES = [
  "email_pending",
  "draft",
  "submitted",
  "under_review",
  "info_requested",
  "assessment_required",
  "conditionally_approved",
  "approved",
  "suspended",
  "rejected",
  "archived",
] as const;
export type EngineerStatus = (typeof ENGINEER_STATUSES)[number];
export type ActorKind = "engineer" | "staff" | "system";

export const STATUS_LABEL: Record<EngineerStatus, string> = {
  email_pending: "Email not confirmed",
  draft: "Application in progress",
  submitted: "Submitted",
  under_review: "Under review",
  info_requested: "More information needed",
  assessment_required: "Assessment needed",
  conditionally_approved: "Conditionally approved",
  approved: "Approved",
  suspended: "Suspended",
  rejected: "Not accepted",
  archived: "Closed",
};

type Move = { from: EngineerStatus; to: EngineerStatus; by: ActorKind; needsReason?: boolean };

/** Every permitted change. Anything not listed is refused, whoever asks. */
const MOVES: Move[] = [
  { from: "email_pending", to: "draft", by: "system" },
  { from: "draft", to: "submitted", by: "engineer" },
  { from: "info_requested", to: "submitted", by: "engineer" },
  // An applicant may withdraw at any point before a final decision.
  ...(["draft", "submitted", "under_review", "info_requested", "assessment_required", "conditionally_approved"] as const).map(
    (from): Move => ({ from, to: "archived", by: "engineer" })
  ),
  { from: "submitted", to: "under_review", by: "staff" },
  { from: "under_review", to: "info_requested", by: "staff", needsReason: true },
  { from: "under_review", to: "assessment_required", by: "staff", needsReason: true },
  { from: "under_review", to: "conditionally_approved", by: "staff", needsReason: true },
  { from: "under_review", to: "approved", by: "staff" },
  { from: "under_review", to: "rejected", by: "staff", needsReason: true },
  { from: "assessment_required", to: "under_review", by: "staff" },
  { from: "conditionally_approved", to: "approved", by: "staff" },
  { from: "conditionally_approved", to: "under_review", by: "staff" },
  { from: "approved", to: "suspended", by: "staff", needsReason: true },
  { from: "suspended", to: "approved", by: "staff" },
  { from: "suspended", to: "rejected", by: "staff", needsReason: true },
  // A decision can always be looked at again.
  { from: "rejected", to: "under_review", by: "staff" },
  { from: "archived", to: "under_review", by: "staff" },
  // For someone who withdrew before ever submitting; service.ts refuses them a review.
  { from: "archived", to: "draft", by: "staff" },
  { from: "approved", to: "archived", by: "staff", needsReason: true },
  { from: "rejected", to: "archived", by: "staff" },
  { from: "submitted", to: "archived", by: "staff", needsReason: true },
];

export type Verdict = { ok: true } | { ok: false; reason: string };

export function nextStatuses(from: string, by: ActorKind): { to: EngineerStatus; needsReason: boolean }[] {
  return MOVES.filter((m) => m.from === from && m.by === by).map((m) => ({ to: m.to, needsReason: Boolean(m.needsReason) }));
}

export function checkMove(from: string, to: string, by: ActorKind, reason?: string | null): Verdict {
  const move = MOVES.find((m) => m.from === from && m.to === to && m.by === by);
  if (!move) return { ok: false, reason: "That change is not possible from the application's current status." };
  if (move.needsReason && (reason ?? "").trim().length < 10) {
    return { ok: false, reason: "Give a reason of at least 10 characters. The engineer will see it." };
  }
  return { ok: true };
}

/** When the applicant may change their qualifications. A submitted application is fixed while it is reviewed. */
export function canEditApplication(status: string): boolean {
  return status === "draft" || status === "info_requested";
}

/** Coverage and availability are the engineer's to keep current for as long as the record is live. */
export function canEditAvailability(status: string): boolean {
  return !["email_pending", "suspended", "rejected", "archived"].includes(status);
}

// ── Choices ────────────────────────────────────────────────────────────────

export const SKILL_LEVELS = { working: "Working knowledge", experienced: "Experienced", expert: "Expert" } as const;
export type SkillLevel = keyof typeof SKILL_LEVELS;

export const DOCUMENT_KINDS = {
  cv: "CV",
  certificate: "Certificate",
  insurance: "Insurance",
  qualification: "Other qualification",
} as const;
export type DocumentKindKey = keyof typeof DOCUMENT_KINDS;

export const ENGAGEMENT_PREFERENCES = {
  limited_company: "Through my limited company",
  sole_trader: "As a sole trader",
  employed: "As an employee",
  agency: "Through an agency",
  unsure: "Not sure yet",
} as const;

/** CYVRIX's recorded assessment. Deliberately worded differently from the preference, and never derived from it. */
export const ENGAGEMENT_CLASSES = {
  independent_contractor: "Independent contractor",
  subcontract_company: "Subcontracting company",
  agency_worker: "Agency worker",
  employee: "Employee",
} as const;

export const DAYS = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" } as const;
export type DayKey = keyof typeof DAYS;
/** A one-off period the engineer is not available, stored as UTC instants alongside the weekly schedule. */
export type LeavePeriod = { id: string; from: string; to: string; note: string | null };
export const MAX_LEAVE_PERIODS = 20;
export const MAX_LEAVE_DAYS = 60;
export type Availability = { days: DayKey[]; from: string; to: string; nights: boolean; emergency: boolean; accepting: boolean; leave: LeavePeriod[] };

/** `accepting` is the engineer's own switch on the app's home page. On unless they turned it off. */
export function readAvailability(value: unknown): Availability {
  const v = (value ?? {}) as Partial<Availability>;
  const days = Array.isArray(v.days) ? v.days.filter((d): d is DayKey => typeof d === "string" && Object.hasOwn(DAYS, d)) : [];
  const time = (t: unknown, fallback: string) => (typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? t : fallback);
  const leave: LeavePeriod[] = Array.isArray(v.leave)
    ? v.leave
        .flatMap((raw): LeavePeriod[] => {
          if (!raw || typeof raw !== "object") return [];
          const item = raw as Record<string, unknown>;
          if (typeof item.id !== "string" || !item.id.trim()) return [];
          const from = typeof item.from === "string" ? new Date(item.from) : null;
          const to = typeof item.to === "string" ? new Date(item.to) : null;
          if (!from || !to || Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) return [];
          const note = typeof item.note === "string"
            ? item.note.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 120) || null
            : null;
          return [{ id: item.id.trim().slice(0, 64), from: from.toISOString(), to: to.toISOString(), note }];
        })
        .sort((a, b) => a.from.localeCompare(b.from))
        .slice(0, MAX_LEAVE_PERIODS)
    : [];
  return { days, from: time(v.from, "08:00"), to: time(v.to, "18:00"), nights: v.nights === true, emergency: v.emergency === true, accepting: v.accepting !== false, leave };
}

/** What is wrong with a leave period, or null. */
export function leaveProblems(fromIso: string, toIso: string, note: string | null, existingCount: number, now: Date = new Date()): string | null {
  const from = new Date(fromIso);
  const to = new Date(toIso);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return "Enter a valid start and end date and time.";
  if (to <= from) return "The leave must end after it starts.";
  if (to <= now) return "The end of leave must be in the future.";
  if (to.getTime() - from.getTime() > MAX_LEAVE_DAYS * 86_400_000) return `Leave can be up to ${MAX_LEAVE_DAYS} days at a time.`;
  if (existingCount >= MAX_LEAVE_PERIODS) return `You can record up to ${MAX_LEAVE_PERIODS} leave periods. Remove one first.`;
  if (note !== null && note.trim().length > 120) return "Keep the leave note to 120 characters.";
  return null;
}

// ── Input helpers ──────────────────────────────────────────────────────────

/**
 * The outward half of a UK postcode: "SA11 1AA", "sa111aa" and "SA11" all give
 * "SA11". The rest is dropped before anything is stored, because it can
 * identify a home. Null when it is not a UK postcode.
 */
export function postcodeDistrict(raw: string): string | null {
  const s = raw.toUpperCase().replace(/\s+/g, "");
  const full = /^([A-Z]{1,2}\d[A-Z\d]?)\d[A-Z]{2}$/.exec(s);
  if (full) return full[1];
  return /^[A-Z]{1,2}\d[A-Z\d]?$/.test(s) ? s : null;
}

/** "£25", "25.50" → whole pence. Null when blank; "invalid" when it is not an amount. */
export function poundsToPence(raw: string | null | undefined): number | null | "invalid" {
  const s = (raw ?? "").trim().replace(/^£\s*/, "");
  if (!s) return null;
  // A comma only where thousands go: "1,2" is a mistake, not £12.
  const m = /^(\d{1,6}|\d{1,3},\d{3})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return "invalid";
  const pence = Number(m[1].replace(",", "")) * 100 + Number((m[2] ?? "").padEnd(2, "0") || 0);
  return pence > 0 ? pence : "invalid";
}

export function penceToPounds(pence: number | null): string {
  return pence === null ? "" : (pence / 100).toFixed(2);
}

/** UK and international numbers: digits and a leading plus. Spaces, dots, hyphens and brackets are dropped. */
export function normalisePhone(raw: string): string | null {
  const s = raw.trim().replace(/[\s().-]+/g, "");
  return /^\+?\d{10,15}$/.test(s) ? s : null;
}

// ── References, agreements and interviews ──────────────────────────────────

export const REFERENCE_STATUS_LABEL = {
  declared: "Not checked yet",
  verified: "Verified",
  not_verified: "Could not verify",
} as const;
export const MIN_REFERENCES = 2;
export const MAX_REFERENCES = 5;

export const AGREEMENT_STATUS_LABEL = {
  draft: "Draft",
  published: "Published",
  retired: "Retired",
} as const;

export const INTERVIEW_MODES = {
  phone: "Phone call",
  video: "Video call",
  in_person: "In person",
} as const;
export type InterviewMode = keyof typeof INTERVIEW_MODES;
export const INTERVIEW_STATUS_LABEL = {
  proposed: "Waiting for you to choose",
  scheduled: "Scheduled",
  declined: "Declined",
  cancelled: "Cancelled",
  completed: "Completed",
} as const;

export type AgreementFact = {
  id: string;
  key: string;
  title: string;
  version: number;
  required: boolean;
  accepted: boolean;
};

/** Maps the currently published agreements to what the engineer has accepted. */
export function agreementFacts(
  published: { id: string; key: string; title: string; version: number; required: boolean }[],
  acceptedIds: Iterable<string>
): AgreementFact[] {
  const accepted = new Set(acceptedIds);
  return published.map((a) => ({ ...a, accepted: accepted.has(a.id) }));
}

// ── Is the application ready? ──────────────────────────────────────────────

export type ApplicationFacts = {
  professionalTitle: string | null;
  yearsExperience: number | null;
  summary: string | null;
  town: string | null;
  postcodeDistrict: string | null;
  travelRadiusMiles: number | null;
  availability: unknown;
  engagementPreference: string | null;
  skills: { verifiedAt: Date | null }[];
  documents: { kind: string; status: string }[];
  certifications: { status: string }[];
  references: { status: string }[];
  agreements: AgreementFact[];
};

export type SectionKey = "professional" | "skills" | "coverage" | "terms" | "documents" | "references" | "agreements";
export type SectionState = { key: SectionKey; label: string; missing: string[] };

/** Each part of the application and what it still needs, in the order it is filled in. */
export function applicationSections(a: ApplicationFacts): SectionState[] {
  const need = (checks: [boolean, string][]) => checks.filter(([done]) => !done).map(([, what]) => what);
  return [
    {
      key: "professional",
      label: "Your experience",
      missing: need([
        [Boolean(a.professionalTitle), "your job title"],
        [a.yearsExperience !== null, "your years of experience"],
        [(a.summary ?? "").trim().length >= 40, "a short summary of your work (40 characters or more)"],
      ]),
    },
    { key: "skills", label: "Skills and certifications", missing: need([[a.skills.length > 0, "at least one skill"]]) },
    {
      key: "coverage",
      label: "Where and when you work",
      missing: need([
        [Boolean(a.town), "your town"],
        [Boolean(a.postcodeDistrict), "your postcode area"],
        [a.travelRadiusMiles !== null, "how far you travel"],
        [readAvailability(a.availability).days.length > 0, "the days you work"],
      ]),
    },
    { key: "terms", label: "How you want to work", missing: need([[Boolean(a.engagementPreference), "how you would like to be engaged"]]) },
    { key: "documents", label: "Documents", missing: need([[a.documents.some((d) => d.kind === "cv" && d.status !== "rejected"), "your CV"]]) },
    {
      key: "references",
      label: "References",
      missing: need([[a.references.filter((r) => r.status !== "not_verified").length >= MIN_REFERENCES, `${MIN_REFERENCES} references`]]),
    },
    {
      key: "agreements",
      label: "Agreements",
      missing: a.agreements
        .filter((x) => x.required && !x.accepted)
        .map((x) => `acceptance of ${x.title} (version ${x.version})`),
    },
  ];
}

export function submissionProblems(a: ApplicationFacts): string[] {
  return applicationSections(a).flatMap((s) => s.missing);
}

/** Whole percent of sections complete. */
export function completionPercent(a: ApplicationFacts): number {
  const sections = applicationSections(a);
  return Math.round((sections.filter((s) => s.missing.length === 0).length / sections.length) * 100);
}

/**
 * What still stops an approval. Uploading something is never enough: a person
 * has to have checked it. A certification left as "declared" does not stop
 * approval, but it stays shown as unverified.
 */
export function approvalProblems(a: ApplicationFacts & { emailVerified: boolean; engagementClass: string | null }): string[] {
  const out: string[] = [];
  if (!a.emailVerified) out.push("The email address is not confirmed.");
  const missing = submissionProblems(a);
  if (missing.length) out.push(`The application is incomplete: ${missing.join(", ")}.`);
  if (!a.skills.some((s) => s.verifiedAt)) out.push("No skill has been verified.");
  if (!a.documents.some((d) => d.kind === "cv" && d.status === "accepted")) out.push("The CV has not been reviewed and accepted.");
  const waiting = a.documents.filter((d) => d.status === "uploaded").length;
  if (waiting) out.push(`${waiting} document${waiting === 1 ? " is" : "s are"} still waiting for review.`);
  if (!a.engagementClass) out.push("The founder has not recorded an engagement classification.");
  const unaccepted = a.agreements.filter((x) => x.required && !x.accepted);
  if (unaccepted.length && !missing.length) {
    out.push(`The engineer has not accepted the required agreements: ${unaccepted.map((x) => `${x.title} (version ${x.version})`).join(", ")}.`);
  }
  return out;
}

// ── Emails owed ────────────────────────────────────────────────────────────

const HOUR = 3_600_000;

/** The invitation, then three optional reminders, counted from registration. */
export const REMINDERS = [
  { kind: "install_reminder_1", afterMs: 24 * HOUR },
  { kind: "install_reminder_2", afterMs: 72 * HOUR },
  { kind: "install_reminder_3", afterMs: 7 * 24 * HOUR },
] as const;

export const isReminder = (kind: string) => kind.startsWith("install_reminder_");

export const MAX_ATTEMPTS = 6;

/** When to try again after the nth failure. The daily job picks up whatever is due. */
export function retryDelayMs(attempts: number): number {
  return [5 * 60_000, 30 * 60_000, 2 * HOUR, 12 * HOUR, 24 * HOUR][Math.min(Math.max(attempts, 1), 5) - 1];
}

export type ReminderFacts = {
  remindersEnabled: boolean;
  remindersOff: boolean;
  active: boolean;
  status: string;
  appInstalledAt: Date | null;
  appStandaloneSeenAt: Date | null;
};

/** Why a reminder should not go out, or null to send it. Decided when it is due, not when it was queued. */
export function reminderSkipReason(f: ReminderFacts): string | null {
  if (!f.remindersEnabled) return "Reminders are switched off.";
  if (!f.active) return "The account is closed.";
  if (f.remindersOff) return "Reminders are off for this engineer.";
  // The address is unproven, and Profile, where reminders are switched off, is out of reach.
  if (f.status === "email_pending") return "The email address is not confirmed.";
  if (f.status === "rejected" || f.status === "archived" || f.status === "suspended") return "The application is closed.";
  if (f.appInstalledAt || f.appStandaloneSeenAt) return "The app is already installed.";
  return null;
}

/** What is actually known about installation. A link click is never counted. */
export function installState(p: { appInstalledAt: Date | null; appStandaloneSeenAt: Date | null }): string {
  if (p.appStandaloneSeenAt) return "Opened as an installed app";
  if (p.appInstalledAt) return "Browser reported an install";
  return "Not known to be installed";
}

/** Unconfirmed registrations are deleted after this long: nobody proved the address, so nothing should be kept. */
export const UNCONFIRMED_RETENTION_MS = 30 * 24 * HOUR;

/**
 * How long other applications are kept once over. Six years from 2 January
 * 2027 (extended from 12 months, founder's original decision 16 December 2026).
 * The privacy policy states it: change both together.
 */
export const APPLICATION_RETENTION_MONTHS = 72;
export const CLOSED_STATUSES: readonly string[] = ["rejected", "archived"] satisfies EngineerStatus[];
/** Waiting on the engineer, so one left untouched has been abandoned. */
export const UNFINISHED_STATUSES: readonly string[] = ["draft", "info_requested"] satisfies EngineerStatus[];

/**
 * When an application is deleted, or null while it is live. A closed one counts
 * from when it first closed, so refusing it and later archiving it does not
 * start the clock again; reopening it does. An unfinished one counts from its
 * last change.
 */
export function deletionDue(
  p: { status: string; updatedAt: Date; history: { toStatus: string; createdAt: Date }[] },
  months = APPLICATION_RETENTION_MONTHS
): Date | null {
  let from: Date | null = null;
  if (UNFINISHED_STATUSES.includes(p.status)) from = p.updatedAt;
  else if (CLOSED_STATUSES.includes(p.status)) {
    for (const h of [...p.history].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())) {
      if (!CLOSED_STATUSES.includes(h.toStatus)) break;
      from = h.createdAt;
    }
  }
  if (!from) return null;
  const due = new Date(from);
  due.setUTCMonth(due.getUTCMonth() + months);
  // 29 February has no anniversary most years: the 28th, not 1 March.
  if (due.getUTCDate() !== from.getUTCDate()) due.setUTCDate(0);
  return due;
}
