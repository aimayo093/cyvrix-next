/**
 * Field services against a real Postgres: registration, the emails it owes,
 * applications, review, and what happens when two things arrive at once.
 *
 *   docker run -d --name fs-test -e POSTGRES_PASSWORD=pw -p 127.0.0.1:15441:5432 postgres:17-alpine
 *   cat scripts/fixtures/field-services/stub-schema.sql \
 *       prisma/migrations/*_field_services_*\/migration.sql | docker exec -i fs-test psql -q -v ON_ERROR_STOP=1 -U postgres
 *   FIELD_SERVICES_TEST_DATABASE_URL=postgresql://postgres:pw@127.0.0.1:15441/postgres npm run test:field-services-db
 *
 * Refuses any database that is not on this machine. No email is ever sent.
 */
import crypto from "node:crypto";

const url = process.env.FIELD_SERVICES_TEST_DATABASE_URL ?? "";
// No query string: "?host=" there would override the host that is checked here.
const target = URL.canParse(url) ? new URL(url) : null;
if (!target || !/^postgres(ql)?:$/.test(target.protocol) || !["127.0.0.1", "localhost"].includes(target.hostname) || target.search) {
  console.error("Set FIELD_SERVICES_TEST_DATABASE_URL to a throwaway database on 127.0.0.1.");
  process.exit(1);
}
process.env.DATABASE_URL = url;
process.env.FIELD_SERVICES_ENABLED = "true";
for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_HOST", "MAIL_USERNAME", "MAIL_PASSWORD", "MAIL_PORT", "RESEND_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[key];

const { prisma } = await import("../lib/prisma");
const service = await import("../lib/field-services/service");
const { drainOutbox } = await import("../lib/field-services/outbox");
const { verifyEmailToken } = await import("../lib/email-verification");

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}
/** True only when the database refused it for the expected reason, so a typo in a test cannot pass as a refusal. */
const refused = async (run: () => Promise<unknown>, why: RegExp) =>
  run().then(
    () => false,
    (e: Error & { meta?: unknown }) => {
      if (why.test(`${e.message} ${JSON.stringify(e.meta ?? {})}`)) return true;
      throw e;
    }
  );

type Mail = { to: string | string[]; subject: string; text: string; html?: string };
let inbox: Mail[] = [];
const deliver = async (m: Mail) => {
  inbox.push(m);
  return { sent: true as const, transport: "smtp" as const };
};
const broken = async () => ({ sent: false as const, reason: "send_failed" as const, detail: "smtp failed (Error)" });
const later = (ms: number) => new Date(Date.now() + ms);
const HOUR = 3_600_000;
const reg = (email: string) => ({ name: "Sam Jones", email, phone: "07700900123", password: "a long unusual passphrase", privacyVersionHash: "0".repeat(64) });
const profileOf = (email: string) => prisma.engineerProfile.findFirstOrThrow({ where: { User: { email } }, include: { User: true } });
const tokenIn = (m: Mail) => /token=([\w-]+)/.exec(m.text)?.[1] ?? "";

const founder = { id: "founder", role: "SUPER_ADMIN" as const };
const admin = { id: "admin", role: "ADMIN" as const };
const support = { id: "support", role: "SUPPORT_AGENT" as const };

console.log("\n  Registration");
check("a new address creates an account", await service.registerEngineer(reg("Sam@Example.com ")), "created");
let sam = await profileOf("sam@example.com");
check("as an engineer, unconfirmed", [sam.User.role, sam.User.emailVerified, sam.status], ["ENGINEER", null, "email_pending"]);
check("the password is stored only as a hash", sam.User.passwordHash.includes("unusual"), false);
check("a welcome and three reminders are owed", (await prisma.outboxEmail.findMany({ where: { userId: sam.userId }, orderBy: { dueAt: "asc" } })).map((e) => e.kind), ["welcome", "install_reminder_1", "install_reminder_2", "install_reminder_3"]);
check("the same address again makes no second account", await service.registerEngineer(reg("SAM@example.com")), "exists");
await service.registerEngineer(reg("sam@example.com"));
check("and owes one notice a day at most", await prisma.outboxEmail.count({ where: { userId: sam.userId, kind: "account_exists" } }), 1);
{
  const results = await Promise.all([1, 2, 3].map(() => service.registerEngineer(reg("race@example.com"))));
  check("three registrations at once make one account", [results.sort(), await prisma.user.count({ where: { email: "race@example.com" } })], [["created", "exists", "exists"], 1]);
}
await prisma.user.create({ data: { id: "client-1", email: "client@example.com", name: "Cli Ent", passwordHash: "x", role: "CLIENT", updatedAt: new Date() } });
check("a client's address is not turned into an engineer", await service.registerEngineer(reg("client@example.com")), "exists");
check("and the client's account is untouched", (await prisma.user.findUniqueOrThrow({ where: { id: "client-1" } })).role, "CLIENT");

