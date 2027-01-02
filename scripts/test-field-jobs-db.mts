/**
 * Field service jobs against a real Postgres: offering, two engineers accepting
 * at once, progress, reports, expenses, invoices, what is owed, phone notifications, and
 * who can see what.
 *
 * Set up and run as scripts/test-field-services-db.mts, which it follows
 * (npm run test:field-services-db runs both). Refuses any database that is not
 * on this machine. No email is ever sent.
 */
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import https from "node:https";
import { createRequire } from "node:module";
import { generateVAPIDKeys } from "web-push";

const url = process.env.FIELD_SERVICES_TEST_DATABASE_URL ?? "";
// No query string: "?host=" there would override the host that is checked here.
const target = URL.canParse(url) ? new URL(url) : null;
if (!target || !/^postgres(ql)?:$/.test(target.protocol) || !["127.0.0.1", "localhost"].includes(target.hostname) || target.search) {
  console.error("Set FIELD_SERVICES_TEST_DATABASE_URL to a throwaway database on 127.0.0.1.");
  process.exit(1);
}
process.env.DATABASE_URL = url;
process.env.FIELD_SERVICES_ENABLED = "true";
process.env.FIELD_SERVICES_INVOICE_ADDRESS = "1 Test Street, Testham, TE1 1ST";
for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_HOST", "MAIL_USERNAME", "MAIL_PASSWORD", "MAIL_PORT", "RESEND_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"]) delete process.env[key];

const { prisma } = await import("../lib/prisma");
const jobs = await import("../lib/field-services/jobs");
const views = await import("../lib/field-services/job-views");
const photos = await import("../lib/field-services/photos");
const expenses = await import("../lib/field-services/expenses");
const invoices = await import("../lib/field-services/invoices");
const push = await import("../lib/field-services/push");
const messages = await import("../lib/field-services/messages");
const service = await import("../lib/field-services/service");
const { jobReference, MAX_OPEN_EXPENSES, MAX_PHOTOS } = await import("../lib/field-services/jobs-core");
const { drainOutbox } = await import("../lib/field-services/outbox");

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}
/** True only when the database refused it for the expected reason, so a typo in a test cannot pass as a refusal. */
async function refused(act: () => Promise<unknown>, why: RegExp) {
  try {
    await act();
    return "accepted";
  } catch (error) {
    const text = `${error instanceof Error ? error.message : error} ${JSON.stringify(error)}`;
    return why.test(text) ? true : text.slice(0, 300);
  }
}
const reason = (v: { ok: boolean; reason?: string }) => (v.ok ? "ok" : v.reason);

let inbox: { to: string; subject: string; text: string }[] = [];
const deliver = async (m: { to: string | string[]; subject: string; text: string }) => {
  inbox.push({ ...m, to: String(m.to) });
  return { sent: true } as never;
};
const post = async () => {
  inbox = [];
  await drainOutbox({ send: deliver, limit: 200 });
  return inbox;
};

const HOUR = 3_600_000;
const run = crypto.randomUUID().slice(0, 8);
const founder = { id: `founder-${run}`, role: "SUPER_ADMIN" as const };
const admin = { id: `admin-${run}`, role: "ADMIN" as const };
const support = { id: `support-${run}`, role: "SUPPORT_AGENT" as const };
for (const s of [founder, admin, support]) await prisma.user.create({ data: { id: s.id, email: `${s.id}@example.com`, name: s.id, passwordHash: "x", role: s.role, updatedAt: new Date() } });
const [skill, other] = await prisma.skillCatalogueItem.findMany({ where: { active: true }, orderBy: { key: "asc" }, take: 2 });

async function engineer(name: string, verified = true) {
  const userId = crypto.randomUUID();
  const id = crypto.randomUUID();
  await prisma.user.create({ data: { id: userId, email: `${name}-${run}@example.com`, name, passwordHash: "x", role: "ENGINEER", emailVerified: new Date(), updatedAt: new Date() } });
  await prisma.engineerProfile.create({
    data: {
      id, userId, phone: "07700900123", privacyAcceptedAt: new Date(), privacyVersionHash: "x", status: "approved", town: "Neath", postcodeDistrict: "SA11",
      availability: { days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], from: "00:00", to: "23:59", accepting: true },
      engagementClass: "independent_contractor", engagementClassNote: "Assessed", engagementClassById: founder.id, engagementClassAt: new Date(),
      Skill: { create: { id: crypto.randomUUID(), skillId: skill.id, level: "expert", ...(verified ? { verifiedAt: new Date(), verifiedById: admin.id, verifiedHow: "Interview" } : {}) } },
    },
  });
  return { id, userId, status: "approved" };
}
const ann = await engineer("Ann");
const bob = await engineer("Bob");
const cat = await engineer("Cat", false);

const input = (over: Partial<Parameters<typeof jobs.createJob>[1]> = {}) => ({
  title: "Replace two network switches", description: "Swap two access switches and test each port.", requirements: "Laptop with a console cable", terms: "Parking is refunded with a receipt. Half is paid if cancelled on the day.",
  town: "Swansea", postcodeDistrict: "SA1", startsAt: new Date(Date.now() + 72 * HOUR), durationMinutes: 180, payPence: 15000, travelPence: 2000,
  customerName: "Secret Customer Ltd", siteAddress: "Unit 9 Hidden Way\nSwansea SA1 1AA", contactName: "Delyth Morgan", contactPhone: "01792000000", instructions: "Ask at gate three", internalNote: "Margin is thin",
  skillIds: [skill.id], ...over,
});
async function make(over = {}) {
  const r = await jobs.createJob(admin, input(over));
  if (!r.ok) throw new Error(r.reason);
  return r.id;
}
const status = async (id: string) => (await prisma.fieldJob.findUniqueOrThrow({ where: { id } })).status;
const report = { outcome: "complete" as const, workDone: "Replaced both switches and moved every cable.", findings: null, equipment: null, materials: null, testing: "Pinged each port.", outstanding: null, acknowledgedBy: null };
async function toReport(who: { userId: string }, id: string) {
  for (const to of ["en_route", "on_site", "in_progress", "work_done"]) {
    const r = await jobs.moveJob(who.userId, id, to, "");
    if (!r.ok) throw new Error(`${to}: ${r.reason}`);
  }
}

console.log("\n  Creating");
check("support staff cannot create a job", (await jobs.createJob(support, input())).ok, false);
check("nor can an engineer", (await jobs.createJob({ id: ann.userId, role: "ENGINEER" }, input())).ok, false);
for (const [what, over] of [["customer", { title: "Switches at Secret Customer Ltd" }], ["site address", { description: "Go to Unit 9 Hidden Way and swap switches." }], ["contact", { terms: "Delyth Morgan signs expenses." }]] as const) {
  check(`an offer that names the ${what} is refused`, (await jobs.createJob(admin, input(over))).ok, false);
}
check("a job needs a skill", (await jobs.createJob(admin, input({ skillIds: [] }))).ok, false);
const j1 = await make();
check("a new job is offered to nobody", [await status(j1), await views.openOffers(ann), await views.jobForEngineer(ann, j1)], ["draft", [], null]);

console.log("\n  Offering");
process.env.FIELD_SERVICES_ENABLED = "false";
check("not while field services is off", (await jobs.offerJob(admin, j1, [ann.id], 24)).ok, false);
process.env.FIELD_SERVICES_ENABLED = "true";
check("support staff cannot offer", (await jobs.offerJob(support, j1, [ann.id], 24)).ok, false);
check("an unchecked skill stops it, for everyone chosen", [(await jobs.offerJob(admin, j1, [ann.id, cat.id], 24)).ok, await prisma.fieldJobOffer.count({ where: { jobId: j1 } })], [false, 0]);
await service.setAccepting(bob.userId, false);
check("so does being unavailable", (await jobs.offerJob(admin, j1, [bob.id], 24)).ok, false);
await service.setAccepting(bob.userId, true);
{
  const row = await prisma.fieldJob.findUniqueOrThrow({ where: { id: j1 }, select: { startsAt: true, durationMinutes: true } });
  const from = new Date(row.startsAt.getTime() - HOUR).toISOString();
  const to = new Date(row.startsAt.getTime() + (row.durationMinutes / 60 + 1) * HOUR).toISOString();
  const added = await service.addLeave(ann.userId, { from, to, note: "Pre-booked leave" });
  const stored = await prisma.engineerProfile.findUniqueOrThrow({ where: { id: ann.id }, select: { availability: true } });
  const leaveId = (stored.availability as { leave?: { id: string }[] }).leave?.[0]?.id ?? "";
  check("recorded leave blocks an offer during it", [added.ok, (await jobs.offerJob(admin, j1, [ann.id], 24)).ok], [true, false]);
  check("recorded leave can be removed again", [leaveId.length > 0, (await service.removeLeave(ann.userId, leaveId)).ok], [true, true]);
}
check("two engineers can hold an offer", reason(await jobs.offerJob(admin, j1, [ann.id, bob.id], 24)), "ok");
check("nobody is offered the same job twice", (await jobs.offerJob(admin, j1, [ann.id], 24)).ok, false);
check("the job cannot change while they decide", (await jobs.updateJob(admin, j1, input({ payPence: 100 }))).ok, false);
{
  const mail = await post();
  const text = mail.map((m) => m.subject + m.text).join("\n");
  check("each is emailed once, with no customer, site or pay", [mail.map((m) => m.to.split("-")[0]).sort(), /Secret|Hidden|Delyth|150|£|Margin/.test(text.replaceAll(j1, "")), text.includes(`/engineer-app/jobs/${j1}`)], [["Ann", "Bob"], false, true]);
  const seen = JSON.stringify([await views.openOffers(ann), await views.jobForEngineer(ann, j1)]);
  check("the offer shows the pay and terms, not the customer or site", [seen.includes("15000"), seen.includes("Half is paid"), /Secret|Hidden|Delyth|01792|gate three|Margin/.test(seen)], [true, true, false]);
  check("someone not offered it is told nothing", [await views.jobForEngineer(cat, j1), reason(await jobs.acceptOffer(cat.userId, j1))], [null, "That job could not be found."]);
}

