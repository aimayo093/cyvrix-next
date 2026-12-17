/**
 * Field services partners and commercial engine against a real Postgres:
 * applications, tenant isolation, work orders, quotations, rate resolution,
 * job commercial snapshots, margin controls and database guards.
 *
 * Set up and run as scripts/test-field-services-db.mts (npm run test:field-services-db).
 * Refuses any database that is not on this machine. No email is ever sent.
 */
import crypto from "node:crypto";
import type { RateVersionInput } from "../lib/field-services/commercial";

const url = process.env.FIELD_SERVICES_TEST_DATABASE_URL ?? "";
const target = URL.canParse(url) ? new URL(url) : null;
if (!target || !/^postgres(ql)?:$/.test(target.protocol) || !["127.0.0.1", "localhost"].includes(target.hostname) || target.search) {
  console.error("Set FIELD_SERVICES_TEST_DATABASE_URL to a throwaway database on 127.0.0.1.");
  process.exit(1);
}
process.env.DATABASE_URL = url;
process.env.FIELD_SERVICES_ENABLED = "true";
process.env.FIELD_SERVICES_INVOICE_ADDRESS = "1 Test Street, Testham, TE1 1ST";
for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_HOST", "MAIL_USERNAME", "MAIL_PASSWORD", "MAIL_PORT", "RESEND_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[key];

const { prisma } = await import("../lib/prisma");
const partners = await import("../lib/field-services/partners");
const commercial = await import("../lib/field-services/commercial");
const jobs = await import("../lib/field-services/jobs");
const { londonInput } = await import("../lib/field-services/jobs-core");

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}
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
const HOUR = 3_600_000;
const run = crypto.randomUUID().slice(0, 8);
const founder = { id: `founder-${run}`, role: "SUPER_ADMIN" as const };
const admin = { id: `admin-${run}`, role: "ADMIN" as const };
const support = { id: `support-${run}`, role: "SUPPORT_AGENT" as const };
for (const s of [founder, admin, support]) await prisma.user.create({ data: { id: s.id, email: `${s.id}@example.com`, name: s.id, passwordHash: "x", role: s.role, updatedAt: new Date() } });
const skills = await prisma.skillCatalogueItem.findMany({ where: { active: true }, orderBy: { key: "asc" }, take: 3 });

async function actorFor(userId: string) {
  const m = await prisma.partnerMembership.findFirstOrThrow({ where: { userId, status: "active" }, include: { Organisation: true, User: { select: { name: true, email: true } } } });
  return { userId, membershipId: m.id, organisationId: m.organisationId, role: m.role, status: m.status, name: m.User.name ?? m.User.email, orgStatus: m.Organisation.status };
}

console.log("\n  Service catalogue");
{
  const seeded = await prisma.serviceCatalogueItem.findMany({ where: { key: { in: ["smart_hands", "structured_cabling_fibre"] } }, include: { Skill: true } });
  check("seeded services exist with required skills", [seeded.length, seeded.every((s) => s.Skill.length > 0)], [2, true]);
  const input = {
    name: "Test service", category: "End-user computing", description: "A service made by the test.", minExperienceYears: 2,
    requiredCertifications: "CompTIA A+", requiredTools: "Screwdriver", insuranceRequirements: "Public liability", securityRequirements: "NDA",
    standardDurationMinutes: 120, slaRequirements: "Next business day", pricingNotes: "Hourly", reportingRequirements: "Written report",
    evidenceRequirements: "Photos", regionalAvailability: "South Wales", skillIds: [skills[0].id, skills[1].id],
  };
  check("support cannot add a service", (await commercial.saveServiceItem(support, input)).ok, false);
  const made = await commercial.saveServiceItem(admin, input);
  check("an administrator adds a service", made.ok, true);
  if (made.ok) {
    const saved = await prisma.serviceCatalogueItem.findUniqueOrThrow({ where: { id: made.id }, include: { Skill: true } });
    check("its requirements and skills are stored", [saved.name, saved.minExperienceYears, saved.Skill.length], ["Test service", 2, 2]);
    check("the same name cannot be added twice", (await commercial.saveServiceItem(admin, { ...input, name: "Test service" })).ok, false);
    const edited = await commercial.saveServiceItem(admin, { ...input, name: "Test service edited", skillIds: [skills[0].id] }, made.id);
    check("it can be edited with a narrower skill list", [edited.ok, await prisma.serviceCatalogueSkill.count({ where: { serviceId: made.id } })], [true, 1]);
    check("it can be retired and restored", [(await commercial.setServiceItemActive(admin, made.id, false)).ok, (await prisma.serviceCatalogueItem.findUniqueOrThrow({ where: { id: made.id } })).active], [true, false]);
    check("a retired service stays retired to new work orders", (await commercial.setServiceItemActive(admin, made.id, true)).ok, true);
  }
}

