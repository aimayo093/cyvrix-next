import "server-only";
import crypto from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { canManageCommercial, canReviewEngineers } from "@/lib/roles";
import type { Verdict } from "./core";
import type { Staff } from "./jobs";
import { jobReference, londonParts, money } from "./jobs-core";
import type { PartnerActor } from "./partners";
import {
  canDisputePartnerInvoice, canViewPartnerInvoices, workOrderReference,
} from "./partners-core";
import {
  accountingCsv, cleanDraftInput, customerInvoiceDraftProblems, customerInvoicePaymentDetails, customerInvoiceIssuer,
  customerInvoiceReference, disputeReasonProblem, draftLineProblem, draftLineTotal, draftTotals, dueDateFor, invoiceBalance, invoiceStanding,
  isoDay, paymentProblems, resolutionNoteProblem, reversalReasonProblem, validPaymentTermsDays, voidReasonProblem,
  type AccountingInvoiceRow, type CustomerInvoiceStanding, type DraftLineInput,
} from "./billing-core";

type Tx = Prisma.TransactionClient;
const OK: Verdict = { ok: true };
const no = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const REFUSED = no("Only an administrator can manage customer invoices.");
const NO_INVOICE = no("That customer invoice could not be found.");
const dbDate = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const today = () => londonParts(new Date()).date;
const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);
const audit = (tx: Tx, userId: string | null, action: string, entityId: string, metadata: Record<string, string | number> = {}) =>
  tx.auditLog.create({ data: { id: crypto.randomUUID(), userId, action: `field_billing.${action}`, entityType: "CustomerInvoice", entityId, metadata } });
const event = (tx: Tx, invoiceId: string, kind: string, actorId: string | null, actorKind: "partner" | "staff" | "system", note: string | null = null) =>
  tx.customerInvoiceEvent.create({ data: { id: crypto.randomUUID(), invoiceId, kind, note, actorId, actorKind } });
const paidTotal = (payments: { amountPence: number; reversedAt: Date | null }[]) =>
  payments.filter((p) => p.reversedAt === null).reduce((sum, p) => sum + p.amountPence, 0);

async function activeInvoiceFor(tx: Tx, where: { workOrderId?: string; jobId?: string }) {
  const or: Prisma.CustomerInvoiceWhereInput[] = [];
  if (where.workOrderId) or.push({ workOrderId: where.workOrderId, status: { not: "void" } });
  if (where.jobId) or.push({ jobId: where.jobId, status: { not: "void" } });
  if (or.length === 0) return null;
  return tx.customerInvoice.findFirst({ where: { OR: or }, select: { id: true, number: true } });
}

// ── Creating and editing drafts ──────────────────────────────────────────────

