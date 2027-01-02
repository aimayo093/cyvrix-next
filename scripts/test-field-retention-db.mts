/**
 * Field Services retention policy against a real Postgres:
 * settings, validation, dry-run safety, legal holds, photo/file handling,
 * anonymisation, accounting retention, location clearing, audit and failures.
 */
import crypto from "node:crypto";

const url = process.env.FIELD_SERVICES_TEST_DATABASE_URL ?? "";
const target = URL.canParse(url) ? new URL(url) : null;
if (!target || !/^postgres(ql)?:$/.test(target.protocol) || !["127.0.0.1", "localhost"].includes(target.hostname) || target.search) {
  console.error("Set FIELD_SERVICES_TEST_DATABASE_URL to a throwaway database on 127.0.0.1.");
  process.exit(1);
}
process.env.DATABASE_URL = url;
process.env.FIELD_SERVICES_ENABLED = "true";
process.env.AUTH_SECRET = `retention-test-${crypto.randomUUID()}`;
for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_HOST", "MAIL_USERNAME", "MAIL_PASSWORD", "MAIL_PORT", "RESEND_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[key];

const { prisma } = await import("../lib/prisma");
const retention = await import("../lib/field-services/retention");
const { DEFAULT_RETENTION_SETTINGS } = await import("../lib/field-services/retention-core");

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}
const refused = async (fn: () => Promise<unknown>, pattern: RegExp) => {
  try {
    await fn();
    return false;
  } catch (error) {
    return pattern.test(error instanceof Error ? error.message : String(error));
  }
};
const run = crypto.randomUUID().slice(0, 8);
const adminId = crypto.randomUUID();
await prisma.user.create({ data: { id: adminId, email: `ret-admin-${run}@example.test`, name: "Retention Admin", passwordHash: "x", role: "ADMIN", updatedAt: new Date() } });
const admin = { id: adminId, role: "ADMIN" as const };
const support = { id: crypto.randomUUID(), role: "SUPPORT_AGENT" as const };

const engineerUserId = crypto.randomUUID();
const engineerId = crypto.randomUUID();
await prisma.user.create({ data: { id: engineerUserId, email: `ret-eng-${run}@example.test`, name: "Test Engineer", passwordHash: "x", role: "ENGINEER", emailVerified: new Date(), updatedAt: new Date() } });
await prisma.engineerProfile.create({
  data: {
    id: engineerId, userId: engineerUserId, phone: "07700900123", privacyAcceptedAt: new Date(), privacyVersionHash: "x",
    status: "approved", town: "Neath", postcodeDistrict: "SA11", availability: {},
    engagementClass: "independent_contractor", engagementClassNote: "Assessed", engagementClassById: adminId, engagementClassAt: new Date(),
  },
});

const closedAt = new Date("2022-01-10T10:00:00Z");
const now = new Date("2030-06-01T12:00:00Z");
const oldDate = new Date("2022-01-12");

async function createClosedJob(title: string, over: Record<string, unknown> = {}) {
  const id = crypto.randomUUID();
  await prisma.fieldJob.create({
    data: {
      id, status: "completed", title, description: "Replaced the customer switch and tested every port.",
      requirements: "Console cable", terms: "Fixed price. Parking refunded with a receipt.", town: "Swansea", postcodeDistrict: "SA1",
      startsAt: new Date("2022-01-05T09:00:00Z"), durationMinutes: 180, payPence: 15000, travelPence: 2000,
      customerName: "Secret Customer Ltd", siteAddress: "Unit 9 Hidden Way\nSwansea SA1 1AA", contactName: "Delyth Morgan",
      contactPhone: "01792000000", instructions: "Ask at gate three", internalNote: "Margin is thin",
      engineerId, engineerName: "Test Engineer", createdById: adminId, createdAt: closedAt, updatedAt: closedAt,
      ...over,
    },
  });
  await prisma.fieldJobEvent.create({
    data: {
      id: crypto.randomUUID(), jobId: id, kind: "completed", toStatus: "completed", actorKind: "system",
      actorId: adminId, profileId: engineerId, note: "Customer signed off", internalNote: "Keep for retention test", createdAt: closedAt,
    },
  });
  return id;
}