console.log("\n  Partner applications and organisations");
const appBase = {
  organisationName: "Example MSP Ltd", registrationNumber: "12345678", registeredAddress: "1 Test Street, Cardiff, CF10 1AA", country: "GB",
  website: "https://example.test", businessContactName: "Sam Jones", businessContactEmail: `sam-${run}@example.test`,
  businessContactPhone: "07700900123", financeContactName: "Fin Person", financeContactEmail: `fin-${run}@example.test`,
  serviceDeliveryContactName: "Del Person", serviceDeliveryContactEmail: `del-${run}@example.test`,
  serviceCategories: ["Managed service provider"], expectedJobVolume: "A few visits a month", geographicRequirements: "South Wales",
  requiredServiceLevels: "Next business day", purchaseOrderRequired: true, billingPreferences: "Invoice monthly",
  commercialRequirements: "Agreed rates", insuranceCompliance: "Public liability and professional indemnity",
};
let actor1: Awaited<ReturnType<typeof actorFor>>;
let actor2: Awaited<ReturnType<typeof actorFor>>;
let org1Id = "", org2Id = "";
{
  check("an incomplete application is refused", (await partners.submitPartnerApplication({ ...appBase, organisationName: "", businessContactEmail: "nope" })).ok, false);
  const app1 = await partners.submitPartnerApplication(appBase);
  check("a complete application is stored", app1.ok, true);
  const app2 = await partners.submitPartnerApplication({ ...appBase, organisationName: "Other Partner Ltd", businessContactName: "Other Contact", businessContactEmail: `other-${run}@example.test`, financeContactEmail: null, serviceDeliveryContactEmail: null, serviceCategories: ["IT outsourcing"] });
  check("a second application is stored separately", app2.ok, true);
  if (!app1.ok || !app2.ok) throw new Error("applications were not created");
  check("support cannot approve an application", (await partners.reviewPartnerApplication(support, app1.id, "approved", "")).ok, false);
  check("a refusal reason is required", (await partners.reviewPartnerApplication(admin, app1.id, "rejected", "short")).ok, false);
  check("it can move to review", reason(await partners.reviewPartnerApplication(admin, app1.id, "under_review", "")), "ok");
  const approved = await partners.reviewPartnerApplication(admin, app1.id, "approved", "Checked documents.");
  check("approval creates the organisation and emails the first administrator", [approved.ok, approved.ok && approved.inviteEmail], [true, appBase.businessContactEmail.toLowerCase()]);
  if (!approved.ok || !approved.organisationId) throw new Error("approval failed");
  org1Id = approved.organisationId;
  const user1 = await prisma.user.findUniqueOrThrow({ where: { email: appBase.businessContactEmail.toLowerCase() }, include: { PartnerMembership: true } });
  check("the first user is a client account with an organisation admin membership", [user1.role, user1.PartnerMembership.length, user1.PartnerMembership[0]?.role, user1.PartnerMembership[0]?.organisationId], ["CLIENT", 1, "org_admin", org1Id]);
  check("approving again is refused", (await partners.reviewPartnerApplication(admin, app1.id, "approved", "")).ok, false);
  const approved2 = await partners.reviewPartnerApplication(admin, app2.id, "approved", "");
  if (!approved2.ok || !approved2.organisationId) throw new Error("second approval failed");
  org2Id = approved2.organisationId;
  const user2 = await prisma.user.findUniqueOrThrow({ where: { email: `other-${run}@example.test` } });
  actor1 = await actorFor(user1.id);
  actor2 = await actorFor(user2.id);
  check("the two partners are different tenants", actor1.organisationId === actor2.organisationId, false);
  check("the organisation can carry white-label arrangements", (await partners.updatePartnerOrganisation(admin, org1Id, {
    name: "Example MSP Ltd", registrationNumber: "12345678", registeredAddress: appBase.registeredAddress, country: "GB", website: "https://example.test",
    whiteLabelBrandName: "Example On Site", whiteLabelReportTemplate: "Example template v1", whiteLabelContactRules: "Speak only to the partner dispatcher.",
    whiteLabelOnSiteId: "Example badge and authorisation letter", whiteLabelEscalation: "Call the partner duty manager.", whiteLabelConfidentiality: "Signed NDA applies.",
    paymentTermsDays: 21,
  })).ok, true);
  check("white-label settings are stored against that partner only", [
    (await prisma.partnerOrganisation.findUniqueOrThrow({ where: { id: org1Id } })).whiteLabelBrandName,
    (await prisma.partnerOrganisation.findUniqueOrThrow({ where: { id: org2Id } })).whiteLabelBrandName,
    (await prisma.partnerOrganisation.findUniqueOrThrow({ where: { id: org1Id } })).paymentTermsDays,
  ], ["Example On Site", null, 21]);
}