/** Create a draft from a partner work order: accepted quotation lines, or the linked completed job's commercial snapshot. */
export async function draftInvoiceForWorkOrder(staff: Staff, workOrderId: string): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  if (!canManageCommercial(staff.role)) return REFUSED;
  if (!isId(workOrderId)) return no("That work order could not be found.");
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "public"."PartnerWorkOrder" WHERE "id" = ${workOrderId} FOR UPDATE`;
    const order = await tx.partnerWorkOrder.findUnique({
      where: { id: workOrderId },
      include: {
        Organisation: { select: { id: true, name: true, registeredAddress: true, paymentTermsDays: true } },
        Quotation: { where: { status: "accepted" }, orderBy: { version: "desc" }, take: 1, include: { Item: { orderBy: { description: "asc" } } } },
        Job: { include: { Commercial: true } },
      },
    });
    if (!order) return no("That work order could not be found.");
    if (order.status === "cancelled") return no("A cancelled work order cannot be invoiced.");
    const existing = await activeInvoiceFor(tx, { workOrderId: order.id, ...(order.Job ? { jobId: order.Job.id } : {}) });
    if (existing) return no(`An invoice already exists for this work order (${workOrderReference(order.number)} is linked to invoice CYV-INV-${10_000 + existing.number}).`);

    const quote = order.Quotation[0];
    const commercial = order.Job?.Commercial ?? null;
    let lines: DraftLineInput[];
    let vatRateBp: number;
    let currency: string;
    let quotationId: string | null = null;
    const jobId: string | null = order.Job?.id ?? null;
    if (quote) {
      if (quote.Item.length === 0) return no("That quotation has no lines to invoice.");
      lines = quote.Item.map((item) => ({ description: item.description, quantity: item.quantity, unitPence: item.unitPence }));
      for (const line of lines) {
        const problem = draftLineProblem(line);
        if (problem) return no(problem);
      }
      const totals = draftTotals(lines, quote.vatRateBp);
      if (totals.netPence !== quote.netPence || totals.vatPence !== quote.vatPence || totals.totalPence !== quote.totalPence) {
        return no("That quotation's amounts do not add up. Prepare or send a fresh quotation before invoicing.");
      }
      vatRateBp = quote.vatRateBp;
      currency = quote.currency;
      quotationId = quote.id;
    } else if (order.Job && commercial && order.Job.status === "completed") {
      lines = [{ description: `${order.Job.title} (${jobReference(order.Job.number)})`, quantity: 1, unitPence: commercial.customerChargePence }];
      const problem = draftLineProblem(lines[0]);
      if (problem) return no("This job's customer charge is not valid for an invoice.");
      vatRateBp = commercial.vatRateBp;
      currency = commercial.currency;
    } else {
      return no("This work order has no accepted quotation or completed job to invoice.");
    }
    const totals = draftTotals(lines, vatRateBp);
    if (totals.netPence <= 0) return no("The invoice total must be more than zero.");
    if (vatRateBp !== 0 && vatRateBp !== 2000) return no("Only 0% and 20% VAT are supported.");
    const terms = validPaymentTermsDays(order.Organisation.paymentTermsDays) ? order.Organisation.paymentTermsDays : 30;
    const id = crypto.randomUUID();
    await tx.customerInvoice.create({
      data: {
        id, workOrderId: order.id, jobId, quotationId, organisationId: order.Organisation.id, currency,
        billToName: order.Organisation.name, billToAddress: order.Organisation.registeredAddress,
        purchaseOrderReference: order.purchaseOrderReference,
        paymentTermsDays: terms, netPence: totals.netPence, vatRateBp, vatPence: totals.vatPence, totalPence: totals.totalPence,
        createdById: staff.id,
        Line: { create: lines.map((line, index) => ({ id: crypto.randomUUID(), description: line.description.trim(), quantity: line.quantity, unitPence: line.unitPence, totalPence: draftLineTotal(line), sortOrder: index })) },
      },
    });
    await event(tx, id, "created", staff.id, "staff", "Draft created from the work order.");
    await audit(tx, staff.id, "invoice_drafted", id, { workOrderId: order.id, source: quote ? "quotation" : "job" });
    return { ok: true as const, id };
  });
}

/** Create a draft for a completed job that is not linked to a partner work order. */
export async function draftInvoiceForJob(staff: Staff, jobId: string): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  if (!canManageCommercial(staff.role)) return REFUSED;
  if (!isId(jobId)) return no("That job could not be found.");
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "public"."FieldJob" WHERE "id" = ${jobId} FOR UPDATE`;
    const job = await tx.fieldJob.findUnique({
      where: { id: jobId },
      include: {
        WorkOrder: { select: { id: true } },
        Commercial: { include: { Organisation: { select: { id: true, name: true, registeredAddress: true, paymentTermsDays: true } } } },
      },
    });
    if (!job) return no("That job could not be found.");
    if (job.WorkOrder) return no("This job belongs to a partner work order. Create the invoice from that work order instead.");
    if (job.status !== "completed") return no("Complete the job before raising its invoice.");
    if (!job.Commercial) return no("This job has no customer charge snapshot to invoice.");
    if (job.Commercial.customerChargePence <= 0) return no("This job's customer charge must be more than zero.");
    const existing = await activeInvoiceFor(tx, { jobId: job.id });
    if (existing) return no(`An invoice already exists for this job (CYV-INV-${10_000 + existing.number}).`);
    const commercial = job.Commercial;
    const line: DraftLineInput = { description: `${job.title} (${jobReference(job.number)})`, quantity: 1, unitPence: commercial.customerChargePence };
    const problem = draftLineProblem(line);
    if (problem) return no(problem);
    if (commercial.vatRateBp !== 0 && commercial.vatRateBp !== 2000) return no("Only 0% and 20% VAT are supported.");
    const totals = draftTotals([line], commercial.vatRateBp);
    const org = commercial.Organisation;
    const terms = validPaymentTermsDays(org?.paymentTermsDays ?? 30) ? (org?.paymentTermsDays ?? 30) : 30;
    const id = crypto.randomUUID();
    await tx.customerInvoice.create({
      data: {
        id, jobId: job.id, organisationId: org?.id ?? null, currency: commercial.currency,
        billToName: org?.name ?? job.customerName, billToAddress: org?.registeredAddress ?? job.siteAddress,
        paymentTermsDays: terms, netPence: totals.netPence, vatRateBp: commercial.vatRateBp, vatPence: totals.vatPence, totalPence: totals.totalPence,
        createdById: staff.id,
        Line: { create: { id: crypto.randomUUID(), description: line.description, quantity: line.quantity, unitPence: line.unitPence, totalPence: draftLineTotal(line), sortOrder: 0 } },
      },
    });
    await event(tx, id, "created", staff.id, "staff", "Draft created from the job.");
    await audit(tx, staff.id, "invoice_drafted", id, { jobId: job.id, source: "job" });
    return { ok: true as const, id };
  });
}