console.log("\n  Emails owed");
check("with no mail provider set up nothing is tried or used up", [await drainOutbox(), await prisma.outboxEmail.count({ where: { attempts: { gt: 0 } } })], [{ sent: 0, skipped: 0, retrying: 0, failed: 0 }, 0]);
let run = await drainOutbox({ send: broken, limit: 50 });
check("a mail outage loses nothing", [run.sent, run.retrying > 0, await prisma.outboxEmail.count({ where: { kind: "welcome", status: "pending" } })], [0, true, 2]);
check("and is not retried before its time", (await drainOutbox({ send: deliver })).sent, 0);
run = await drainOutbox({ send: deliver, now: later(10 * 60_000), limit: 50 });
const samMail = inbox.filter((m) => m.to === "sam@example.com");
check("then the welcome goes out once", samMail.filter((m) => m.subject.startsWith("Welcome")).length, 1);
check("the client is told, without any engineer link", inbox.filter((m) => m.to === "client@example.com").map((m) => m.text.includes("engineer-app/sign-in")), [false]);
{
  // Only people who confirmed their address are reminded. Put back below.
  await prisma.engineerProfile.updateMany({ data: { status: "draft" } });
  inbox = [];
  const at = later(25 * HOUR);
  const both = await Promise.all([drainOutbox({ send: deliver, now: at }), drainOutbox({ send: deliver, now: at })]);
  check("two runs at once never send the same email twice", [both[0].sent + both[1].sent, inbox.length, new Set(inbox.map((m) => `${m.to}|${m.subject}`)).size], [2, 2, 2]);
}
await service.setReminders(sam.userId, true);
inbox = [];
await drainOutbox({ send: deliver, now: later(80 * HOUR), limit: 50 });
check("switching reminders off stops the next one", inbox.map((m) => m.to), ["race@example.com"]);
await prisma.engineerProfile.update({ where: { userId: sam.userId }, data: { status: "email_pending" } });
await prisma.outboxEmail.updateMany({ where: { userId: sam.userId, kind: "install_reminder_3" }, data: { status: "sending", lockedAt: new Date(Date.now() - HOUR) } });
inbox = [];
await drainOutbox({ send: deliver });
check("a run that died is not blindly repeated", [inbox.length, (await prisma.outboxEmail.findFirstOrThrow({ where: { userId: sam.userId, kind: "install_reminder_3" } })).status], [0, "failed"]);
{
  const row = await prisma.outboxEmail.create({ data: { id: crypto.randomUUID(), dedupeKey: "t1", kind: "welcome", userId: sam.userId, attempts: 5, dueAt: new Date(0) } });
  await drainOutbox({ send: broken });
  check("it gives up after six tries and says why", await prisma.outboxEmail.findUniqueOrThrow({ where: { id: row.id }, select: { status: true, lastError: true } }), { status: "failed", lastError: "smtp failed (Error)" });
  check("only an administrator can send it again", (await service.resendEmail(support, row.id)).ok, false);
  check("an administrator can", (await service.resendEmail(admin, row.id)).ok, true);
  inbox = [];
  await drainOutbox({ send: deliver });
}
process.env.FIELD_SERVICES_ENABLED = "false";
check("nothing is sent while field services is off", await drainOutbox({ send: deliver, now: later(1000 * HOUR) }), { sent: 0, skipped: 0, retrying: 0, failed: 0 });
process.env.FIELD_SERVICES_ENABLED = "true";