console.log("\n  Accepting");
{
  const results = await Promise.all([jobs.acceptOffer(ann.userId, j1), jobs.acceptOffer(bob.userId, j1)]);
  check("two accept at once: one gets it, the other is told", [results.filter((r) => r.ok).length, results.find((r) => !r.ok)], [1, { ok: false, reason: "Another engineer has already taken this job." }]);
  check("and the record agrees", [await status(j1), await prisma.fieldJobOffer.count({ where: { jobId: j1, status: "accepted" } }), await prisma.fieldJobOffer.count({ where: { jobId: j1, status: "closed" } })], ["accepted", 1, 1]);
}
const held = await prisma.fieldJob.findUniqueOrThrow({ where: { id: j1 } });
const [winner, loser] = held.engineerId === ann.id ? [ann, bob] : [bob, ann];
check("nor who holds it", await refused(() => prisma.fieldJob.update({ where: { id: j1 }, data: { engineerId: loser.id, engineerName: "Someone else" } }), /Take the job back before/), true);
check("pressing accept again does no harm", [(await jobs.acceptOffer(winner.userId, j1)).ok, await prisma.fieldJobEvent.count({ where: { jobId: j1, kind: "accepted" } })], [true, 1]);
check("the database allows one accepted offer per engineer on a job", await refused(() => prisma.$executeRaw`INSERT INTO "FieldJobOffer" ("id","jobId","profileId","status","payPence","travelPence","expiresAt","offeredById") VALUES ('dup', ${j1}, ${winner.id}, 'accepted', 1, 0, now(), 'x')`, /FieldJobOffer_one_accepted_profile|23505/), true);
check("what was agreed cannot change", await refused(() => prisma.fieldJob.update({ where: { id: j1 }, data: { payPence: 100 } }), /terms an engineer accepted/), true);
{
  const mine = JSON.stringify(await views.jobForEngineer(winner, j1));
  const theirs = JSON.stringify(await views.jobForEngineer(loser, j1));
  check("only the winner sees the site, and never the staff note", [mine.includes("Hidden Way"), /Margin/.test(mine), /Hidden|Secret/.test(theirs)], [true, false, false]);
  check("staff are told, the engineer is not told what they did", (await post()).map((m) => [m.to.split("-")[0], m.subject.split(": ")[1]]), [["admin", "Accepted"]]);
}
{
  const clash = await make({ startsAt: new Date(held.startsAt.getTime() + HOUR) });
  check("no offer for a time they are booked", (await jobs.offerJob(admin, clash, [winner.id], 24)).ok, false);
  const a = await make({ startsAt: new Date(Date.now() + 200 * HOUR) });
  const b = await make({ startsAt: new Date(Date.now() + 201 * HOUR) });
  await jobs.offerJob(admin, a, [loser.id], 72);
  await jobs.offerJob(admin, b, [loser.id], 72);
  const r = await Promise.all([jobs.acceptOffer(loser.userId, a), jobs.acceptOffer(loser.userId, b)]);
  check("two overlapping jobs accepted at once: only one", r.filter((x) => x.ok).length, 1);
  const got = r[0].ok ? a : b;
  check("giving it up before the visit frees it", [reason(await jobs.giveUpJob(loser.userId, got, "Family emergency that day")), await status(got)], ["ok", "draft"]);
  check("and it can be offered to them again", reason(await jobs.offerJob(admin, got, [loser.id], 24)), "ok");
  check("declining the last offer frees the job", [(await jobs.declineOffer(loser.userId, got, "")).ok, await status(got), (await jobs.acceptOffer(loser.userId, got)).ok], [true, "draft", false]);
  for (const id of [clash, a, b]) await jobs.cancelJob(admin, id, "Customer no longer needs it", 0);
}
{
  const late = await make();
  await jobs.offerJob(admin, late, [loser.id], 4);
  await prisma.fieldJobOffer.updateMany({ where: { jobId: late, status: "open" }, data: { expiresAt: new Date(Date.now() - 1000) } });
  check("an offer that ran out cannot be seen or accepted", [await views.openOffers(loser), reason(await jobs.acceptOffer(loser.userId, late)), await status(late)], [[], "This offer has run out.", "draft"]);
  await jobs.offerJob(admin, late, [loser.id], 4);
  await jobs.withdrawOffers(admin, late);
  check("nor one that was withdrawn", reason(await jobs.acceptOffer(loser.userId, late)), "We have withdrawn this offer.");
  await jobs.offerJob(admin, late, [loser.id], 4);
  await prisma.engineerProfile.update({ where: { id: loser.id }, data: { status: "suspended" } });
  check("nor by someone since suspended", [(await jobs.acceptOffer(loser.userId, late)).ok, await views.openOffers({ ...loser, status: "suspended" })], [false, []]);
  await prisma.engineerProfile.update({ where: { id: loser.id }, data: { status: "approved" } });
  await prisma.fieldJobOffer.updateMany({ where: { jobId: late, status: "open" }, data: { expiresAt: new Date(Date.now() - 1000) } });
  check("the daily job tidies up", [await jobs.expireOffers(), await status(late)], [1, "draft"]);
}

console.log("\n  Doing the work");
await post();
check("steps cannot be skipped", (await jobs.moveJob(winner.userId, j1, "in_progress", "")).ok, false);
check("or made by anyone else", (await jobs.moveJob(loser.userId, j1, "en_route", "")).ok, false);
check("a report waits for the visit", (await jobs.submitReport(winner.userId, j1, report)).ok, false);
await jobs.moveJob(winner.userId, j1, "en_route", "");
check("once travelling they cannot simply give it up", (await jobs.giveUpJob(winner.userId, j1, "Changed my mind about it")).ok, false);
await jobs.moveJob(winner.userId, j1, "on_site", "");
check("stopping needs a reason", [(await jobs.moveJob(winner.userId, j1, "on_hold", "no")).ok, (await jobs.moveJob(winner.userId, j1, "on_hold", "The comms room is locked")).ok], [false, true]);
check("and staff hear of it", (await post()).map((m) => [m.to.split("-")[0], m.text.includes("left a message"), m.text.includes("comms room")]), [["admin", true, false]]);
check("pressing twice records it once", [(await jobs.moveJob(winner.userId, j1, "in_progress", "")).ok, (await jobs.moveJob(winner.userId, j1, "in_progress", "")).ok, await prisma.fieldJobEvent.count({ where: { jobId: j1, toStatus: "in_progress" } })], [true, true, 1]);
await jobs.updateSite(admin, j1, { siteAddress: held.siteAddress, contactName: held.contactName, contactPhone: held.contactPhone, instructions: held.instructions, internalNote: "Another staff note" });
check("a staff note is not news to the engineer", (await post()).length, 0);
await jobs.updateSite(admin, j1, { siteAddress: "Unit 10 Hidden Way, Swansea", contactName: null, contactPhone: null, instructions: null, internalNote: null });
check("a new address is, without putting it in the email", (await post()).map((m) => [m.subject.includes("site details changed"), m.text.includes("Unit 10")]), [[true, false]]);
check("a suspended engineer loses the site and the buttons", await (async () => {
  await prisma.engineerProfile.update({ where: { id: winner.id }, data: { status: "suspended" } });
  const shown = JSON.stringify(await views.jobForEngineer({ ...winner, status: "suspended" }, j1));
  const moved = (await jobs.moveJob(winner.userId, j1, "work_done", "")).ok;
  await prisma.engineerProfile.update({ where: { id: winner.id }, data: { status: "approved" } });
  return [/Hidden/.test(shown), moved];
})(), [false, false]);
check("someone holding a job cannot be closed", (await service.changeStatus(admin, winner.id, "archived", "No longer working with us", null)).ok, false);

console.log("\n  Reports and what is owed");
await jobs.moveJob(winner.userId, j1, "work_done", "");
check("an incomplete report is refused", (await jobs.submitReport(winner.userId, j1, { ...report, testing: null })).ok, false);
{
  const r = await Promise.all([jobs.submitReport(winner.userId, j1, report), jobs.submitReport(winner.userId, j1, report)]);
  check("sending twice sends one", [r.filter((x) => x.ok).length, await prisma.fieldJobReport.count({ where: { jobId: j1 } })], [1, 1]);
}
const first = await prisma.fieldJobReport.findFirstOrThrow({ where: { jobId: j1 } });
check("a sent report cannot be rewritten", await refused(() => prisma.fieldJobReport.update({ where: { id: first.id }, data: { workDone: "Something else entirely happened." } }), /report cannot be changed/), true);
check("nothing is owed before it is approved", (await views.workSummary(winner)).monthPence, 0);
check("sending it back needs a reason", [(await jobs.reviewReport(admin, j1, first.id, false, "")).ok, (await jobs.reviewReport(admin, j1, first.id, false, "Please add the serial numbers.")).ok, await status(j1)], [false, true, "rework_required"]);
check("the engineer is told, and reads what to change in the app", [(await post()).filter((m) => m.to.startsWith(winner === ann ? "Ann" : "Bob")).map((m) => [m.subject.includes("needs changes"), m.text.includes("serial numbers")]), JSON.stringify(await views.jobForEngineer(winner, j1)).includes("serial numbers")], [[[true, false]], true]);
await jobs.submitReport(winner.userId, j1, { ...report, equipment: "SN 12345 and SN 12346" });
const second = await prisma.fieldJobReport.findFirstOrThrow({ where: { jobId: j1, version: 2 } });
check("an engineer cannot approve a report", (await jobs.reviewReport({ id: winner.userId, role: "ENGINEER" }, j1, second.id, true, "")).ok, false);
{
  const r = await Promise.all([jobs.reviewReport(admin, j1, second.id, true, ""), jobs.reviewReport(founder, j1, second.id, true, "")]);
  check("approving twice owes it once", [r.filter((x) => x.ok).length, await status(j1), (await prisma.fieldJobEarning.findMany({ where: { jobId: j1 } })).map((e) => [e.payPence, e.travelPence, e.status, e.kind])], [1, "completed", [[15000, 2000, "owed", "job"]]]);
}
check("both versions are kept", (await prisma.fieldJobReport.findMany({ where: { jobId: j1 }, orderBy: { version: "asc" } })).map((r) => r.status), ["returned", "approved"]);
check("the app's figures come from the record", await views.workSummary(winner), { monthPence: 17000, completed: 1, upcoming: 0 });
check("the other engineer's do not change", (await views.workSummary(loser)).monthPence, 0);
check("a finished job shows no site", JSON.stringify(await views.jobForEngineer(winner, j1)).includes("Hidden"), false);
check("and cannot be reopened", [(await jobs.cancelJob(admin, j1, "Changed our minds about it", 0)).ok, await refused(() => prisma.fieldJob.update({ where: { id: j1 }, data: { status: "in_progress" } }), /finished job cannot be reopened/)], [false, true]);

console.log("\n  Payment records");
const owed = await prisma.fieldJobEarning.findFirstOrThrow({ where: { jobId: j1 } });
const today = new Date().toISOString().slice(0, 10);
check("only the founder records a payment", (await jobs.markPaid(admin, owed.id, today, "FP-1001")).ok, false);
check("not a future one, or one with no reference or date", [(await jobs.markPaid(founder, owed.id, "2099-01-01", "FP-1001")).ok, (await jobs.markPaid(founder, owed.id, today, "")).ok, (await jobs.markPaid(founder, owed.id, "2026-02-31", "FP-1001")).ok], [false, false, false]);
check("the amount cannot be altered", await refused(() => prisma.fieldJobEarning.update({ where: { id: owed.id }, data: { payPence: 1 } }), /amount owed cannot be changed/), true);
check("the founder can", [reason(await jobs.markPaid(founder, owed.id, today, "FP-1001")), (await jobs.markPaid(founder, owed.id, today, "FP-1001")).ok, await views.earningTotals(winner)], ["ok", false, { owedPence: 0, paidPence: 17000 }]);
check("and can correct a mistake, with both entries kept", [(await jobs.undoPaid(founder, owed.id, "Wrong engineer was chosen")).ok, await views.earningTotals(winner), await prisma.fieldJobEvent.count({ where: { jobId: j1, kind: { in: ["paid", "payment_corrected"] } } })], [true, { owedPence: 17000, paidPence: 0 }, 2]);

console.log("\n  Ending a job early");
{
  const id = await make({ startsAt: new Date(Date.now() + 400 * HOUR) });
  await jobs.offerJob(admin, id, [ann.id], 24);
  await jobs.acceptOffer(ann.userId, id);
  await jobs.moveJob(ann.userId, id, "en_route", "");
  check("a page opened before anyone accepted cannot skip what is owed", [(await jobs.cancelJob(admin, id, "Customer moved the date", null)).ok, await status(id)], [false, "en_route"]);
  check("nor put it against a different engineer", [(await jobs.releaseJob(admin, id, "Customer moved the date", 5000, bob.id)).ok, await prisma.fieldJobEarning.count({ where: { jobId: id } })], [false, 0]);
  check("more than was agreed is refused, and nothing changes", [(await jobs.releaseJob(admin, id, "Customer moved the date", 17001)).ok, await status(id)], [false, "en_route"]);
  check("taking it back records what is owed", [reason(await jobs.releaseJob(admin, id, "Customer moved the date", 5000)), await status(id), (await prisma.fieldJobEarning.findMany({ where: { jobId: id } })).map((e) => [e.payPence, e.kind])], ["ok", "draft", [[5000, "part"]]]);
  check("they read why in the app", JSON.stringify(await views.jobForEngineer(ann, id)).includes("moved the date"), true);
  check("the engineer no longer has the job", [(await jobs.moveJob(ann.userId, id, "on_site", "")).ok, (await views.jobForEngineer(ann, id))?.view], [false, "offer"]);
  await jobs.offerJob(admin, id, [bob.id], 24);
  await jobs.acceptOffer(bob.userId, id);
  const seen = JSON.stringify(await views.jobForEngineer(bob, id));
  check("the next engineer does not see the last one's history", /moved the date|en_route/.test(seen), false);
  await toReport(bob, id);
  await jobs.submitReport(bob.userId, id, report);
  const r = await prisma.fieldJobReport.findFirstOrThrow({ where: { jobId: id } });
  await jobs.reviewReport(admin, id, r.id, true, "");
  check("and is paid in full for their own work", (await prisma.fieldJobEarning.findMany({ where: { jobId: id }, orderBy: { createdAt: "asc" } })).map((e) => [e.engineerName, e.payPence + e.travelPence]), [["Ann", 5000], ["Bob", 17000]]);
}