console.log("\n  Settings and dry-run safety");
{
  check("defaults are the proposed policy and destructive deletion is off", [await retention.getRetentionSettings()], [
    { workRecordsYears: 6, accountingYears: 6, accountingYearEndMonth: 3, accountingYearEndDay: 31, photoMonths: 72, locationDays: 2192, applicationMonths: 72, unconfirmedDays: 30, destructiveDeletionEnabled: false },
  ]);
  check("authorised administrator can save settings", (await retention.saveRetentionSettings(admin, { ...DEFAULT_RETENTION_SETTINGS })).ok, true);
  check("invalid settings are refused", await retention.saveRetentionSettings(admin, { ...DEFAULT_RETENTION_SETTINGS, workRecordsYears: 0 }), { ok: false, reason: "Essential work-record retention must be between 1 and 20 years." });
  check("non-administrator cannot change settings", await retention.saveRetentionSettings(support, { ...DEFAULT_RETENTION_SETTINGS }), { ok: false, reason: "Only an administrator can manage retention settings and legal holds." });
  check("destructive deletion cannot be enabled before a clean dry run", await retention.enableDestructiveRetention(admin, "ENABLE DESTRUCTIVE RETENTION"), { ok: false, reason: "Run a dry run after the latest settings change before enabling destructive deletion." });
  check("apply mode refuses while destructive deletion is disabled", await retention.runRetention({ now, mode: "apply" }), { ok: false, reason: "Destructive retention deletion is disabled. Run a dry run and enable it after review." });
}

const mainJob = await createClosedJob("Switch replacement");
const heldJob = await createClosedJob("Held job");
const outstandingJob = await createClosedJob("Outstanding job");
const failedJob = await createClosedJob("Photo failure job");

