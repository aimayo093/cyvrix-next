/**
 * The field services launch switch (docs/field-services/01-assessment.md).
 *
 * An ON switch, unlike procurement's: unset means off, so merging this code
 * publishes nothing. Only FIELD_SERVICES_ENABLED=true (or "1" / "on") opens the
 * public pages, registration, the engineer app and the daily job.
 * Pure, so it is tested without a database.
 */
export function fieldServicesEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return ["true", "1", "on"].includes((env.FIELD_SERVICES_ENABLED ?? "").trim().toLowerCase());
}

/**
 * Optional installation reminders. On by default once field services is on;
 * FIELD_SERVICES_REMINDERS=off stops every one that has not gone out yet.
 */
export function installRemindersEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return !["false", "0", "off"].includes((env.FIELD_SERVICES_REMINDERS ?? "").trim().toLowerCase());
}

/**
 * Registration also needs the published privacy policy to say what is held
 * about engineers, as the tender feeds did (DECISIONS §20, D12). Recognised by
 * its heading, from docs/field-services/privacy-notice-draft.md.
 */
export const ENGINEER_PRIVACY_MARKER = "engineers who register with us";

export function privacyNoticeCoversEngineers(page: { status: string; body: string | null } | null): boolean {
  return Boolean(page && page.status === "PUBLISHED" && page.body?.toLowerCase().includes(ENGINEER_PRIVACY_MARKER));
}

/** Production only: while developing, every rebuild would offer engineers an "update". */
export const serviceWorkerAllowed = process.env.NODE_ENV === "production";