export async function updateCustomerInvoiceDraft(staff: Staff, id: string, input: Parameters<typeof cleanDraftInput>[0]): Promise<Verdict> {
  if (!canManageCommercial(staff.role)) return REFUSED;
  if (!isId(id)) return NO_INVOICE;
  const cleaned = cleanDraftInput(input);
  const problem = customerInvoiceDraftProblems(cleaned);
  if (problem) return no(problem);
  return prisma.$transaction(async (tx) => {
    const invoice = await tx.customerInvoice.findUnique({ where: { id }, select: { status: true } });
    if (!invoice) return NO_INVOICE;
    if (invoice.status !== "draft") return no("Only a draft invoice can be edited.");
    await tx.customerInvoice.update({ where: { id }, data: cleaned });
    await event(tx, id, "draft_updated", staff.id, "staff");
    await audit(tx, staff.id, "draft_updated", id);
    return OK;
  });
}

// ── Issue, void, payments and disputes ───────────────────────────────────────

export async function issueCustomerInvoice(staff: Staff, id: string, issuedOnRaw: string): Promise<Verdict> {
  if (!canManageCommercial(staff.role)) return REFUSED;
  if (!isId(id)) return NO_INVOICE;
  const issuedOn = isoDay(issuedOnRaw);
  if (!issuedOn) return no("Enter the date of issue.");
  if (issuedOn > today()) return no("The invoice date cannot be in the future.");
  const issuer = customerInvoiceIssuer();
  if (!issuer) return no("Set FIELD_SERVICES_CUSTOMER_INVOICE_ISSUER before issuing customer invoices.");
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "public"."CustomerInvoice" WHERE "id" = ${id} FOR UPDATE`;
    const invoice = await tx.customerInvoice.findUnique({ where: { id }, select: { id: true, status: true, paymentTermsDays: true } });
    if (!invoice) return NO_INVOICE;
    if (invoice.status !== "draft") return no("That invoice has already been issued or voided.");
    const dueOn = dueDateFor(issuedOn, invoice.paymentTermsDays);
    if (!dueOn) return no("The payment terms on this invoice are not valid.");
    await tx.customerInvoice.update({
      where: { id },
      data: {
        status: "issued", issuedOn: dbDate(issuedOn), dueOn: dbDate(dueOn),
        issuerDetails: issuer, paymentDetails: customerInvoicePaymentDetails(),
      },
    });
    await event(tx, id, "issued", staff.id, "staff", `Issued ${issuedOn}, due ${dueOn}.`);
    await audit(tx, staff.id, "invoice_issued", id, { issuedOn, dueOn });
    return OK;
  });
}

export async function voidCustomerInvoice(staff: Staff, id: string, reason: string): Promise<Verdict> {
  if (!canManageCommercial(staff.role)) return REFUSED;
  if (!isId(id)) return NO_INVOICE;
  const problem = voidReasonProblem(reason);
  if (problem) return no(problem);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "public"."CustomerInvoice" WHERE "id" = ${id} FOR UPDATE`;
    const invoice = await tx.customerInvoice.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!invoice) return NO_INVOICE;
    if (invoice.status === "void") return no("That invoice is already void.");
    if (invoice.status === "issued") {
      const active = await tx.customerInvoicePayment.count({ where: { invoiceId: id, reversedAt: null } });
      if (active > 0) return no("Reverse the recorded payments before voiding this invoice.");
    }
    const note = reason.trim();
    await tx.customerInvoice.update({
      where: { id },
      data: { status: "void", voidedAt: new Date(), voidReason: note, voidedById: staff.id },
    });
    await event(tx, id, "voided", staff.id, "staff", note);
    await audit(tx, staff.id, "invoice_voided", id, { from: invoice.status });
    return OK;
  });
}