console.log("\n  Emails sent late");
{
  await post();
  const id = await make({ startsAt: new Date(Date.now() + 600 * HOUR) });
  const take = async () => {
    await jobs.offerJob(admin, id, [ann.id], 24);
    await jobs.acceptOffer(ann.userId, id);
  };
  await take();
  await post();
  await jobs.releaseJob(admin, id, "The customer moved the date", 0);
  await take();
  check("someone given the job again is not told to stay away", (await post()).filter((m) => m.to.startsWith("Ann")).length, 0);
  await jobs.releaseJob(admin, id, "The customer moved it again", 0);
  check("someone taken off is", (await post()).filter((m) => m.to.startsWith("Ann")).length, 1);
  await jobs.cancelJob(admin, id, "Customer no longer needs it", 0);
  await post();
  await jobs.markPaid(founder, owed.id, today, "FP-3003");
  await jobs.undoPaid(founder, owed.id, "Wrong engineer was chosen");
  check("a payment recorded by mistake is not announced, only the correction", (await post()).filter((m) => m.subject.includes(jobReference(held.number))).map((m) => m.subject.split(": ")[1]), ["payment record corrected"]);
}

console.log("\n  Photos");
const photoJob = await make({ startsAt: new Date(Date.now() + 900 * HOUR) });
{
  const id = photoJob;
  let n = 0;
  const pic = (over = {}) => ({ id: crypto.randomUUID(), storagePath: `${id}/${crypto.randomUUID()}.jpg`, sha256: `${run}-${(n += 1)}`, sizeBytes: 1000, width: 20, height: 10, stage: "before" as const, note: "Cabinet 4", ...over });
  const take = async (who: { id: string; userId: string }) => {
    await jobs.offerJob(admin, id, [who.id], 24);
    await jobs.acceptOffer(who.userId, id);
  };
  const onSite = async (who: { userId: string }) => {
    for (const to of ["en_route", "on_site"]) await jobs.moveJob(who.userId, id, to, "");
  };
  const asEngineer = (who: { userId: string }) => ({ id: who.userId, role: "ENGINEER" as const });
  const gone: string[] = [];
  const bin = async (path: string) => Boolean(gone.push(path));

  await take(bob);
  check("no photos before reaching the site", [(await photos.mayAddPhoto(bob.userId, id)).ok, (await photos.addPhoto(bob.userId, id, pic())).ok], [false, false]);
  await onSite(bob);
  const bobs = pic();
  check("the engineer on site can add one", [(await photos.mayAddPhoto(bob.userId, id)).ok, (await photos.addPhoto(bob.userId, id, bobs)).ok], [true, true]);
  check("nobody else can", [(await photos.addPhoto(ann.userId, id, pic())).ok, (await photos.addPhoto(admin.id, id, pic())).ok], [false, false]);
  check("the same picture sent again is kept once", [await photos.addPhoto(bob.userId, id, { ...pic(), sha256: bobs.sha256 }), await prisma.fieldJobPhoto.count({ where: { jobId: id } })], [{ ok: true, duplicate: true }, 1]);
  check("they and an administrator can see it, nobody else", [
    await photos.photoPathFor(asEngineer(bob), bobs.id), await photos.photoPathFor(admin, bobs.id), await photos.photoPathFor(asEngineer(ann), bobs.id), await photos.photoPathFor(support, bobs.id),
    await photos.photoPathFor({ id: "client", role: "CLIENT" }, bobs.id),
  ], [bobs.storagePath, bobs.storagePath, null, null, null]);
  await prisma.engineerProfile.update({ where: { id: bob.id }, data: { status: "suspended" } });
  check("a suspended engineer can neither see nor add photos", [await photos.photoPathFor(asEngineer(bob), bobs.id), (await photos.addPhoto(bob.userId, id, pic())).ok], [null, false]);
  await prisma.engineerProfile.update({ where: { id: bob.id }, data: { status: "approved" } });

  await jobs.releaseJob(admin, id, "Bob was taken ill on site", 0, bob.id);
  check("someone taken off the job no longer sees it", await photos.photoPathFor(asEngineer(bob), bobs.id), null);
  await take(ann);
  await onSite(ann);
  const mine = async () => {
    const shown = await views.jobForEngineer(ann, id);
    return shown?.view === "mine" ? shown.photos.map((p) => p.id) : null;
  };
  check("and the next engineer is not shown it", [await mine(), await photos.photoPathFor(asEngineer(ann), bobs.id), (await photos.removeMyPhoto(ann.userId, id, bobs.id, bin)).ok], [[], null, false]);

  const full = await Promise.all(Array.from({ length: MAX_PHOTOS + 2 }, () => photos.addPhoto(ann.userId, id, pic())));
  check("no more than the limit, however fast they arrive", [full.filter((r) => r.ok).length, (await mine())?.length], [MAX_PHOTOS, MAX_PHOTOS]);
  const twentieth = await prisma.fieldJobPhoto.findFirstOrThrow({ where: { jobId: id, profileId: ann.id } });
  check("at the limit, one sent twice is still recognised", [(await photos.mayAddPhoto(ann.userId, id)).ok, await photos.addPhoto(ann.userId, id, { ...pic(), sha256: twentieth.sha256 })], [true, { ok: true, duplicate: true }]);
  const [a, b, ...rest] = await prisma.fieldJobPhoto.findMany({ where: { jobId: id, profileId: ann.id }, orderBy: { createdAt: "asc" } });
  check("a file that cannot be deleted keeps its record", [(await photos.removeMyPhoto(ann.userId, id, a.id, async () => false)).ok, (await mine())?.includes(a.id)], [false, true]);
  check("taking one back deletes the file", [(await photos.removeMyPhoto(ann.userId, id, a.id, bin)).ok, gone, (await mine())?.includes(a.id), await photos.photoPathFor(admin, a.id)], [true, [a.storagePath], false, null]);
  for (const p of rest.slice(1)) await photos.removeMyPhoto(ann.userId, id, p.id, bin);

  for (const to of ["in_progress", "work_done"]) await jobs.moveJob(ann.userId, id, to, "");
  check("the report takes their own photos with it", [(await jobs.submitReport(ann.userId, id, report)).ok, await prisma.fieldJobPhoto.count({ where: { jobId: id, reportId: { not: null }, removedAt: null } }), (await prisma.fieldJobPhoto.findUniqueOrThrow({ where: { id: bobs.id } })).reportId], [true, 2, null]);
  check("after that they can add and remove nothing", [(await photos.addPhoto(ann.userId, id, pic())).ok, (await photos.removeMyPhoto(ann.userId, id, b.id, bin)).ok], [false, false]);
  const sent = await prisma.fieldJobReport.findFirstOrThrow({ where: { jobId: id } });
  await jobs.reviewReport(admin, id, sent.id, false, "Please add a photo of the labels.");
  check("if it comes back, what was sent stays and more can be added", [(await photos.removeMyPhoto(ann.userId, id, b.id, bin)).ok, (await photos.addPhoto(ann.userId, id, pic({ stage: "detail" }))).ok], [false, true]);
  await jobs.submitReport(ann.userId, id, report);
  check("and goes with the new version", (await prisma.fieldJobReport.findMany({ where: { jobId: id }, orderBy: { version: "asc" }, select: { _count: { select: { Photo: { where: { removedAt: null } } } } } })).map((r) => r._count.Photo), [2, 1]);

  check("support staff and engineers cannot remove a sent photo", [(await photos.removePhoto(support, id, b.id, "Shows a person clearly", bin)).ok, (await photos.removePhoto(asEngineer(ann), id, b.id, "Shows a person clearly", bin)).ok], [false, false]);
  check("an administrator can, and must say why", [(await photos.removePhoto(admin, id, b.id, "no", bin)).ok, (await photos.removePhoto(admin, id, b.id, "Shows a person clearly", bin)).ok, gone.includes(b.storagePath)], [false, true, true]);
  const after = await prisma.fieldJobPhoto.findUniqueOrThrow({ where: { id: b.id } });
  check("the reason stays and the engineer's note goes", [after.removeReason, after.removedById, after.note], ["Shows a person clearly", admin.id, null]);
  const left = rest[0].id;
  check("the database refuses to alter, move or delete one", [
    await refused(() => prisma.fieldJobPhoto.update({ where: { id: left }, data: { sha256: "x" } }), /photo cannot be changed/),
    await refused(() => prisma.fieldJobPhoto.update({ where: { id: left }, data: { note: "Something else" } }), /photo cannot be changed/),
    await refused(() => prisma.fieldJobPhoto.update({ where: { id: left }, data: { reportId: null } }), /photo cannot be changed/),
    await refused(() => prisma.fieldJobPhoto.update({ where: { id: b.id }, data: { removedAt: null, removedById: null } }), /photo cannot be changed/),
    await refused(() => prisma.fieldJobPhoto.update({ where: { id: left }, data: { removedAt: new Date(), removedById: admin.id } }), /FieldJobPhoto_(reason|note)_check|23514/),
    await refused(() => prisma.fieldJobPhoto.update({ where: { id: left }, data: { removedAt: new Date(), removedById: admin.id, removeReason: "  ", note: null } }), /FieldJobPhoto_reason_check|23514/),
    await refused(() => prisma.fieldJobPhoto.update({ where: { id: left }, data: { removedAt: new Date(), removedById: admin.id, removeReason: "Shows a person" } }), /FieldJobPhoto_note_check|23514/),
    await refused(() => prisma.fieldJobPhoto.update({ where: { id: left }, data: { removeReason: "Shows a person" } }), /FieldJobPhoto_removed_check|23514/),
    await refused(() => prisma.fieldJobPhoto.update({ where: { id: bobs.id }, data: { reportId: first.id } }), /report on its own job/),
    await refused(() => prisma.fieldJobPhoto.create({ data: { ...pic(), jobId: id, engineerName: "Ann", reportId: sent.id } }), /before its report is sent/),
    await refused(() => prisma.fieldJobPhoto.delete({ where: { id: left } }), /photo record cannot be deleted/),
  ], Array(11).fill(true));
  const last = await prisma.fieldJobReport.findFirstOrThrow({ where: { jobId: id, version: 2 } });
  await jobs.reviewReport(admin, id, last.id, true, "");
  const done = await views.jobForEngineer(ann, id);
  check("once the job is over the engineer sees how many, not the pictures", [done?.view === "mine" && done.photos, done?.view === "mine" && done.reports.map((r) => r._count.Photo), await photos.photoPathFor(asEngineer(ann), left), Boolean(await photos.photoPathFor(admin, left))], [[], [1, 1], null, true]);
}

