/**
 * Field services partner portal and commercial rules that need no database.
 * Run with: npm run test:field-services-partners
 */
import {
  canApprovePartnerQuotation, canCreatePartnerWorkOrder, canManagePartnerMembers, canManagePartnerSites,
  canMessagePartner, canSeePartnerCosts, canViewPartnerReports, checkPartnerApplicationMove, checkWorkOrderMove,
  partnerApplicationProblems, partnerOwns, partnerCancelProblem, parseWorkOrderCsv, SERVICE_CATEGORIES,
  workOrderProblems, workOrderReference, workOrderStatusForJob, workOrderStatusLabel, type PartnerApplicationInput,
  type WorkOrderInput,
} from "../lib/field-services/partners-core";
import fs from "node:fs";
import { privacyNoticeCoversPartners } from "../lib/field-services/switch";
import {
  checkRateVersionMove, commercialProblems, commercialSettingProblems, DEFAULT_COMMERCIAL_SETTINGS, formatMarginBp,
  marginSummary, priceForDuration, quotationItemProblems, quotationTotals, rateKindLabel, ratePrecedenceLabel,
  rateVersionProblems, rateVersionsConflict, rateVersionsOverlap, resolveJobRate, resolveRate,
  type RateCardEntryInput, type RateContext, type RateVersionCandidate,
} from "../lib/field-services/commercial-core";

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}

console.log("\n  Partner privacy gate");
{
  const draft = fs.readFileSync("docs/field-services/privacy-notice-draft.md", "utf8");
  check("the drafted partner section opens registration once published", privacyNoticeCoversPartners({ status: "PUBLISHED", body: draft }), true);
  check("a draft or unfinished policy does not", [privacyNoticeCoversPartners({ status: "DRAFT", body: draft }), privacyNoticeCoversPartners({ status: "PUBLISHED", body: `${draft}\n[FOUNDER TO CONFIRM: a period]` }), privacyNoticeCoversPartners({ status: "PUBLISHED", body: "## Partner organisations and their people\n\nToo short." })], [false, false, false]);
}

console.log("\n  Partner roles and isolation");
{
  check("organisation admins manage members and sites", [canManagePartnerMembers("org_admin"), canManagePartnerSites("org_admin"), canManagePartnerMembers("dispatch_requester")], [true, true, false]);
  check("dispatch and technical roles can request work", [canCreatePartnerWorkOrder("org_admin"), canCreatePartnerWorkOrder("dispatch_requester"), canCreatePartnerWorkOrder("technical_contact"), canCreatePartnerWorkOrder("reporting_user")], [true, true, true, false]);
  check("only admin and finance approve quotations and see costs", [canApprovePartnerQuotation("org_admin"), canApprovePartnerQuotation("finance_user"), canApprovePartnerQuotation("dispatch_requester"), canSeePartnerCosts("finance_user"), canSeePartnerCosts("technical_contact")], [true, true, false, true, false]);
  check("reporting users read but do not message", [canViewPartnerReports("reporting_user"), canMessagePartner("reporting_user"), canMessagePartner("technical_contact")], [true, false, true]);
  const org = { organisationId: "org-a" };
  check("records are scoped to the member's own active organisation", [
    partnerOwns({ organisationId: "org-a", userId: "u", role: "org_admin", status: "active" }, org),
    partnerOwns({ organisationId: "org-b", userId: "u", role: "org_admin", status: "active" }, org),
    partnerOwns({ organisationId: "org-a", userId: "u", role: "org_admin", status: "suspended" }, org),
    partnerOwns({ organisationId: "org-a", userId: "u", role: "org_admin", status: "active" }, null),
  ], [true, false, false, false]);
}