export async function recordCustomerPayment(founder: Staff, invoiceId: string, input: { amountPence: number; paidOn: string; reference: string }): Promise<Verdict> {
  if (founder.role !== "SUPER_ADMIN") return no("Only the founder can record customer payments.");
  if (!isId(invoiceId)) return NO_INVOICE;
  const reference = input.reference.trim();
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "public"."CustomerInvoice" WHERE "id" = ${invoiceId} FOR UPDATE`;
    const invoice = await tx.customerInvoice.findUnique({
      where: { id: invoiceId },
      include: { Payment: { select: { amountPence: true, reversedAt: true } }, Dispute: { where: { status: "open" }, select: { id: true } } },
    });
    if (!invoice) return NO_INVOICE;
    if (invoice.status !== "issued") return no("Payments can only be recorded on an issued invoice.");
    if (invoice.Dispute.length > 0) return no("Resolve the open dispute before recording a payment.");
    const balance = invoiceBalance(invoice.totalPence, paidTotal(invoice.Payment));
    const problem = paymentProblems({ amountPence: input.amountPence, paidOn: input.paidOn, reference }, balance, today());
    if (problem) return no(problem);
    const paidOn = isoDay(input.paidOn)!;
    await tx.customerInvoicePayment.create({
      data: { id: crypto.randomUUID(), invoiceId, amountPence: input.amountPence, paidOn: dbDate(paidOn), reference, recordedById: founder.id },
    });
    await event(tx, invoiceId, "payment_recorded", founder.id, "staff", `${money(input.amountPence)} received on ${paidOn}, reference ${reference}.`);
    await audit(tx, founder.id, "payment_recorded", invoiceId, { amountPence: input.amountPence, paidOn });
    return OK;
  });
}

export async function reverseCustomerPayment(founder: Staff, paymentId: string, reason: string): Promise<Verdict> {
  if (founder.role !== "SUPER_ADMIN") return no("Only the founder can reverse customer payments.");
  if (!isId(paymentId)) return no("That payment could not be found.");
  const problem = reversalReasonProblem(reason);
  if (problem) return no(problem);
  const note = reason.trim();
  return prisma.$transaction(async (tx) => {
    const payment = await tx.customerInvoicePayment.findUnique({ where: { id: paymentId }, include: { Invoice: { select: { id: true } } } });
    if (!payment) return no("That payment could not be found.");
    if (payment.reversedAt) return no("That payment has already been reversed.");
    await tx.customerInvoicePayment.update({
      where: { id: paymentId },
      data: { reversedAt: new Date(), reversedById: founder.id, reverseReason: note },
    });
    await event(tx, payment.invoiceId, "payment_reversed", founder.id, "staff", `Reversed ${money(payment.amountPence)} paid on ${isoDay(payment.paidOn)}: ${note}`);
    await audit(tx, founder.id, "payment_reversed", payment.invoiceId, { paymentId, amountPence: payment.amountPence });
    return OK;
  });
}

export async function openCustomerInvoiceDispute(actor: PartnerActor, invoiceId: string, reason: string): Promise<Verdict> {
  if (!canDisputePartnerInvoice(actor.role)) return no("Only an organisation administrator or finance user can raise a dispute.");
  if (actor.status !== "active") return no("Your partner account is suspended.");
  if (actor.orgStatus !== "active") return no("Your organisation's partner account is not active. Contact CYVRIX.");
  if (!isId(invoiceId)) return no("That invoice could not be found.");
  const problem = disputeReasonProblem(reason);
  if (problem) return no(problem);
  const note = reason.trim();
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "public"."CustomerInvoice" WHERE "id" = ${invoiceId} FOR UPDATE`;
    const invoice = await tx.customerInvoice.findFirst({ where: { id: invoiceId, organisationId: actor.organisationId }, select: { id: true, status: true } });
    if (!invoice) return no("That invoice could not be found.");
    if (invoice.status !== "issued") return no("Only an issued invoice can be disputed.");
    const open = await tx.customerInvoiceDispute.count({ where: { invoiceId, status: "open" } });
    if (open > 0) return no("A dispute is already open on this invoice.");
    const id = crypto.randomUUID();
    await tx.customerInvoiceDispute.create({
      data: { id, invoiceId, reason: note, openedByKind: "partner", openedById: actor.userId, openedByName: actor.name },
    });
    await event(tx, invoiceId, "dispute_opened", actor.userId, "partner", note);
    await audit(tx, actor.userId, "dispute_opened", invoiceId, { organisationId: actor.organisationId });
    return OK;
  });
}

