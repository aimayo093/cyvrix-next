/**
 * Customer billing rules with no database: payment terms, due dates, standings,
 * aging, payment/dispute validation, issuer snapshots and safe CSV output.
 * Run with: npm run test:field-services-billing
 */
import {
  accountingCsv, addDays, agingBucket, cleanDraftInput, csvCell, customerInvoiceDraftProblems,
  customerInvoiceIssuer, customerInvoicePaymentDetails, customerInvoiceReference, dayDiff, daysOverdue,
  daysUntilDue, disputeReasonProblem, draftLineProblem, draftLineTotal, draftTotals, dueDateFor, invoiceBalance,
  invoiceStanding, isoDay, paymentProblems, resolutionNoteProblem, reversalReasonProblem, validPaymentTermsDays,
  voidReasonProblem, type InvoiceStandingInput,
} from "../lib/field-services/billing-core";
import { canDisputePartnerInvoice, canViewPartnerInvoices } from "../lib/field-services/partners-core";

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}

console.log("\n  Payment terms and due dates");
{
  check("invoice references are human-readable", [customerInvoiceReference(1), customerInvoiceReference(250)], ["CYV-INV-10001", "CYV-INV-10250"]);
  check("dates round-trip and impossible dates are refused", [isoDay("2026-12-17"), isoDay("2026-02-30"), isoDay("2026-12-17T10:00:00Z"), isoDay(new Date("2026-12-17T00:00:00Z"))], ["2026-12-17", null, null, "2026-12-17"]);
  check("date arithmetic handles month, year and leap-day boundaries", [addDays("2026-12-20", 20), addDays("2026-12-31", 1), addDays("2028-02-28", 1), dayDiff("2026-12-17", "2026-12-10")], ["2027-01-09", "2027-01-01", "2028-02-29", -7]);
  check("due dates follow the terms and reject invalid terms or dates", [dueDateFor("2026-12-17", 30), dueDateFor("2026-12-17", 0), dueDateFor("2026-12-17", 121), dueDateFor("2026-02-30", 30)], ["2027-01-16", "2026-12-17", null, null]);
  check("payment terms are whole days from 0 to 120", [validPaymentTermsDays(0), validPaymentTermsDays(120), validPaymentTermsDays(121), validPaymentTermsDays(14.5), validPaymentTermsDays(-1)], [true, true, false, false, false]);
}

console.log("\n  Draft validation and totals");
{
  const clean = cleanDraftInput({
    billToName: "  Example   MSP Ltd ", billToAddress: "1 High Street\n\nSwansea\nSA1 1AA", billToEmail: " Billing@Example.test ",
    purchaseOrderReference: " PO-42 ", notes: " thanks  ", paymentTermsDays: 30,
  });
  check("draft input is tidied", clean, { billToName: "Example MSP Ltd", billToAddress: "1 High Street\nSwansea\nSA1 1AA", billToEmail: "billing@example.test", purchaseOrderReference: "PO-42", notes: "thanks", paymentTermsDays: 30 });
  check("valid draft input passes", customerInvoiceDraftProblems(clean), null);
  check("bad names, addresses, emails, terms and notes are named", [
    customerInvoiceDraftProblems({ ...clean, billToName: "A" }),
    customerInvoiceDraftProblems({ ...clean, billToAddress: "short" }),
    customerInvoiceDraftProblems({ ...clean, billToEmail: "not-an-email" }),
    customerInvoiceDraftProblems({ ...clean, paymentTermsDays: 500 }),
    customerInvoiceDraftProblems({ ...clean, notes: "x".repeat(2001) }),
  ], [
    "Enter the customer's name, up to 160 characters.",
    "Enter the customer's billing address.",
    "Enter a valid billing email address, or leave it blank.",
    "Payment terms must be a whole number of days between 0 and 120.",
    "The invoice notes are too long.",
  ]);
  const lines = [{ description: "Engineer on site", quantity: 2, unitPence: 5000 }, { description: "Travel", quantity: 1, unitPence: 1500 }];
  check("line totals and VAT are worked out in pence", [draftLineTotal(lines[0]), draftTotals(lines, 2000)], [10000, { netPence: 11500, vatPence: 2300, totalPence: 13800 }]);
  check("zero-VAT totals are supported", draftTotals(lines, 0), { netPence: 11500, vatPence: 0, totalPence: 11500 });
  check("bad lines are refused", [
    draftLineProblem({ description: "x", quantity: 1, unitPence: 100 }),
    draftLineProblem({ description: "Work", quantity: 0, unitPence: 100 }),
    draftLineProblem({ description: "Work", quantity: 1, unitPence: -1 }),
  ], [
    "Each invoice line needs a description of 2 to 300 characters.",
    "Each invoice line needs a whole quantity greater than zero.",
    "Each invoice line needs a valid unit price.",
  ]);
}

