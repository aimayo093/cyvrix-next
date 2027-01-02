/**
 * Field Services retention policy helpers. Pure (no database or server imports)
 * so the period calculations, validation and legal-hold matching are tested
 * without a database.
 *
 * These periods are the proposed management retention policy pending final
 * legal and data protection review. Nothing here records or implies professional
 * legal approval.
 */

export type RetentionSettingsFacts = {
  workRecordsYears: number;
  accountingYears: number;
  accountingYearEndMonth: number;
  accountingYearEndDay: number;
  photoMonths: number;
  locationDays: number;
  applicationMonths: number;
  unconfirmedDays: number;
  destructiveDeletionEnabled: boolean;
};

export const DEFAULT_RETENTION_SETTINGS: RetentionSettingsFacts = {
  workRecordsYears: 6,
  accountingYears: 6,
  accountingYearEndMonth: 3,
  accountingYearEndDay: 31,
  photoMonths: 72,
  locationDays: 2192,
  applicationMonths: 72,
  unconfirmedDays: 30,
  destructiveDeletionEnabled: false,
};

/** The proposed default period stated in the privacy notice and public page. */
export const PROPOSED_WORK_RECORD_YEARS = 6;
export const PROPOSED_ACCOUNTING_YEARS = 6;
export const PROPOSED_PHOTO_MONTHS = 72;
export const PROPOSED_LOCATION_DAYS = 2192;

export const RETENTION_SCOPES = ["global", "job", "work_order", "invoice", "partner", "engineer"] as const;
export type RetentionScope = (typeof RETENTION_SCOPES)[number];
export const RETENTION_SCOPE_LABEL: Record<RetentionScope, string> = {
  global: "Everything",
  job: "Field job",
  work_order: "Partner work order",
  invoice: "Customer invoice",
  partner: "Partner organisation",
  engineer: "Engineer profile",
};

export const LEGAL_HOLD_CATEGORIES = [
  "dispute",
  "investigation",
  "insurance_claim",
  "litigation",
  "regulatory",
  "outstanding_financial",
  "other",
] as const;
export type LegalHoldCategory = (typeof LEGAL_HOLD_CATEGORIES)[number];
export const LEGAL_HOLD_CATEGORY_LABEL: Record<LegalHoldCategory, string> = {
  dispute: "Unresolved dispute",
  investigation: "Investigation",
  insurance_claim: "Insurance claim",
  litigation: "Litigation",
  regulatory: "Regulatory requirement",
  outstanding_financial: "Outstanding financial obligation",
  other: "Other",
};

export type RetentionSettingProblems = string[];

const isInt = (value: number) => Number.isInteger(value);
const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Validation shared by the admin form and database action. */
export function retentionSettingProblems(s: RetentionSettingsFacts): RetentionSettingProblems {
  const problems: RetentionSettingProblems = [];
  if (!isInt(s.workRecordsYears) || s.workRecordsYears < 1 || s.workRecordsYears > 20) problems.push("Essential work-record retention must be between 1 and 20 years.");
  if (!isInt(s.accountingYears) || s.accountingYears < 1 || s.accountingYears > 20) problems.push("Accounting retention must be between 1 and 20 years.");
  if (!isInt(s.accountingYearEndMonth) || s.accountingYearEndMonth < 1 || s.accountingYearEndMonth > 12) problems.push("Accounting year end month must be between 1 and 12.");
  else if (!isInt(s.accountingYearEndDay) || s.accountingYearEndDay < 1 || s.accountingYearEndDay > daysInMonth(2024, s.accountingYearEndMonth)) {
    problems.push("Accounting year end day is not valid for that month.");
  }
  if (!isInt(s.photoMonths) || s.photoMonths < 1 || s.photoMonths > 240) problems.push("Photo retention must be between 1 and 240 months.");
  else if (isInt(s.workRecordsYears) && s.photoMonths > s.workRecordsYears * 12) problems.push("Photo retention cannot exceed the essential work-record period.");
  if (!isInt(s.locationDays) || s.locationDays < 1 || s.locationDays > 2200) problems.push("Routine location retention must be between 1 and 2200 days.");
  if (!isInt(s.applicationMonths) || s.applicationMonths < 1 || s.applicationMonths > 240) problems.push("Closed-application retention must be between 1 and 240 months.");
  if (!isInt(s.unconfirmedDays) || s.unconfirmedDays < 1 || s.unconfirmedDays > 90) problems.push("Unconfirmed registration retention must be between 1 and 90 days.");
  return problems;
}

