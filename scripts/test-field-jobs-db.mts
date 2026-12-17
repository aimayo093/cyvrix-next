/**
 * Field service jobs against a real Postgres: offering, two engineers accepting
 * at once, progress, reports, what is owed, and who can see what.
 *
 * Set up and run as scripts/test-field-services-db.mts, which it follows
 * (npm run test:field-services-db runs both). Refuses any database that is not
 * on this machine. No email is ever sent.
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
const jobs = await import("../lib/field-services/jobs");
const views = await import("../lib/field-services/job-views");
const photos = await import("../lib/field-services/photos");
const service = await import("../lib/field-services/service");
const { jobReference, MAX_PHOTOS } = await import("../lib/field-services/jobs-core");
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
check("two engineers can hold an offer", reason(await jobs.offerJob(admin, j1, [ann.id, bob.id], 24)), "ok");
check("nobody is offered the same job twice", (await jobs.offerJob(admin, j1, [ann.id], 24)).ok, false);
check("the job cannot change while they decide", (await jobs.updateJob(admin, j1, input({ payPence: 100 }))).ok, false);
{
  const mail = await post();
  const text = mail.map((m) => m.subject + m.text).join("\n");
  check("each is emailed once, with no customer, site or pay", [mail.map((m) => m.to.split("-")[0]).sort(), /Secret|Hidden|Delyth|150|£|Margin/.test(text), text.includes(`/engineer-app/jobs/${j1}`)], [["Ann", "Bob"], false, true]);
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
check("the database allows one accepted offer", await refused(() => prisma.$executeRaw`INSERT INTO "FieldJobOffer" ("id","jobId","profileId","status","payPence","travelPence","expiresAt","offeredById") VALUES ('dup', ${j1}, ${loser.id}, 'accepted', 1, 0, now(), 'x')`, /FieldJobOffer_one_accepted|23505/), true);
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

console.log("\n  Records");
check("history cannot be rewritten or deleted", [await refused(() => prisma.fieldJobEvent.updateMany({ where: { jobId: j1 }, data: { note: "x" } }), /history cannot be changed/), await refused(() => prisma.fieldJobEvent.deleteMany({ where: { jobId: j1 } }), /history cannot be changed/)], [true, true]);
check("a job cannot be deleted", await refused(() => prisma.fieldJob.delete({ where: { id: j1 } }), /never deleted|foreign key|23503|Foreign key/i), true);
check("the audit log holds no names, sites or reasons", /Hidden|Secret|locked|serial|moved the date|Cabinet|Shows a person|example\.com/.test(JSON.stringify(await prisma.auditLog.findMany({ where: { action: { startsWith: "field_job." } }, select: { metadata: true } }))), false);
{
  const open = await prisma.$queryRaw<{ t: string }[]>`
    SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'FieldJob%'
      AND (NOT c.relrowsecurity OR has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('authenticated', c.oid, 'SELECT'))`;
  check("no new table can be read through the public API", open, []);
}
{
  await prisma.engineerProfile.update({ where: { id: bob.id }, data: { status: "archived" } });
  await prisma.engineerStatusHistory.create({ data: { id: crypto.randomUUID(), profileId: bob.id, toStatus: "archived", actorKind: "staff" } });
  const later = new Date(Date.now() + 400 * 24 * HOUR);
  const purge = async () => (await service.purgeFinished({ now: later, remove: async () => true })).deleted;
  check("an account we owe money to is not deleted", [await purge(), await refused(() => prisma.user.delete({ where: { id: bob.userId } }), /FieldJobEarning_owed_check|23514/)], [0, true]);
  for (const e of await prisma.fieldJobEarning.findMany({ where: { profileId: bob.id, status: "owed" } })) await jobs.markPaid(founder, e.id, today, "FP-2002");
  check("once paid it is", await purge(), 1);
  check("the work, the report, the photos and the payment stay, with the name", await Promise.all([
    prisma.fieldJob.count({ where: { engineerName: "Bob", engineerId: null, status: "completed" } }),
    prisma.fieldJobReport.count({ where: { engineerName: "Bob", profileId: null, status: "approved" } }),
    prisma.fieldJobEarning.count({ where: { engineerName: "Bob", profileId: null, status: "paid" } }),
    prisma.fieldJobPhoto.count({ where: { jobId: photoJob, engineerName: "Bob", profileId: null } }),
  ]).then((n) => n.every((x) => x > 0)), true);
}
check("an unknown skill cannot be asked for", (await jobs.createJob(admin, input({ skillIds: [other.id, crypto.randomUUID()] }))).ok, false);
await prisma.skillCatalogueItem.update({ where: { id: other.id }, data: { active: false } });
check("nor a retired one", (await jobs.createJob(admin, input({ skillIds: [other.id] }))).ok, false);
await prisma.skillCatalogueItem.update({ where: { id: other.id }, data: { active: true } });

console.log(`\n  ${passed} passed, ${failed} failed\n`);
await prisma.$disconnect();
process.exit(failed ? 1 : 0);