console.log("\n  Confirming the address");
check("nothing can be filled in before it is confirmed", (await service.saveProfessional(sam.userId, { professionalTitle: "x", yearsExperience: 1, summary: "y" })).ok, false);
await service.openConfirmedApplication(sam.userId);
check("arriving does not confirm it", (await profileOf("sam@example.com")).status, "email_pending");
check("an older link no longer works", (await verifyEmailToken(tokenIn(samMail[0]))).ok, false);
check("the newest one does", (await verifyEmailToken(tokenIn(inbox[0]))).ok, true);
check("once", (await verifyEmailToken(tokenIn(inbox[0]))).ok, false);
await Promise.all([service.openConfirmedApplication(sam.userId), service.openConfirmedApplication(sam.userId)]);
sam = await profileOf("sam@example.com");
check("the application opens, once", [sam.status, await prisma.engineerStatusHistory.count({ where: { profileId: sam.id, toStatus: "draft" } })], ["draft", 1]);

console.log("\n  The application");
const skills = await prisma.skillCatalogueItem.findMany({ orderBy: { key: "asc" }, take: 3 });
const incomplete = await service.submitApplication(sam.userId);
check("an incomplete application is refused, saying what is missing", [incomplete.ok, !incomplete.ok && incomplete.reason.includes("your CV")], [false, true]);
await service.saveProfessional(sam.userId, { professionalTitle: "Field engineer", yearsExperience: 6, summary: "Laptop and server work across offices in Swansea and Neath." });
await service.saveCoverage(sam.userId, { town: "Neath", postcodeDistrict: "SA11", travelRadiusMiles: 30, ownTransport: true, overnightTravel: false, availability: { days: ["mon", "tue"], from: "08:00", to: "18:00", nights: false, emergency: true } });
await service.saveTerms(sam.userId, { engagementPreference: "limited_company", expectedHourlyPence: 2550, expectedDailyPence: null, vatRegistered: false, businessName: null, companyNumber: null });
await service.saveSkills(sam.userId, [{ skillId: skills[0].id, level: "expert" }, { skillId: skills[1].id, level: "working" }]);
await service.addCertification(sam.userId, { name: "CompTIA A+", issuer: "CompTIA", reference: null, issuedOn: null, expiresOn: null });
const doc = (kind: "cv" | "insurance", n: string) => ({ id: crypto.randomUUID(), kind, filename: `${kind}.pdf`, storagePath: `${sam.id}/${n}.pdf`, sha256: n.repeat(64), sizeBytes: 1000, scan: {}, expiresOn: null });
const cv = doc("cv", "a");
await service.recordDocument(sam.userId, cv);
check("the same file is not stored twice", (await service.recordDocument(sam.userId, { ...doc("cv", "a"), storagePath: "other" })).ok, false);
check("preferring a limited company does not classify anyone", (await profileOf("sam@example.com")).engagementClass, null);
await service.setCatalogueSkillActive(admin, skills[2].id, false);
check("a retired skill cannot be added", (await service.saveSkills(sam.userId, [{ skillId: skills[2].id, level: "expert" }])).ok, false);
check("and the refused change altered nothing", await prisma.engineerSkill.count({ where: { profileId: sam.id } }), 2);
{
  check("the first reference is added", (await service.addReference(sam.userId, { name: "Alex Referee", organisation: "Northwind", relationship: "Former line manager", email: "alex@example.com", phone: null })).ok, true);
  const oneRef = await service.submitApplication(sam.userId);
  check("one reference is not enough to submit", [oneRef.ok, !oneRef.ok && oneRef.reason.includes("2 references")], [false, true]);
  await service.addReference(sam.userId, { name: "Blake Referee", organisation: "Contoso", relationship: "Client site lead", email: null, phone: "07700900124" });
  check("two references are kept as not checked yet", (await prisma.engineerReference.findMany({ where: { profileId: sam.id }, select: { status: true, email: true, phone: true } })).map((r) => [r.status, r.email, r.phone]).sort((a, b) => String(a[1] ?? a[2]).localeCompare(String(b[1] ?? b[2]))), [["declared", null, "07700900124"], ["declared", "alex@example.com", null]]);
  const firstRef = await prisma.engineerReference.findFirstOrThrow({ where: { profileId: sam.id, email: "alex@example.com" } });
  check("a checked reference stays on the record", [(await service.checkReference(admin, sam.id, firstRef.id, "verified", "Spoke to them by phone")).ok, (await service.removeReference(sam.userId, firstRef.id)).ok], [true, false]);
  const v1Body = "These are the proposed terms for engagement with CYVRIX and need review before use.";
  check("agreement drafts can be created and published by administrators", (await service.createAgreementDraft(admin, { key: "subcontractor_terms", title: "Subcontractor terms", body: v1Body, required: true })).ok, true);
  const agreement = await prisma.engineerAgreement.findFirstOrThrow({ where: { key: "subcontractor_terms", status: "draft" } });
  check("publishing freezes the wording", [(await service.publishAgreement(admin, agreement.id)).ok, await refused(() => prisma.engineerAgreement.update({ where: { id: agreement.id }, data: { body: "Changed wording that should not be allowed." } }), /Published agreement wording cannot be changed/)], [true, true]);
  const blocked = await service.submitApplication(sam.userId);
  check("submission waits for the required agreement", [blocked.ok, !blocked.ok && blocked.reason.includes("acceptance of Subcontractor terms (version 1)")], [false, true]);
  check("an engineer accepts the published version", (await service.acceptAgreement(sam.userId, agreement.id)).ok, true);
  check("acceptance records who, hash and version", await prisma.engineerAgreementAcceptance.findFirstOrThrow({ where: { profileId: sam.id, agreementId: agreement.id }, select: { title: true, version: true, acceptedByName: true, bodyHash: true } }).then((a) => [a.title, a.version, a.acceptedByName, a.bodyHash]), ["Subcontractor terms", 1, "Sam Jones", crypto.createHash("sha256").update(v1Body).digest("hex")]);
  check("acceptance cannot be rewritten or deleted directly", [await refused(() => prisma.engineerAgreementAcceptance.updateMany({ where: { profileId: sam.id }, data: { title: "Changed" } }), /agreement acceptance cannot be changed/), await refused(() => prisma.engineerAgreementAcceptance.deleteMany({ where: { profileId: sam.id } }), /agreement acceptance cannot be deleted/)], [true, true]);
  check("a new version retires the old published one", (await service.createAgreementDraft(admin, { key: "subcontractor_terms", title: "Subcontractor terms", body: "Updated proposed terms for engagement with CYVRIX, still needing review before use.", required: true })).ok, true);
  const v2 = await prisma.engineerAgreement.findFirstOrThrow({ where: { key: "subcontractor_terms", version: 2 } });
  check("version two publishes and replaces version one", [(await service.publishAgreement(admin, v2.id)).ok, (await prisma.engineerAgreement.findUniqueOrThrow({ where: { id: agreement.id } })).status], [true, "retired"]);
  check("version one acceptance is kept", await prisma.engineerAgreementAcceptance.count({ where: { profileId: sam.id, agreementId: agreement.id } }), 1);
  const v2Blocked = await service.submitApplication(sam.userId);
  check("version two must be accepted before submission", [v2Blocked.ok, !v2Blocked.ok && v2Blocked.reason.includes("acceptance of Subcontractor terms (version 2)")], [false, true]);
  check("version two is accepted", (await service.acceptAgreement(sam.userId, v2.id)).ok, true);
}
{
  const results = await Promise.all([service.submitApplication(sam.userId), service.submitApplication(sam.userId)]);
  check("pressing submit twice submits once", [results.filter((r) => r.ok).length, await prisma.engineerStatusHistory.count({ where: { profileId: sam.id, toStatus: "submitted" } })], [1, 1]);
}
check("a submitted application is fixed", [(await service.saveSkills(sam.userId, [])).ok, (await service.recordDocument(sam.userId, doc("insurance", "b"))).ok], [false, false]);
{
  const accepting = (await service.setAccepting(sam.userId, false)).ok;
  const a = (await profileOf("sam@example.com")).availability as { to: string; days: string[]; from: string; nights: boolean; accepting: boolean; emergency: boolean; leave: unknown[] };
  check("an engineer can say they are not available", [accepting, a.to, a.days, a.from, a.nights, a.accepting, a.emergency, a.leave], [true, "18:00", ["mon", "tue"], "08:00", false, false, true, []]);
}
check("availability is not", (await service.saveCoverage(sam.userId, { town: "Neath", postcodeDistrict: "SA11", travelRadiusMiles: 40, ownTransport: true, overnightTravel: false, availability: { days: ["fri"], from: "09:00", to: "17:00", nights: false, emergency: false } })).ok, true);
check("saving the schedule does not make them available again", ((await profileOf("sam@example.com")).availability as { accepting: boolean }).accepting, false);

