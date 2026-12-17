/**
 * Customer billing rules with no database or framework in them, so
 * `npm run test:field-services-billing` covers them directly.
 */
import { vatOn } from "./invoices-core";

export const CUSTOMER_INVOICE_STATUSES = ["draft", "issued", "void"] as const;
export type CustomerInvoiceStatus = (typeof CUSTOMER_INVOICE_STATUSES)[number];
export const CUSTOMER_INVOICE_STATUS_LABEL: Record<CustomerInvoiceStatus, string> = {
  draft: "Draft",
  issued: "Issued",
  void: "Void",
};

export const CUSTOMER_INVOICE_STANDINGS = ["draft", "outstanding", "due", "overdue", "disputed", "paid", "void"] as const;
export type CustomerInvoiceStanding = (typeof CUSTOMER_INVOICE_STANDINGS)[number];
export const CUSTOMER_INVOICE_STANDING_LABEL: Record<CustomerInvoiceStanding, string> = {
  draft: "Draft",
  outstanding: "Awaiting payment",
  due: "Due today",
  overdue: "Overdue",
  disputed: "Disputed",
  paid: "Paid",
  void: "Void",
};

export const AGING_BUCKETS = ["current", "1-30", "31-60", "61-90", "90+"] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number];
export const AGING_LABEL: Record<AgingBucket, string> = {
  current: "Not yet due",
  "1-30": "1 to 30 days",
  "31-60": "31 to 60 days",
  "61-90": "61 to 90 days",
  "90+": "Over 90 days",
};

export const MIN_PAYMENT_TERMS_DAYS = 0;
export const MAX_PAYMENT_TERMS_DAYS = 120;
export const customerInvoiceReference = (number: number) => `CYV-INV-${10_000 + number}`;

export type IsoDay = string;

/** A date stored without a time, as YYYY-MM-DD in UTC, or null when it is not a real date. */
export function isoDay(value: Date | string | null | undefined): IsoDay | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const parsed = new Date(`${text}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text ? text : null;
}

export function addDays(day: IsoDay, days: number): IsoDay {
  const parsed = new Date(`${day}T00:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

export function dayDiff(from: IsoDay, to: IsoDay): number {
  return Math.round((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / 86_400_000);
}

export function validPaymentTermsDays(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_PAYMENT_TERMS_DAYS && value <= MAX_PAYMENT_TERMS_DAYS;
}

export function dueDateFor(issuedOn: string, termsDays: number): IsoDay | null {
  const day = isoDay(issuedOn);
  return day && validPaymentTermsDays(termsDays) ? addDays(day, termsDays) : null;
}

export type CustomerInvoiceDraftInput = {
  billToName: string;
  billToAddress: string;
  billToEmail: string | null;
  purchaseOrderReference: string | null;
  notes: string | null;
  paymentTermsDays: number;
};

export function cleanDraftInput(input: CustomerInvoiceDraftInput): CustomerInvoiceDraftInput {
  const line = (value: string) => value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/ {2,}/g, " ").trim();
  const address = input.billToAddress.split(/\r?\n/).map(line).filter(Boolean).join("\n");
  return {
    billToName: line(input.billToName),
    billToAddress: address,
    billToEmail: input.billToEmail?.trim().toLowerCase() || null,
    purchaseOrderReference: input.purchaseOrderReference ? line(input.purchaseOrderReference) : null,
    notes: input.notes ? input.notes.replace(/\r\n?/g, "\n").trim() : null,
    paymentTermsDays: input.paymentTermsDays,
  };
}

export function customerInvoiceDraftProblems(input: CustomerInvoiceDraftInput): string | null {
  if (input.billToName.length < 2 || input.billToName.length > 160) return "Enter the customer's name, up to 160 characters.";
  if (input.billToAddress.length < 10 || input.billToAddress.length > 400) return "Enter the customer's billing address.";
  if (input.billToEmail !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.billToEmail)) return "Enter a valid billing email address, or leave it blank.";
  if (input.purchaseOrderReference !== null && input.purchaseOrderReference.length > 80) return "The purchase order reference is too long.";
  if (input.notes !== null && input.notes.length > 2000) return "The invoice notes are too long.";
  if (!validPaymentTermsDays(input.paymentTermsDays)) return `Payment terms must be a whole number of days between ${MIN_PAYMENT_TERMS_DAYS} and ${MAX_PAYMENT_TERMS_DAYS}.`;
  return null;
}

export type DraftLineInput = { description: string; quantity: number; unitPence: number };

export function draftLineTotal(line: DraftLineInput): number {
  return line.quantity * line.unitPence;
}

export function draftTotals(lines: DraftLineInput[], vatRateBp: number): { netPence: number; vatPence: number; totalPence: number } {
  const netPence = lines.reduce((sum, line) => sum + draftLineTotal(line), 0);
  const vatPence = vatOn(netPence, vatRateBp);
  return { netPence, vatPence, totalPence: netPence + vatPence };
}

export function draftLineProblem(line: DraftLineInput): string | null {
  if (line.description.trim().length < 2 || line.description.trim().length > 300) return "Each invoice line needs a description of 2 to 300 characters.";
  if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 10_000) return "Each invoice line needs a whole quantity greater than zero.";
  if (!Number.isInteger(line.unitPence) || line.unitPence < 0 || line.unitPence > 100_000_000) return "Each invoice line needs a valid unit price.";
  return null;
}

