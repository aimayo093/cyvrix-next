/**
 * The field services launch switch (docs/field-services/01-assessment.md).
 *
 * An ON switch, unlike procurement's: unset means off, so merging this code
 * starts no recruitment. Only FIELD_SERVICES_ENABLED=true (or "1" / "on") opens
 * the partner page and the engineer app, and lets emails go out. Registration
 * also needs the privacy policy below. Not affected: /engineer-network, which only
 * explains how joining works, the admin pages, and the daily job's deletions.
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
 * its heading on a line of its own, from docs/field-services/privacy-notice-draft.md.
 * A policy published with the draft's "[FOUNDER TO CONFIRM" note does not count.
 */
export const ENGINEER_PRIVACY_MARKER = "engineers who register with us";
export const PARTNER_PRIVACY_MARKER = "partner organisations and their people";

export function privacyNoticeCoversPartners(page: { status: string; body: string | null } | null): boolean {
  if (!page?.body || page.status !== "PUBLISHED" || /\[founder to confirm/i.test(page.body)) return false;
  const lines = page.body.replace(/<[^>]*>/g, "\n").split(/\r?\n/);
  const heading = lines.findIndex((line) => line.replace(/^[\s#*\d.)]+|[\s*:.]+$/g, "").toLowerCase() === PARTNER_PRIVACY_MARKER);
  return heading >= 0 && lines.slice(heading + 1).join(" ").trim().length >= 200;
}

export function privacyNoticeCoversEngineers(page: { status: string; body: string | null } | null): boolean {
  if (!page?.body || page.status !== "PUBLISHED" || /\[founder to confirm/i.test(page.body)) return false;
  // Ignores markup and numbering around the heading: "## 5. Engineers who register with us".
  const lines = page.body.replace(/<[^>]*>/g, "\n").split(/\r?\n/);
  const heading = lines.findIndex((line) => line.replace(/^[\s#*\d.)]+|[\s*:.]+$/g, "").toLowerCase() === ENGINEER_PRIVACY_MARKER);
  // And something said under it: a heading alone tells nobody anything.
  return heading >= 0 && lines.slice(heading + 1).join(" ").trim().length >= 200;
}

/** Production only: while developing, every rebuild would offer engineers an "update". */
export const serviceWorkerAllowed = process.env.NODE_ENV === "production";