const reportId = crypto.randomUUID();
await prisma.fieldJobReport.create({
  data: {
    id: reportId, jobId: mainJob, version: 1, profileId: engineerId, engineerName: "Test Engineer", outcome: "complete",
    workDone: "Replaced both switches.", findings: "Port 4 was flapping", acknowledgedBy: "Delyth Morgan",
    signaturePng: "data:image/png;base64,AAAA", answers: { detail: "Secret answer" }, status: "submitted", createdAt: closedAt,
  },
});
const signingLinkId = crypto.randomUUID();
await prisma.fieldReportSigningLink.create({
  data: {
    id: signingLinkId, reportId, jobId: mainJob, tokenHash: "c".repeat(64), expiresAt: new Date("2022-01-17T10:00:00Z"),
    createdById: adminId, createdByKind: "staff", createdAt: closedAt, signedAt: closedAt,
    signerName: "Delyth Morgan", signaturePng: "data:image/png;base64,AAAA",
  },
});
const photoId = crypto.randomUUID();
await prisma.fieldJobPhoto.create({
  data: {
    id: photoId, reportId: null, jobId: mainJob, profileId: engineerId, engineerName: "Test Engineer", stage: "after",
    note: "Cabinet photo", storagePath: `job-photos/ret-${run}.jpg`, sha256: "abc123", sizeBytes: 1200, width: 20, height: 20, createdAt: closedAt,
  },
});
await prisma.fieldJobPhoto.update({ where: { id: photoId }, data: { reportId } });
const failedPhotoId = crypto.randomUUID();
await prisma.fieldJobPhoto.create({
  data: {
    id: failedPhotoId, reportId: null, jobId: failedJob, profileId: engineerId, engineerName: "Test Engineer", stage: "after",
    note: "Failure photo", storagePath: `job-photos/ret-fail-${run}.jpg`, sha256: "def456", sizeBytes: 1200, width: 20, height: 20, createdAt: closedAt,
  },
});
const expenseId = crypto.randomUUID();
await prisma.fieldJobExpense.create({
  data: {
    id: expenseId, jobId: mainJob, profileId: engineerId, engineerName: "Test Engineer", category: "parking", amountPence: 500,
    spentOn: oldDate, description: "Parked at customer site", storagePath: `expense-receipts/ret-${run}.jpg`, sha256: "ghi789",
    sizeBytes: 500, width: 10, height: 10, status: "claimed", createdAt: oldDate,
  },
});
await prisma.fieldJobExpense.update({
  where: { id: expenseId },
  data: { status: "refused", reviewNote: "Test refusal", reviewedById: adminId, reviewedAt: oldDate },
});
const earningId = crypto.randomUUID();
await prisma.fieldJobEarning.create({
  data: {
    id: earningId, jobId: mainJob, profileId: engineerId, engineerName: "Test Engineer", kind: "job", payPence: 15000,
    travelPence: 0, status: "paid", paidOn: oldDate, paidReference: "FP-RET-1", paidById: adminId, createdById: adminId, createdAt: oldDate,
  },
});
const outstandingEarningId = crypto.randomUUID();
await prisma.fieldJobEarning.create({
  data: {
    id: outstandingEarningId, jobId: outstandingJob, profileId: engineerId, engineerName: "Test Engineer", kind: "job", payPence: 1000,
    travelPence: 0, status: "owed", createdById: adminId, createdAt: oldDate,
  },
});
const invoiceId = crypto.randomUUID();
await prisma.$transaction(async (tx) => {
  await tx.customerInvoice.create({
    data: {
      id: invoiceId, status: "draft", jobId: mainJob, billToName: "Secret Customer Ltd", billToAddress: "Unit 9 Hidden Way\nSwansea SA1 1AA",
      billToEmail: "ap@customer.example", purchaseOrderReference: "PO-RET", notes: "Please pay by BACS", paymentTermsDays: 30,
      netPence: 10000, vatRateBp: 2000, vatPence: 2000, totalPence: 12000, createdById: adminId, createdAt: oldDate,
      Line: { create: { id: crypto.randomUUID(), description: "Switch replacement", quantity: 1, unitPence: 10000, totalPence: 10000, sortOrder: 0 } },
    },
  });
});
const issuedOn = new Date("2022-01-15");
const dueOn = new Date("2022-02-14");
await prisma.customerInvoice.update({
  where: { id: invoiceId },
  data: { status: "issued", issuedOn, dueOn, issuerDetails: "CYVRIX LIMITED\n1 Test Road\nNeath" },
});
await prisma.customerInvoicePayment.create({ data: { id: crypto.randomUUID(), invoiceId, amountPence: 12000, paidOn: new Date("2022-01-25"), reference: "PAY-RET", recordedById: adminId } });

// An issued invoice with no job (accepted-quotation / work-order-only path).
const standaloneInvoiceId = crypto.randomUUID();
await prisma.$transaction(async (tx) => {
  await tx.customerInvoice.create({
    data: {
      id: standaloneInvoiceId, status: "draft", billToName: "Work Order Only Ltd", billToAddress: "2 Standalone Road\nSwansea SA1 2BB",
      billToEmail: "ap@standalone.example", paymentTermsDays: 30, netPence: 5000, vatRateBp: 2000, vatPence: 1000,
      totalPence: 6000, createdById: adminId, createdAt: oldDate,
      Line: { create: { id: crypto.randomUUID(), description: "Standalone quotation line", quantity: 1, unitPence: 5000, totalPence: 5000, sortOrder: 0 } },
    },
  });
});
await prisma.customerInvoice.update({
  where: { id: standaloneInvoiceId },
  data: { status: "issued", issuedOn: new Date("2022-02-01"), dueOn: new Date("2022-03-03"), issuerDetails: "CYVRIX LIMITED\n1 Test Road\nNeath" },
});
await prisma.customerInvoicePayment.create({ data: { id: crypto.randomUUID(), invoiceId: standaloneInvoiceId, amountPence: 6000, paidOn: new Date("2022-02-10"), reference: "PAY-STANDALONE", recordedById: adminId } });