export async function withdrawCustomerInvoiceDispute(actor: PartnerActor, disputeId: string): Promise<Verdict> {
  if (!canDisputePartnerInvoice(actor.role)) return no("Only an organisation administrator or finance user can withdraw a dispute.");
  if (actor.status !== "active") return no("Your partner account is suspended.");
  if (!isId(disputeId)) return no("That dispute could not be found.");
  return prisma.$transaction(async (tx) => {
    const dispute = await tx.customerInvoiceDispute.findFirst({
      where: { id: disputeId, Invoice: { organisationId: actor.organisationId } },
      select: { id: true, invoiceId: true, status: true },
    });
    if (!dispute) return no("That dispute could not be found.");
    if (dispute.status !== "open") return no("Only an open dispute can be withdrawn.");
    await tx.customerInvoiceDispute.update({
      where: { id: disputeId },
      data: { status: "withdrawn", resolvedAt: new Date(), resolvedById: actor.userId },
    });
    await event(tx, dispute.invoiceId, "dispute_withdrawn", actor.userId, "partner");
    await audit(tx, actor.userId, "dispute_withdrawn", dispute.invoiceId, { organisationId: actor.organisationId, disputeId });
    return OK;
  });
}

export async function resolveCustomerInvoiceDispute(staff: Staff, disputeId: string, note: string): Promise<Verdict> {
  if (!canManageCommercial(staff.role)) return REFUSED;
  if (!isId(disputeId)) return no("That dispute could not be found.");
  const problem = resolutionNoteProblem(note);
  if (problem) return no(problem);
  const text = note.trim();
  return prisma.$transaction(async (tx) => {
    const dispute = await tx.customerInvoiceDispute.findUnique({ where: { id: disputeId }, select: { id: true, invoiceId: true, status: true } });
    if (!dispute) return no("That dispute could not be found.");
    if (dispute.status !== "open") return no("That dispute is already closed.");
    await tx.customerInvoiceDispute.update({
      where: { id: disputeId },
      data: { status: "resolved", resolvedAt: new Date(), resolvedById: staff.id, resolutionNote: text },
    });
    await event(tx, dispute.invoiceId, "dispute_resolved", staff.id, "staff", text);
    await audit(tx, staff.id, "dispute_resolved", dispute.invoiceId, { disputeId });
    return OK;
  });
}

// ── Queries for admin and partner portals ────────────────────────────────────

const partnerInvoiceInclude = {
  Organisation: { select: { id: true, name: true } },
  WorkOrder: { select: { id: true, number: true, title: true } },
  Job: { select: { id: true, number: true, title: true, status: true } },
  Line: { orderBy: { sortOrder: "asc" } },
  Payment: { orderBy: { createdAt: "asc" } },
  Dispute: { orderBy: { openedAt: "desc" } },
} satisfies Prisma.CustomerInvoiceInclude;

export async function customerInvoiceForStaff(staff: Staff, id: string) {
  if (!canReviewEngineers(staff.role) || !isId(id)) return null;
  return prisma.customerInvoice.findUnique({
    where: { id },
    include: { ...partnerInvoiceInclude, Quotation: { select: { id: true, version: true, status: true } }, Event: { orderBy: { createdAt: "desc" } }, FreeAgentLink: true },
  });
}

export async function customerInvoiceForPartner(actor: PartnerActor, id: string) {
  if (!canViewPartnerInvoices(actor.role) || !isId(id)) return null;
  return prisma.customerInvoice.findFirst({
    where: { id, organisationId: actor.organisationId, status: { in: ["issued", "void"] } },
    include: { ...partnerInvoiceInclude, Quotation: { select: { id: true, version: true, status: true } }, Event: { orderBy: { createdAt: "desc" } } },
  });
}

export async function staffNames(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => typeof x === "string" && x.length > 0))];
  if (unique.length === 0) return new Map();
  const rows = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true, email: true } });
  return new Map(rows.map((r) => [r.id, r.name?.trim() || r.email]));
}

