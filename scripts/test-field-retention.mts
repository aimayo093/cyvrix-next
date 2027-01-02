/**
 * Field Services retention policy calculations and validation, with no database.
 */
import {
  activeLegalHoldMatches,
  accountingRetentionDue,
  DEFAULT_RETENTION_SETTINGS,
  financialYearEndFor,
  jobRetentionDue,
  legalHoldProblems,
  locationRetentionDue,
  photoRetentionDue,
  PROPOSED_ACCOUNTING_YEARS,
  PROPOSED_LOCATION_DAYS,
  PROPOSED_PHOTO_MONTHS,
  PROPOSED_WORK_RECORD_YEARS,
  retentionSettingProblems,
  workRetentionDue,
} from "../lib/field-services/retention-core";

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}

console.log("\n  Proposed defaults and validation");
check("default policy is six years for work, accounting, photos, applications and location", [
  PROPOSED_WORK_RECORD_YEARS, PROPOSED_ACCOUNTING_YEARS, PROPOSED_PHOTO_MONTHS, PROPOSED_LOCATION_DAYS,
  DEFAULT_RETENTION_SETTINGS.workRecordsYears, DEFAULT_RETENTION_SETTINGS.accountingYears,
  DEFAULT_RETENTION_SETTINGS.photoMonths, DEFAULT_RETENTION_SETTINGS.locationDays,
  DEFAULT_RETENTION_SETTINGS.applicationMonths,
], [6, 6, 72, 2192, 6, 6, 72, 2192, 72]);
check("default settings are valid and destructive deletion is off", [retentionSettingProblems(DEFAULT_RETENTION_SETTINGS), DEFAULT_RETENTION_SETTINGS.destructiveDeletionEnabled], [[], false]);
check("rejects invalid financial year end and ranges", retentionSettingProblems({
  ...DEFAULT_RETENTION_SETTINGS, workRecordsYears: 0, accountingYears: 21, accountingYearEndMonth: 2, accountingYearEndDay: 30,
  photoMonths: 999, locationDays: 0, applicationMonths: 241, unconfirmedDays: 91,
}), [
  "Essential work-record retention must be between 1 and 20 years.",
  "Accounting retention must be between 1 and 20 years.",
  "Accounting year end day is not valid for that month.",
  "Photo retention must be between 1 and 240 months.",
  "Routine location retention must be between 1 and 2200 days.",
  "Closed-application retention must be between 1 and 240 months.",
  "Unconfirmed registration retention must be between 1 and 90 days.",
]);
check("photo retention cannot exceed the work-record period", retentionSettingProblems({ ...DEFAULT_RETENTION_SETTINGS, workRecordsYears: 1, photoMonths: 13 }), ["Photo retention cannot exceed the essential work-record period."]);
check("leap-year day is accepted for February", retentionSettingProblems({ ...DEFAULT_RETENTION_SETTINGS, accountingYearEndMonth: 2, accountingYearEndDay: 29 }), []);

console.log("\n  Date calculations");
const beforeEnd = new Date("2026-02-15T12:00:00Z");
const afterEnd = new Date("2026-04-01T00:00:00Z");
check("financial year end containing a February date is 31 March that year", financialYearEndFor(beforeEnd, DEFAULT_RETENTION_SETTINGS).toISOString(), "2026-03-31T23:59:59.999Z");
check("a date after year end moves to 31 March the next year", financialYearEndFor(afterEnd, DEFAULT_RETENTION_SETTINGS).toISOString(), "2027-03-31T23:59:59.999Z");
check("financial year end is configurable", financialYearEndFor(new Date("2026-06-01T00:00:00Z"), { accountingYearEndMonth: 12, accountingYearEndDay: 31 }).toISOString(), "2026-12-31T23:59:59.999Z");
check("accounting records are kept six years from the relevant financial year end", accountingRetentionDue(afterEnd, DEFAULT_RETENTION_SETTINGS).toISOString(), "2033-03-31T23:59:59.999Z");
check("essential work records are kept six years from final closure", workRetentionDue(beforeEnd, DEFAULT_RETENTION_SETTINGS).toISOString(), "2032-02-15T12:00:00.000Z");
check("photos are kept six years from final closure", photoRetentionDue(beforeEnd, DEFAULT_RETENTION_SETTINGS).toISOString(), "2032-02-15T12:00:00.000Z");
check("routine location fields are kept at least six years from closure", locationRetentionDue(beforeEnd, DEFAULT_RETENTION_SETTINGS).toISOString(), "2032-02-16T12:00:00.000Z");
check("job retention waits for the later of work and accounting periods", jobRetentionDue(beforeEnd, [accountingRetentionDue(beforeEnd, DEFAULT_RETENTION_SETTINGS)], DEFAULT_RETENTION_SETTINGS).toISOString(), "2032-03-31T23:59:59.999Z");
check("date helpers do not mutate the input date", beforeEnd.toISOString(), "2026-02-15T12:00:00.000Z");

console.log("\n  Legal holds");
check("valid global hold", legalHoldProblems({ scope: "global", targetId: null, category: "investigation", reason: "HR matter under review", note: null }), []);
check("valid job hold", legalHoldProblems({ scope: "job", targetId: "11111111-1111-1111-1111-111111111111", category: "insurance_claim", reason: "Insurer asked for report", note: "Ref 123" }), []);
check("global hold cannot name a target and other scopes need one", [
  legalHoldProblems({ scope: "global", targetId: "abc", category: "other", reason: "Reason here", note: null }),
  legalHoldProblems({ scope: "job", targetId: null, category: "other", reason: "Reason here", note: null }),
], [["A global hold does not take a target reference."], ["Enter the record reference for this hold."]]);
check("bad scope, category and reason are refused", legalHoldProblems({ scope: "everything", targetId: "x", category: "nope", reason: "x", note: null }).length, 3);

const active = [
  { scope: "job", targetId: "job-1" },
  { scope: "work_order", targetId: "wo-1" },
  { scope: "invoice", targetId: "inv-1" },
  { scope: "partner", targetId: "partner-1" },
  { scope: "engineer", targetId: "eng-1" },
];
check("global hold matches everything", activeLegalHoldMatches([{ scope: "global", targetId: null }], {}), true);
check("job hold matches the job and its linked records", [
  activeLegalHoldMatches(active, { jobId: "job-1" }),
  activeLegalHoldMatches(active, { jobId: "job-2" }),
  activeLegalHoldMatches(active, { invoiceIds: ["inv-1"] }),
  activeLegalHoldMatches(active, { invoiceIds: ["inv-2"] }),
], [true, false, true, false]);
check("work order, partner and engineer holds match linked records", [
  activeLegalHoldMatches(active, { workOrderId: "wo-1" }),
  activeLegalHoldMatches(active, { partnerId: "partner-1" }),
  activeLegalHoldMatches(active, { engineerId: "eng-1" }),
  activeLegalHoldMatches(active, { engineerId: "eng-2" }),
], [true, true, true, false]);

console.log(`\n  ${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
