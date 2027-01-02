/**
 * Phase 6 against a real Postgres: configurable report fields, answers,
 * customer signatures and immutability of a submitted report version.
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
for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_HOST", "MAIL_USERNAME", "MAIL_PASSWORD", "MAIL_PORT", "RESEND_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[key];

const { prisma } = await import("../lib/prisma");
const reportForms = await import("../lib/field-services/report-forms");
const jobs = await import("../lib/field-services/jobs");
const signing = await import("../lib/field-services/signing");

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}
async function refused(act: () => Promise<unknown>, why: RegExp) {
  try { await act(); return "accepted"; } catch (error) {
    const text = `${error instanceof Error ? error.message : error} ${JSON.stringify(error)}`;
    return why.test(text) ? true : text.slice(0, 300);
  }
}
const reason = (v: { ok: boolean; reason?: string }) => (v.ok ? "ok" : v.reason);
const HOUR = 3_600_000;
const run = crypto.randomUUID().slice(0, 8);
const admin = { id: `admin-${run}`, role: "ADMIN" as const };
const support = { id: `support-${run}`, role: "SUPPORT_AGENT" as const };
for (const s of [admin, support]) await prisma.user.create({ data: { id: s.id, email: `${s.id}@example.com`, name: s.id, passwordHash: "x", role: s.role, updatedAt: new Date() } });
const svc = await prisma.serviceCatalogueItem.findUniqueOrThrow({ where: { key: "switch_deployment" }, include: { Skill: true } });
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZbGQAAAAASUVORK5CYII=";

console.log("\n  Report form fields");
const baseField = { key: "serial_numbers", label: "Serial numbers", kind: "text", required: true, options: [], helpText: "On the switch label.", sortOrder: 10, serviceId: null, serviceCategory: "Network engineering" };
{
  check("support cannot create report fields", (await reportForms.saveReportField(support, baseField)).ok, false);
  const bad = await reportForms.saveReportField(admin, { ...baseField, key: "Bad Key" });
  check("invalid field keys are refused", bad.ok, false);
  const category = await reportForms.saveReportField(admin, baseField);
  check("an administrator creates a category field", category.ok, true);
  if (!category.ok) throw new Error(category.reason);
  check("duplicate key in the same scope is refused", (await reportForms.saveReportField(admin, { ...baseField, label: "Duplicate" })).ok, false);
  const specific = await reportForms.saveReportField(admin, { ...baseField, label: "Switch serial numbers", serviceId: svc.id, serviceCategory: null });
  const clean = await reportForms.saveReportField(admin, { key: "site_clean", label: "Site left clean", kind: "checkbox", required: true, options: [], helpText: null, sortOrder: 1, serviceId: null, serviceCategory: null });
  const result = await reportForms.saveReportField(admin, { key: "test_result", label: "Test result", kind: "select", required: true, options: ["Pass", "Fail"], helpText: null, sortOrder: 20, serviceId: svc.id, serviceCategory: null });
  const cable = await reportForms.saveReportField(admin, { key: "cable_m", label: "Cable length (m)", kind: "number", required: false, options: [], helpText: null, sortOrder: 30, serviceId: svc.id, serviceCategory: null });
  check("service-specific, global and option fields are created", [specific.ok, clean.ok, result.ok, cable.ok], [true, true, true, true]);
  if (!specific.ok || !clean.ok || !result.ok || !cable.ok) throw new Error("field setup failed");

  const job = await jobs.createJob(admin, {
    title: "Report form test job", description: "A job used to test configured report fields and signatures.", requirements: null,
    terms: "Test terms for report forms.", town: "Neath", postcodeDistrict: "SA11", startsAt: new Date(Date.now() + 72 * HOUR), durationMinutes: 120,
    payPence: 10000, travelPence: 0, customerName: "Report Customer", siteAddress: "1 Report Way\nNeath SA11 1AA",
    contactName: null, contactPhone: null, instructions: null, internalNote: null, skillIds: [svc.Skill[0].skillId],
  });
  if (!job.ok) throw new Error(job.reason);
  await prisma.fieldJobCommercial.create({ data: { id: crypto.randomUUID(), jobId: job.id, serviceId: svc.id, customerChargePence: 15000, createdById: admin.id } });
  const fields = await reportForms.formFieldsForJob(job.id);
  check("the job's resolved form uses the service-specific override and global fields", [fields.map((f) => f.key), fields.find((f) => f.key === "serial_numbers")?.label], [["site_clean", "serial_numbers", "test_result", "cable_m"], "Switch serial numbers"]);
  check("retiring a field falls back to the category field", [(await reportForms.setReportFieldActive(admin, specific.id, false)).ok, (await reportForms.formFieldsForJob(job.id)).find((f) => f.key === "serial_numbers")?.label], [true, "Serial numbers"]);
  await reportForms.setReportFieldActive(admin, specific.id, true);
  check("all global report fields are active after restore", (await reportForms.formFieldsForJob(job.id)).length, 4);

  // Assign the job to an approved engineer and walk it to the report stage.
  const userId = crypto.randomUUID();
  const profileId = crypto.randomUUID();
  await prisma.user.create({ data: { id: userId, email: `report-eng-${run}@example.test`, name: "Report Engineer", passwordHash: "x", role: "ENGINEER", emailVerified: new Date(), updatedAt: new Date() } });
  await prisma.engineerProfile.create({ data: { id: profileId, userId, phone: "07700900126", privacyAcceptedAt: new Date(), privacyVersionHash: "x", status: "approved", town: "Neath", postcodeDistrict: "SA11", availability: { days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], from: "00:00", to: "23:59", accepting: true }, engagementClass: "independent_contractor", engagementClassNote: "Test", engagementClassById: admin.id, engagementClassAt: new Date(), Skill: { create: { id: crypto.randomUUID(), skillId: svc.Skill[0].skillId, level: "expert", verifiedAt: new Date(), verifiedById: admin.id, verifiedHow: "Test" } } } });
  check("job offer and acceptance work for the report test", [reason(await jobs.offerJob(admin, job.id, [profileId], 24)), reason(await jobs.acceptOffer(userId, job.id))], ["ok", "ok"]);
  for (const to of ["en_route", "on_site", "in_progress", "work_done"]) { const moved = await jobs.moveJob(userId, job.id, to, ""); if (!moved.ok) throw new Error(moved.reason); }
  const reportBase = { outcome: "complete" as const, workDone: "Replaced the switch and tested every port.", findings: null, equipment: null, materials: null, testing: "All ports passed.", outstanding: null, acknowledgedBy: null, signaturePng: null };

  const noAnswers = await jobs.submitReport(userId, job.id, reportBase);
  check("a report missing required configured answers is refused", [noAnswers.ok, noAnswers.ok ? "" : /Site left clean must be ticked/.test(noAnswers.reason) && /Switch serial numbers is required/.test(noAnswers.reason)], [false, true]);
  const badNumber = await jobs.submitReport(userId, job.id, { ...reportBase, answers: { site_clean: "on", serial_numbers: "ABC123", test_result: "Pass", cable_m: "twelve" } });
  check("bad configured values are refused", [badNumber.ok, badNumber.ok ? "" : /Cable length \(m\) must be a number/.test(badNumber.reason)], [false, true]);
  const badSignature = await jobs.submitReport(userId, job.id, { ...reportBase, acknowledgedBy: "Sam Jones", signaturePng: "data:image/png;base64,aGVsbG8=", answers: { site_clean: "on", serial_numbers: "ABC123", test_result: "Pass", cable_m: "12.5" } });
  check("a forged signature is refused", [badSignature.ok, badSignature.ok ? "" : /PNG image/.test(badSignature.reason)], [false, true]);
  const unsignedSig = await jobs.submitReport(userId, job.id, { ...reportBase, acknowledgedBy: "", signaturePng: PNG, answers: { site_clean: "on", serial_numbers: "ABC123", test_result: "Pass", cable_m: "12.5" } });
  check("a signature without a name is refused", [unsignedSig.ok, unsignedSig.ok ? "" : /Enter the name/.test(unsignedSig.reason)], [false, true]);

  await prisma.serviceCatalogueItem.update({ where: { id: svc.id }, data: { minimumPhotos: 1 } });
  const completeAnswers = { site_clean: "on", serial_numbers: "  ABC123  ", test_result: "Pass", cable_m: "12.5", unknown: "drop me" };
  const noPhoto = await jobs.submitReport(userId, job.id, { ...reportBase, acknowledgedBy: "Sam Jones", signaturePng: PNG, answers: completeAnswers });
  check("a service minimum photo count blocks the report until a photo is added", [noPhoto.ok, noPhoto.ok ? "" : /needs at least 1 photo/.test(noPhoto.reason)], [false, true]);
  await prisma.fieldJobPhoto.create({
    data: {
      id: crypto.randomUUID(), jobId: job.id, profileId, engineerName: "Report Engineer", stage: "after", note: "Switch installed",
      storagePath: `reports/${run}/photo.jpg`, sha256: "a".repeat(64), sizeBytes: 1234, width: 640, height: 480,
    },
  });
  const good = await jobs.submitReport(userId, job.id, {
    ...reportBase, acknowledgedBy: "Sam Jones", signaturePng: PNG, answers: completeAnswers,
  });
  check("a complete configured report with signature is submitted", good.ok, true);
  const report = await prisma.fieldJobReport.findFirstOrThrow({ where: { jobId: job.id, version: 1 } });
  check("answers and signature are stored on the immutable report version", [report.answers, report.signaturePng === PNG, report.acknowledgedBy], [{ cable_m: "12.5", site_clean: true, test_result: "Pass", serial_numbers: "ABC123" }, true, "Sam Jones"]);
  check("submitted answers and signature cannot be changed", [await refused(() => prisma.fieldJobReport.update({ where: { id: report.id }, data: { answers: { hacked: true } } }), /cannot be changed/), await refused(() => prisma.fieldJobReport.update({ where: { id: report.id }, data: { signaturePng: null } }), /cannot be changed/)], [true, true]);
  const labels = await reportForms.reportAnswerLabels(["serial_numbers", "cable_m"], await reportForms.reportContextForJob(job.id));
  check("answer labels resolve for printing within the report's service scope", [labels.serial_numbers, labels.cable_m], ["Switch serial numbers", "Cable length (m)"]);
  const otherContext = await reportForms.reportAnswerLabels(["serial_numbers"], { serviceId: "some-other-service", serviceCategory: "Other" });
  check("a scoped label is not borrowed by an unrelated service", otherContext.serial_numbers, undefined);
  const publicTables = await prisma.$queryRaw<{ t: string }[]>`
    SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'ReportFormField'
      AND (NOT c.relrowsecurity OR has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('authenticated', c.oid, 'SELECT'))`;
  check("ReportFormField is server-only", publicTables, []);

  console.log("\n  Customer signing links");
  check("unrelated staff cannot create a signing link", (await signing.createReportSigningLink({ id: support.id, role: support.role }, report.id)).ok, false);
  check("another engineer account cannot create one", (await signing.createReportSigningLink({ id: support.id, role: "ENGINEER" }, report.id)).ok, false);
  const first = await signing.createReportSigningLink({ id: userId, role: "ENGINEER" }, report.id);
  check("the engineer who submitted the report can create a link", first.ok, true);
  if (!first.ok) throw new Error(first.reason);
  const stored = await prisma.fieldReportSigningLink.findFirstOrThrow({ where: { reportId: report.id } });
  check("only the token hash is stored", [stored.tokenHash === signing.signingTokenHash(first.token), stored.tokenHash === first.token, stored.tokenHash.length], [true, false, 64]);
  check("the public page sees an open link", signing.signingLinkState((await signing.getSigningLinkByToken(first.token))!), "open");
  const second = await signing.createReportSigningLink({ id: userId, role: "ENGINEER" }, report.id);
  check("creating another link cancels the unused one", [second.ok, await prisma.fieldReportSigningLink.findUniqueOrThrow({ where: { id: stored.id } }).then((l) => l.revokedAt !== null)], [true, true]);
  if (!second.ok) throw new Error(second.reason);
  check("a cancelled link cannot sign", (await signing.submitCustomerSignature(first.token, { signerName: "Customer Signer", signaturePng: PNG, agreed: true })).ok, false);
  check("missing name, agreement or signature are refused", [
    (await signing.submitCustomerSignature(second.token, { signerName: "", signaturePng: PNG, agreed: true })).ok,
    (await signing.submitCustomerSignature(second.token, { signerName: "Customer Signer", signaturePng: PNG, agreed: false })).ok,
    (await signing.submitCustomerSignature(second.token, { signerName: "Customer Signer", signaturePng: null, agreed: true })).ok,
  ], [false, false, false]);
  check("a valid signature is recorded", (await signing.submitCustomerSignature(second.token, { signerName: "  Customer   Signer ", signaturePng: PNG, agreed: true })).ok, true);
  const signed = await prisma.fieldReportSigningLink.findUniqueOrThrow({ where: { id: (await prisma.fieldReportSigningLink.findFirstOrThrow({ where: { reportId: report.id, signedAt: { not: null } } })).id } });
  check("the signed record keeps the name and signature", [signed.signerName, signed.signaturePng === PNG, signed.signedAt !== null], ["Customer Signer", true, true]);
  check("the same link cannot be used twice", (await signing.submitCustomerSignature(second.token, { signerName: "Customer Signer", signaturePng: PNG, agreed: true })).ok, false);
  check("a signed link cannot be altered", await refused(() => prisma.fieldReportSigningLink.update({ where: { id: signed.id }, data: { signerName: "Someone Else" } }), /signed report link cannot be changed/), true);
  check("a signed report cannot get another signing link", (await signing.createReportSigningLink({ id: admin.id, role: admin.role }, report.id)).ok, false);
  check("the public page now reports it signed", signing.signingLinkState((await signing.getSigningLinkByToken(second.token))!), "signed");
  const signingAudit = await prisma.auditLog.findMany({ where: { action: "field_signing.customer_signed", entityId: report.id }, select: { metadata: true } });
  check("the audit log records signing without the name", [signingAudit.length, /Customer Signer/.test(JSON.stringify(signingAudit))], [1, false]);
  const linkTable = await prisma.$queryRaw<{ t: string }[]>`
    SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'FieldReportSigningLink'
      AND (NOT c.relrowsecurity OR has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('authenticated', c.oid, 'SELECT'))`;
  check("FieldReportSigningLink is server-only", linkTable, []);
}

console.log(`\n  ${passed} passed, ${failed} failed\n`);
await prisma.$disconnect();
process.exit(failed ? 1 : 0);