export type InvoiceStandingInput = {
  status: string;
  issuedOn: Date | string | null;
  dueOn: Date | string | null;
  totalPence: number;
  paidPence: number;
  openDispute: boolean;
};

export function invoiceBalance(totalPence: number, paidPence: number): number {
  return Math.max(0, totalPence - Math.min(totalPence, Math.max(0, paidPence)));
}

export function invoiceStanding(invoice: InvoiceStandingInput, today: string): CustomerInvoiceStanding {
  if (invoice.status === "draft") return "draft";
  if (invoice.status === "void") return "void";
  if (invoice.openDispute) return "disputed";
  if (invoice.paidPence >= invoice.totalPence) return "paid";
  const due = isoDay(invoice.dueOn);
  if (!due) return "outstanding";
  if (today > due) return "overdue";
  if (today === due) return "due";
  return "outstanding";
}

export function daysOverdue(dueOn: Date | string | null, today: string): number {
  const due = isoDay(dueOn);
  return due ? Math.max(0, dayDiff(due, today)) : 0;
}

export function daysUntilDue(dueOn: Date | string | null, today: string): number | null {
  const due = isoDay(dueOn);
  return due ? dayDiff(today, due) : null;
}

export function agingBucket(dueOn: Date | string | null, today: string): AgingBucket {
  const days = daysOverdue(dueOn, today);
  if (days <= 0) return "current";
  if (days <= 30) return "1-30";
  if (days <= 60) return "31-60";
  if (days <= 90) return "61-90";
  return "90+";
}

export type PaymentInput = { amountPence: number; paidOn: string; reference: string };

export function paymentProblems(input: PaymentInput, balancePence: number, today: string): string | null {
  if (!Number.isInteger(input.amountPence) || input.amountPence <= 0) return "Enter a payment amount greater than zero.";
  if (input.amountPence > balancePence) return "The payment cannot be more than the outstanding balance.";
  const paidOn = isoDay(input.paidOn);
  if (!paidOn) return "Enter the date the payment was received.";
  if (paidOn > today) return "The payment date cannot be in the future.";
  if (input.reference.trim().length < 3 || input.reference.trim().length > 60) return "Enter a payment reference of 3 to 60 characters.";
  return null;
}

export function reversalReasonProblem(reason: string): string | null {
  return reason.trim().length >= 10 && reason.trim().length <= 300 ? null : "Give a reason of 10 to 300 characters.";
}

export function disputeReasonProblem(reason: string): string | null {
  return reason.trim().length >= 10 && reason.trim().length <= 1000 ? null : "Explain the dispute in 10 to 1000 characters.";
}

export function resolutionNoteProblem(note: string): string | null {
  return note.trim().length >= 10 && note.trim().length <= 1000 ? null : "Explain how the dispute was resolved in 10 to 1000 characters.";
}

export function voidReasonProblem(reason: string): string | null {
  return reason.trim().length >= 10 && reason.trim().length <= 500 ? null : "Give a reason of 10 to 500 characters.";
}

/** Issuer details are frozen into an invoice when it is issued, so later env changes do not rewrite history. */
export function customerInvoiceIssuer(env: Record<string, string | undefined> = process.env): string | null {
  const lines = (env.FIELD_SERVICES_CUSTOMER_INVOICE_ISSUER ?? "").replace(/\r\n?/g, "\n").split("\n").map((line) => line.trim()).filter(Boolean);
  return lines.length >= 2 ? lines.join("\n") : null;
}

export function customerInvoicePaymentDetails(env: Record<string, string | undefined> = process.env): string | null {
  const raw = (env.FIELD_SERVICES_CUSTOMER_PAYMENT_DETAILS ?? "").replace(/\r\n?/g, "\n").trim();
  return raw ? raw.slice(0, 1000) : null;
}

export type AccountingInvoiceRow = {
  number: number;
  status: string;
  standing: CustomerInvoiceStanding;
  customer: string;
  workOrder: string | null;
  purchaseOrder: string | null;
  issuedOn: Date | string | null;
  dueOn: Date | string | null;
  paymentTermsDays: number;
  currency: string;
  netPence: number;
  vatRateBp: number;
  vatPence: number;
  totalPence: number;
  paidPence: number;
  outstandingPence: number;
  payments: string | null;
  disputes: string | null;
};

/** Safe for spreadsheet import: quotes and formula-looking text are neutralised. */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function accountingCsv(rows: AccountingInvoiceRow[]): string {
  const header = [
    "invoice_number", "reference", "status", "standing", "customer", "work_order", "purchase_order",
    "issued_on", "due_on", "payment_terms_days", "currency", "net_pence", "vat_rate_bp", "vat_pence",
    "total_pence", "paid_pence", "outstanding_pence", "payments", "disputes",
  ];
  const lines = rows.map((row) => [
    row.number,
    customerInvoiceReference(row.number),
    row.status,
    row.standing,
    row.customer,
    row.workOrder,
    row.purchaseOrder,
    isoDay(row.issuedOn),
    isoDay(row.dueOn),
    row.paymentTermsDays,
    row.currency,
    row.netPence,
    row.vatRateBp,
    row.vatPence,
    row.totalPence,
    row.paidPence,
    row.outstandingPence,
    row.payments,
    row.disputes,
  ].map(csvCell).join(","));
  return [header.join(","), ...lines].join("\r\n") + "\r\n";
}