/** Adds whole calendar years in UTC without mutating the input. */
export function addYearsUtc(date: Date, years: number): Date {
  const d = new Date(date.getTime());
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d;
}

export function addMonthsUtc(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

export function addDaysUtc(date: Date, days: number): Date {
  const d = new Date(date.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

/** End of the financial year containing `date` (UTC date arithmetic). */
export function financialYearEndFor(
  date: Date,
  settings: Pick<RetentionSettingsFacts, "accountingYearEndMonth" | "accountingYearEndDay">
): Date {
  const year = date.getUTCFullYear();
  const candidate = new Date(Date.UTC(year, settings.accountingYearEndMonth - 1, settings.accountingYearEndDay, 23, 59, 59, 999));
  return candidate.getTime() >= date.getTime()
    ? candidate
    : new Date(Date.UTC(year + 1, settings.accountingYearEndMonth - 1, settings.accountingYearEndDay, 23, 59, 59, 999));
}

export const workRetentionDue = (closedAt: Date, settings: Pick<RetentionSettingsFacts, "workRecordsYears">) => addYearsUtc(closedAt, settings.workRecordsYears);
export const photoRetentionDue = (closedAt: Date, settings: Pick<RetentionSettingsFacts, "photoMonths">) => addMonthsUtc(closedAt, settings.photoMonths);
export const locationRetentionDue = (closedAt: Date, settings: Pick<RetentionSettingsFacts, "locationDays">) => addDaysUtc(closedAt, settings.locationDays);

/** Accounting records are kept for N years after the end of the relevant financial year. */
export function accountingRetentionDue(
  recordDate: Date,
  settings: Pick<RetentionSettingsFacts, "accountingYears" | "accountingYearEndMonth" | "accountingYearEndDay">
): Date {
  return addYearsUtc(financialYearEndFor(recordDate, settings), settings.accountingYears);
}

/** A work job is not anonymised until both its work-record and linked accounting periods have ended. */
export function jobRetentionDue(
  closedAt: Date,
  accountingDueDates: Date[],
  settings: Pick<RetentionSettingsFacts, "workRecordsYears" | "accountingYears" | "accountingYearEndMonth" | "accountingYearEndDay">
): Date {
  const workDue = workRetentionDue(closedAt, settings);
  return accountingDueDates.reduce((latest, due) => (due.getTime() > latest.getTime() ? due : latest), workDue);
}

export type LegalHoldInput = {
  scope: string;
  targetId: string | null;
  category: string;
  reason: string;
  note: string | null;
};

export function legalHoldProblems(input: LegalHoldInput): string[] {
  const problems: string[] = [];
  if (!RETENTION_SCOPES.includes(input.scope as RetentionScope)) problems.push("Choose a valid legal hold scope.");
  if (input.scope === "global") {
    if (input.targetId) problems.push("A global hold does not take a target reference.");
  } else if (RETENTION_SCOPES.includes(input.scope as RetentionScope)) {
    if (!input.targetId || input.targetId.trim().length < 6 || input.targetId.length > 64) problems.push("Enter the record reference for this hold.");
  }
  if (!LEGAL_HOLD_CATEGORIES.includes(input.category as LegalHoldCategory)) problems.push("Choose a valid legal hold category.");
  const reason = input.reason.trim();
  if (reason.length < 3 || reason.length > 500) problems.push("Enter a short reason for the hold (3 to 500 characters).");
  if (input.note && input.note.length > 2000) problems.push("The hold note is too long.");
  return problems;
}

export type HoldTargets = {
  jobId?: string | null;
  workOrderId?: string | null;
  invoiceIds?: string[];
  partnerId?: string | null;
  engineerId?: string | null;
};

export type ActiveHold = { scope: string; targetId: string | null };

/** Whether any active legal hold matches a record or one of its linked records. */
export function activeLegalHoldMatches(holds: ActiveHold[], targets: HoldTargets): boolean {
  for (const hold of holds) {
    if (hold.scope === "global") return true;
    if (hold.scope === "job" && targets.jobId && hold.targetId === targets.jobId) return true;
    if (hold.scope === "work_order" && targets.workOrderId && hold.targetId === targets.workOrderId) return true;
    if (hold.scope === "partner" && targets.partnerId && hold.targetId === targets.partnerId) return true;
    if (hold.scope === "engineer" && targets.engineerId && hold.targetId === targets.engineerId) return true;
    if (hold.scope === "invoice" && hold.targetId && (targets.invoiceIds ?? []).includes(hold.targetId)) return true;
  }
  return false;
}