console.log("\n  Sites and team");
let site1 = "", site2 = "";
{
  const site = await partners.savePartnerSite(actor1, { name: "Cardiff Office", address: "2 Test Way, Cardiff", town: "Cardiff", postcode: "CF10 1AA", country: "GB", contactName: "Site Contact", contactPhone: "07700900124", accessInstructions: "Ask at reception" });
  check("a partner adds its own site", site.ok, true);
  if (!site.ok) throw new Error("site failed");
  site1 = site.id;
  const other = await partners.savePartnerSite(actor2, { name: "Swansea Office", address: "3 Other Way, Swansea", town: "Swansea", postcode: "SA1 1AA", country: "GB", contactName: null, contactPhone: null, accessInstructions: null });
  if (!other.ok) throw new Error("other site failed");
  site2 = other.id;
  check("a partner cannot edit another partner's site", (await partners.savePartnerSite(actor1, { name: "Stolen", address: "2 Test Way, Cardiff", town: "Cardiff", postcode: "CF10 1AA", country: "GB", contactName: null, contactPhone: null, accessInstructions: null }, site2)).ok, false);
  check("a partner cannot remove another partner's site", (await partners.removePartnerSite(actor1, site2)).ok, false);

  const added = await partners.addPartnerMember(actor1, { email: `helper-${run}@example.test`, name: "Helpful Person", role: "finance_user" });
  check("an organisation admin adds a team member", [added.ok, added.ok && added.inviteEmail], [true, `helper-${run}@example.test`]);
  const helper = await prisma.user.findUniqueOrThrow({ where: { email: `helper-${run}@example.test` }, include: { PartnerMembership: true } });
  check("the new member is a client account with the chosen role", [helper.role, helper.PartnerMembership[0]?.role], ["CLIENT", "finance_user"]);
  const helperActor = await actorFor(helper.id);
  check("finance can approve quotations but cannot manage sites", [helperActor.role, (await partners.savePartnerSite(helperActor, { name: "X", address: "long enough address", town: "Cardiff", postcode: "CF10 1AA", country: "GB", contactName: null, contactPhone: null, accessInstructions: null })).ok], ["finance_user", false]);
  check("an admin cannot remove the last active administrator", (await partners.setPartnerMemberStatus(actor1, actor1.membershipId, "suspended")).ok, false);
  check("an admin cannot demote the last administrator", (await partners.setPartnerMemberRole(actor1, actor1.membershipId, "reporting_user")).ok, false);
  check("another organisation's admin cannot change this team", (await partners.setPartnerMemberRole(actor2, helperActor.membershipId, "org_admin")).ok, false);
  check("a suspended member cannot act", (await partners.setPartnerMemberStatus(actor1, helperActor.membershipId, "suspended")).ok, true);
  check("and is refused writes", (await partners.savePartnerSite({ ...helperActor, status: "suspended" }, { name: "X", address: "long enough address", town: "Cardiff", postcode: "CF10 1AA", country: "GB", contactName: null, contactPhone: null, accessInstructions: null })).ok, false);
  await partners.setPartnerMemberStatus(actor1, helperActor.membershipId, "active");
}