console.log("\n  Review");
check("support staff cannot review", (await service.changeStatus(support, sam.id, "under_review", null, null)).ok, false);
check("an engineer cannot either", (await service.changeStatus({ id: sam.userId, role: "ENGINEER" }, sam.id, "under_review", null, null)).ok, false);
check("an administrator can", (await service.changeStatus(admin, sam.id, "under_review", null, "Looks promising")).ok, true);
const early = await service.changeStatus(admin, sam.id, "approved", null, null);
check("approval is refused while anything is unchecked", [early.ok, !early.ok && ["No skill", "CV has not", "classification"].every((x) => early.reason.includes(x))], [false, true]);
const [skillRow] = await prisma.engineerSkill.findMany({ where: { profileId: sam.id, skillId: skills[0].id } });
check("a skill cannot be verified without saying how", (await service.verifySkill(admin, sam.id, skillRow.id, true, "")).ok, false);
await service.verifySkill(admin, sam.id, skillRow.id, true, "Technical interview");
await service.reviewDocument(admin, sam.id, cv.id, "accepted", null);
check("only the founder classifies the engagement", (await service.recordEngagementClass(admin, sam.id, "independent_contractor", "Assessed on 16 December")).ok, false);
await service.recordEngagementClass(founder, sam.id, "independent_contractor", "Assessed against the HMRC tool on 16 December.");
check("the database itself refuses an unclassified approval", await refused(() => prisma.engineerProfile.update({ where: { id: sam.id }, data: { status: "approved", engagementClass: null, engagementClassNote: null, engagementClassById: null, engagementClassAt: null } }), /EngineerProfile_approved_classified/), true);
await service.changeStatus(admin, sam.id, "info_requested", "Please add your insurance certificate.", null);
inbox = [];
await drainOutbox({ send: deliver, limit: 50 });
check("only the status that still stands is emailed", [inbox.map((m) => m.subject), await prisma.outboxEmail.count({ where: { kind: "status_update", lastError: "The status has changed since." } })], [["We need a little more information"], 1]);
check("a changed skill level loses its verification", [(await service.saveSkills(sam.userId, [{ skillId: skills[0].id, level: "working" }, { skillId: skills[1].id, level: "working" }])).ok, (await prisma.engineerSkill.findUniqueOrThrow({ where: { id: skillRow.id } })).verifiedAt], [true, null]);
await service.saveSkills(sam.userId, [{ skillId: skills[0].id, level: "working" }]);
const insurance = doc("insurance", "c");
await service.recordDocument(sam.userId, insurance);
check("an accepted document cannot be taken back", (await service.withdrawDocument(sam.userId, cv.id, async () => true)).ok, false);
check("if the file cannot be deleted the record stays", [(await service.withdrawDocument(sam.userId, insurance.id, async () => false)).ok, await prisma.engineerDocument.count({ where: { id: insurance.id } })], [false, 1]);
check("otherwise both go", [(await service.withdrawDocument(sam.userId, insurance.id, async () => true)).ok, await prisma.engineerDocument.count({ where: { id: insurance.id } })], [true, 0]);
const race = await profileOf("race@example.com");
check("one engineer cannot remove another's document", (await service.withdrawDocument(race.userId, cv.id, async () => true)).ok, false);
await service.submitApplication(sam.userId);
await service.changeStatus(admin, sam.id, "under_review", null, null);
check("a re-checked skill is needed again", (await service.changeStatus(admin, sam.id, "approved", null, null)).ok, false);
await service.verifySkill(admin, sam.id, skillRow.id, true, "Technical interview");
{
  const results = await Promise.all([
    service.changeStatus(admin, sam.id, "approved", "Welcome aboard.", null),
    service.changeStatus(founder, sam.id, "rejected", "Not enough experience yet.", null),
  ]);
  const now = (await profileOf("sam@example.com")).status;
  check("two decisions at once: only the first stands", [results.filter((r) => r.ok).length, ["approved", "rejected"].includes(now), await prisma.engineerStatusHistory.count({ where: { profileId: sam.id, toStatus: { in: ["approved", "rejected"] } } })], [1, true, 1]);
}
inbox = [];
await drainOutbox({ send: deliver, limit: 50 });
check("each decision is emailed once, with no internal note", [inbox.filter((m) => m.to === "sam@example.com").length, inbox.some((m) => m.text.includes("Looks promising"))], [1, false]);
await service.withdrawApplication(race.userId);
check("a draft withdrawn unsubmitted cannot be reviewed", (await service.changeStatus(admin, race.id, "under_review", null, null)).ok, false);
check("but can be given back to the engineer", (await service.changeStatus(admin, race.id, "draft", null, null)).ok, true);
await service.withdrawApplication(race.userId);
await prisma.engineerProfile.update({ where: { id: race.id }, data: { submittedAt: new Date() } });
check("one submitted before goes to review, not back to a draft", [(await service.changeStatus(admin, race.id, "draft", null, null)).ok, (await service.changeStatus(admin, race.id, "under_review", null, null)).ok], [false, true]);