type SummaryInvoice = {
  id: string; number: number; status: string; billToName: string; currency: string; totalPence: number;
  purchaseOrderReference: string | null;
  issuedOn: Date | null; dueOn: Date | null; paymentTermsDays: number;
  Organisation: { id: string; name: string } | null;
  WorkOrder: { id: string; number: number; title: string } | null;
  Job: { id: string; number: number; title: string } | null;
  Payment: { amountPence: number; reversedAt: Date | null }[];
  Dispute: { status: string }[];
};

export type CustomerInvoiceSummary = SummaryInvoice & {
  paidPence: number;
  balancePence: number;
  openDispute: boolean;
  standing: CustomerInvoiceStanding;
  reference: string;
};

function summarise(invoice: SummaryInvoice, asOf: string): CustomerInvoiceSummary {
  const paidPence = paidTotal(invoice.Payment);
  const openDispute = invoice.Dispute.some((d) => d.status === "open");
  return {
    ...invoice,
    paidPence,
    balancePence: invoiceBalance(invoice.totalPence, paidPence),
    openDispute,
    standing: invoiceStanding({ status: invoice.status, issuedOn: invoice.issuedOn, dueOn: invoice.dueOn, totalPence: invoice.totalPence, paidPence, openDispute }, asOf),
    reference: `CYV-INV-${10_000 + invoice.number}`,
  };
}

export async function customerInvoiceRowsForStaff(staff: Staff, asOf = today()): Promise<CustomerInvoiceSummary[]> {
  if (!canReviewEngineers(staff.role)) return [];
  const rows = await prisma.customerInvoice.findMany({
    orderBy: { createdAt: "desc" },
    take: 500,
    include: {
      Organisation: { select: { id: true, name: true } },
      WorkOrder: { select: { id: true, number: true, title: true } },
      Job: { select: { id: true, number: true, title: true } },
      Payment: { select: { amountPence: true, reversedAt: true } },
      Dispute: { select: { status: true } },
    },
  });
  return rows.map((row) => summarise(row, asOf));
}

export type CustomerInvoiceFilter = "all" | "open" | "overdue" | "disputed" | "paid" | "draft" | "void";
export function filterInvoiceSummaries(rows: CustomerInvoiceSummary[], filter: CustomerInvoiceFilter): CustomerInvoiceSummary[] {
  if (filter === "all") return rows;
  if (filter === "open") return rows.filter((r) => ["outstanding", "due", "overdue", "disputed"].includes(r.standing));
  if (filter === "overdue") return rows.filter((r) => r.standing === "overdue");
  if (filter === "disputed") return rows.filter((r) => r.openDispute);
  if (filter === "paid") return rows.filter((r) => r.standing === "paid");
  return rows.filter((r) => r.standing === filter);
}

export async function partnerCustomerInvoiceRows(actor: PartnerActor, asOf = today()): Promise<CustomerInvoiceSummary[]> {
  if (!canViewPartnerInvoices(actor.role)) return [];
  const rows = await prisma.customerInvoice.findMany({
    where: { organisationId: actor.organisationId, status: { in: ["issued", "void"] } },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: {
      Organisation: { select: { id: true, name: true } },
      WorkOrder: { select: { id: true, number: true, title: true } },
      Job: { select: { id: true, number: true, title: true } },
      Payment: { select: { amountPence: true, reversedAt: true } },
      Dispute: { select: { status: true } },
    },
  });
  return rows.map((row) => summarise(row, asOf));
}

export type InvoiceableSource = {
  kind: "work_order" | "job";
  id: string;
  label: string;
  detail: string;
  source: string;
  netPence: number;
  vatPence: number;
  totalPence: number;
  currency: string;
};