console.log("\n  Work orders and quotations");
let order1 = "", order2 = "", order3 = "";
const future = new Date(Date.now() + 72 * HOUR);
const futureInput = londonInput(future);
const svc = await prisma.serviceCatalogueItem.findUniqueOrThrow({ where: { key: "switch_deployment" }, include: { Skill: true } });
const woBase = {
  title: "Install network switches", description: "Install two access switches in the comms cabinet and test each port.",
  externalReference: "PO-100", endCustomerReference: "Cardiff site", serviceId: svc.id, siteId: site1,
  requirements: "Bring a console cable.", requiredCertifications: "Network+", requiredTools: "Console cable and laptop",
  equipmentDetails: "Two 24-port switches", requestedStart: future, durationMinutes: 120, priority: "standard", serviceLevel: "Next business day",
  purchaseOrderReference: "PO-100",
};
{
  check("a partner cannot raise a work order against another partner's site", (await partners.submitWorkOrder(actor1, { ...woBase, siteId: site2 })).ok, false);
  const o1 = await partners.submitWorkOrder(actor1, woBase);
  check("a partner raises a work order", o1.ok, true);
  if (!o1.ok) throw new Error("work order failed");
  order1 = o1.id;
  const o2 = await partners.submitWorkOrder(actor1, { ...woBase, title: "Second visit", description: "Second approved work order for the same partner." });
  const o3 = await partners.submitWorkOrder(actor2, { ...woBase, siteId: site2, title: "Other partner visit", description: "Another partner's work order, isolated from the first." });
  if (!o2.ok || !o3.ok) throw new Error("extra work orders failed");
  order2 = o2.id; order3 = o3.id;
  check("the work order records who raised it and an event", [(await prisma.partnerWorkOrder.findUniqueOrThrow({ where: { id: order1 } })).createdById, await prisma.partnerWorkOrderEvent.count({ where: { workOrderId: order1 } })], [actor1.userId, 1]);
  const csv = `title,description,town,postcode,startsAt,durationMinutes,priority\nBulk switch check,Check the switch stack at Cardiff office,Cardiff,CF10 1AA,${futureInput},120,urgent\nMissing site,This row has no matching site,Newport,NP20 1AA,${futureInput},60,standard`;
  const bulk = await partners.bulkSubmitWorkOrders(actor1, csv);
  check("bulk upload imports matching rows and reports skipped rows", [bulk.ok, bulk.ok && bulk.created, bulk.ok && bulk.errors.length], [true, 1, 1]);
  const extra = await prisma.partnerWorkOrder.findFirst({ where: { organisationId: org1Id, title: "Bulk switch check" } });
  if (extra) await partners.cancelWorkOrder(actor1, extra.id, "Bulk test cleanup row.");

  check("only staff move to awaiting quotation", [reason(await partners.staffReviewWorkOrder(admin, order1, "awaiting_quotation", "")), (await partners.staffReviewWorkOrder(support, order1, "approved", "")).ok], ["ok", false]);
  check("a quotation is prepared from awaiting quotation", (await partners.createQuotation(admin, order1, { items: [{ description: "Engineer on site, two hours", quantity: 2, unitPence: 5000 }], notes: "Parts excluded.", validUntil: null })).ok, true);
  const quote1 = await prisma.workOrderQuotation.findFirstOrThrow({ where: { workOrderId: order1 }, include: { Item: true } });
  check("quotation totals and status are set", [quote1.status, quote1.netPence, quote1.vatPence, quote1.totalPence, quote1.Item.length], ["draft", 10000, 2000, 12000, 1]);
  check("the work order is marked quoted", (await prisma.partnerWorkOrder.findUniqueOrThrow({ where: { id: order1 } })).status, "quoted");
  check("a draft quotation cannot be answered", (await partners.respondToQuotation(actor1, quote1.id, true, "")).ok, false);
  check("staff send the quotation", (await partners.sendQuotation(admin, quote1.id)).ok, true);
  check("sending moves the work order to awaiting the partner", (await prisma.partnerWorkOrder.findUniqueOrThrow({ where: { id: order1 } })).status, "awaiting_customer_approval");
  check("another partner cannot answer this quotation", (await partners.respondToQuotation(actor2, quote1.id, true, "")).ok, false);
  check("the partner accepts the quotation, approving the work order", [reason(await partners.respondToQuotation(actor1, quote1.id, true, "Approved by Sam.")), (await prisma.partnerWorkOrder.findUniqueOrThrow({ where: { id: order1 } })).status, (await prisma.workOrderQuotation.findUniqueOrThrow({ where: { id: quote1.id } })).status], ["ok", "approved", "accepted"]);

  await partners.staffReviewWorkOrder(admin, order2, "awaiting_quotation", "");
  await partners.createQuotation(admin, order2, { items: [{ description: "Engineer on site", quantity: 1, unitPence: 10000 }], notes: null, validUntil: null });
  const quote2 = await prisma.workOrderQuotation.findFirstOrThrow({ where: { workOrderId: order2 } });
  await partners.sendQuotation(admin, quote2.id);
  check("a declined quotation goes back to awaiting quotation", [reason(await partners.respondToQuotation(actor1, quote2.id, false, "Too expensive for this visit.")), (await prisma.workOrderQuotation.findUniqueOrThrow({ where: { id: quote2.id } })).status, (await prisma.partnerWorkOrder.findUniqueOrThrow({ where: { id: order2 } })).status], ["ok", "declined", "awaiting_quotation"]);

  check("a partner cannot read or reply to another partner's work order", [(await partners.sendPartnerMessage(actor2, order1, "Trying to reach another tenant.")).ok, (await partners.sendPartnerMessage(actor1, order1, "Please call the site contact before arriving.")).ok, (await partners.replyToPartner(admin, org1Id, order1, "We will call ahead.")).ok], [false, true, true]);
  check("messages are stored on the work order", await prisma.partnerMessage.count({ where: { workOrderId: order1 } }), 2);
  check("the partner can cancel before a job exists, with a reason", [reason(await partners.cancelWorkOrder(actor2, order3, "No longer needed by the customer.")), (await prisma.partnerWorkOrder.findUniqueOrThrow({ where: { id: order3 } })).status], ["ok", "cancelled"]);
}