console.log("\n  Interviews");
{
  // The race above may legitimately leave sam rejected; interviews need a live application.
  await prisma.engineerProfile.update({ where: { id: sam.id }, data: { status: "under_review" } });
  const when = new Date(Date.now() + 2 * 24 * HOUR);
  check("a time in the past is refused", (await service.proposeInterview(admin, sam.id, { startsAt: new Date(Date.now() - HOUR), durationMinutes: 30, mode: "phone", details: null })).ok, false);
  check("staff propose a future time", (await service.proposeInterview(admin, sam.id, { startsAt: when, durationMinutes: 30, mode: "phone", details: "Call the office" })).ok, true);
  const interview = await prisma.engineerInterview.findFirstOrThrow({ where: { profileId: sam.id } });
  inbox = [];
  await drainOutbox({ send: deliver, limit: 50 });
  check("the engineer is invited once", inbox.filter((m) => m.to === "sam@example.com" && m.subject === "Interview invitation: choose a time").length, 1);
  check("a proposed interview cannot be marked complete before it is booked", (await service.completeInterview(admin, sam.id, interview.id, "Too early to record.")).ok, false);
  check("the engineer accepts the proposed time", (await service.respondInterview(sam.userId, interview.id, true)).ok, true);
  inbox = [];
  await drainOutbox({ send: deliver, limit: 50 });
  check("booking confirms it once", [await prisma.engineerInterview.findUniqueOrThrow({ where: { id: interview.id } }).then((i) => i.status), inbox.filter((m) => m.subject === "Interview confirmed").length], ["scheduled", 1]);
  check("a scheduled interview can be completed", (await service.completeInterview(admin, sam.id, interview.id, "Good technical discussion.")).ok, true);
  check("completing records the note", (await prisma.engineerInterview.findUniqueOrThrow({ where: { id: interview.id } })).outcomeNote, "Good technical discussion.");
}