console.log("\n  Partner applications");
{
  check("an application can go to review or be approved directly", [
    checkPartnerApplicationMove("submitted", "under_review", "staff").ok,
    checkPartnerApplicationMove("submitted", "approved", "staff").ok,
    checkPartnerApplicationMove("under_review", "info_requested", "staff", "short").ok,
    checkPartnerApplicationMove("under_review", "info_requested", "staff", "Please send your insurance certificate.").ok,
    checkPartnerApplicationMove("approved", "under_review", "staff").ok,
    checkPartnerApplicationMove("approved", "archived", "staff").ok,
  ], [true, true, false, true, false, true]);
  const good: PartnerApplicationInput = {
    organisationName: "Example MSP Ltd", registrationNumber: "12345678", registeredAddress: "1 Test Street, Neath, SA11 1AA",
    country: "GB", website: "https://example.test", businessContactName: "Sam Jones", businessContactEmail: "sam@example.test",
    businessContactPhone: null, financeContactName: null, financeContactEmail: null, serviceDeliveryContactName: null,
    serviceDeliveryContactEmail: null, serviceCategories: [SERVICE_CATEGORIES[0]], expectedJobVolume: null, geographicRequirements: null,
    requiredServiceLevels: null, purchaseOrderRequired: false, billingPreferences: null, commercialRequirements: null, insuranceCompliance: null,
  };
  check("a complete partner application passes", partnerApplicationProblems(good), []);
  check("missing contacts, address and types are named", partnerApplicationProblems({ ...good, organisationName: "", registeredAddress: "short", country: "UK", businessContactEmail: "nope", serviceCategories: [] }).length >= 4, true);
  check("website must be http or https", [partnerApplicationProblems({ ...good, website: "javascript:alert(1)" }).length > 0, partnerApplicationProblems({ ...good, website: "" }).length], [true, 0]);
}

console.log("\n  Work orders");
{
  check("only staff quote, only the partner approves", [
    checkWorkOrderMove("submitted", "awaiting_quotation", "staff").ok,
    checkWorkOrderMove("submitted", "awaiting_quotation", "partner").ok,
    checkWorkOrderMove("awaiting_customer_approval", "approved", "partner").ok,
    checkWorkOrderMove("awaiting_customer_approval", "approved", "staff").ok,
    checkWorkOrderMove("quoted", "awaiting_customer_approval", "staff").ok,
    checkWorkOrderMove("accepted", "cancelled", "partner", "no longer needed").ok,
    checkWorkOrderMove("accepted", "cancelled", "staff", "no longer needed").ok,
  ], [true, false, true, false, true, false, true]);
  check("a reason is needed to cancel or send back", [
    checkWorkOrderMove("submitted", "cancelled", "partner", "short").ok,
    checkWorkOrderMove("submitted", "cancelled", "partner", "No longer needed, thanks.").ok,
    checkWorkOrderMove("quality_review", "rework_required", "staff", "short").ok,
    checkWorkOrderMove("quality_review", "rework_required", "staff", "The report is missing test results.").ok,
  ], [false, true, false, true]);
  check("closed and cancelled are terminal", [checkWorkOrderMove("closed", "submitted", "staff").ok, checkWorkOrderMove("cancelled", "approved", "staff").ok], [false, false]);
  check("a job's state reads on the partner's work order", ["draft", "offered", "accepted", "on_site", "work_done", "report_submitted", "completed", "cancelled"].map(workOrderStatusForJob), ["awaiting_dispatch", "offered", "accepted", "on_site", "work_completed", "report_submitted", "customer_acceptance_pending", "cancelled"]);
  check("work order references are stable", [workOrderReference(1), workOrderStatusLabel("awaiting_customer_approval")], ["CYV-PO-10001", "Awaiting your approval"]);
  check("a partner cannot cancel once an engineer has accepted", [partnerCancelProblem("submitted"), partnerCancelProblem("approved"), partnerCancelProblem("accepted"), partnerCancelProblem("closed")], [null, null, "An engineer is already working on this. Send CYVRIX a message to cancel it.", "This work order is already closed."]);
  const now = new Date("2026-12-18T09:00:00Z");
  const good: WorkOrderInput = {
    title: "Install switches at Cardiff office", description: "Rack and patch two switches with uplinks.", externalReference: "PO-1",
    endCustomerReference: "Cardiff", serviceId: null, siteId: null, requirements: null, requiredCertifications: null, requiredTools: null,
    equipmentDetails: null, requestedStart: new Date("2026-12-20T09:00:00Z"), durationMinutes: 240, priority: "standard", serviceLevel: null,
    purchaseOrderReference: "PO-123",
  };
  check("a complete work order passes", workOrderProblems(good, now), []);
  check("work order problems are named", workOrderProblems({ ...good, title: "x", description: "short", priority: "whenever", durationMinutes: 5, requestedStart: new Date("2026-12-18T08:00:00Z") }, now).length, 5);
  const csv = 'title,description,town,postcode,startsAt,durationMinutes,priority\n"Swap, install",Replace two drives in Neath,Neath,SA11,2026-12-20T09:00,120,urgent\n\nCheck patch panel,Test every port,Swansea,SA1,2026-12-21T10:00,60,';
  const parsed = parseWorkOrderCsv(csv);
  check("bulk CSV keeps quoted commas and defaults blank priority", [parsed.errors, parsed.rows.map((r) => [r.title, r.town, r.priority])], [[], [["Swap, install", "Neath", "urgent"], ["Check patch panel", "Swansea", "standard"]]]);
  check("a bad CSV header is refused", parseWorkOrderCsv("name,text\none,two").errors.length, 1);
  check("only the first 25 rows import", parseWorkOrderCsv("title,description,town,postcode,startsAt,durationMinutes,priority\n" + Array(30).fill("a,b,c,d,e,f,g").join("\n")).rows.length, 25);
}