console.log("\n  Rate cards and resolution");
const today = new Date();
const from = today.toISOString().slice(0, 10);
const version = (over: Partial<RateVersionInput>) => ({
  rateCardId: "", currency: "GBP", country: "GB", region: null, partnerOrganisationId: null, contractRef: null,
  serviceId: null, serviceCategory: null, skillLevel: null, engagementClass: null, urgency: null, serviceLevel: null,
  contractDurationMonths: null, effectiveFrom: from, effectiveTo: null, notes: null, entries: [{ kind: "hourly", amountPence: 6000, unit: null }], ...over,
});
async function liveVersion(cardId: string, over: Partial<RateVersionInput>): Promise<{ id: string; ok: boolean; reason?: string }> {
  const made = await commercial.saveRateCardVersion(admin, null, version({ rateCardId: cardId, ...over }));
  if (!made.ok) return { id: "", ok: false, reason: made.reason };
  for (const to of ["under_review", "approved", "active"]) {
    const moved = await commercial.moveRateCardVersion(admin, made.id, to);
    if (!moved.ok) return { id: made.id, ok: false, reason: moved.reason };
  }
  return { id: made.id, ok: true };
}
let contractVersion = "";
{
  check("support cannot change commercial settings", (await commercial.saveCommercialSettings(support, { targetMarginBp: 3000, minimumMarginBp: 1500, approvalThresholdPence: 100000 })).ok, false);
  check("settings validate margin order", (await commercial.saveCommercialSettings(admin, { targetMarginBp: 1000, minimumMarginBp: 2000, approvalThresholdPence: 0 })).ok, false);
  check("the founder saves margin controls", (await commercial.saveCommercialSettings(founder, { targetMarginBp: 3000, minimumMarginBp: 1500, approvalThresholdPence: 100000 })).ok, true);
  const custCard = await commercial.saveRateCard(admin, { side: "customer", name: "Customer test card", notes: null });
  const engCard = await commercial.saveRateCard(admin, { side: "engineer", name: "Engineer test card", notes: null });
  if (!custCard.ok || !engCard.ok) throw new Error("rate cards failed");
  check("support cannot create versions", (await commercial.saveRateCardVersion(support, null, version({ rateCardId: custCard.id }))).ok, false);
  const std = await commercial.saveRateCardVersion(admin, null, version({ rateCardId: custCard.id }));
  check("a draft version is created without changing live rates", [std.ok, (await commercial.resolveJobRateFor({ side: "customer", asOf: from, durationMinutes: 120, context: { partnerOrganisationId: org1Id } })).ok], [true, false]);
  if (!std.ok) throw new Error("version failed");
  check("a version cannot skip approval", (await commercial.moveRateCardVersion(admin, std.id, "active")).ok, false);
  check("approval records the approver", [reason(await commercial.moveRateCardVersion(admin, std.id, "under_review")), reason(await commercial.moveRateCardVersion(admin, std.id, "approved")), reason(await commercial.moveRateCardVersion(admin, std.id, "active"))], ["ok", "ok", "ok"]);
  check("an active version cannot be edited", (await commercial.saveRateCardVersion(admin, std.id, version({ rateCardId: custCard.id, entries: [{ kind: "hourly", amountPence: 1, unit: null }] }))).ok, false);
  check("nor can its database rows change", await refused(() => prisma.rateCardEntry.update({ where: { versionId_kind: { versionId: std.id, kind: "hourly" } }, data: { amountPence: 1 } }), /draft/), true);
  const tie = await commercial.saveRateCardVersion(admin, null, version({ rateCardId: custCard.id, entries: [{ kind: "hourly", amountPence: 6500, unit: null }] }));
  if (tie.ok) { await commercial.moveRateCardVersion(admin, tie.id, "under_review"); await commercial.moveRateCardVersion(admin, tie.id, "approved"); }
  check("an equally ranked active version is refused as ambiguous", tie.ok ? (await commercial.moveRateCardVersion(admin, tie.id, "active")).ok : false, false);
  const custOrg = await liveVersion(custCard.id, { partnerOrganisationId: org1Id, entries: [{ kind: "hourly", amountPence: 7500, unit: null }] });
  const con = await liveVersion(custCard.id, { partnerOrganisationId: org1Id, contractRef: "C-1", entries: [{ kind: "hourly", amountPence: 8000, unit: null }] });
  if (!custOrg.ok || !con.ok) throw new Error(`specific rates failed: ${custOrg.reason ?? ""} ${con.reason ?? ""}`);
  contractVersion = con.id;
  const engStd = await liveVersion(engCard.id, { entries: [{ kind: "hourly", amountPence: 4000, unit: null }] });
  const engClass = await liveVersion(engCard.id, { engagementClass: "independent_contractor", entries: [{ kind: "hourly", amountPence: 4500, unit: null }] });
  check("engineer rate cards activate independently", [engStd.ok, engClass.ok], [true, true]);
  const ctx = { partnerOrganisationId: org1Id, contractRef: "C-1", region: "CF", serviceId: svc.id, serviceCategory: svc.category };
  const contractRate = await commercial.resolveJobRateFor({ side: "customer", asOf: from, durationMinutes: 120, context: ctx });
  check("customer contract rate wins at job level", contractRate.ok ? [contractRate.versionId, contractRate.amountPence, contractRate.kind] : contractRate.reason, [contractVersion, 16000, "hourly"]);
  const orgRate = await commercial.resolveJobRateFor({ side: "customer", asOf: from, durationMinutes: 120, context: { ...ctx, contractRef: null } });
  check("customer rate wins without a contract reference", orgRate.ok ? orgRate.amountPence : orgRate.reason, 15000);
  const stdRate = await commercial.resolveJobRateFor({ side: "customer", asOf: from, durationMinutes: 120, context: { region: "CF" } });
  check("standard rate is the fallback", stdRate.ok ? stdRate.amountPence : stdRate.reason, 12000);
  const engNoClass = await commercial.resolveJobRateFor({ side: "engineer", asOf: from, durationMinutes: 120, context: { region: "CF" } });
  const engWithClass = await commercial.resolveJobRateFor({ side: "engineer", asOf: from, durationMinutes: 120, context: { region: "CF", engagementClass: "independent_contractor" } });
  check("engineer compensation resolves classification before standard", [engNoClass.ok ? engNoClass.amountPence : engNoClass.reason, engWithClass.ok ? engWithClass.amountPence : engWithClass.reason], [8000, 9000]);
}