console.log("\n  Records");
check("history cannot be rewritten", await refused(() => prisma.engineerStatusHistory.updateMany({ where: { profileId: sam.id }, data: { reason: "changed" } }), /history cannot be changed/), true);
check("or deleted on its own", await refused(() => prisma.engineerStatusHistory.deleteMany({ where: { profileId: sam.id } }), /history cannot be changed/), true);
check("a reviewed file cannot be swapped", await refused(() => prisma.engineerDocument.update({ where: { id: cv.id }, data: { sha256: "f".repeat(64) } }), /stored engineer document cannot be changed/), true);
check("a certification is never verified without how", await refused(() => prisma.engineerCertification.updateMany({ where: { profileId: sam.id }, data: { status: "verified" } }), /EngineerCertification_checked_check/), true);
check("reasons and notes stay out of the audit log", JSON.stringify(await prisma.auditLog.findMany({ where: { action: { startsWith: "engineer." } }, select: { metadata: true } })).match(/Looks promising|insurance certificate|example\.com/), null);
{
  const open = await prisma.$queryRaw<{ t: string }[]>`
    SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND (c.relname LIKE 'Engineer%' OR c.relname IN ('OutboxEmail', 'SkillCatalogueItem'))
      AND (NOT c.relrowsecurity OR has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('authenticated', c.oid, 'SELECT'))`;
  check("no new table can be read through the public API", open, []);
}
await service.recordAppEvent(sam.userId, "standalone", new Date(1000));
await service.recordAppEvent(sam.userId, "standalone", new Date(2000));
check("the first time the app was opened is kept", (await profileOf("sam@example.com")).appStandaloneSeenAt?.getTime(), 1000);