/** Work orders and completed jobs that have enough information for a first draft and no active invoice. */
export async function invoiceableSources(staff: Staff, take = 50): Promise<InvoiceableSource[]> {
  if (!canReviewEngineers(staff.role)) return [];
  const [orders, jobs] = await Promise.all([
    prisma.partnerWorkOrder.findMany({
      where: { status: { notIn: ["draft", "cancelled"] }, CustomerInvoice: { none: { status: { not: "void" } } } },
      orderBy: { createdAt: "desc" },
      take,
      include: {
        Organisation: { select: { name: true } },
        Quotation: { where: { status: "accepted" }, orderBy: { version: "desc" }, take: 1, include: { Item: true } },
        Job: { select: { id: true, number: true, title: true, status: true, Commercial: { select: { customerChargePence: true, vatRateBp: true, currency: true } } } },
      },
    }),
    prisma.fieldJob.findMany({
      where: {
        status: "completed", WorkOrder: { is: null }, Commercial: { isNot: null },
        CustomerInvoice: { none: { status: { not: "void" } } },
      },
      orderBy: { startsAt: "desc" },
      take,
      select: {
        id: true, number: true, title: true, customerName: true,
        Commercial: { select: { customerChargePence: true, vatRateBp: true, currency: true } },
      },
    }),
  ]);
  const out: InvoiceableSource[] = [];
  for (const order of orders) {
    const quote = order.Quotation[0];
    const commercial = order.Job?.Commercial;
    if (quote && quote.Item.length > 0) {
      out.push({
        kind: "work_order", id: order.id, label: `${order.title} (${workOrderReference(order.number)})`, detail: order.Organisation.name,
        source: `Accepted quotation v${quote.version}`, netPence: quote.netPence, vatPence: quote.vatPence, totalPence: quote.totalPence, currency: quote.currency,
      });
    } else if (order.Job && commercial && order.Job.status === "completed") {
      const totals = draftTotals([{ description: order.Job.title, quantity: 1, unitPence: commercial.customerChargePence }], commercial.vatRateBp);
      out.push({
        kind: "work_order", id: order.id, label: `${order.title} (${workOrderReference(order.number)})`, detail: order.Organisation.name,
        source: `Completed job ${jobReference(order.Job.number)}`, netPence: totals.netPence, vatPence: totals.vatPence, totalPence: totals.totalPence, currency: commercial.currency,
      });
    }
  }
  for (const job of jobs) {
    const commercial = job.Commercial!;
    const totals = draftTotals([{ description: job.title, quantity: 1, unitPence: commercial.customerChargePence }], commercial.vatRateBp);
    out.push({
      kind: "job", id: job.id, label: `${job.title} (${jobReference(job.number)})`, detail: job.customerName,
      source: "Completed job commercial snapshot", netPence: totals.netPence, vatPence: totals.vatPence, totalPence: totals.totalPence, currency: commercial.currency,
    });
  }
  return out;
}

/** CSV register for manual accounting or import into an accounting system. */
export async function accountingCsvForRange(fromRaw?: string | null, toRaw?: string | null): Promise<string> {
  const from = fromRaw ? isoDay(fromRaw) : null;
  const to = toRaw ? isoDay(toRaw) : null;
  const rows = await prisma.customerInvoice.findMany({
    where: { issuedOn: { not: null, ...(from || to ? { ...(from ? { gte: dbDate(from) } : {}), ...(to ? { lte: dbDate(to) } : {}) } : {}) } },
    orderBy: { number: "asc" },
    include: {
      WorkOrder: { select: { number: true } },
      Payment: { orderBy: { paidOn: "asc" } },
      Dispute: { orderBy: { openedAt: "asc" } },
    },
  });
  const asOf = today();
  const out: AccountingInvoiceRow[] = rows.map((invoice) => {
    const paidPence = paidTotal(invoice.Payment);
    const openDispute = invoice.Dispute.some((d) => d.status === "open");
    const standing = invoiceStanding({ status: invoice.status, issuedOn: invoice.issuedOn, dueOn: invoice.dueOn, totalPence: invoice.totalPence, paidPence, openDispute }, asOf);
    return {
      number: invoice.number, status: invoice.status, standing, customer: invoice.billToName,
      workOrder: invoice.WorkOrder ? workOrderReference(invoice.WorkOrder.number) : invoice.jobId ? "Direct job" : null,
      purchaseOrder: invoice.purchaseOrderReference,
      issuedOn: invoice.issuedOn, dueOn: invoice.dueOn, paymentTermsDays: invoice.paymentTermsDays,
      currency: invoice.currency, netPence: invoice.netPence, vatRateBp: invoice.vatRateBp, vatPence: invoice.vatPence,
      totalPence: invoice.totalPence, paidPence, outstandingPence: invoiceBalance(invoice.totalPence, paidPence),
      payments: invoice.Payment.filter((p) => !p.reversedAt).map((p) => `${isoDay(p.paidOn)}:${p.reference}:${p.amountPence}`).join("; ") || null,
      disputes: invoice.Dispute.map((d) => `${d.status}:${d.reason}`).join("; ") || null,
    };
  });
  return accountingCsv(out);
}

export { draftLineTotal, customerInvoiceReference };