const orgId = crypto.randomUUID();
await prisma.partnerOrganisation.create({ data: { id: orgId, name: "Retention Partner Ltd", registeredAddress: "1 Partner Way\nSwansea SA1 1AA", country: "GB" } });
const workOrderId = crypto.randomUUID();
await prisma.partnerWorkOrder.create({
  data: {
    id: workOrderId, organisationId: orgId, createdById: adminId, createdByName: "Partner Person", title: "Cable install",
    description: "Install cable at customer site", externalReference: "EXT-RET", endCustomerReference: "CUST-RET",
    purchaseOrderReference: "PO-RET", status: "closed", createdAt: closedAt, updatedAt: closedAt,
  },
});
await prisma.partnerWorkOrderEvent.create({
  data: { id: crypto.randomUUID(), workOrderId, kind: "status", toStatus: "closed", note: "Customer accepted", actorId: adminId, actorKind: "staff", createdAt: closedAt },
});
const conversationId = crypto.randomUUID();
await prisma.engineerConversation.create({ data: { id: conversationId, profileId: engineerId, jobId: mainJob, engineerName: "Test Engineer", createdAt: closedAt, lastMessageAt: closedAt } });
await prisma.engineerMessage.createMany({
  data: [
    { id: crypto.randomUUID(), conversationId, fromStaff: false, authorId: engineerUserId, body: "Question naming Delyth", createdAt: closedAt },
    { id: crypto.randomUUID(), conversationId, fromStaff: true, authorId: adminId, body: "Answer about the site", createdAt: closedAt },
  ],
});

const closedUserId = crypto.randomUUID();
const closedProfileId = crypto.randomUUID();
await prisma.user.create({ data: { id: closedUserId, email: `ret-closed-${run}@example.test`, name: "Closed Applicant", passwordHash: "x", role: "ENGINEER", emailVerified: new Date(), updatedAt: new Date() } });
await prisma.engineerProfile.create({
  data: {
    id: closedProfileId, userId: closedUserId, phone: "07700900124", privacyAcceptedAt: new Date(), privacyVersionHash: "x",
    status: "rejected", town: "Swansea", postcodeDistrict: "SA1", travelRadiusMiles: 20, overnightTravel: true, availability: {},
  },
});
await prisma.engineerStatusHistory.create({ data: { id: crypto.randomUUID(), profileId: closedProfileId, toStatus: "rejected", actorKind: "staff", createdAt: new Date("2023-12-01T10:00:00Z") } });

console.log("\n  Legal holds and dry run");
{
  check("support staff cannot place a legal hold", (await retention.placeLegalHold(support, { scope: "job", targetId: heldJob, category: "dispute", reason: "Disputed invoice", note: null })).ok, false);
  check("administrator can place a legal hold on the held job", (await retention.placeLegalHold(admin, { scope: "job", targetId: heldJob, category: "insurance_claim", reason: "Insurer asked for the report", note: "Claim 42" })).ok, true);
  const dry = await retention.runRetention({ now, mode: "dry_run", trigger: "admin", actorId: adminId });
  if (!dry.ok) throw new Error(dry.reason);
  check("dry run counts eligible records without changing anything", [
    dry.summary.jobsDue >= 1, dry.summary.jobsHeld >= 2, dry.summary.photosDue >= 2,
    (await prisma.fieldJob.findUniqueOrThrow({ where: { id: mainJob } })).anonymisedAt,
    (await prisma.fieldJobPhoto.findUniqueOrThrow({ where: { id: photoId } })).removedAt,
    dry.summary.failures,
  ], [true, true, true, null, null, 0]);
  check("dry run summary contains counts only, no personal names", /Secret Customer|Test Engineer|Delyth|Unit 9/.test(JSON.stringify(dry.summary)), false);
  check("wrong confirmation phrase does not enable destructive deletion", (await retention.enableDestructiveRetention(admin, "yes")).ok, false);
  check("clean dry run enables destructive deletion", (await retention.enableDestructiveRetention(admin, "ENABLE DESTRUCTIVE RETENTION")).ok, true);
  check("destructive deletion is now enabled", (await retention.getRetentionSettings()).destructiveDeletionEnabled, true);
}