console.log("\n  Expenses");
let bobsClaim = "";
{
  const id = await make({ startsAt: new Date(Date.now() + 1200 * HOUR) });
  const asEngineer = (who: { userId: string }) => ({ id: who.userId, role: "ENGINEER" as const });
  const claim = (over = {}) => ({ category: "parking" as const, amountPence: 1250, spentOn: today, description: "Car park by the site", noReceipt: null, ...over });
  const receipt = () => ({ storagePath: `${id}/${crypto.randomUUID()}.jpg`, sha256: crypto.randomUUID(), sizeBytes: 1000, width: 20, height: 10 });
  const gone: string[] = [];
  const bin = async (path: string) => Boolean(gone.push(path));
  const make1 = async (who: { userId: string }, over = {}, paper: ReturnType<typeof receipt> | null = receipt()) => {
    const claimId = crypto.randomUUID();
    const r = await expenses.claimExpense(who.userId, id, claimId, claim(over), paper);
    return { ...r, id: claimId };
  };

  await jobs.offerJob(admin, id, [ann.id, bob.id], 24);
  check("an offer alone is not enough to claim", [(await expenses.mayClaimExpense(bob.userId, id, crypto.randomUUID(), claim(), true)).ok, (await make1(bob)).ok], [false, false]);
  await jobs.acceptOffer(bob.userId, id);
  await post();
  const paper = receipt();
  const first = await make1(bob, {}, paper);
  bobsClaim = first.id;
  check("the engineer on the job can claim, and nobody else", [first.ok, (await make1(ann)).ok, (await make1({ userId: admin.id })).ok], [true, false, false]);
  check("staff are emailed, without the amount or what it was", (await post()).map((m) => [m.to.split("-")[0], m.subject.split(": ")[1], /12\.50|Car park/.test(m.text)]), [["admin", "Expense claimed", false]]);
  check("the same claim sent again is one claim", [await expenses.claimExpense(bob.userId, id, first.id, claim(), { ...paper, storagePath: "another" }), await prisma.fieldJobExpense.count({ where: { jobId: id } })], [{ ok: true, duplicate: true }, 1]);
  check("but not if it was changed in between, or is someone else's", [(await expenses.claimExpense(bob.userId, id, first.id, claim({ amountPence: 9999 }), paper)).ok, (await prisma.fieldJobExpense.findUniqueOrThrow({ where: { id: first.id } })).amountPence, (await expenses.claimExpense(ann.userId, id, first.id, claim(), paper)).ok], [false, 1250, false]);
  check("no receipt needs a reason", [(await make1(bob, {}, null)).ok, (await make1(bob, { noReceipt: "The machine had no paper" }, null)).ok], [false, true]);
  check("nothing is owed until someone approves it", await prisma.fieldJobEarning.count({ where: { jobId: id } }), 0);

  const shown = await views.jobForEngineer(bob, id);
  check("they see their own claims, not where the file is", [shown?.expenses.claims.length, shown?.expenses.open, JSON.stringify(shown?.expenses).includes(paper.storagePath)], [2, true, false]);
  check("nobody else sees them", (await views.jobForEngineer(ann, id))?.expenses, { open: false, claims: [] });
  check("only they and an administrator can open the receipt", await Promise.all([asEngineer(bob), admin, asEngineer(ann), support, { id: "client", role: "CLIENT" as const }].map((u) => expenses.receiptPathFor(u, first.id))), [paper.storagePath, paper.storagePath, null, null, null]);

  check("support staff and engineers cannot decide", [(await expenses.decideExpense(support, id, first.id, true, "")).ok, (await expenses.decideExpense(asEngineer(bob), id, first.id, true, "")).ok], [false, false]);
  check("nor through a different job", (await expenses.decideExpense(admin, j1, first.id, true, "")).ok, false);
  const twice = await Promise.all([expenses.decideExpense(admin, id, first.id, true, ""), expenses.decideExpense(founder, id, first.id, true, "")]);
  const owedNow = await prisma.fieldJobEarning.findMany({ where: { jobId: id } });
  check("approving twice owes it once, in full", [twice.filter((r) => r.ok).length, owedNow.map((e) => [e.kind, e.payPence, e.travelPence, e.status, e.offerId, e.engineerName])], [1, [["expense", 1250, 0, "owed", null, "Bob"]]]);
  const before = await views.workSummary(bob);
  check("it is owed, but is not counted as earnings", [(await views.myEarnings(bob)).find((e) => e.kind === "expense")?.Expense, before.monthPence === (await prisma.fieldJobEarning.aggregate({ where: { profileId: bob.id, kind: { not: "expense" } }, _sum: { payPence: true, travelPence: true } }).then((s) => (s._sum.payPence ?? 0) + (s._sum.travelPence ?? 0)))], [{ category: "parking" }, true]);

  const second = await make1(bob, { description: "Patch leads from the trade counter", category: "parts" });
  check("refusing needs a reason", [(await expenses.decideExpense(admin, id, second.id, false, "no")).ok, (await expenses.decideExpense(admin, id, second.id, false, "The terms say we supply the parts.")).ok], [false, true]);
  check("the engineer is told, and reads why in the app", [(await post()).filter((m) => m.to.startsWith("Bob")).map((m) => [m.subject.split(": ")[1], /supply the parts|12\.50/.test(m.text)]).sort(), JSON.stringify((await views.jobForEngineer(bob, id))?.expenses).includes("we supply the parts")], [[["expense approved", false], ["expense not approved", false]], true]);
  check("an answered claim cannot be taken back or answered again", [(await expenses.withdrawExpense(bob.userId, id, second.id, bin)).ok, (await expenses.decideExpense(admin, id, second.id, true, "")).ok, gone.length], [false, false, 0]);

  const third = await make1(bob);
  check("someone else cannot withdraw it", (await expenses.withdrawExpense(ann.userId, id, third.id, bin)).ok, false);
  check("a receipt that cannot be deleted keeps the claim", [(await expenses.withdrawExpense(bob.userId, id, third.id, async () => false)).ok, (await prisma.fieldJobExpense.findUniqueOrThrow({ where: { id: third.id } })).status], [false, "claimed"]);
  const race = await Promise.all([expenses.withdrawExpense(bob.userId, id, third.id, bin), expenses.decideExpense(admin, id, third.id, true, "")]);
  const settled = await prisma.fieldJobExpense.findUniqueOrThrow({ where: { id: third.id } });
  check("withdrawn and approved at once: only one happens", [race.filter((r) => r.ok).length, settled.status === "withdrawn" ? gone.length === 1 && !settled.earningId : gone.length === 0 && Boolean(settled.earningId)], [1, true]);
  const fourth = await make1(bob);
  await expenses.withdrawExpense(bob.userId, id, fourth.id, bin);
  check("a withdrawn receipt cannot be opened", await expenses.receiptPathFor(admin, fourth.id), null);

  const had = await prisma.fieldJobExpense.count({ where: { jobId: id, profileId: bob.id, status: "claimed" } });
  const many = await Promise.all(Array.from({ length: MAX_OPEN_EXPENSES + 2 }, () => make1(bob)));
  check("no more than the limit waiting, however fast they arrive", many.filter((r) => r.ok).length, MAX_OPEN_EXPENSES - had);
  const ask = (claimId: string, over = {}, paper = true) => expenses.mayClaimExpense(bob.userId, id, claimId, claim(over), paper);
  check("all of that is checked before a receipt is stored, and one sent again is not refused", [(await ask(crypto.randomUUID())).ok, (await ask(many.find((m) => m.ok)!.id)).ok], [false, true]);
  for (const m of many.slice(1)) if (m.ok) await expenses.withdrawExpense(bob.userId, id, m.id, bin);

  check("so is everything else that can be", [(await ask(crypto.randomUUID())).ok, (await ask(crypto.randomUUID(), { description: "x" })).ok, (await ask(crypto.randomUUID(), {}, false)).ok], [true, false, false]);
  const listed = async (who: typeof bob) => (await views.leftJobs(who)).filter((j) => j.id === id).map((j) => ["status" in j, "payPence" in j]);
  check("a job they have is not among those they left", await listed(bob), []);
  await jobs.releaseJob(admin, id, "The customer moved the date", 0);
  check("once taken off it they can still find it, without its status or pay, and nobody else can", [await listed(bob), await listed(ann)], [[[false, false]], []]);
  check("someone taken off the job can still claim what they spent", [(await views.jobForEngineer(bob, id))?.view, (await views.jobForEngineer(bob, id))?.expenses.open, (await make1(bob, { description: "Train fare already booked", category: "travel" })).ok], ["offer", true, true]);
  await jobs.offerJob(admin, id, [bob.id], 24);
  const again = [await listed(bob), (await views.openOffers(bob)).some((o) => o.Job.id === id)];
  await jobs.withdrawOffers(admin, id);
  check("one offered to them again is with their offers, and comes back if that ends", [again, await listed(bob)], [[[], true], [[false, false]]]);
  await prisma.engineerProfile.update({ where: { id: bob.id }, data: { status: "suspended" } });
  check("a suspended engineer cannot claim or open receipts, and still sees the claims", [(await make1(bob)).ok, await expenses.receiptPathFor(asEngineer(bob), first.id), (await views.jobForEngineer({ ...bob, status: "suspended" }, id))?.expenses.open, Boolean((await views.jobForEngineer({ ...bob, status: "suspended" }, id))?.expenses.claims.length)], [false, null, false, true]);
  await prisma.engineerProfile.update({ where: { id: bob.id }, data: { status: "approved" } });
  await jobs.cancelJob(admin, id, "Customer no longer needs it", 0);
  check("and after it is cancelled", (await make1(bob, { description: "Hotel could not be refunded", category: "stay" })).ok, true);

  const left = await prisma.fieldJobExpense.findFirstOrThrow({ where: { jobId: id, status: "claimed" } });
  const row = { id: crypto.randomUUID(), jobId: id, profileId: bob.id, engineerName: "Bob", category: "other", amountPence: 100, spentOn: new Date(today), description: "Something", noReceipt: "Lost it on the way" };
  const other = await prisma.fieldJobEarning.findFirstOrThrow({ where: { jobId: id, kind: "expense" } });
  const answer = { reviewedById: admin.id, reviewedAt: new Date() };
  check("the database refuses to alter, skip a step or delete one", [
    await refused(() => prisma.fieldJobExpense.update({ where: { id: left.id }, data: { amountPence: 1 } }), /claim cannot be changed/),
    await refused(() => prisma.fieldJobExpense.update({ where: { id: first.id }, data: { status: "withdrawn", earningId: null, reviewedById: null, reviewedAt: null } }), /claim cannot be changed/),
    await refused(() => prisma.fieldJobExpense.update({ where: { id: left.id }, data: { status: "approved", ...answer } }), /FieldJobExpense_earning_check|23514/),
    await refused(() => prisma.fieldJobExpense.update({ where: { id: left.id }, data: { status: "approved", ...answer, earningId: owed.id } }), /owed in full/),
    await refused(() => prisma.fieldJobExpense.update({ where: { id: left.id }, data: { status: "approved", reviewedById: admin.id, earningId: other.id } }), /FieldJobExpense_reviewed_check|23514|FieldJobExpense_earningId_key|owed in full/),
    await refused(() => prisma.fieldJobExpense.update({ where: { id: left.id }, data: { status: "refused", ...answer, reviewNote: " " } }), /FieldJobExpense_refused_check|23514/),
    await refused(() => prisma.fieldJobExpense.create({ data: { ...row, status: "refused" } }), /starts as a claim/),
    await refused(() => prisma.fieldJobExpense.create({ data: { ...row, noReceipt: null } }), /FieldJobExpense_receipt_check|23514/),
    await refused(() => prisma.fieldJobExpense.create({ data: { ...row, amountPence: 0 } }), /FieldJobExpense_amount_check|23514/),
    await refused(() => prisma.fieldJobExpense.delete({ where: { id: left.id } }), /cannot be deleted/),
    await refused(() => prisma.fieldJobEarning.create({ data: { id: crypto.randomUUID(), jobId: id, profileId: bob.id, engineerName: "Bob", kind: "expense", payPence: 1, travelPence: 5, createdById: admin.id } }), /FieldJobEarning_kind_check|23514/),
  ], Array(11).fill(true));
}