console.log("\n  Deleting what nobody confirmed");
await service.registerEngineer(reg("ghost@example.com"));
await prisma.user.updateMany({ where: { email: { in: ["ghost@example.com", "sam@example.com", "client@example.com"] } }, data: { createdAt: new Date(Date.now() - 40 * 24 * HOUR) } });
check("only the old unconfirmed registration goes", [await service.purgeUnconfirmed(), await prisma.user.count({ where: { email: "ghost@example.com" } }), await prisma.user.count()], [1, 0, 3]);
check("with its emails", await prisma.outboxEmail.count({ where: { dedupeKey: { startsWith: "welcome:" } } }), 2);

console.log("\n  Deleting what has been kept long enough");
{
  const removed: string[] = [];
  const remove = async (path: string, bucket?: string) => Boolean(removed.push(`${bucket}/${path}`));
  const inMonths = (n: number) => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() + n); d.setUTCDate(d.getUTCDate() + 1); return d; };
  const people = () => prisma.user.count({ where: { role: "ENGINEER" } });
  await prisma.engineerProfile.update({ where: { id: sam.id }, data: { status: "archived" } });
  await prisma.engineerStatusHistory.create({ data: { id: "closed-sam", profileId: sam.id, toStatus: "archived", actorKind: "staff" } });
  const paths = (await prisma.engineerDocument.findMany({ where: { profileId: sam.id } })).map((d) => `engineer-documents/${d.storagePath}`).sort();
  const files = paths.length;
  check("there is a file to delete", files > 0, true);
  check("nothing goes early", [await service.purgeFinished({ now: inMonths(71), remove }), removed.length, await people()], [{ deleted: 0, failed: 0 }, 0, 2]);
  check("if a file cannot be deleted the record stays", [await service.purgeFinished({ now: inMonths(72), remove: async () => false }), await people()], [{ deleted: 0, failed: 1 }, 2]);
  check("at six years the closed one goes and the one in review stays", [await service.purgeFinished({ now: inMonths(72), remove }), [...removed].sort(), (await prisma.user.findMany({ where: { role: "ENGINEER" } })).map((u) => u.id)], [{ deleted: 1, failed: 0 }, paths, [race.userId]]);
  check("with its history, skills, documents and emails", await Promise.all([
    prisma.engineerStatusHistory.count({ where: { profileId: sam.id } }),
    prisma.engineerSkill.count({ where: { profileId: sam.id } }),
    prisma.engineerDocument.count({ where: { profileId: sam.id } }),
    prisma.outboxEmail.count({ where: { userId: sam.userId } }),
  ]), [0, 0, 0, 0]);
  check("the audit log says so, without a name", (await prisma.auditLog.findMany({ where: { action: "engineer.deleted_after_retention" }, select: { userId: true, entityId: true, metadata: true } })), [{ userId: null, entityId: sam.id, metadata: { status: "archived", documents: files } }]);

  const old = new Date();
  old.setUTCMonth(old.getUTCMonth() - 73);
  await prisma.engineerProfile.update({ where: { id: race.id }, data: { status: "draft", updatedAt: old } });
  await service.saveSkills(race.userId, []);
  check("changing skills counts as a change", await service.purgeFinished({ remove }), { deleted: 0, failed: 0 });
  await prisma.engineerProfile.update({ where: { id: race.id }, data: { updatedAt: old } });
  check("an abandoned draft goes", [await service.purgeFinished({ remove }), await people()], [{ deleted: 1, failed: 0 }, 0]);
  check("other accounts are untouched", await prisma.user.count({ where: { email: "client@example.com" } }), 1);
}

console.log(`\n  ${passed} passed, ${failed} failed\n`);
await prisma.$disconnect();
process.exit(failed ? 1 : 0);