console.log("\n  Standing, balances and aging");
{
  const base: InvoiceStandingInput = { status: "issued", issuedOn: "2026-12-01", dueOn: "2026-12-15", totalPence: 12000, paidPence: 0, openDispute: false };
  check("standing covers draft, void, disputed, paid, overdue, due today and outstanding", [
    invoiceStanding({ ...base, status: "draft", issuedOn: null, dueOn: null }, "2026-12-17"),
    invoiceStanding({ ...base, status: "void" }, "2026-12-17"),
    invoiceStanding({ ...base, openDispute: true }, "2026-12-17"),
    invoiceStanding({ ...base, paidPence: 12000 }, "2026-12-17"),
    invoiceStanding(base, "2026-12-17"),
    invoiceStanding(base, "2026-12-15"),
    invoiceStanding(base, "2026-12-10"),
  ], ["draft", "void", "disputed", "paid", "overdue", "due", "outstanding"]);
  check("balance never goes negative and clamps overpayment", [invoiceBalance(12000, 4000), invoiceBalance(12000, 12000), invoiceBalance(12000, 15000)], [8000, 0, 0]);
  check("overdue and due-soon day counts are exact", [daysOverdue("2026-12-15", "2026-12-17"), daysOverdue("2026-12-20", "2026-12-17"), daysUntilDue("2026-12-20", "2026-12-17"), daysUntilDue(null, "2026-12-17")], [2, 0, 3, null]);
  check("aging places invoices in the right buckets", [
    agingBucket("2026-12-20", "2026-12-17"), agingBucket("2026-12-16", "2026-12-17"), agingBucket("2026-11-17", "2026-12-17"),
    agingBucket("2026-10-18", "2026-12-17"), agingBucket("2026-09-18", "2026-12-17"), agingBucket("2026-08-01", "2026-12-17"),
  ], ["current", "1-30", "1-30", "31-60", "61-90", "90+"]);
}

console.log("\n  Payments, disputes and reasons");
{
  const today = "2026-12-17";
  check("partial and full payments pass", [paymentProblems({ amountPence: 5000, paidOn: today, reference: "BACS-1" }, 12000, today), paymentProblems({ amountPence: 12000, paidOn: "2026-12-16", reference: "BACS-2" }, 12000, today)], [null, null]);
  check("overpayment, zero, future dates and bad references are refused", [
    paymentProblems({ amountPence: 13000, paidOn: today, reference: "BACS-1" }, 12000, today),
    paymentProblems({ amountPence: 0, paidOn: today, reference: "BACS-1" }, 12000, today),
    paymentProblems({ amountPence: 100, paidOn: "2026-12-18", reference: "BACS-1" }, 12000, today),
    paymentProblems({ amountPence: 100, paidOn: "2026-02-30", reference: "BACS-1" }, 12000, today),
    paymentProblems({ amountPence: 100, paidOn: today, reference: "x" }, 12000, today),
  ], [
    "The payment cannot be more than the outstanding balance.",
    "Enter a payment amount greater than zero.",
    "The payment date cannot be in the future.",
    "Enter the date the payment was received.",
    "Enter a payment reference of 3 to 60 characters.",
  ]);
  check("reason rules require a useful explanation", [
    disputeReasonProblem("too short"), disputeReasonProblem("The travel charge was already included in the quotation."),
    resolutionNoteProblem("fixed"), resolutionNoteProblem("Amount corrected and a fresh invoice issued."),
    reversalReasonProblem("oops"), reversalReasonProblem("Payment recorded against the wrong invoice."),
    voidReasonProblem("bad"), voidReasonProblem("Duplicate invoice raised from the same job."),
  ], [
    "Explain the dispute in 10 to 1000 characters.", null,
    "Explain how the dispute was resolved in 10 to 1000 characters.", null,
    "Give a reason of 10 to 300 characters.", null,
    "Give a reason of 10 to 500 characters.", null,
  ]);
  check("partner invoice permissions are for administrators and finance users", [
    canViewPartnerInvoices("org_admin"), canViewPartnerInvoices("finance_user"), canViewPartnerInvoices("dispatch_requester"),
    canDisputePartnerInvoice("finance_user"), canDisputePartnerInvoice("reporting_user"),
  ], [true, true, false, true, false]);
}

console.log("\n  Issuer snapshot and accounting CSV");
{
  check("issuer needs at least two non-empty lines", [
    customerInvoiceIssuer({ FIELD_SERVICES_CUSTOMER_INVOICE_ISSUER: "CYVRIX LIMITED\n1 Test Road\nNeath SA11 1AA" }),
    customerInvoiceIssuer({ FIELD_SERVICES_CUSTOMER_INVOICE_ISSUER: "CYVRIX LIMITED" }),
    customerInvoiceIssuer({}),
  ], ["CYVRIX LIMITED\n1 Test Road\nNeath SA11 1AA", null, null]);
  check("payment details are trimmed and capped", [
    customerInvoicePaymentDetails({ FIELD_SERVICES_CUSTOMER_PAYMENT_DETAILS: "  Bank: Example\nSort: 00-00-00  " }),
    customerInvoicePaymentDetails({}),
    customerInvoicePaymentDetails({ FIELD_SERVICES_CUSTOMER_PAYMENT_DETAILS: "x".repeat(2000) })?.length,
  ], ["Bank: Example\nSort: 00-00-00", null, 1000]);
  check("spreadsheet cells neutralise formulas and quote commas", [
    csvCell("=SUM(A1)"), csvCell("@cmd"), csvCell('Example, "MSP" Ltd'), csvCell("line\nbreak"), csvCell(42), csvCell(null),
  ], ["'=SUM(A1)", "'@cmd", '"Example, ""MSP"" Ltd"', '"line\nbreak"', "42", ""]);
  const csv = accountingCsv([{
    number: 1, status: "issued", standing: "overdue", customer: "Example MSP Ltd", workOrder: "CYV-PO-10001",
    purchaseOrder: "PO-42", issuedOn: "2026-12-01", dueOn: "2026-12-15", paymentTermsDays: 14, currency: "GBP",
    netPence: 10000, vatRateBp: 2000, vatPence: 2000, totalPence: 12000, paidPence: 5000, outstandingPence: 7000,
    payments: "2026-12-10:BACS-1:5000", disputes: null,
  }]);
  check("accounting CSV has a header and exported totals", [csv.split("\r\n")[0].split(",")[0], csv.split("\r\n")[0].split(",").length, csv.includes("CYV-INV-10001"), csv.includes("7000")], ["invoice_number", 19, true, true]);
}

console.log(`\n  ${passed} passed, ${failed} failed\n`);
if (failed) process.exit(1);
