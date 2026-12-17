/**
 * Engineers' invoices: the rules with no database in them, so
 * `npm run test:field-services` covers them directly.
 */

export const INVOICE_STATUSES = ["received", "accepted", "returned", "withdrawn", "paid"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** In the engineer's app. */
export const INVOICE_LABEL: Record<InvoiceStatus, string> = {
  received: "Sent",
  accepted: "Accepted",
  returned: "Sent back",
  withdrawn: "Withdrawn",
  paid: "Paid",
};
/** For us. */
export const STAFF_INVOICE_LABEL: Record<InvoiceStatus, string> = { ...INVOICE_LABEL, received: "To check", accepted: "To pay" };

/**
 * Only people CYVRIX has recorded as working for themselves or through their
 * own company. Employees and agency workers are paid another way, so they are
 * never asked for an invoice.
 */
export const canInvoiceAs = (engagementClass: string | null) => engagementClass === "independent_contractor" || engagementClass === "subcontract_company";

/**
 * The address engineers put on invoices to us, or null when none is set, and
 * then invoices cannot be sent. An invoice needs the customer's address, and
 * ours is withheld from the site (DECISIONS §4), so the founder chooses one here.
 */
export function invoiceAddress(env: Record<string, string | undefined> = process.env): string | null {
  const lines = (env.FIELD_SERVICES_INVOICE_ADDRESS ?? "").split(/[\n,]+/).map((l) => l.trim()).filter(Boolean);
  return lines.length >= 3 ? lines.join("\n") : null;
}

/** Hundredths of a percent. Pay is agreed before VAT (founder, 17 December 2026), so VAT goes on top. */
export const VAT_RATE_BP = 2000;
/** To the nearest penny, on the whole invoice. The database works it out the same way. */
export const vatOn = (netPence: number, rateBp: number) => Math.floor((netPence * rateBp + 5000) / 10_000);
export const ratePercent = (rateBp: number) => `${rateBp / 100}%`;

/** GB and nine digits, or twelve for a branch, as printed on a VAT certificate with or without the GB. Null when it is not one. */
export function cleanVatNumber(raw: string): string | null {
  const digits = raw.toUpperCase().replace(/[\s.-]/g, "").replace(/^GB/, "");
  return /^(\d{9}|\d{12})$/.test(digits) ? `GB${digits}` : null;
}

/** The engineer's last number with its final digits moved on by one, or a first one. Only a suggestion. */
export function nextInvoiceNumber(last: string | null): string {
  const found = last?.match(/^(.*?)(\d+)$/);
  if (!last || !found) return last ? "" : "INV-001";
  const next = `${found[1]}${String(BigInt(found[2]) + BigInt(1)).padStart(found[2].length, "0")}`;
  return next.length > MAX_NUMBER ? "" : next;
}

export const MAX_NUMBER = 30;
export const MAX_LINES = 50;

export type InvoiceInput = {
  /** Made by the app, so pressing Send again cannot send it twice. */
  id: string;
  earningIds: string[];
  number: string;
  fromName: string;
  fromAddress: string;
  /** Null when they are not registered for VAT. */
  vatNumber: string | null;
};

/** Tidies what was typed. Never shortens it: something too long is refused instead. */
export function cleanInvoice(i: InvoiceInput): InvoiceInput {
  const line = (v: string) => v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/ {2,}/g, " ").trim();
  return {
    id: i.id,
    earningIds: [...new Set(i.earningIds)].sort(),
    number: line(i.number),
    fromName: line(i.fromName),
    fromAddress: i.fromAddress.split(/\r?\n/).map(line).filter(Boolean).join("\n"),
    vatNumber: i.vatNumber === null ? null : cleanVatNumber(i.vatNumber) ?? line(i.vatNumber),
  };
}

/** What is wrong with a cleaned invoice, or null. */
export function invoiceProblem(i: InvoiceInput): string | null {
  if (i.earningIds.length === 0) return "Choose at least one job to invoice for.";
  if (i.earningIds.length > MAX_LINES) return `Choose up to ${MAX_LINES} jobs, then send another invoice for the rest.`;
  if (!i.number) return "Enter your invoice number.";
  if (i.number.length > MAX_NUMBER || !/^[A-Za-z0-9][A-Za-z0-9 ./#_-]*$/.test(i.number)) return `Use up to ${MAX_NUMBER} letters, numbers, spaces and dashes for the invoice number.`;
  if (i.fromName.length < 2 || i.fromName.length > 120) return "Enter the name you trade under, up to 120 characters.";
  if (i.fromAddress.length < 10 || i.fromAddress.length > 400) return "Enter your full business address. An invoice has to show it.";
  if (i.vatNumber !== null && !cleanVatNumber(i.vatNumber)) return "Enter your VAT number: 9 or 12 digits, as on your VAT certificate. If you are not registered, choose that instead.";
  return null;
}

export const invoicePath = (id: string) => `/engineer-app/earnings/invoices/${id}`;
export const staffInvoicePath = (id: string) => `/admin/field-services/invoices/${id}`;