console.log("\n  Applying retention");
{
  const removedPaths: string[] = [];
  const remove = async (path: string) => { removedPaths.push(path); return !path.includes("ret-fail"); };
  const applied = await retention.runRetention({ now, mode: "apply", trigger: "admin", actorId: adminId, remove });
  if (!applied.ok) throw new Error(applied.reason);
  const s = applied.summary;
  check("apply removes due photo and receipt files then anonymises records, leaving a failed photo for retry", [
    removedPaths.includes(`job-photos/ret-${run}.jpg`), removedPaths.includes(`expense-receipts/ret-${run}.jpg`),
    s.photosRemoved >= 1, s.jobsAnonymised >= 1, s.workOrdersAnonymised >= 1, s.locationsCleared >= 1, s.failures >= 1,
  ], [true, true, true, true, true, true, true]);
  const job = await prisma.fieldJob.findUniqueOrThrow({ where: { id: mainJob } });
  check("essential job record is irreversibly anonymised after six years", [job.anonymisedAt !== null, job.customerName, job.siteAddress, job.contactName, job.contactPhone, job.instructions, job.internalNote, job.engineerName, job.description, job.terms], [true, "[redacted]", "[redacted]", null, null, null, null, "Anonymised engineer", "[redacted]", "[redacted]"]);
  const report = await prisma.fieldJobReport.findUniqueOrThrow({ where: { id: reportId } });
  check("completion report and acknowledgement are anonymised", [report.anonymisedAt !== null, report.workDone, report.findings, report.acknowledgedBy, report.signaturePng, report.answers, report.engineerName], [true, "[redacted]", null, null, null, {}, "Anonymised engineer"]);
const signingLink = await prisma.fieldReportSigningLink.findUniqueOrThrow({ where: { id: signingLinkId } });
check("customer signing record is anonymised with the work record", [signingLink.anonymisedAt !== null, signingLink.signerName, signingLink.signaturePng, signingLink.revokedAt !== null, signingLink.signedAt !== null], [true, null, null, true, true]);
  const photos = await prisma.fieldJobPhoto.findMany({ where: { jobId: mainJob }, select: { removedAt: true, removeReason: true, note: true, anonymisedAt: true, engineerName: true } });
  check("photo tombstone records removal and is anonymised with the job", [photos[0].removedAt !== null, photos[0].removeReason, photos[0].note, photos[0].anonymisedAt !== null, photos[0].engineerName], [true, "Retention period expired", null, true, "Anonymised engineer"]);
  const conversation = await prisma.engineerConversation.findUniqueOrThrow({ where: { id: conversationId }, include: { Message: { orderBy: { createdAt: "asc" } } } });
  check("job messages and conversation identity are redacted while history is retained", [
    conversation.anonymisedAt !== null, conversation.profileId, conversation.engineerName, conversation.waitingSince, conversation.urgent,
    conversation.Message.map((m) => [m.body, m.authorId, m.anonymisedAt !== null]),
  ], [true, null, "Anonymised engineer", null, false, [["[redacted]", "retention", true], ["[redacted]", "retention", true]]]);
  const invoice = await prisma.customerInvoice.findUniqueOrThrow({ where: { id: invoiceId } });
  check("accounting record is anonymised after six years from financial year end", [invoice.anonymisedAt !== null, invoice.billToName, invoice.billToAddress, invoice.billToEmail, invoice.notes, invoice.totalPence], [true, "[redacted]", "[redacted]", null, null, 12000]);
  const standalone = await prisma.customerInvoice.findUniqueOrThrow({ where: { id: standaloneInvoiceId } });
  check("work-order-only invoices are anonymised by the invoice pass", [standalone.anonymisedAt !== null, standalone.billToName, standalone.billToEmail, standalone.totalPence], [true, "[redacted]", null, 6000]);
  const expense = await prisma.fieldJobExpense.findUniqueOrThrow({ where: { id: expenseId } });
  check("expense accounting record keeps amounts but drops personal receipt details", [expense.anonymisedAt !== null, expense.description, expense.storagePath, expense.noReceipt, expense.engineerName, expense.amountPence], [true, "[redacted]", null, "Receipt removed under retention policy", "Anonymised engineer", 500]);
  const earning = await prisma.fieldJobEarning.findUniqueOrThrow({ where: { id: earningId } });
  check("paid earning keeps financial record but drops engineer name", [earning.anonymisedAt !== null, earning.engineerName, earning.paidReference, earning.payPence], [true, "Anonymised engineer", "FP-RET-1", 15000]);
  const wo = await prisma.partnerWorkOrder.findUniqueOrThrow({ where: { id: workOrderId }, include: { Event: true } });
  check("partner work order and history are anonymised after six years", [wo.anonymisedAt !== null, wo.title, wo.description, wo.externalReference, wo.createdByName, wo.Event[0].note, wo.Event[0].actorId, wo.Event[0].anonymisedAt !== null], [true, "Anonymised work order", "[redacted]", null, "Anonymised", null, null, true]);
  const closed = await prisma.engineerProfile.findUniqueOrThrow({ where: { id: closedProfileId } });
  check("routine location fields on closed applications clear after six years", [closed.locationClearedAt !== null, closed.town, closed.postcodeDistrict, closed.travelRadiusMiles, closed.overnightTravel], [true, null, null, null, false]);
  check("held job and automatic outstanding-financial job stay untouched", [
    (await prisma.fieldJob.findUniqueOrThrow({ where: { id: heldJob } })).anonymisedAt,
    (await prisma.fieldJob.findUniqueOrThrow({ where: { id: outstandingJob } })).anonymisedAt,
  ], [null, null]);
  check("failed apply run is recorded as failed", (await prisma.fieldRetentionRun.findUniqueOrThrow({ where: { id: applied.runId } })).status, "failed");
  check("failed photo removal leaves its job untouched and marks the run failed", [
    (await prisma.fieldJob.findUniqueOrThrow({ where: { id: failedJob } })).anonymisedAt,
    (await prisma.fieldJobPhoto.findUniqueOrThrow({ where: { id: failedPhotoId } })).removedAt,
    s.photosFailed >= 1, (await prisma.fieldRetentionRun.findUniqueOrThrow({ where: { id: applied.runId } })).status,
  ], [null, null, true, "failed"]);
  check("guards refuse changes after anonymisation", [
    await refused(() => prisma.fieldJob.update({ where: { id: mainJob }, data: { title: "Changed" } }), /cannot be changed/),
    await refused(() => prisma.fieldJobReport.update({ where: { id: reportId }, data: { workDone: "Changed" } }), /cannot be changed|cannot be altered/),
    await refused(() => prisma.engineerMessage.update({ where: { id: conversation.Message[0].id }, data: { body: "Changed" } }), /cannot be changed/),
  ], [true, true, true]);
  check("audit log records retention actions without personal names", [
    (await prisma.auditLog.count({ where: { action: { startsWith: "field_retention." } } })) > 0,
    (await prisma.auditLog.count({ where: { action: "field_legal_hold.placed" } })) > 0,
    /Secret Customer|Test Engineer|Delyth|Unit 9/.test(JSON.stringify(await prisma.auditLog.findMany({ where: { action: { startsWith: "field_retention." } }, select: { metadata: true } }))),
  ], [true, true, false]);
}