console.log("\n  Job from work order and margin controls");
let createdJobId = "";
let engUserId = "";
{
  const start = new Date(Date.now() + 96 * HOUR);
  const jobInput = {
    title: "Swap network switches", description: "Install two access switches and test each port.", requirements: "Console cable and laptop.",
    terms: "Expenses as agreed in the quotation. Half is paid if cancelled on the day.", town: "Cardiff", postcodeDistrict: "CF10",
    startsAt: start, durationMinutes: 120, payPence: 9999, travelPence: 500, customerName: "End Customer Ltd",
    siteAddress: "2 Test Way\nCardiff CF10 1AA", contactName: "Site Contact", contactPhone: "07700900124",
    instructions: "Ask at reception", internalNote: "Partner work, margin thin", skillIds: [svc.Skill[0].skillId],
  };
  const created = await partners.createJobFromWorkOrder(admin, order1, jobInput);
  check("an approved work order creates a field job with its commercial snapshot", created.ok, true);
  if (!created.ok) throw new Error(created.reason);
  createdJobId = created.id;
  const job = await prisma.fieldJob.findUniqueOrThrow({ where: { id: created.id }, include: { Commercial: true, WorkOrder: true } });
  check("the accepted quotation sets the customer charge and the engineer card sets pay", [job.Commercial?.customerChargePence, job.payPence, job.travelPence, job.Commercial?.engineerPaySource], [10000, 8000, 500, "rate_card"]);
  check("the work order is linked and awaiting dispatch", [job.WorkOrder?.id, job.WorkOrder?.status, job.WorkOrder?.jobId], [order1, "awaiting_dispatch", created.id]);
  const margin = await commercial.jobMargin(created.id);
  check("margin uses integer pence and separates VAT", margin ? [margin.margin.revenuePence, margin.margin.costsPence, margin.margin.contributionPence, margin.margin.marginBp, margin.margin.vatPence] : null, [10000, 8500, 1500, 1500, 2000]);
  check("support staff cannot change the commercial snapshot", (await commercial.saveJobCommercial(support, created.id, { partnerOrganisationId: org1Id, serviceId: svc.id, contractRef: null, customerChargePence: null, otherDirectCostPence: 0, vatRateBp: 2000, exceptionReason: "" })).ok, false);

  // Engineer is approved for the skill and available, so the linked work order should follow the real job.
  const engUser = crypto.randomUUID();
  engUserId = engUser;
  const engProfile = crypto.randomUUID();
  await prisma.user.create({ data: { id: engUser, email: `engineer-${run}@example.test`, name: "Approved Engineer", passwordHash: "x", role: "ENGINEER", emailVerified: new Date(), updatedAt: new Date() } });
  await prisma.engineerProfile.create({ data: { id: engProfile, userId: engUser, phone: "07700900125", privacyAcceptedAt: new Date(), privacyVersionHash: "x", status: "approved", town: "Cardiff", postcodeDistrict: "CF10", availability: { days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], from: "00:00", to: "23:59", accepting: true }, engagementClass: "independent_contractor", engagementClassNote: "Assessed", engagementClassById: founder.id, engagementClassAt: new Date(), Skill: { create: { id: crypto.randomUUID(), skillId: svc.Skill[0].skillId, level: "expert", verifiedAt: new Date(), verifiedById: admin.id, verifiedHow: "Test" } } } });
  check("offering the linked job moves the work order to offered", [reason(await jobs.offerJob(admin, created.id, [engProfile], 24)), (await prisma.partnerWorkOrder.findUniqueOrThrow({ where: { id: order1 } })).status], ["ok", "offered"]);
  check("accepting moves the work order to accepted", [reason(await jobs.acceptOffer(engUser, created.id)), (await prisma.partnerWorkOrder.findUniqueOrThrow({ where: { id: order1 } })).status], ["ok", "accepted"]);
  check("the commercial snapshot is frozen after draft", await refused(() => prisma.fieldJobCommercial.update({ where: { jobId: created.id }, data: { customerChargePence: 1 } }), /fixed once the job leaves draft/), true);

  const manual = await jobs.createJob(admin, { ...jobInput, title: "Manual job for contract rate", description: "A separate manual job to test contract rate resolution.", customerName: "Client Ltd", siteAddress: "4 Client Road\nCardiff CF10 1AA", skillIds: [svc.Skill[0].skillId] });
  if (!manual.ok) throw new Error(manual.reason);
  check("a manual job can resolve customer contract and engineer rates", (await commercial.saveJobCommercial(admin, manual.id, { partnerOrganisationId: org1Id, serviceId: svc.id, contractRef: "C-1", customerChargePence: null, otherDirectCostPence: 0, vatRateBp: 2000, exceptionReason: "" })).ok, true);
  const mJob = await prisma.fieldJob.findUniqueOrThrow({ where: { id: manual.id }, include: { Commercial: true } });
  check("contract price and classification pay are stored on the snapshot", [mJob.Commercial?.customerChargePence, mJob.Commercial?.customerRateVersionId, mJob.payPence, mJob.Commercial?.engineerPaySource], [16000, contractVersion, 8000, "rate_card"]);
  const manualBase = { ...jobInput, payPence: 8000, customerName: "Client Ltd", siteAddress: "4 Client Road\nCardiff CF10 1AA" };
  check("a non-commercial edit on a draft job with a snapshot is allowed", (await jobs.updateJob(admin, manual.id, { ...manualBase, title: "Manual job for contract rate edited" })).ok, true);
  const payEdit = await jobs.updateJob(admin, manual.id, { ...manualBase, payPence: 9000 });
  check("draft edits cannot replace rate-card-derived pay while keeping its provenance", [payEdit.ok, payEdit.ok ? "" : /Engineer pay is set by the active rate card/.test(payEdit.reason)], [false, true]);
  const tampered = await jobs.createJob(admin, { ...jobInput, title: "Tamper margin job", description: "A draft job used to test the commercial gate before offering.", customerName: "Client Ltd", siteAddress: "6 Client Road\nCardiff CF10 1AA", skillIds: [svc.Skill[0].skillId] });
  if (!tampered.ok) throw new Error(tampered.reason);
  check("a healthy draft snapshot is saved", (await commercial.saveJobCommercial(admin, tampered.id, { partnerOrganisationId: org1Id, serviceId: svc.id, contractRef: "C-1", customerChargePence: null, otherDirectCostPence: 0, vatRateBp: 2000, exceptionReason: "" })).ok, true);
  await prisma.fieldJobCommercial.update({ where: { jobId: tampered.id }, data: { customerChargePence: 1000 } });
  const tamperedOffer = await jobs.offerJob(admin, tampered.id, [engProfile], 24);
  check("offering refuses a snapshot left below the minimum margin without founder approval", [tamperedOffer.ok, tamperedOffer.ok ? "" : /minimum contribution margin/.test(tamperedOffer.reason)], [false, true]);

  const loss = await jobs.createJob(admin, { ...jobInput, title: "Loss making job check", description: "A separate manual job to test the minimum margin gate.", customerName: "Client Ltd", siteAddress: "5 Client Road\nCardiff CF10 1AA", skillIds: [svc.Skill[0].skillId] });
  if (!loss.ok) throw new Error(loss.reason);
  check("an admin cannot override the customer charge", (await commercial.saveJobCommercial(admin, loss.id, { partnerOrganisationId: org1Id, serviceId: svc.id, contractRef: null, customerChargePence: 1000, otherDirectCostPence: 0, vatRateBp: 2000, exceptionReason: "I want to discount this job." })).ok, false);
  check("the founder needs a reason below the minimum margin", (await commercial.saveJobCommercial(founder, loss.id, { partnerOrganisationId: org1Id, serviceId: svc.id, contractRef: null, customerChargePence: 1000, otherDirectCostPence: 0, vatRateBp: 2000, exceptionReason: "short" })).ok, false);
  check("the founder can approve a loss-making job with a written reason", (await commercial.saveJobCommercial(founder, loss.id, { partnerOrganisationId: org1Id, serviceId: svc.id, contractRef: null, customerChargePence: 1000, otherDirectCostPence: 0, vatRateBp: 2000, exceptionReason: "Client relationship and travel time." })).ok, true);
  const lc = await prisma.fieldJobCommercial.findUniqueOrThrow({ where: { jobId: loss.id } });
  check("the exception is recorded and the snapshot keeps the honest negative margin", [lc.approvedById, lc.exceptionReason, (await commercial.jobMargin(loss.id))?.margin.contributionPence], [founder.id, "Client relationship and travel time.", -7500]);
}