function version(over: Partial<RateVersionCandidate> & Pick<RateVersionCandidate, "id" | "rateCardId" | "rateCardName" | "side">): RateVersionCandidate {
  return {
    version: 1, status: "active", currency: "GBP", country: "GB", region: null, partnerOrganisationId: null, contractRef: null,
    serviceId: null, serviceCategory: null, skillLevel: null, engagementClass: null, urgency: null, serviceLevel: null,
    contractDurationMonths: null, effectiveFrom: "2026-01-01", effectiveTo: null,
    entries: [{ kind: "hourly", amountPence: 5000 }], ...over,
  };
}

console.log("\n  Rate cards and resolution");
{
  check("rate card lifecycle is stepwise", [
    checkRateVersionMove("draft", "under_review").ok, checkRateVersionMove("under_review", "approved").ok,
    checkRateVersionMove("approved", "active").ok, checkRateVersionMove("active", "expired").ok,
    checkRateVersionMove("draft", "active").ok, checkRateVersionMove("expired", "active").ok,
  ], [true, true, true, true, false, false]);
  const scope = { currency: "GBP", country: "GB", region: null, partnerOrganisationId: null, contractRef: null, serviceId: null, serviceCategory: null, skillLevel: null, engagementClass: null, urgency: null, serviceLevel: null, contractDurationMonths: null, effectiveFrom: "2026-01-01", effectiveTo: null };
  const entries: RateCardEntryInput[] = [{ kind: "hourly", amountPence: 6500 }];
  check("a valid version passes", rateVersionProblems(scope, entries), []);
  check("bad currencies, dates and duplicate entries are refused", [
    rateVersionProblems({ ...scope, currency: "POUNDS" }, entries).length > 0,
    rateVersionProblems({ ...scope, effectiveFrom: "2026-06-01", effectiveTo: "2026-05-01" }, entries).length > 0,
    rateVersionProblems(scope, []).length > 0,
    rateVersionProblems(scope, [{ kind: "hourly", amountPence: 1 }, { kind: "hourly", amountPence: 2 }]).length > 0,
    rateVersionProblems(scope, [{ kind: "magic", amountPence: 1 }]).length > 0,
  ], [true, true, true, true, true]);
  check("rate kind names are human", [rateKindLabel("mileage"), rateKindLabel("unknown")], ["Mileage", "unknown"]);
  const ctx: RateContext = { currency: "GBP", country: "GB", region: "SA", partnerOrganisationId: "org-1", contractRef: "C-1", serviceId: "svc-1" };
  const versions = [
    version({ id: "std", rateCardId: "r-std", rateCardName: "Standard", side: "customer", entries: [{ kind: "hourly", amountPence: 5500 }] }),
    version({ id: "reg", rateCardId: "r-reg", rateCardName: "Regional", side: "customer", region: "SA", entries: [{ kind: "hourly", amountPence: 6000 }] }),
    version({ id: "cust", rateCardId: "r-cust", rateCardName: "Customer", side: "customer", partnerOrganisationId: "org-1", entries: [{ kind: "hourly", amountPence: 7000 }] }),
    version({ id: "con", rateCardId: "r-con", rateCardName: "Contract", side: "customer", partnerOrganisationId: "org-1", contractRef: "C-1", entries: [{ kind: "hourly", amountPence: 7500 }] }),
  ];
  const pick = (vs: RateVersionCandidate[], context = ctx, kind = "hourly", date = "2026-12-18") => resolveRate({ side: "customer", kind, asOf: date, context, versions: vs });
  const resolved = pick(versions);
  check("customer contract rate beats customer, regional and standard", [resolved.ok && resolved.versionId, resolved.ok && resolved.tier, resolved.ok && resolved.sourceLabel], ["con", 4, "Customer contract rate"]);
  check("without a contract the customer rate wins", (() => { const r = pick(versions.slice(0, 3)); return r.ok ? [r.versionId, r.sourceLabel] : r.reason; })(), ["cust", "Customer rate"]);
  check("without customer scope the regional rate wins", (() => { const r = pick(versions.slice(0, 2), { currency: "GBP", country: "GB", region: "SA" }); return r.ok ? [r.versionId, r.sourceLabel] : r.reason; })(), ["reg", "Regional service rate"]);
  check("standard is the fallback", (() => { const r = pick([versions[0]], { currency: "GBP", country: "GB" }); return r.ok ? [r.versionId, r.tier] : r.reason; })(), ["std", 1]);
  check("a version outside its effective window does not match", pick(versions, ctx, "hourly", "2025-12-31").ok, false);
  check("the end date is inclusive", (() => { const r = pick([version({ id: "ended", rateCardId: "r", rateCardName: "Ended", side: "customer", effectiveFrom: "2026-01-01", effectiveTo: "2026-12-18" })]); return r.ok ? r.versionId : r.reason; })(), "ended");
  check("the next day it is expired", pick([version({ id: "ended", rateCardId: "r", rateCardName: "Ended", side: "customer", effectiveFrom: "2026-01-01", effectiveTo: "2026-12-18" })], ctx, "hourly", "2026-12-19").ok, false);
  check("only active versions apply", pick([version({ id: "draft", rateCardId: "r", rateCardName: "Draft", side: "customer", status: "approved" })], ctx).ok, false);
  check("a missing kind does not match", pick(versions, ctx, "mileage").ok, false);
  const tied = [version({ id: "a", rateCardId: "ra", rateCardName: "Alpha", side: "customer", partnerOrganisationId: "org-1" }), version({ id: "b", rateCardId: "rb", rateCardName: "Beta", side: "customer", partnerOrganisationId: "org-1" })];
  const tie = pick(tied);
  check("two equally specific active rates are refused, not guessed", tie.ok, false);
  check("and the refusal names both", tie.ok ? "" : /Alpha v1.*Beta v1/.test(tie.reason), true);
  const engCtx: RateContext = { currency: "GBP", country: "GB", region: "SA", engagementClass: "independent_contractor" };
  const eng = [
    version({ id: "es", rateCardId: "e1", rateCardName: "Engineer standard", side: "engineer", entries: [{ kind: "hourly", amountPence: 3500 }] }),
    version({ id: "er", rateCardId: "e2", rateCardName: "Engineer regional", side: "engineer", region: "SA", entries: [{ kind: "hourly", amountPence: 4000 }] }),
    version({ id: "ec", rateCardId: "e3", rateCardName: "Engineer contractor", side: "engineer", engagementClass: "independent_contractor", entries: [{ kind: "hourly", amountPence: 4500 }] }),
  ];
  const er = resolveRate({ side: "engineer", kind: "hourly", asOf: "2026-12-18", context: engCtx, versions: eng });
  check("engineer compensation resolves independently, classification first", er.ok ? [er.versionId, er.amountPence, ratePrecedenceLabel("engineer", er.tier)] : er.reason, ["ec", 4500, "Classification compensation rate"]);
  check("engineer standard fallback works", (() => { const r = resolveRate({ side: "engineer", kind: "hourly", asOf: "2026-12-18", context: { currency: "GBP", country: "GB" }, versions: [eng[0]] }); return r.ok ? r.amountPence : r.reason; })(), 3500);
  check("job pricing prefers fixed, then hourly pro rata, then half-day or daily", [
    priceForDuration([{ kind: "hourly", amountPence: 5000 }, { kind: "fixed", amountPence: 12000 }], 180),
    priceForDuration([{ kind: "hourly", amountPence: 5000 }, { kind: "daily", amountPence: 30000 }], 180),
    priceForDuration([{ kind: "half_day", amountPence: 16000 }, { kind: "daily", amountPence: 30000 }], 180),
    priceForDuration([{ kind: "half_day", amountPence: 16000 }, { kind: "daily", amountPence: 30000 }], 360),
    priceForDuration([{ kind: "mileage", amountPence: 45 }], 60),
  ], [{ kind: "fixed", amountPence: 12000 }, { kind: "hourly", amountPence: 15000 }, { kind: "half_day", amountPence: 16000 }, { kind: "daily", amountPence: 30000 }, null]);
  const jobStd = version({ id: "jstd", rateCardId: "j1", rateCardName: "Job standard", side: "customer", entries: [{ kind: "fixed", amountPence: 10000 }] });
  const jobContract = version({ id: "jcon", rateCardId: "j2", rateCardName: "Job contract", side: "customer", partnerOrganisationId: "org-1", entries: [{ kind: "hourly", amountPence: 8000 }] });
  const jr = resolveJobRate({ side: "customer", asOf: "2026-12-18", durationMinutes: 120, context: { currency: "GBP", country: "GB", partnerOrganisationId: "org-1" }, versions: [jobStd, jobContract] });
  check("job resolution applies scope precedence before the pricing basis", jr.ok ? [jr.versionId, jr.amountPence, jr.kind] : jr.reason, ["jcon", 16000, "hourly"]);
  const overlapBase = version({ id: "o1", rateCardId: "o", rateCardName: "One", side: "customer", region: "SA", entries: [{ kind: "hourly", amountPence: 1 }] });
  check("equal precedence and specificity conflict, while a narrower or broader scope does not", [
    rateVersionsConflict(overlapBase, { ...overlapBase, id: "c1" }),
    rateVersionsConflict(overlapBase, version({ id: "c2", rateCardId: "c2", rateCardName: "Standard", side: "customer", entries: [{ kind: "hourly", amountPence: 1 }] })),
    rateVersionsConflict(overlapBase, { ...overlapBase, id: "c3", contractRef: "C-1" }),
  ], [true, false, false]);
  check("overlapping active scopes are detected", [
    rateVersionsOverlap(overlapBase, { ...overlapBase, id: "o2", effectiveFrom: "2026-12-01" }),
    rateVersionsOverlap(overlapBase, { ...overlapBase, id: "o3", currency: "EUR" }),
    rateVersionsOverlap(overlapBase, { ...overlapBase, id: "o4", region: "CF" }),
    rateVersionsOverlap(overlapBase, { ...overlapBase, id: "o5", entries: [{ kind: "mileage", amountPence: 45 }] }),
    rateVersionsOverlap({ ...overlapBase, effectiveTo: "2026-06-30" }, { ...overlapBase, id: "o6", effectiveFrom: "2026-07-01" }),
    rateVersionsOverlap({ ...overlapBase, effectiveTo: "2026-06-30" }, { ...overlapBase, id: "o7", effectiveFrom: "2026-06-30" }),
  ], [true, false, false, false, false, true]);
}

