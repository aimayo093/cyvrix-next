/**
 * Phase 7 against a real Postgres: customer invoice drafts from accepted
 * quotations and completed jobs, payment terms, issuing/freezing, receipts,
 * disputes, partner scoping, CSV export and server-only RLS.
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
process.env.FIELD_SERVICES_CUSTOMER_INVOICE_ISSUER = "CYVRIX LIMITED\n1 Test Road\nNeath SA11 1AA";
process.env.FIELD_SERVICES_CUSTOMER_PAYMENT_DETAILS = "Bank: Example\nQuote the invoice reference.";
for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_HOST", "MAIL_USERNAME", "MAIL_PASSWORD", "MAIL_PORT", "RESEND_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[key];

const { prisma } = await import("../lib/prisma");
const billing = await import("../lib/field-services/billing");
const core = await import("../lib/field-services/billing-core");
const jobsCore = await import("../lib/field-services/jobs-core");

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
    return why.test(text) ? true : text.slice(0, 400);
  }
}
const run = crypto.randomUUID().slice(0, 8);
const today = jobsCore.londonParts(new Date()).date;
const issueDay = core.addDays(today, -40);

async function makeUser(role: "ADMIN" | "SUPER_ADMIN" | "SUPPORT_AGENT" | "CLIENT", label: string) {
  const id = crypto.randomUUID();
  await prisma.user.create({ data: { id, email: `${label}-${run}@example.test`, name: label, passwordHash: "x", role, updatedAt: new Date() } });
  return id;
}
const adminId = await makeUser("ADMIN", "billing-admin");
const founderId = await makeUser("SUPER_ADMIN", "billing-founder");
const supportId = await makeUser("SUPPORT_AGENT", "billing-support");
const partnerUserId = await makeUser("CLIENT", "billing-partner");
const otherUserId = await makeUser("CLIENT", "billing-other");
const admin = { id: adminId, role: "ADMIN" as const };
const founder = { id: founderId, role: "SUPER_ADMIN" as const };
const support = { id: supportId, role: "SUPPORT_AGENT" as const };

async function makeOrg(label: string, terms: number) {
  const id = crypto.randomUUID();
  await prisma.partnerOrganisation.create({
    data: { id, name: `${label} Ltd`, registeredAddress: `1 ${label} Way\nSwansea SA1 1AA`, country: "GB", paymentTermsDays: terms },
  });
  return id;
}
const org1Id = await makeOrg("Example MSP", 14);
const org2Id = await makeOrg("Other Partner", 30);
const actorAdmin = { userId: partnerUserId, membershipId: crypto.randomUUID(), organisationId: org1Id, role: "org_admin", status: "active", name: "Partner One", orgStatus: "active" };
const actorFinance = { ...actorAdmin, role: "finance_user" };
const actorDispatch = { ...actorAdmin, role: "dispatch_requester" };
const actorOther = { userId: otherUserId, membershipId: crypto.randomUUID(), organisationId: org2Id, role: "org_admin", status: "active", name: "Other Partner", orgStatus: "active" };

const workOrderId = crypto.randomUUID();
const quotationId = crypto.randomUUID();
const workOrder = await prisma.partnerWorkOrder.create({
  data: {
    id: workOrderId, organisationId: org1Id, createdById: partnerUserId, createdByName: "Partner One", title: "Switch deployment", description: "Replace the core switch.", status: "approved", purchaseOrderReference: "PO-42",
    Quotation: {
      create: {
        id: quotationId, version: 1, status: "draft", currency: "GBP", netPence: 15000, vatRateBp: 2000, vatPence: 3000, totalPence: 18000, createdById: adminId,
        Item: {
          create: [
            { id: crypto.randomUUID(), description: "Engineer on site", quantity: 2, unitPence: 5000, totalPence: 10000 },
            { id: crypto.randomUUID(), description: "Travel", quantity: 1, unitPence: 5000, totalPence: 5000 },
          ],
        },
      },
    },
  },
});
void workOrder;
await prisma.workOrderQuotation.update({ where: { id: quotationId }, data: { status: "accepted", sentAt: new Date(), respondedById: partnerUserId, respondedAt: new Date() } });

const jobId = crypto.randomUUID();
const job = await prisma.fieldJob.create({
  data: {
    id: jobId, status: "completed", title: "Network install", description: "Install network cabinet.", terms: "Test terms.", town: "Neath", postcodeDistrict: "SA11",
    startsAt: new Date(`${issueDay}T09:00:00Z`), durationMinutes: 120, payPence: 8000, travelPence: 0, engineerName: "Test Engineer", customerName: "Direct Customer Ltd", siteAddress: "2 Direct Way\nNeath SA11 1AA", createdById: adminId,
    Commercial: { create: { id: crypto.randomUUID(), customerChargePence: 9000, vatRateBp: 2000, currency: "GBP", createdById: adminId } },
  },
});
void job;

console.log("\n  Drafting customer invoices");
let invoiceId = "";
let invoiceReference = "";
{
  check("support staff cannot raise customer invoices", (await billing.draftInvoiceForWorkOrder(support, workOrderId)).ok, false);
  const draft = await billing.draftInvoiceForWorkOrder(admin, workOrderId);
  check("an accepted quotation creates a draft invoice", draft.ok, true);
  if (!draft.ok) throw new Error(draft.reason);
  invoiceId = draft.id;
  const invoice = await prisma.customerInvoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { Line: { orderBy: { sortOrder: "asc" } } } });
  invoiceReference = core.customerInvoiceReference(invoice.number);
  check("the draft snapshots the quotation lines, totals and partner terms", [
    invoice.status, invoice.billToName, invoice.paymentTermsDays, invoice.purchaseOrderReference,
    invoice.netPence, invoice.vatPence, invoice.totalPence, invoice.Line.map((l) => [l.description, l.quantity, l.unitPence, l.totalPence]),
  ], [
    "draft", "Example MSP Ltd", 14, "PO-42", 15000, 3000, 18000,
    [["Engineer on site", 2, 5000, 10000], ["Travel", 1, 5000, 5000]],
  ]);
  check("the invoice reference uses the sequence number", invoiceReference, `CYV-INV-${10_000 + invoice.number}`);
  check("a second active invoice for the same work order is refused", (await billing.draftInvoiceForWorkOrder(admin, workOrderId)).ok, false);
  check("a draft is hidden from the partner portal", [(await billing.partnerCustomerInvoiceRows(actorAdmin, today)).length, await billing.customerInvoiceForPartner(actorAdmin, invoiceId)], [0, null]);
  check("an invoice line cannot be changed", await refused(() => prisma.customerInvoiceLine.update({ where: { id: invoice.Line[0].id }, data: { description: "Hacked" } }), /cannot be changed/), true);
  const edited = await billing.updateCustomerInvoiceDraft(admin, invoiceId, {
    billToName: "Example MSP Ltd", billToAddress: "1 Example MSP Way\nSwansea SA1 1AA", billToEmail: "ap@example.test",
    purchaseOrderReference: "PO-42", notes: "Thanks for your business.", paymentTermsDays: 30,
  });
  check("a draft can be edited and terms updated before issue", edited.ok, true);

  delete process.env.FIELD_SERVICES_CUSTOMER_INVOICE_ISSUER;
  const noIssuer = await billing.issueCustomerInvoice(admin, invoiceId, issueDay);
  check("issuing is refused until the issuer details are configured", [noIssuer.ok, noIssuer.ok ? "" : /FIELD_SERVICES_CUSTOMER_INVOICE_ISSUER/.test(noIssuer.reason)], [false, true]);
  process.env.FIELD_SERVICES_CUSTOMER_INVOICE_ISSUER = "CYVRIX LIMITED\n1 Test Road\nNeath SA11 1AA";
  const future = await billing.issueCustomerInvoice(admin, invoiceId, core.addDays(today, 1));
  check("an invoice cannot be dated in the future", future.ok, false);
  const issued = await billing.issueCustomerInvoice(admin, invoiceId, issueDay);
  check("the invoice can be issued with a frozen due date", issued.ok, true);
  const afterIssue = await prisma.customerInvoice.findUniqueOrThrow({ where: { id: invoiceId } });
  check("issue sets due date, issuer snapshot and payment details", [
    afterIssue.status, core.isoDay(afterIssue.issuedOn), core.isoDay(afterIssue.dueOn), afterIssue.issuerDetails, afterIssue.paymentDetails,
  ], ["issued", issueDay, core.addDays(issueDay, 30), "CYVRIX LIMITED\n1 Test Road\nNeath SA11 1AA", "Bank: Example\nQuote the invoice reference."]);
  check("an issued invoice cannot be edited", await refused(() => prisma.customerInvoice.update({ where: { id: invoiceId }, data: { billToName: "Changed" } }), /cannot be changed/), true);
}

console.log("\n  Partner access, disputes and payments");
{
  const partnerRows = await billing.partnerCustomerInvoiceRows(actorFinance, today);
  check("the partner finance user sees the issued invoice and its standing", [partnerRows.length, partnerRows[0]?.id, partnerRows[0]?.standing, partnerRows[0]?.balancePence], [1, invoiceId, "overdue", 18000]);
  check("another organisation cannot read or dispute it", [await billing.customerInvoiceForPartner(actorOther, invoiceId), (await billing.openCustomerInvoiceDispute(actorOther, invoiceId, "This is not our invoice at all.")).ok], [null, false]);
  check("dispatch-only partner users cannot raise disputes", (await billing.openCustomerInvoiceDispute(actorDispatch, invoiceId, "The charge looks wrong to me.")).ok, false);
  check("finance users can raise a dispute", (await billing.openCustomerInvoiceDispute(actorFinance, invoiceId, "The travel charge was already included in the quote.")).ok, true);
  check("a second open dispute is refused", (await billing.openCustomerInvoiceDispute(actorFinance, invoiceId, "Another complaint about the same invoice.")).ok, false);
  check("disputed invoices show as disputed and cannot take a payment", [
    (await billing.partnerCustomerInvoiceRows(actorFinance, today))[0]?.standing,
    (await billing.recordCustomerPayment(founder, invoiceId, { amountPence: 18000, paidOn: today, reference: "BACS-1" })).ok,
  ], ["disputed", false]);
  const resolved = await billing.resolveCustomerInvoiceDispute(admin, (await prisma.customerInvoiceDispute.findFirstOrThrow({ where: { invoiceId, status: "open" } })).id, "Travel was duplicated; a corrected invoice is being handled.");
  check("staff resolve the dispute", resolved.ok, true);
  const second = await billing.openCustomerInvoiceDispute(actorFinance, invoiceId, "Querying the engineer hours shown here.");
  const openSecond = await prisma.customerInvoiceDispute.findFirstOrThrow({ where: { invoiceId, status: "open" } });
  check("the partner can open and withdraw a fresh dispute", [second.ok, (await billing.withdrawCustomerInvoiceDispute(actorFinance, openSecond.id)).ok, (await prisma.customerInvoiceDispute.findUniqueOrThrow({ where: { id: openSecond.id } })).status], [true, true, "withdrawn"]);

  check("only the founder can record customer payments", (await billing.recordCustomerPayment(admin, invoiceId, { amountPence: 5000, paidOn: today, reference: "BACS-2" })).ok, false);
  check("the founder can record a partial payment", (await billing.recordCustomerPayment(founder, invoiceId, { amountPence: 5000, paidOn: today, reference: "BACS-2" })).ok, true);
  const afterPartial = await billing.partnerCustomerInvoiceRows(actorFinance, today);
  check("partial payment reduces the balance", [afterPartial[0]?.paidPence, afterPartial[0]?.balancePence, afterPartial[0]?.standing], [5000, 13000, "overdue"]);
  check("an overpayment is refused", (await billing.recordCustomerPayment(founder, invoiceId, { amountPence: 13001, paidOn: today, reference: "BACS-3" })).ok, false);
  check("the database also refuses an overpayment", await refused(() => prisma.customerInvoicePayment.create({
    data: { id: crypto.randomUUID(), invoiceId, amountPence: 20000, paidOn: new Date(`${today}T00:00:00Z`), reference: "BAD", recordedById: founderId },
  }), /outstanding balance/), true);
  check("a payment cannot be reversed by an administrator", (await billing.reverseCustomerPayment(admin, (await prisma.customerInvoicePayment.findFirstOrThrow({ where: { invoiceId } })).id, "Recorded against the wrong invoice.")).ok, false);
  check("the founder records the balance", (await billing.recordCustomerPayment(founder, invoiceId, { amountPence: 13000, paidOn: today, reference: "BACS-3" })).ok, true);
  check("paid in full shows as paid", (await billing.partnerCustomerInvoiceRows(actorFinance, today))[0]?.standing, "paid");
  const firstPayment = await prisma.customerInvoicePayment.findFirstOrThrow({ where: { invoiceId, reference: "BACS-2" } });
  check("the founder can reverse one payment", (await billing.reverseCustomerPayment(founder, firstPayment.id, "BACS-2 bounced; the balance is outstanding again.")).ok, true);
  check("reversal restores the outstanding balance", [(await billing.partnerCustomerInvoiceRows(actorFinance, today))[0]?.paidPence, (await billing.partnerCustomerInvoiceRows(actorFinance, today))[0]?.balancePence], [13000, 5000]);
  const allActive = await prisma.customerInvoicePayment.findMany({ where: { invoiceId, reversedAt: null } });
  check("an issued invoice with an active payment cannot be voided", (await billing.voidCustomerInvoice(admin, invoiceId, "Invoice raised in error and should be voided.")).ok, false);
  for (const payment of allActive) await billing.reverseCustomerPayment(founder, payment.id, "Reversed before voiding the incorrect invoice.");
  check("after all payments are reversed the invoice can be voided", (await billing.voidCustomerInvoice(admin, invoiceId, "Corrected invoice will be reissued on fresh terms.")).ok, true);
  const voided = await prisma.customerInvoice.findUniqueOrThrow({ where: { id: invoiceId } });
  check("voiding keeps the record and history", [voided.status, voided.voidReason, Boolean(voided.voidedAt)], ["void", "Corrected invoice will be reissued on fresh terms.", true]);
  const reissued = await billing.draftInvoiceForWorkOrder(admin, workOrderId);
  check("a voided source can be invoiced again", reissued.ok, true);
}

console.log("\n  Direct job invoices and CSV register");
let jobInvoiceNumber = 0;
{
  const draft = await billing.draftInvoiceForJob(admin, jobId);
  check("a completed direct job creates a draft invoice", draft.ok, true);
  if (!draft.ok) throw new Error(draft.reason);
  const invoice = await prisma.customerInvoice.findUniqueOrThrow({ where: { id: draft.id }, include: { Line: true } });
  jobInvoiceNumber = invoice.number;
  check("the direct job invoice snapshots customer, terms and commercial totals", [
    invoice.billToName, invoice.paymentTermsDays, invoice.netPence, invoice.vatPence, invoice.totalPence, invoice.Line.length, invoice.Line[0]?.description.includes("Network install"),
  ], ["Direct Customer Ltd", 30, 9000, 1800, 10800, 1, true]);
  check("the direct job cannot be invoiced twice", (await billing.draftInvoiceForJob(admin, jobId)).ok, false);
  check("a draft can be voided and discarded", (await billing.voidCustomerInvoice(admin, draft.id, "Test draft discarded before issue.")).ok, true);
  const csv = await billing.accountingCsvForRange(issueDay, issueDay);
  check("the accounting CSV includes issued invoices in the date range", [csv.split("\r\n")[0].startsWith("invoice_number,"), csv.includes(invoiceReference), csv.includes("Example MSP Ltd"), csv.includes("18000")], [true, true, true, true]);
  check("the CSV excludes invoices outside the range", csv.includes(`CYV-INV-${10_000 + jobInvoiceNumber}`), false);
}

console.log("\n  Server-only tables");
{
  const publicTables = await prisma.$queryRaw<{ t: string }[]>`
    SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN ('CustomerInvoice','CustomerInvoiceLine','CustomerInvoicePayment','CustomerInvoiceDispute','CustomerInvoiceEvent')
      AND (NOT c.relrowsecurity OR has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('authenticated', c.oid, 'SELECT'))`;
  check("customer billing tables are server-only", publicTables, []);
  const publicCounters = await prisma.$queryRaw<{ s: string }[]>`
    SELECT c.relname AS s FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'S'
      AND c.relname IN ('FieldJob_number_seq','PartnerWorkOrder_number_seq','CustomerInvoice_number_seq')
      AND (has_sequence_privilege('anon', c.oid, 'USAGE, SELECT, UPDATE') OR has_sequence_privilege('authenticated', c.oid, 'USAGE, SELECT, UPDATE'))`;
  check("job, work order and invoice number counters are server-only", publicCounters, []);
  const event = await prisma.customerInvoiceEvent.findFirstOrThrow({ where: { invoiceId } });
  check("invoice history rows are append-only", await refused(() => prisma.customerInvoiceEvent.update({ where: { id: event.id }, data: { note: "Changed" } }), /cannot be changed/), true);
}

console.log(`\n  ${passed} passed, ${failed} failed\n`);
await prisma.$disconnect();
process.exit(failed ? 1 : 0);