console.log("\n  Completion, guards and isolation");
{
  for (const to of ["en_route", "on_site", "in_progress", "work_done"]) {
    const moved = await jobs.moveJob(engUserId, createdJobId, to, "");
    if (!moved.ok) throw new Error(`${to}: ${moved.reason}`);
  }
  const reportInput = { outcome: "complete" as const, workDone: "Replaced both switches and tested every port.", findings: null, equipment: null, materials: null, testing: "Every port passed.", outstanding: null, acknowledgedBy: null };
  const firstReport = await jobs.submitReport(engUserId, createdJobId, reportInput);
  const report1 = await prisma.fieldJobReport.findFirstOrThrow({ where: { jobId: createdJobId, version: 1 } });
  const firstReview = await jobs.reviewReport(admin, createdJobId, report1.id, true, "");
  const earning = await prisma.fieldJobEarning.findFirstOrThrow({ where: { jobId: createdJobId, kind: "job" } });
  const paid = await jobs.markPaid(founder, earning.id, new Date().toISOString().slice(0, 10), "FP-9001");
  check("the first completion records one payment obligation and moves the work order for acceptance", [reason(firstReport), reason(firstReview), reason(paid), await prisma.fieldJobEarning.count({ where: { jobId: createdJobId, kind: "job" } }), (await prisma.partnerWorkOrder.findUniqueOrThrow({ where: { id: order1 } })).status], ["ok", "ok", "ok", 1, "customer_acceptance_pending"]);
  const rework = await partners.respondToCompletion(actor1, order1, false, "The report is missing test results.");
  check("partner rework reopens the field job and keeps the recorded payment", [reason(rework), (await prisma.fieldJob.findUniqueOrThrow({ where: { id: createdJobId } })).status, (await prisma.partnerWorkOrder.findUniqueOrThrow({ where: { id: order1 } })).status, (await prisma.fieldJobEarning.findFirstOrThrow({ where: { jobId: createdJobId, kind: "job" } })).status], ["ok", "rework_required", "rework_required", "paid"]);
  const secondReport = await jobs.submitReport(engUserId, createdJobId, { ...reportInput, testing: "Every port passed on the second visit as well." });
  const report2 = await prisma.fieldJobReport.findFirstOrThrow({ where: { jobId: createdJobId, version: 2 } });
  const secondReview = await jobs.reviewReport(admin, createdJobId, report2.id, true, "");
  check("the engineer can resubmit and staff can approve without creating a second payment", [reason(secondReport), reason(secondReview), await prisma.fieldJobEarning.count({ where: { jobId: createdJobId, kind: "job" } }), (await prisma.partnerWorkOrder.findUniqueOrThrow({ where: { id: order1 } })).status], ["ok", "ok", 1, "customer_acceptance_pending"]);
  check("the partner can then accept completion and close the reworked work order", [reason(await partners.respondToCompletion(actor1, order1, true, "")), (await prisma.partnerWorkOrder.findUniqueOrThrow({ where: { id: order1 } })).status], ["ok", "closed"]);

  await prisma.partnerWorkOrder.update({ where: { id: order2 }, data: { status: "customer_acceptance_pending" } });
  check("a partner requests rework with a reason", [reason(await partners.respondToCompletion(actor1, order2, false, "The report is missing test results.")), (await prisma.partnerWorkOrder.findUniqueOrThrow({ where: { id: order2 } })).status], ["ok", "rework_required"]);
  await prisma.partnerWorkOrder.update({ where: { id: order2 }, data: { status: "customer_acceptance_pending" } });
  check("a partner accepts completion and closes the work order", [reason(await partners.respondToCompletion(actor1, order2, true, "")), (await prisma.partnerWorkOrder.findUniqueOrThrow({ where: { id: order2 } })).status], ["ok", "closed"]);
  check("another partner cannot close it", (await partners.respondToCompletion(actor2, order2, true, "")).ok, false);
  check("work orders cannot be deleted", await refused(() => prisma.partnerWorkOrder.delete({ where: { id: order1 } }), /cannot be deleted/), true);
  check("work order history cannot be rewritten or deleted", [await refused(() => prisma.partnerWorkOrderEvent.updateMany({ where: { workOrderId: order1 }, data: { note: "x" } }), /history cannot be changed/), await refused(() => prisma.partnerWorkOrderEvent.deleteMany({ where: { workOrderId: order1 } }), /history cannot be changed/)], [true, true]);
  const answeredQuote = await prisma.workOrderQuotation.findFirstOrThrow({ where: { workOrderId: order1 } });
  check("answered quotations cannot change", await refused(() => prisma.workOrderQuotation.update({ where: { id: answeredQuote.id }, data: { status: "draft" } }), /already been answered/), true);
  const openTables = await prisma.$queryRaw<{ t: string }[]>`
    SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND (c.relname LIKE 'Partner%' OR c.relname LIKE 'WorkOrder%' OR c.relname LIKE 'RateCard%' OR c.relname IN ('ServiceCatalogueItem', 'ServiceCatalogueSkill', 'FieldJobCommercial', 'FieldCommercialSetting'))
      AND (NOT c.relrowsecurity OR has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('authenticated', c.oid, 'SELECT'))`;
  check("no partner or commercial table can be read through the public API", openTables, []);
  const auditText = JSON.stringify(await prisma.auditLog.findMany({ where: { action: { startsWith: "field_partner." } }, select: { metadata: true } })) + JSON.stringify(await prisma.auditLog.findMany({ where: { action: { startsWith: "field_commercial." } }, select: { metadata: true } }));
  check("partner and commercial audit metadata carries no names, emails, addresses or notes", [auditText.includes("Example MSP"), auditText.includes("@example.test"), auditText.includes("Cardiff"), auditText.includes("Install network"), auditText.includes("discount")], [false, false, false, false, false]);
}

console.log(`\n  ${passed} passed, ${failed} failed\n`);
await prisma.$disconnect();
process.exit(failed ? 1 : 0);