{
  const jobViews = fs.readFileSync("lib/field-services/job-views.ts", "utf8");
  check("engineer views never select commercial fields", /Commercial|customerCharge|partnerOrganisation|margin|otherDirectCost/i.test(jobViews), false);
}

console.log("\n  Quotations and margins");
{
  check("quotation lines are validated", [quotationItemProblems([]).length > 0, quotationItemProblems([{ description: "Engineer hourly", quantity: 4, unitPence: 7500 }]), quotationItemProblems([{ description: "x", quantity: 0, unitPence: -1 }]).length >= 2], [true, [], true]);
  check("quotation totals add VAT to the nearest penny", quotationTotals([{ description: "Hourly", quantity: 3, unitPence: 3333 }, { description: "Mileage", quantity: 20, unitPence: 45 }]), { currency: "GBP", netPence: 10899, vatRateBp: 2000, vatPence: 2180, totalPence: 13079 });
  const m = marginSummary({ revenuePence: 20000, payPence: 10000, travelPence: 2000, otherDirectCostPence: 1000, vatRateBp: 2000 });
  check("contribution excludes VAT and shows margin and totals", [m.costsPence, m.contributionPence, m.marginBp, m.vatPence, m.totalInvoicePence, m.belowMinimum, m.belowTarget], [13000, 7000, 3500, 4000, 24000, false, false]);
  const low = marginSummary({ revenuePence: 20000, payPence: 16000, travelPence: 0, otherDirectCostPence: 1000, vatRateBp: 2000 });
  check("a below-minimum job is flagged, not hidden", [low.marginBp, low.belowMinimum, formatMarginBp(low.marginBp)], [1500, false, "15.0%"]);
  check("a loss-making job is visible", marginSummary({ revenuePence: 10000, payPence: 12000, travelPence: 0, otherDirectCostPence: 0, vatRateBp: 0 }).contributionPence, -2000);
  check("commercial settings are checked", [commercialSettingProblems(DEFAULT_COMMERCIAL_SETTINGS), commercialSettingProblems({ targetMarginBp: 1000, minimumMarginBp: 2000, approvalThresholdPence: 0 }).length > 0, commercialSettingProblems({ targetMarginBp: 20000, minimumMarginBp: 0, approvalThresholdPence: 0 }).length > 0], [[], true, true]);
  const lossInput = { revenuePence: 10000, payPence: 9500, travelPence: 0, otherDirectCostPence: 0, vatRateBp: 2000 };
  check("an admin cannot approve below-minimum work", /Only the founder/.test(commercialProblems(lossInput, DEFAULT_COMMERCIAL_SETTINGS, "ADMIN", "long enough reason") ?? ""), true);
  check("the founder needs a written reason", /Give a reason/.test(commercialProblems(lossInput, DEFAULT_COMMERCIAL_SETTINGS, "SUPER_ADMIN", "too short") ?? ""), true);
  check("the founder can approve with a reason", commercialProblems(lossInput, DEFAULT_COMMERCIAL_SETTINGS, "SUPER_ADMIN", "Client relationship and travel time."), null);
  check("above-minimum work needs no exception", commercialProblems({ revenuePence: 20000, payPence: 10000, travelPence: 2000, otherDirectCostPence: 0, vatRateBp: 2000 }, DEFAULT_COMMERCIAL_SETTINGS, "ADMIN", ""), null);
  check("a negative amount is refused", commercialProblems({ ...lossInput, revenuePence: -1 }, DEFAULT_COMMERCIAL_SETTINGS, "SUPER_ADMIN", "long enough reason"), "Enter the customer charge in pounds.");
}

console.log(`\n  ${passed} passed, ${failed} failed\n`);
if (failed) process.exit(1);