console.log("\n  Retry, hold release and settings change");
{
  const remove = async () => true;
  const retry = await retention.runRetention({ now, mode: "apply", trigger: "cron", remove });
  if (!retry.ok) throw new Error(retry.reason);
  check("failed photo is retried on the next run", [(await prisma.fieldJob.findUniqueOrThrow({ where: { id: failedJob } })).anonymisedAt !== null, (await prisma.fieldJobPhoto.findUniqueOrThrow({ where: { id: failedPhotoId } })).removedAt !== null, retry.summary.failures], [true, true, 0]);
  const holds = await prisma.fieldLegalHold.findMany({ where: { scope: "job", targetId: heldJob, releasedAt: null }, select: { id: true } });
  check("support staff cannot release a hold", (await retention.releaseLegalHold(support, holds[0].id, "Done")).ok, false);
  check("administrator releases hold with a reason", (await retention.releaseLegalHold(admin, holds[0].id, "Insurer confirmed closed")).ok, true);
  const released = await retention.runRetention({ now, mode: "apply", trigger: "cron" });
  if (!released.ok) throw new Error(released.reason);
  check("released job is processed on the next run", [(await prisma.fieldJob.findUniqueOrThrow({ where: { id: heldJob } })).anonymisedAt !== null, (await prisma.fieldJob.findUniqueOrThrow({ where: { id: outstandingJob } })).anonymisedAt], [true, null]);
  check("changing retention settings disables destructive deletion until a new dry run", [
    (await retention.saveRetentionSettings(admin, { ...DEFAULT_RETENTION_SETTINGS, photoMonths: 9 })).ok,
    (await retention.getRetentionSettings()).destructiveDeletionEnabled,
    (await retention.enableDestructiveRetention(admin, "ENABLE DESTRUCTIVE RETENTION")).ok,
  ], [true, false, false]);
  const dry = await retention.runRetention({ now, mode: "dry_run", trigger: "admin", actorId: adminId });
  check("new dry run records the outstanding-fee block", [dry.ok, dry.ok ? dry.summary.jobsHeld >= 1 : false, dry.ok ? dry.summary.failures : -1, (await prisma.fieldJob.findUniqueOrThrow({ where: { id: outstandingJob } })).anonymisedAt], [true, true, 0, null]);

  const profileHold = await retention.placeLegalHold(admin, { scope: "engineer", targetId: closedProfileId, category: "regulatory", reason: "Regulator asked for records", note: null });
  const service = await import("../lib/field-services/service");
  const late = new Date("2031-12-15T00:00:00Z");
  await service.purgeFinished({ now: late, remove: async () => true });
  check("a legal hold on an engineer prevents automatic application deletion", await prisma.user.count({ where: { id: closedUserId } }), 1);
  check("administrator can release the engineer hold", profileHold.ok && (await retention.releaseLegalHold(admin, profileHold.ok ? profileHold.id : "", "Regulator confirmed closed")).ok, true);
  await service.purgeFinished({ now: late, remove: async () => true });
  check("application deletion proceeds after the hold is released", await prisma.user.count({ where: { id: closedUserId } }), 0);

  const pendingUserId = crypto.randomUUID();
  const pendingProfileId = crypto.randomUUID();
  await prisma.user.create({ data: { id: pendingUserId, email: `ret-pending-${run}@example.test`, name: "Pending Person", passwordHash: "x", role: "ENGINEER", emailVerified: null, createdAt: new Date("2020-01-01T00:00:00Z"), updatedAt: new Date() } });
  await prisma.engineerProfile.create({
    data: { id: pendingProfileId, userId: pendingUserId, phone: "07700900125", privacyAcceptedAt: new Date(), privacyVersionHash: "x", status: "email_pending", availability: {} },
  });
  const pendingHold = await retention.placeLegalHold(admin, { scope: "engineer", targetId: pendingProfileId, category: "investigation", reason: "Pending account under review", note: null });
  check("engineer hold protects an unconfirmed registration from purge", [pendingHold.ok, await service.purgeUnconfirmed(new Date("2026-12-23T00:00:00Z"), 30), await prisma.user.count({ where: { id: pendingUserId } })], [true, 0, 1]);
  check("releasing the hold allows the unconfirmed registration to purge", [pendingHold.ok && (await retention.releaseLegalHold(admin, pendingHold.ok ? pendingHold.id : "", "Review complete")).ok, await service.purgeUnconfirmed(new Date("2026-12-23T00:00:00Z"), 30), await prisma.user.count({ where: { id: pendingUserId } })], [true, 1, 0]);

  await prisma.fieldJobEarning.update({
    where: { id: outstandingEarningId },
    data: { status: "paid", paidOn: oldDate, paidReference: "FP-END", paidById: adminId },
  });
  await prisma.user.delete({ where: { id: engineerUserId } });
  check("engineer account deletion still works after anonymised conversations", [await prisma.engineerProfile.count({ where: { id: engineerId } }), await prisma.engineerConversation.count({ where: { id: conversationId, profileId: null } })], [0, 1]);
}

console.log(`\n  ${passed} passed, ${failed} failed\n`);
await prisma.$disconnect();
process.exit(failed ? 1 : 0);