console.log("\n  Phone notifications");
{
  await post();
  const ec = crypto.createECDH("prime256v1");
  ec.generateKeys();
  const auth = crypto.randomBytes(16);
  const phone = (n: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${run}-${n}`, p256dh: ec.getPublicKey("base64url"), auth: auth.toString("base64url") });
  const session = async (userId: string, over = {}) => (await prisma.userSession.create({ data: { id: crypto.randomUUID(), userId, expiresAt: new Date(Date.now() + HOUR), ...over } })).id;
  const buzz: { to: string; title: string; body: string; path: string }[] = [];
  let status = 201;
  const ring = async (d: { endpoint: string }, m: { title: string; body: string; path: string }) => (buzz.push({ to: d.endpoint.split(`${run}-`)[1], ...m }), status);
  const go = async () => {
    buzz.length = 0;
    inbox = [];
    await drainOutbox({ send: deliver, push: ring, limit: 200 });
    return buzz.map((b) => b.to).sort();
  };
  const offer = async () => {
    const id = await make({ startsAt: new Date(Date.now() + (2000 + Math.floor(Math.random() * 5000)) * HOUR) });
    await jobs.offerJob(admin, id, [ann.id], 24);
    return id;
  };

  const s1 = await session(ann.userId);
  check("cannot be turned on until our keys are set up", (await push.savePushDevice(ann.userId, s1, phone("a1"))).ok, false);
  const keys = generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.VAPID_PRIVATE_KEY = keys.privateKey;
  await offer();
  check("without a phone there is an email and no notification", [await go(), inbox.length], [[], 1]);
  check("an address that is not a browser's push service is refused", [(await push.savePushDevice(ann.userId, s1, { ...phone("x"), endpoint: "https://169.254.169.254/latest" })).ok, (await push.savePushDevice(ann.userId, s1, { ...phone("x"), auth: "short" })).ok], [false, false]);
  check("a phone can be turned on", [(await push.savePushDevice(ann.userId, s1, phone("a1"))).ok, await push.pushOnHere(s1)], [true, true]);
  const j = await offer();
  check("an offer goes to the phone and by email", [await go(), inbox.length, buzz[0]?.path], [["a1"], 1, `/engineer-app/jobs/${j}`]);
  check("with no place, title, customer or pay on the lock screen", /Swansea|SA1|switch|Secret|£|150/i.test(`${buzz[0]?.title} ${buzz[0]?.body}`), false);
  check("once", await go(), []);
  await offer();
  buzz.length = 0;
  const alone = await drainOutbox({ push: ring });
  const held = await prisma.outboxEmail.count({ where: { kind: "job_offer", status: "pending", userId: ann.userId } });
  check("it does not wait for email to be working, and the email is kept", [alone.sent, buzz.length, held], [1, 1, 1]);
  await offer();
  inbox = [];
  await drainOutbox({ send: deliver, push: ring, limit: 1 });
  check("or behind emails that were due before it", [buzz.length, inbox.length], [2, 0]);
  await go();

  const prefsOff = await service.savePushPrefs(ann.userId, []);
  await offer();
  check("turning a notification category off stops the phone notification but not the email", [prefsOff.ok, await go(), inbox.length], [true, [], 1]);
  await service.savePushPrefs(ann.userId, ["job_offer", "job_update", "status_update", "message", "invoice_update"]);

  const s2 = await session(ann.userId);
  await push.savePushDevice(ann.userId, s2, phone("a2"));
  await offer();
  check("every phone they turned on", await go(), ["a1", "a2"]);
  await push.savePushDevice(ann.userId, s2, phone("a3"));
  await offer();
  check("a browser with a new address replaces its old one", await go(), ["a1", "a3"]);
  await prisma.userSession.update({ where: { id: s2 }, data: { revokedAt: new Date(), revokedReason: "signed_out" } });
  await offer();
  check("signing out stops it on that phone only", await go(), ["a1"]);
  await prisma.userSession.update({ where: { id: s1 }, data: { expiresAt: new Date(Date.now() - HOUR) } });
  await offer();
  check("being signed out by time does not", await go(), ["a1"]);

  const old = await session(ann.userId);
  await push.savePushDevice(ann.userId, old, phone("old"));
  await prisma.userSession.update({ where: { id: old }, data: { revokedAt: new Date(), revokedReason: "signed_out" } });
  const ten: string[] = [];
  for (let i = 0; i < 9; i += 1) {
    ten.push(await session(ann.userId));
    await push.savePushDevice(ann.userId, ten[i], phone(`t${i}`));
  }
  const kept = async () => (await prisma.engineerPushDevice.findMany({ where: { userId: ann.userId } })).map((d) => d.endpoint.split(`${run}-`)[1]).sort();
  check("a signed-out phone does not use up one of the ten", (await kept()).join(" "), "a1 t0 t1 t2 t3 t4 t5 t6 t7 t8");
  await push.savePushDevice(ann.userId, s1, phone("a1"));
  const eleventh = await session(ann.userId);
  await push.savePushDevice(ann.userId, eleventh, phone("t9"));
  check("and the one dropped is the one longest out of use", (await kept()).join(" "), "a1 t1 t2 t3 t4 t5 t6 t7 t8 t9");
  for (const one of [...ten, eleventh]) await push.forgetPushOnSignOut(one);
  check("signing out in the app forgets the address", await kept(), ["a1"]);

  const late = await offer();
  await jobs.withdrawOffers(admin, late);
  check("an offer that has gone is not announced", [await go(), inbox.length], [[], 0]);
  await offer();
  await prisma.outboxEmail.updateMany({ where: { kind: "push_job_offer", status: "pending" }, data: { dueAt: new Date(Date.now() - 25 * HOUR) } });
  check("nor is yesterday's news, though the email goes", [await go(), inbox.length], [[], 1]);

  status = 500;
  await offer();
  await go();
  status = 201;
  check("a refusal is recorded and not tried again, and the email still goes", [inbox.length, await go(), await prisma.outboxEmail.count({ where: { userId: ann.userId, kind: "push_job_offer", status: "failed" } })], [1, [], 1]);
  status = 410;
  await offer();
  await go();
  status = 201;
  check("a phone that turned them off is forgotten", await prisma.engineerPushDevice.count({ where: { endpoint: phone("a1").endpoint } }), 0);

  const s3 = await session(bob.userId);
  await push.savePushDevice(ann.userId, s1, phone("shared"));
  await push.savePushDevice(bob.userId, s3, phone("shared"));
  await offer();
  check("a shared browser belongs to whoever asked last", await go(), []);
  await push.removePushDevice(ann.userId, s1, phone("shared").endpoint);
  check("and only they can turn it off", await push.pushOnHere(s3), true);
  await push.removePushDevice(bob.userId, s3, null);
  check("which they can", await push.pushOnHere(s3), false);

  // What really leaves for the phone, with the last step, the internet, left out.
  await push.savePushDevice(ann.userId, s1, phone("real"));
  const real = https.request;
  let answer = 201;
  let details = { host: "", headers: {} as Record<string, string>, body: Buffer.alloc(0) };
  https.request = ((options: { hostname: string; headers: Record<string, string> }, reply: (r: EventEmitter) => void) => {
    const request = Object.assign(new EventEmitter(), {
      write: (body: Buffer) => void (details = { host: options.hostname, headers: options.headers, body: Buffer.from(body) }),
      setTimeout: () => {},
      destroy: () => {},
      end: () => {
        const response = Object.assign(new EventEmitter(), { statusCode: answer, headers: {} });
        reply(response);
        response.emit("end");
      },
    });
    return request;
  }) as unknown as typeof https.request;
  const message = { title: "New job offer", body: "Open the app.", path: "/engineer-app/jobs/1" };
  check("it goes to the phone's own service", [await push.pushTo(ann.userId, message), details.host], [{ sent: 1, failed: 0 }, "fcm.googleapis.com"]);
  const ece = createRequire(import.meta.url)("http_ece") as { decrypt: (b: Buffer, o: object) => Buffer };
  check("only that phone can read it", [details.body.includes("job offer"), JSON.parse(ece.decrypt(details.body, { version: "aes128gcm", privateKey: ec, authSecret: auth.toString("base64url") }).toString())], [false, message]);
  const [, token, k] = /^vapid t=([^,]+), k=(.+)$/.exec(details.headers.Authorization) ?? [];
  const [head, claims, signature] = token.split(".");
  const raw = Buffer.from(keys.publicKey, "base64url");
  const publicKey = crypto.createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") } });
  check("and it is signed with our key, for that service", [k, crypto.verify("sha256", Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url")), JSON.parse(Buffer.from(claims, "base64url").toString()).aud], [keys.publicKey, true, "https://fcm.googleapis.com"]);
  answer = 410;
  check("a real refusal is understood too", [await push.pushTo(ann.userId, message), await push.pushOnHere(s1)], [{ sent: 0, failed: 0 }, false]);
  https.request = real;
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  await prisma.userSession.delete({ where: { id: s3 } });
}

console.log("\n  Messages");
{
  const say = (body: string, urgent = false) => ({ id: crypto.randomUUID(), body, urgent });
  const eve = await engineer("Eve");
  const fay = await engineer("Fay");
  const job = await make({ startsAt: new Date(Date.now() + 6000 * HOUR) });
  const convo = (who: { id: string }, jobId: string | null) => prisma.engineerConversation.findFirstOrThrow({ where: { profileId: who.id, jobId } });
  await post();

  check("nobody can ask about a job they were not offered", [reason(await messages.writeToUs(eve.userId, job, say("Is there parking?"))), await messages.threadForEngineer(eve, job)], ["That job could not be found.", null]);
  await jobs.offerJob(admin, job, [eve.id, fay.id], 24);
  await post();
  const first = say("Is there parking?");
  check("an engineer can ask before answering an offer", [await messages.writeToUs(eve.userId, job, first), await messages.writeToUs(eve.userId, job, first)], [{ ok: true }, { ok: true }]);
  check("pressing Send twice makes one message", (await messages.threadForEngineer(eve, job))!.messages.map((m) => [m.body, m.fromStaff]), [["Is there parking?", false]]);
  check("an id used by someone else is refused", [(await messages.writeToUs(fay.userId, job, { ...first, body: "Mine" })).ok, (await messages.writeToUs(fay.userId, null, first)).ok], [false, false]);
  check("one email to whoever created the job, without the words", (await post()).map((m) => [m.to === `${admin.id}@example.com`, /parking/i.test(m.subject + m.text), /Eve/.test(m.subject), m.text.includes(`/admin/field-services/messages/${eve.id}?job=${job}`)]), [[true, false, true, true]]);
  await messages.writeToUs(eve.userId, job, say("And a lift?"));
  check("no second email while the first is unread", (await post()).length, 0);
  check("another engineer sees none of it", [(await messages.threadForEngineer(fay, job))!.messages.length, (await messages.myConversations(fay)).length], [0, 0]);

  const staffView = (await messages.threadForStaff(eve.id, job))!;
  check("it waits for us", [Boolean(staffView.conversation!.waitingSince), await messages.staffHaveRead(admin, staffView.messages[1].id), Boolean((await convo(eve, job)).waitingSince)], [true, 2, true]);
  check("support staff cannot read or write", [await messages.staffHaveRead(support, staffView.messages[1].id), reason(await messages.writeToEngineer(support, eve.id, job, say("Yes"))), reason(await messages.noReplyNeeded(support, staffView.conversation!.id, staffView.messages[1].id))], [0, "Only an administrator can answer engineers.", "Only an administrator can answer engineers."]);
  const stale = staffView.messages[1].id;
  await messages.writeToUs(eve.userId, job, say("Or stairs?"));
  check("no reply needed is refused when something newer came", (await messages.noReplyNeeded(admin, staffView.conversation!.id, stale)).ok, false);
  await post();

  const leaky = await Promise.all(["It is for Secret Customer Ltd.", "The address is Unit 9 Hidden Way", "Ask for delyth morgan", "Ring 01792000000"].map((b) => messages.writeToEngineer(admin, eve.id, job, say(b))));
  check("the customer and site cannot be given away before they accept", leaky.map((r) => r.ok), [false, false, false, false]);
  const answer = say("Yes, behind the building.");
  check("we answer", [await messages.writeToEngineer(admin, eve.id, job, answer), (await convo(eve, job)).waitingSince], [{ ok: true }, null]);
  check("the engineer is emailed without the words or our name", (await post()).map((m) => [m.to.startsWith("Eve-"), /behind/.test(m.subject + m.text), m.text.includes(admin.id), m.text.includes(`/engineer-app/messages/${job}`)]), [[true, false, false, true]]);
  const mine = (await messages.threadForEngineer(eve, job))!;
  check("and is not told which of us wrote", JSON.stringify(mine).includes(admin.id), false);
  check("we are told our own", (await messages.threadForStaff(eve.id, job))!.messages.at(-1)!.author, admin.id);
  check("unread until they see it, and only they can mark it", [await messages.unreadForEngineer(eve.id, true), await messages.engineerHasRead(fay.userId, answer.id), await messages.engineerHasRead(eve.userId, answer.id), await messages.engineerHasRead(eve.userId, answer.id), await messages.unreadAboutJob(eve, job)], [1, 0, 1, 0, 0]);
  const quick = say("One more thing.");
  await messages.writeToEngineer(admin, eve.id, job, quick);
  await messages.engineerHasRead(eve.userId, quick.id);
  check("a message already read in the app is not emailed", (await post()).length, 0);
  const seen = say("Seen one"), later = say("Later one");
  await messages.writeToEngineer(admin, eve.id, job, seen);
  await messages.writeToEngineer(admin, eve.id, job, later);
  await messages.engineerHasRead(eve.userId, seen.id);
  check("only what was on screen is marked as read", (await prisma.engineerMessage.findUniqueOrThrow({ where: { id: later.id } })).readAt, null);
  await messages.engineerHasRead(eve.userId, later.id);
  await post();

  await messages.writeToUs(eve.userId, job, say("Hurry", true));
  check("only someone with the job can mark a message urgent", (await convo(eve, job)).urgent, false);
  await jobs.acceptOffer(eve.userId, job);
  await messages.noReplyNeeded(admin, (await convo(eve, job)).id, (await messages.threadForStaff(eve.id, job))!.messages.at(-1)!.id);
  check("a thank you can be taken off the list", (await convo(eve, job)).waitingSince, null);
  await post();
  check("someone who missed the job can read but not write", [(await messages.threadForEngineer(fay, job))!.open, (await messages.writeToUs(fay.userId, job, say("Still going?"))).ok, (await messages.writeToEngineer(admin, fay.id, job, say("Sorry"))).ok], [false, false, false]);
  check("once it is theirs the site can be mentioned", (await messages.writeToEngineer(admin, eve.id, job, say("Unit 9 Hidden Way has a side gate."))).ok, true);
  await post();
  await messages.writeToUs(eve.userId, job, say("Locked out", true));
  const admins = await prisma.user.count({ where: { active: true, role: { in: ["ADMIN", "SUPER_ADMIN"] } } });
  const urgentMail = await post();
  check("an urgent one tells every administrator", [urgentMail.length === admins, urgentMail.every((m) => m.subject.startsWith("Urgent: ")), (await messages.staffConversations("waiting", "")).some((c) => c.jobId === job && c.urgent)], [true, true, true]);
  check("we can find it by name, words and reference", await Promise.all(["eve", "locked OUT", jobReference((await prisma.fieldJob.findUniqueOrThrow({ where: { id: job } })).number), "zzzz"].map(async (q) => (await messages.staffConversations("all", q)).some((c) => c.jobId === job))), [true, true, true, false]);

  const at = new Date(Date.now() - 1000);
  const { id: thread } = await convo(eve, job);
  const old = Array.from({ length: 250 }, (_, i) => ({ id: crypto.randomUUID(), conversationId: thread, fromStaff: true, authorId: admin.id, body: `Old ${i}`, createdAt: i < 120 ? new Date(at.getTime() - 100 * 24 * HOUR) : new Date(at.getTime() - 99 * 24 * HOUR) }));
  await prisma.engineerMessage.createMany({ data: old });
  const pages: string[][] = [];
  for (let before: string | undefined, more = true; more && pages.length < 9; before = pages.at(-1)![0]) {
    const page = (await messages.threadForEngineer(eve, job, before))!;
    pages.push(page.messages.map((m) => m.id));
    more = page.more;
  }
  const total = await prisma.engineerMessage.count({ where: { conversationId: thread } });
  check("every message can be reached, once, even those sent together", [pages.flat().length, new Set(pages.flat()).size, pages.length], [total, total, Math.ceil(total / 100)]);
  check("another conversation's message does not move the page", (await messages.threadForEngineer(eve, job, crypto.randomUUID()))!.earlier, false);
  const [a, b] = old.slice(0, 120).map((m) => m.id).sort();
  await messages.engineerHasRead(eve.userId, a);
  check("of two sent together, only the one shown is read", (await prisma.engineerMessage.findUniqueOrThrow({ where: { id: b } })).readAt, null);

  // Both first messages at once must share one conversation.
  const both = await Promise.all([messages.writeToUs(fay.userId, null, say("Hello")), messages.writeToEngineer(founder, fay.id, null, say("Hello to you"))]);
  check("two first messages at once share one general conversation", [both.map((r) => r.ok), await prisma.engineerConversation.count({ where: { profileId: fay.id, jobId: null } })], [[true, true], 1]);
  check("the database allows only one", await refused(() => prisma.engineerConversation.create({ data: { id: crypto.randomUUID(), profileId: fay.id, engineerName: "Fay" } }), /23505|unique/i), true);
  await post();
  await messages.staffHaveRead(founder, (await messages.threadForStaff(fay.id, null))!.messages.at(-1)!.id);
  await messages.writeToUs(fay.userId, null, say("About my insurance"));
  check("in general, whoever wrote last is told", (await post()).map((m) => m.to), [`${founder.id}@example.com`]);

  const ended = await make({ startsAt: new Date(Date.now() + 6500 * HOUR) });
  await jobs.offerJob(admin, ended, [eve.id], 24);
  await messages.writeToEngineer(admin, eve.id, ended, say("Can you bring a ladder?"));
  await jobs.withdrawOffers(admin, ended);
  check("no email about a conversation that has closed since", (await post()).filter((m) => m.subject.includes("new message")).length, 0);

  await prisma.engineerProfile.update({ where: { id: eve.id }, data: { status: "suspended" } });
  const out = { ...eve, status: "suspended" };
  check("a suspended engineer loses the job's messages but can still write in general", [await messages.threadForEngineer(out, job), (await messages.myConversations(out)).length, (await messages.writeToUs(eve.userId, job, say("Why?"))).ok, (await messages.writeToUs(eve.userId, null, say("Why?"))).ok], [null, 0, false, true]);
  check("and we are told to use the general one", (await messages.writeToEngineer(admin, eve.id, job, say("Hi"))).ok, false);
  await prisma.engineerProfile.update({ where: { id: eve.id }, data: { status: "approved" } });
  await prisma.user.update({ where: { id: fay.userId }, data: { active: false } });
  check("a closed account can neither write nor be written to", [(await messages.writeToUs(fay.userId, null, say("Hi"))).ok, (await messages.writeToEngineer(admin, fay.id, null, say("Hi"))).ok], [false, false]);
  check("empty and over-long messages are refused", [(await messages.writeToUs(eve.userId, null, say("  "))).ok, (await messages.writeToUs(eve.userId, null, say("x".repeat(2001)))).ok, (await messages.writeToUs(eve.userId, null, say("x".repeat(2000)))).ok], [false, false, true]);

  check("what was said cannot be altered, unread or deleted", [
    await refused(() => prisma.engineerMessage.update({ where: { id: first.id }, data: { body: "Changed" } }), /cannot be changed/),
    await refused(() => prisma.engineerMessage.update({ where: { id: answer.id }, data: { readAt: null } }), /cannot be changed/),
    await refused(() => prisma.engineerMessage.delete({ where: { id: first.id } }), /cannot be deleted/),
    await refused(() => prisma.engineerConversation.deleteMany({ where: { profileId: eve.id } }), /cannot be deleted/),
    await refused(() => prisma.engineerConversation.updateMany({ where: { profileId: fay.id }, data: { profileId: eve.id } }), /cannot be moved/),
  ], [true, true, true, true, true]);
  await prisma.user.delete({ where: { id: fay.userId } });
  check("deleting an account takes its general messages with it", [await prisma.engineerConversation.count({ where: { profileId: fay.id } }), await prisma.engineerMessage.count({ where: { authorId: fay.userId } })], [0, 0]);
  check("the audit log says one was sent, not what", [await prisma.auditLog.count({ where: { action: "engineer_message.sent" } }) > 0, /gate|behind|Hello/.test(JSON.stringify(await prisma.auditLog.findMany({ where: { action: { startsWith: "engineer_message." } }, select: { metadata: true } })))], [true, false]);
  process.env.FIELD_SERVICES_ENABLED = "false";
  check("switched off, engineers cannot write", (await messages.writeToUs(eve.userId, null, say("Hi"))).ok, false);
  process.env.FIELD_SERVICES_ENABLED = "true";
  await post();

  const gus = await engineer("Gus");
  const gusJob = await make({ startsAt: new Date(Date.now() + 6200 * HOUR) });
  await jobs.offerJob(admin, gusJob, [gus.id], 24);
  await messages.writeToUs(gus.userId, gusJob, say("Gus has a question"));
  await messages.writeToEngineer(admin, gus.id, gusJob, say("Gus answer"));
  await messages.writeToUs(gus.userId, gusJob, say("Gus waits for a reply"));
  await messages.writeToUs(gus.userId, null, say("Gus general"));
  const keptThread = await convo(gus, gusJob);
  const heldJobMessages = await prisma.engineerMessage.count({ where: { conversationId: keptThread.id } });
  const heldGusJobMessages = await prisma.engineerMessage.count({ where: { authorId: gus.userId, Conversation: { jobId: { not: null } } } });
  const generalThreads = (await prisma.engineerConversation.findMany({ where: { profileId: gus.id, jobId: null }, select: { id: true } })).map((c) => c.id);
  await prisma.user.delete({ where: { id: gus.userId } });
  const keptRow = await prisma.engineerConversation.findUniqueOrThrow({ where: { id: keptThread.id } });
  check("deleting an account keeps job messages with the job record and drops the general conversation", [
    keptRow.profileId, keptRow.waitingSince, keptRow.urgent, keptRow.engineerName,
    await prisma.engineerMessage.count({ where: { conversationId: keptThread.id } }),
    await prisma.engineerMessage.count({ where: { authorId: gus.userId } }),
    await prisma.engineerConversation.count({ where: { id: { in: generalThreads } } }),
    await prisma.engineerConversation.count({ where: { profileId: null, jobId: null } }),
  ], [null, null, false, "Gus", heldJobMessages, heldGusJobMessages, 0, 0]);
  const foundKept = await messages.staffConversations("all", "Gus answer");
  check("staff can still find a kept job conversation with the engineer's name after the account is gone", [foundKept.length, foundKept[0]?.Profile ?? null, foundKept[0]?.engineerName ?? "", foundKept[0]?.jobId ?? ""], [1, null, "Gus", gusJob]);
  check("a kept job conversation cannot be deleted or have its engineer name changed", [
    await refused(() => prisma.engineerConversation.delete({ where: { id: keptThread.id } }), /job conversation cannot be deleted/),
    await refused(() => prisma.engineerConversation.update({ where: { id: keptThread.id }, data: { engineerName: "Someone else" } }), /cannot be moved/),
  ], [true, true]);
}

console.log("\n  Invoices");
{
  const dan = await engineer("Dylan");
  const eve = await engineer("Esyllt");
  const asEngineer = (who: { userId: string }) => ({ id: who.userId, role: "ENGINEER" as const });
  /** A job done by Dylan and approved, and what is owed for it. */
  const done = async (over = {}) => {
    const id = await make({ startsAt: new Date(Date.now() + (12_000 + Math.random() * 90_000) * HOUR), ...over });
    for (const r of [await jobs.offerJob(admin, id, [dan.id], 24), await jobs.acceptOffer(dan.userId, id)]) if (!r.ok) throw new Error(r.reason);
    await toReport(dan, id);
    await jobs.submitReport(dan.userId, id, report);
    const { id: reportId } = await prisma.fieldJobReport.findFirstOrThrow({ where: { jobId: id } });
    const r = await jobs.reviewReport(admin, id, reportId, true, "");
    if (!r.ok) throw new Error(r.reason);
    return (await prisma.fieldJobEarning.findFirstOrThrow({ where: { jobId: id } })).id;
  };
  const bill = (earningIds: string[], over = {}) => ({ id: crypto.randomUUID(), earningIds, number: "INV-1", fromName: "Dan Networks", fromAddress: "2 Test Road\nTestham", vatNumber: null as string | null, ...over });
  const at = (id: string) => prisma.engineerInvoice.findUniqueOrThrow({ where: { id } });
  const owing = async (id: string) => (await prisma.fieldJobEarning.findUniqueOrThrow({ where: { id } })).status;
  const [a, b, c] = [await done(), await done({ payPence: 10001, travelPence: 0 }), await done()];

  // An approved expense, which never goes on an invoice.
  const spent = crypto.randomUUID();
  const { jobId: jobA } = await prisma.fieldJobEarning.findUniqueOrThrow({ where: { id: a } });
  await expenses.claimExpense(dan.userId, jobA, spent, { category: "parking", amountPence: 700, spentOn: today, description: "Station car park", noReceipt: "The machine had no paper" }, null);
  await expenses.decideExpense(admin, jobA, spent, true, "");
  const { earningId: expenseOwed } = await prisma.fieldJobExpense.findUniqueOrThrow({ where: { id: spent } });
  await post();

  const desk = await invoices.invoiceDesk(dan.id);
  check("the form lists the work owed, and not the expense", [desk.closed, desk.ready?.map((e) => e.id).sort(), desk.start?.number, desk.total], [null, [a, b, c].sort(), "INV-001", { jobs: 3, pence: 44001 }]);
  delete process.env.FIELD_SERVICES_INVOICE_ADDRESS;
  check("without our address there is no form, and one cannot be sent anyway", [typeof (await invoices.invoiceDesk(dan.id)).closed, (await invoices.sendInvoice(dan.userId, bill([a]))).ok], ["string", false]);
  process.env.FIELD_SERVICES_INVOICE_ADDRESS = "1 Test Street, Testham, TE1 1ST";
  await prisma.engineerProfile.update({ where: { id: dan.id }, data: { engagementClass: "employee" } });
  const told = (await invoices.invoiceDesk(dan.id)).closed;
  check("nor by someone recorded as an employee, who is not told that", [(await invoices.sendInvoice(dan.userId, bill([a]))).ok, /employ|class/i.test(told ?? "employ")], [false, false]);
  await prisma.engineerProfile.update({ where: { id: dan.id }, data: { engagementClass: "subcontract_company" } });

  check("nobody can invoice for someone else's work, an expense or nothing", [(await invoices.sendInvoice(eve.userId, bill([a]))).ok, (await invoices.sendInvoice(dan.userId, bill([a, expenseOwed!]))).ok, (await invoices.sendInvoice(dan.userId, bill([]))).ok, (await invoices.sendInvoice(dan.userId, bill([crypto.randomUUID()]))).ok, await prisma.engineerInvoice.count({ where: { profileId: { in: [dan.id, eve.id] } } })], [false, false, false, false, 0]);

  const first = bill([a, b], { vatNumber: "123 4567 89" });
  const sent = await Promise.all([invoices.sendInvoice(dan.userId, first), invoices.sendInvoice(dan.userId, first)]);
  const made = await at(first.id);
  check("sent twice at once it is one invoice", [sent.map(reason), await prisma.engineerInvoice.count({ where: { profileId: dan.id } })], [["ok", "ok"], 1]);
  check("the amounts are ours, with VAT on top to the nearest penny", [made.netPence, made.vatPence, made.totalPence, made.vatNumber, made.billTo], [27001, 5400, 32401, "GB123456789", "CYVRIX LIMITED\n1 Test Street\nTestham\nTE1 1ST"]);
  check("sent again but changed, the first one stands", [(await invoices.sendInvoice(dan.userId, { ...first, fromName: "Someone Else" })).ok, (await at(first.id)).fromName], [false, "Dan Networks"]);
  check("each administrator is emailed once, without the amount", (await post()).map((m) => [m.to.split("-")[0], m.subject, /324\.01|270\.01|£/.test(m.text)]).sort(), [["admin", "Invoice INV-1 from Dylan", false], ["founder", "Invoice INV-1 from Dylan", false]]);
  check("the same work cannot be invoiced twice, nor a number used twice", [(await invoices.sendInvoice(dan.userId, bill([b, c], { number: "INV-2" }))).ok, reason(await invoices.sendInvoice(dan.userId, bill([c], { number: "inv-1" })))], [false, "You have already sent us an invoice numbered inv-1. Each one needs its own number."]);
  const both = await Promise.all([1, 2, 3].map((n) => invoices.sendInvoice(dan.userId, bill([c], { number: `RACE-${n}` }))));
  check("however fast they arrive", [both.filter((r) => r.ok).length, await prisma.engineerInvoiceLine.count({ where: { earningId: c, live: true } })], [1, 1]);
  check("another engineer may use the same number, and sees only their own", [await prisma.engineerInvoice.count({ where: { profileId: eve.id } }), await invoices.invoiceForEngineer(eve.id, first.id), (await invoices.myInvoices(eve.id)).length, (await invoices.invoiceForEngineer(dan.id, first.id))?.number], [0, null, 0, "INV-1"]);
  const seen = JSON.stringify(await invoices.invoiceForEngineer(dan.id, first.id));
  check("it names no customer, site or member of staff", /Secret|Hidden|Delyth|Margin|reviewedById|paidById/.test(seen), false);

  const race = (await prisma.engineerInvoice.findFirstOrThrow({ where: { profileId: dan.id, number: { startsWith: "RACE" } } })).id;
  check("only its sender can withdraw it", [(await invoices.withdrawInvoice(eve.userId, race)).ok, (await invoices.withdrawInvoice(dan.userId, race)).ok, (await at(race)).status], [false, true, "withdrawn"]);
  await prisma.outboxEmail.updateMany({ where: { kind: "invoice_staff", status: "pending" }, data: { dueAt: new Date(0) } });
  check("and then nobody is emailed about it", (await post()).filter((m) => m.subject.includes("RACE")), []);

  check("only an administrator can answer it", [(await invoices.reviewInvoice(support, first.id, true, "")).ok, (await invoices.reviewInvoice(asEngineer(dan), first.id, true, "")).ok, await invoices.invoiceForStaff(support, first.id)], [false, false, null]);
  check("sending it back needs a reason", [(await invoices.reviewInvoice(admin, first.id, false, "no")).ok, (await invoices.reviewInvoice(admin, first.id, false, "The address is not the one on your contract.")).ok, (await at(first.id)).status], [false, true, "returned"]);
  check("the engineer is told, and reads why in the app", [(await post()).filter((m) => m.to.startsWith("Dylan")).map((m) => [m.subject, /contract/.test(m.text)]), (await invoices.invoiceForEngineer(dan.id, first.id))?.reviewNote], [[["Invoice INV-1: please correct your invoice", false]], "The address is not the one on your contract."]);
  check("what is owed has not changed, and the number of the last one, which was withdrawn, is offered again", [await owing(a), await owing(b), (await invoices.invoiceDesk(dan.id)).start?.number === (await at(race)).number], ["owed", "owed", true]);

  const second = bill([a, b]);
  check("a corrected one is sent, with the same number", [reason(await invoices.sendInvoice(dan.userId, second)), (await at(second.id)).vatPence], ["ok", 0]);
  check("an amount on an invoice is not paid on its own", [(await jobs.markPaid(founder, a, today, "FP-1")).ok, await owing(a)], [false, "owed"]);
  const answers = await Promise.all([invoices.reviewInvoice(admin, second.id, true, ""), invoices.withdrawInvoice(dan.userId, second.id)]);
  check("accepted and withdrawn at once: only one happens", [answers.filter((r) => r.ok).length, ["accepted", "withdrawn"].includes((await at(second.id)).status)], [1, true]);
  let third = second.id;
  if ((await at(second.id)).status === "withdrawn") {
    third = crypto.randomUUID();
    await invoices.sendInvoice(dan.userId, { ...second, id: third });
    await invoices.reviewInvoice(admin, third, true, "");
  }
  check("an accepted one cannot be withdrawn", (await invoices.withdrawInvoice(dan.userId, third)).ok, false);
  await post();

  check("only the founder records a payment, with a real date and reference", [(await invoices.payInvoice(admin, third, today, "FP-3003")).ok, (await invoices.payInvoice(founder, third, "2999-01-01", "FP-3003")).ok, (await invoices.payInvoice(founder, third, today, "x")).ok], [false, false, false]);
  const paid = await Promise.all([invoices.payInvoice(founder, third, today, "FP-3003"), invoices.payInvoice(founder, third, today, "FP-3003")]);
  check("paid twice at once it is paid once, with everything on it", [paid.filter((r) => r.ok).length, (await at(third)).status, await owing(a), await owing(b), await owing(c)], [1, "paid", "paid", "paid", "owed"]);
  check("the engineer gets one email, not one for each job", (await post()).filter((m) => m.to.startsWith("Dylan")).map((m) => [m.subject, /£|FP-3003/.test(m.text)]), [["Invoice INV-1: payment recorded", false]]);
  check("but each job's history has it", await prisma.fieldJobEvent.count({ where: { kind: "paid", profileId: dan.id } }), 2);
  check("a part of it cannot be undone on its own", [(await jobs.undoPaid(founder, a, "Wrong account was used")).ok, await owing(a)], [false, "paid"]);
  check("undoing it needs the founder and a reason, and puts all of it back", [(await invoices.undoInvoicePaid(admin, third, "Wrong account was used")).ok, (await invoices.undoInvoicePaid(founder, third, "x")).ok, (await invoices.undoInvoicePaid(founder, third, "Wrong account was used")).ok, (await at(third)).status, (await at(third)).paidReference, await owing(a), await owing(b)], [false, false, true, "accepted", null, "owed", "owed"]);
  check("and the engineer is told", (await post()).filter((m) => m.to.startsWith("Dylan")).map((m) => m.subject), ["Invoice INV-1: payment record corrected"]);

  await prisma.engineerProfile.update({ where: { id: dan.id }, data: { status: "suspended" } });
  const late = bill([c], { number: "INV-2" });
  check("being suspended does not stop someone invoicing for work already done", reason(await invoices.sendInvoice(dan.userId, late)), "ok");
  check("one nobody has checked can still be paid, which accepts it", [(await invoices.payInvoice(founder, late.id, today, "FP-3004")).ok, (await at(late.id)).reviewedById === founder.id], [true, true]);
  const d = await (async () => {
    await prisma.engineerProfile.update({ where: { id: dan.id }, data: { status: "approved" } });
    return done();
  })();
  check("work can be paid with no invoice at all, and then not invoiced", [(await jobs.markPaid(founder, d, today, "FP-3005")).ok, (await invoices.sendInvoice(dan.userId, bill([d], { number: "INV-3" }))).ok], [true, false]);
  const e = await done();
  const clash = bill([e], { number: "INV-4" });
  const atOnce = await Promise.all([invoices.sendInvoice(dan.userId, clash), jobs.markPaid(founder, e, today, "FP-3006")]);
  check("invoiced and paid at once: only one happens", [atOnce.filter((r) => r.ok).length, atOnce[0].ok ? await owing(e) === "owed" : await owing(e) === "paid"], [1, true]);

  check("the lists hold what they say", [(await invoices.staffInvoices("open")).some((i) => i.id === third), (await invoices.staffInvoices("paid")).some((i) => i.id === late.id), (await invoices.staffInvoices("closed")).some((i) => i.id === first.id)], [true, true, true]);

  // The database keeps these even if the code is wrong.
  check("an invoice cannot be altered or deleted", [
    await refused(() => prisma.engineerInvoice.update({ where: { id: third }, data: { fromName: "x" } }), /cannot be changed/),
    await refused(() => prisma.engineerInvoice.update({ where: { id: late.id }, data: { paidReference: "other" } }), /cannot be changed/),
    await refused(() => prisma.engineerInvoice.update({ where: { id: first.id }, data: { status: "accepted", reviewNote: null } }), /cannot go from returned to accepted/),
    await refused(() => prisma.engineerInvoice.delete({ where: { id: third } }), /cannot be deleted|foreign key|23503/i),
    await refused(() => prisma.engineerInvoiceLine.updateMany({ where: { invoiceId: third }, data: { live: false } }), /cannot be changed/),
    await refused(() => prisma.engineerInvoiceLine.deleteMany({ where: { invoiceId: third } }), /cannot be deleted/),
  ], [true, true, true, true, true, true]);
  const f = await done();
  const raw = (over = {}, line: Record<string, unknown> | null = {}) => {
    const id = crypto.randomUUID();
    return prisma.$transaction(async (tx) => {
      await tx.engineerInvoice.create({ data: { id, profileId: dan.id, engineerName: "Dan", number: id.slice(0, 8), issuedOn: new Date(), fromName: "Dan", fromAddress: "Somewhere", billTo: "Us", netPence: 17000, vatPence: 0, totalPence: 17000, ...over } });
      if (line) await tx.engineerInvoiceLine.create({ data: { id: crypto.randomUUID(), invoiceId: id, earningId: f, description: "x", suppliedOn: new Date(), payPence: 15000, travelPence: 2000, ...line } });
      throw new Error("rolled back");
    });
  };
  check("a wrong one cannot be written", [
    await refused(() => raw(), /rolled back/),
    await refused(() => raw({ vatPence: 3400, totalPence: 20400 }), /vat_check/),
    await refused(() => raw({ vatNumber: "GB123456789", vatRateBp: 1000, vatPence: 1700, totalPence: 18700 }), /vat_check/),
    await refused(() => raw({ vatNumber: "GB123456789", vatRateBp: 2000, vatPence: 3400, totalPence: 20400 }), /rolled back/),
    await refused(() => raw({ totalPence: 1 }), /amount_check/),
    await refused(() => raw({ status: "accepted" }), /starts as received/),
    await refused(() => raw({}, { payPence: 15001 }), /must be an amount owed/),
    await refused(() => raw({}, { earningId: expenseOwed! }), /must be an amount owed/),
    await refused(() => raw({ profileId: eve.id }), /must be an amount owed/),
  ], [true, true, true, true, true, true, true, true, true]);
  const short = crypto.randomUUID();
  check("nor one whose lines do not add up to it", [
    await refused(() => prisma.$transaction([prisma.engineerInvoice.create({ data: { id: short, profileId: dan.id, engineerName: "Dan", number: "SHORT", issuedOn: new Date(), fromName: "Dan", fromAddress: "Somewhere", billTo: "Us", netPence: 99, vatPence: 0, totalPence: 99 } }), prisma.engineerInvoiceLine.create({ data: { id: crypto.randomUUID(), invoiceId: short, earningId: f, description: "x", suppliedOn: new Date(), payPence: 15000, travelPence: 2000 } })]), /must add up/),
    await refused(() => prisma.engineerInvoice.create({ data: { id: short, profileId: dan.id, engineerName: "Dan", number: "SHORT", issuedOn: new Date(), fromName: "Dan", fromAddress: "Somewhere", billTo: "Us", netPence: 99, vatPence: 0, totalPence: 99 } }), /must add up/),
    await prisma.engineerInvoice.count({ where: { id: short } }),
  ], [true, true, 0]);
  check("the audit log holds no names, addresses, numbers or reasons", /Dylan|Test Road|INV-|GB123|contract|FP-300|Wrong account/.test(JSON.stringify(await prisma.auditLog.findMany({ where: { action: { startsWith: "engineer_invoice." } }, select: { metadata: true } }))), false);

  // Closing the account.
  for (const i of await prisma.engineerInvoice.findMany({ where: { profileId: dan.id, status: { in: ["received", "accepted"] } } })) await invoices.payInvoice(founder, i.id, today, "FP-3007");
  for (const x of await prisma.fieldJobEarning.findMany({ where: { profileId: dan.id, status: "owed" } })) await jobs.markPaid(founder, x.id, today, "FP-3008");
  await prisma.user.delete({ where: { id: dan.userId } });
  const kept = await at(third);
  check("a paid invoice stays as it was when the account goes", [kept.profileId, kept.engineerName, kept.status, kept.netPence, (await invoices.undoInvoicePaid(founder, third, "Wrong account was used")).ok], [null, "Dylan", "paid", 27001, false]);
}

console.log("\n  The queue");
{
  await post();
  const id = await make({ startsAt: new Date(Date.now() + 9000 * HOUR) });
  await jobs.offerJob(admin, id, [ann.id, bob.id], 24);
  // What Postgres believes of a nearly empty table, which once made it take every email and send one.
  await prisma.$executeRaw`UPDATE pg_class SET reltuples = 1, relpages = greatest(1, pg_relation_size(oid) / 8192) WHERE oid = '"public"."OutboxEmail"'::regclass`;
  inbox = [];
  await drainOutbox({ send: deliver, limit: 1 });
  check("one is taken at a time, even from a table Postgres thinks is empty", [inbox.length, await prisma.outboxEmail.count({ where: { status: "sending" } }), (await post()).length], [1, 0, 1]);
  await jobs.withdrawOffers(admin, id);
}

console.log("\n  Multi-engineer jobs");
{
  const megan = await engineer("Megan");
  const nia = await engineer("Nia");
  const id = await make({ startsAt: new Date(Date.now() + 20000 * HOUR), engineersRequired: 2 });
  check("a job can need two engineers", (await prisma.fieldJob.findUniqueOrThrow({ where: { id } })).engineersRequired, 2);
  check("both offers can be open at once", reason(await jobs.offerJob(admin, id, [megan.id, nia.id], 24)), "ok");
  check("the first acceptance fills one of two places and leaves the other offer open", [(await jobs.acceptOffer(megan.userId, id)).ok, await status(id), await prisma.fieldJobOffer.findFirstOrThrow({ where: { jobId: id, profileId: nia.id } }).then((o) => o.status)], [true, "accepted", "open"]);
  check("the second engineer can still accept", (await jobs.acceptOffer(nia.userId, id)).ok, true);
  check("both assignments are recorded", (await prisma.fieldJobAssignment.findMany({ where: { jobId: id }, orderBy: { acceptedAt: "asc" }, select: { engineerName: true, status: true } })).map((a) => a.engineerName), ["Megan", "Nia"]);
  check("no third offer is accepted once full", (await jobs.offerJob(admin, id, [ann.id], 24)).ok, false);
  check("one engineer can move without moving the other", [(await jobs.moveJob(megan.userId, id, "en_route", "")).ok, await status(id), await prisma.fieldJobAssignment.findFirstOrThrow({ where: { jobId: id, profileId: nia.id } }).then((a) => a.status)], [true, "en_route", "accepted"]);
  const meganView = await views.jobForEngineer(megan, id);
  const niaView = await views.jobForEngineer(nia, id);
  check("each engineer sees their own status and the site", [
    meganView?.view === "mine" ? meganView.job.status : null,
    niaView?.view === "mine" ? niaView.job.status : null,
    JSON.stringify(meganView).includes("Hidden Way"),
    JSON.stringify(niaView).includes("Hidden Way"),
  ], ["en_route", "accepted", true, true]);
  await jobs.moveJob(megan.userId, id, "on_site", "");
  await jobs.moveJob(megan.userId, id, "in_progress", "");
  await jobs.moveJob(megan.userId, id, "work_done", "");
  await toReport(nia, id);
  await jobs.submitReport(megan.userId, id, report);
  check("one engineer can send their report before the other finishes", [await status(id), await prisma.fieldJobAssignment.findFirstOrThrow({ where: { jobId: id, profileId: megan.id } }).then((a) => a.status), await prisma.fieldJobAssignment.findFirstOrThrow({ where: { jobId: id, profileId: nia.id } }).then((a) => a.status)], ["report_submitted", "report_submitted", "work_done"]);
  const meganReport = await prisma.fieldJobReport.findFirstOrThrow({ where: { jobId: id, profileId: megan.id } });
  check("approving one report completes one assignment and owes that engineer only", [(await jobs.reviewReport(admin, id, meganReport.id, true, "")).ok, await status(id), await prisma.fieldJobEarning.findMany({ where: { jobId: id }, select: { engineerName: true, payPence: true, travelPence: true } })], [true, "work_done", [{ engineerName: "Megan", payPence: 15000, travelPence: 2000 }]]);
  await jobs.submitReport(nia.userId, id, report);
  const niaReport = await prisma.fieldJobReport.findFirstOrThrow({ where: { jobId: id, profileId: nia.id } });
  check("the second approval completes the job and owes the second engineer", [(await jobs.reviewReport(admin, id, niaReport.id, true, "")).ok, await status(id), (await prisma.fieldJobEarning.findMany({ where: { jobId: id }, orderBy: { engineerName: "asc" }, select: { engineerName: true, payPence: true } }))], [true, "completed", [{ engineerName: "Megan", payPence: 15000 }, { engineerName: "Nia", payPence: 15000 }]]);
  check("each report version is kept and attributed", (await prisma.fieldJobReport.findMany({ where: { jobId: id }, orderBy: { version: "asc" }, select: { version: true, engineerName: true, profileId: true } })).map((r) => [r.version, r.engineerName, Boolean(r.profileId)]), [[1, "Megan", true], [2, "Nia", true]]);

  const second = await make({ startsAt: new Date(Date.now() + 21000 * HOUR), engineersRequired: 2 });
  await jobs.offerJob(admin, second, [megan.id, nia.id], 24);
  await jobs.acceptOffer(megan.userId, second);
  await jobs.acceptOffer(nia.userId, second);
  check("taking one engineer off leaves the other on the job and promotes the record", [reason(await jobs.releaseJob(admin, second, "Megan is no longer available.", 0, megan.id)), await status(second), (await prisma.fieldJob.findUniqueOrThrow({ where: { id: second } })).engineerName, (await views.jobForEngineer(megan, second))?.view, (await views.jobForEngineer(nia, second))?.view], ["ok", "accepted", "Nia", "offer", "mine"]);
  check("cancelling with one engineer left records their part and closes the job", [reason(await jobs.cancelJob(admin, second, "Customer moved the date again.", 5000, nia.id)), await status(second), (await prisma.fieldJobEarning.findMany({ where: { jobId: second }, select: { engineerName: true, kind: true, payPence: true } }))], ["ok", "cancelled", [{ engineerName: "Nia", kind: "part", payPence: 5000 }]]);
  const niaAssignment = await prisma.fieldJobAssignment.findFirstOrThrow({ where: { jobId: second, profileId: nia.id } });
  check("a cancelled assignment cannot be changed", await refused(() => prisma.fieldJobAssignment.update({ where: { id: niaAssignment.id }, data: { status: "accepted" } }), /assignment has ended/), true);
}

console.log("\n  Records");
check("history cannot be rewritten or deleted", [await refused(() => prisma.fieldJobEvent.updateMany({ where: { jobId: j1 }, data: { note: "x" } }), /history cannot be changed/), await refused(() => prisma.fieldJobEvent.deleteMany({ where: { jobId: j1 } }), /history cannot be changed/)], [true, true]);
check("a job cannot be deleted", await refused(() => prisma.fieldJob.delete({ where: { id: j1 } }), /never deleted|foreign key|23503|Foreign key/i), true);
check("the audit log holds no names, sites or reasons", /Hidden|Secret|locked|serial|moved the date|Cabinet|Shows a person|Car park|supply the parts|paper|fcm|example\.com/.test(JSON.stringify(await prisma.auditLog.findMany({ where: { action: { startsWith: "field_job." } }, select: { metadata: true } }))), false);
{
  const open = await prisma.$queryRaw<{ t: string }[]>`
    SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND (c.relname LIKE 'FieldJob%' OR c.relname IN ('EngineerPushDevice', 'EngineerConversation', 'EngineerMessage', 'EngineerInvoice', 'EngineerInvoiceLine'))
      AND (NOT c.relrowsecurity OR has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('authenticated', c.oid, 'SELECT'))`;
  check("no new table can be read through the public API", open, []);
}
{
  await prisma.engineerProfile.update({ where: { id: bob.id }, data: { status: "archived" } });
  await prisma.engineerStatusHistory.create({ data: { id: crypto.randomUUID(), profileId: bob.id, toStatus: "archived", actorKind: "staff" } });
  const later = new Date(Date.now() + 400 * 24 * HOUR);
  const purge = async () => (await service.purgeFinished({ now: later, remove: async () => true })).deleted;
  check("nor while a claim is waiting for an answer", [await purge(), (await prisma.fieldJobExpense.count({ where: { profileId: bob.id, status: "claimed" } })) > 0], [0, true]);
  for (const c of await prisma.fieldJobExpense.findMany({ where: { profileId: bob.id, status: "claimed" } })) await expenses.decideExpense(admin, c.jobId, c.id, false, "Closed with the account, as agreed.");
  check("an account we owe money to is not deleted", [await purge(), await refused(() => prisma.user.delete({ where: { id: bob.userId } }), /FieldJobEarning_owed_check|23514/)], [0, true]);
  for (const e of await prisma.fieldJobEarning.findMany({ where: { profileId: bob.id, status: "owed" } })) await jobs.markPaid(founder, e.id, today, "FP-2002");
  check("once paid it is", await purge(), 1);
  check("the work, the report, the photos, the expenses and the payment stay, with the name", await Promise.all([
    prisma.fieldJob.count({ where: { engineerName: "Bob", engineerId: null, status: "completed" } }),
    prisma.fieldJobReport.count({ where: { engineerName: "Bob", profileId: null, status: "approved" } }),
    prisma.fieldJobEarning.count({ where: { engineerName: "Bob", profileId: null, status: "paid" } }),
    prisma.fieldJobPhoto.count({ where: { jobId: photoJob, engineerName: "Bob", profileId: null } }),
    prisma.fieldJobExpense.count({ where: { id: bobsClaim, engineerName: "Bob", profileId: null, status: "approved" } }),
  ]).then((n) => n.every((x) => x > 0)), true);
}
check("an unknown skill cannot be asked for", (await jobs.createJob(admin, input({ skillIds: [other.id, crypto.randomUUID()] }))).ok, false);
await prisma.skillCatalogueItem.update({ where: { id: other.id }, data: { active: false } });
check("nor a retired one", (await jobs.createJob(admin, input({ skillIds: [other.id] }))).ok, false);
await prisma.skillCatalogueItem.update({ where: { id: other.id }, data: { active: true } });

console.log(`\n  ${passed} passed, ${failed} failed\n`);
await prisma.$disconnect();
process.exit(failed ? 1 : 0);
