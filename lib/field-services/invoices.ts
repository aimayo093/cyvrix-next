import "server-only";
import crypto from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { companyFacts } from "@/lib/company-facts";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";
import type { Verdict } from "./core";
import { canInvoiceAs, cleanInvoice, invoiceAddress, invoiceProblem, MAX_LINES, nextInvoiceNumber, VAT_RATE_BP, vatOn, type InvoiceInput, type InvoiceStatus } from "./invoices-core";
import { paymentDetails, recordPayment, type Staff } from "./jobs";
import { jobReference, londonParts } from "./jobs-core";
import { queueEmail } from "./outbox";

/**
 * Invoices engineers send us for amounts already recorded as owed. An invoice
 * never creates an amount, and an amount is owed whether or not one is sent:
 * the founder can record a payment with no invoice at all (markPaid in jobs.ts).
 * Expenses are left off, because they are paid back from the claim.
 *
 * Locks: the engineer's record, then the amounts in id order; or the invoice,
 * then its amounts in id order. The engineer's is NO KEY UPDATE, because
 * recording a payment holds an amount while it writes a row that names the
 * engineer, and a full lock would leave each waiting for the other.
 */

type Tx = Prisma.TransactionClient;
const OK: Verdict = { ok: true };
const no = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const REFUSED = no("Only an administrator can deal with invoices.");
const NO_INVOICE = no("That invoice could not be found.");

const audit = (tx: Tx, userId: string, action: string, entityId: string, metadata: Record<string, string | number> = {}) =>
  tx.auditLog.create({ data: { id: crypto.randomUUID(), userId, action: `engineer_invoice.${action}`, entityType: "EngineerInvoice", entityId, metadata } });

const toInvoice = { kind: { not: "expense" }, status: "owed", InvoiceLine: { none: { live: true } } } satisfies Prisma.FieldJobEarningWhereInput;

/** Why this engineer cannot send an invoice in the app, in words for them. Never says how we have classed them. */
const closedReason = (engagementClass: string | null, address: string | null): string | null =>
  !canInvoiceAs(engagementClass)
    ? "You do not need to send us an invoice. What we owe you is listed here either way."
    : address === null
      ? "Invoices cannot be sent in the app yet. What we owe you is listed here either way. If you need to invoice us now, send us a message."
      : null;

/** What the engineer's invoice form starts with, or why there is none. */
export async function invoiceDesk(profileId: string) {
  const me = await prisma.engineerProfile.findUniqueOrThrow({
    where: { id: profileId },
    select: {
      engagementClass: true, vatRegistered: true, businessName: true, User: { select: { name: true } },
      Invoice: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { number: true, fromName: true, fromAddress: true, vatNumber: true, status: true } },
    },
  });
  const billTo = invoiceAddress();
  const closed = closedReason(me.engagementClass, billTo);
  if (closed) return { closed };
  const where = { ...toInvoice, profileId };
  // As many as one invoice can hold, oldest first. The rest are offered once these are sent.
  const [ready, all] = await Promise.all([
    prisma.fieldJobEarning.findMany({
      where,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: MAX_LINES,
      select: { id: true, kind: true, payPence: true, travelPence: true, Job: { select: { number: true, title: true, startsAt: true } } },
    }),
    prisma.fieldJobEarning.aggregate({ where, _count: true, _sum: { payPence: true, travelPence: true } }),
  ]);
  const last = me.Invoice[0];
  const reuse = last?.status === "returned" || last?.status === "withdrawn";
  return {
    closed: null,
    billTo: `${companyFacts.registeredName}\n${billTo}`,
    ready,
    /** Everything that can be invoiced, including what does not fit on this one. */
    total: { jobs: all._count, pence: (all._sum.payPence ?? 0) + (all._sum.travelPence ?? 0) },
    start: {
      number: reuse ? last.number : nextInvoiceNumber(last?.number ?? null),
      fromName: last?.fromName ?? me.businessName ?? me.User.name ?? "",
      fromAddress: last?.fromAddress ?? "",
      vatRegistered: last ? last.vatNumber !== null : me.vatRegistered,
      vatNumber: last?.vatNumber ?? "",
    },
  };
}

/** From the engineer. The amounts come from our records, never from the form. */
export async function sendInvoice(userId: string, typed: InvoiceInput): Promise<Verdict> {
  const input = cleanInvoice(typed);
  const problem = invoiceProblem(input);
  if (problem) return no(problem);
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    await tx.$queryRaw`SELECT 1 FROM "public"."EngineerProfile" WHERE "userId" = ${userId} FOR NO KEY UPDATE`;
    const me = await tx.engineerProfile.findUnique({ where: { userId }, select: { id: true, engagementClass: true, User: { select: { active: true, name: true, email: true } } } });
    if (!me || !me.User.active) return no("Your invoice could not be sent. Write to support@cyvrix.co.uk.");

    const before = await tx.engineerInvoice.findUnique({ where: { id: input.id }, include: { Line: { select: { earningId: true } } } });
    if (before) {
      // Sent again after a lost connection. If it was changed in between, the first one stands.
      const same =
        before.profileId === me.id && before.number === input.number && before.fromName === input.fromName && before.fromAddress === input.fromAddress &&
        before.vatNumber === input.vatNumber && before.Line.map((l) => l.earningId).sort().join() === input.earningIds.join();
      return same ? OK : no("We already have an earlier version of this invoice. Look under Earnings, withdraw that one if it is wrong, and send a new one.");
    }

    const address = invoiceAddress();
    const closed = closedReason(me.engagementClass, address);
    if (closed) return no(closed);
    const used = await tx.engineerInvoice.count({ where: { profileId: me.id, number: { equals: input.number, mode: "insensitive" }, status: { notIn: ["returned", "withdrawn"] } } });
    if (used) return no(`You have already sent us an invoice numbered ${input.number}. Each one needs its own number.`);

    await tx.$queryRaw`SELECT 1 FROM "public"."FieldJobEarning" WHERE "id" = ANY(${input.earningIds}) ORDER BY "id" FOR UPDATE`;
    const owed = await tx.fieldJobEarning.findMany({
      where: { ...toInvoice, id: { in: input.earningIds }, profileId: me.id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: { Job: { select: { number: true, title: true, startsAt: true } } },
    });
    if (owed.length !== input.earningIds.length) return no("One of those jobs has been paid or is already on an invoice. Reload the page and choose again.");

    const netPence = owed.reduce((n, e) => n + e.payPence + e.travelPence, 0);
    const vatRateBp = input.vatNumber ? VAT_RATE_BP : 0;
    const vatPence = vatOn(netPence, vatRateBp);
    const day = (at: Date) => new Date(`${londonParts(at).date}T00:00:00Z`);
    await tx.engineerInvoice.create({
      data: {
        id: input.id, profileId: me.id, engineerName: me.User.name?.trim() || me.User.email, number: input.number, issuedOn: day(new Date()),
        fromName: input.fromName, fromAddress: input.fromAddress, billTo: `${companyFacts.registeredName}\n${address}`,
        vatNumber: input.vatNumber, vatRateBp, netPence, vatPence, totalPence: netPence + vatPence,
      },
    });
    await tx.engineerInvoiceLine.createMany({
      data: owed.map((e) => ({
        id: crypto.randomUUID(), invoiceId: input.id, earningId: e.id, suppliedOn: day(e.Job.startsAt), payPence: e.payPence, travelPence: e.travelPence,
        description: `${jobReference(e.Job.number)}: ${e.Job.title}${e.kind === "part" ? " (job ended early)" : ""}`,
      })),
    });
    await audit(tx, userId, "received", input.id, { profileId: me.id, lines: owed.length });
    const admins = await tx.user.findMany({ where: { active: true, role: { in: ["ADMIN", "SUPER_ADMIN"] } }, select: { id: true } });
    for (const a of admins) await queueEmail(tx, { dedupeKey: `invoice_staff:${input.id}:${a.id}`, kind: "invoice_staff", userId: a.id, payload: { invoiceId: input.id } });
    return OK;
  });
}

const withLines = { Line: { orderBy: [{ suppliedOn: "asc" }, { id: "asc" }] }, Profile: { select: { id: true, userId: true } } } satisfies Prisma.EngineerInvoiceInclude;
type Locked = Prisma.EngineerInvoiceGetPayload<{ include: typeof withLines }>;

async function onInvoice(id: string, change: (tx: Tx, invoice: Locked) => Promise<Verdict>): Promise<Verdict> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "public"."EngineerInvoice" WHERE "id" = ${id} FOR UPDATE`;
    const invoice = await tx.engineerInvoice.findUnique({ where: { id }, include: withLines });
    return invoice ? change(tx, invoice) : NO_INVOICE;
  });
}

/** An engineer may take back an invoice nobody has answered. */
export const withdrawInvoice = (userId: string, id: string) =>
  onInvoice(id, async (tx, invoice) => {
    if (invoice.Profile?.userId !== userId) return NO_INVOICE;
    if (invoice.status === "withdrawn") return OK;
    if (invoice.status !== "received") return no("We have already answered that invoice. Send us a message if it is wrong.");
    await tx.engineerInvoice.update({ where: { id }, data: { status: "withdrawn" } });
    await audit(tx, userId, "withdrawn", id);
    return OK;
  });

/** One email for the whole invoice, however many jobs are on it. */
const tell = (tx: Tx, invoice: Locked, what: "returned" | "paid" | "payment_corrected") =>
  invoice.Profile
    ? queueEmail(tx, { dedupeKey: `invoice_update:${crypto.randomUUID()}`, kind: "invoice_update", userId: invoice.Profile.userId, payload: { invoiceId: invoice.id, what } })
    : null;

/** Accept it, or send it back with a reason. Sending it back does not change what is owed. */
export async function reviewInvoice(staff: Staff, id: string, accept: boolean, note: string): Promise<Verdict> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  return onInvoice(id, async (tx, invoice) => {
    const open: InvoiceStatus[] = accept ? ["received"] : ["received", "accepted"];
    if (!open.includes(invoice.status as InvoiceStatus)) return no("That invoice has already been dealt with. Reload the page.");
    if (!accept && note.trim().length < 10) return no("Say what is wrong, in at least 10 characters. The engineer will see it.");
    await tx.engineerInvoice.update({
      where: { id },
      data: { status: accept ? "accepted" : "returned", reviewNote: accept ? null : note.trim(), reviewedById: staff.id, reviewedAt: new Date() },
    });
    await audit(tx, staff.id, accept ? "accepted" : "returned", id);
    if (!accept) await tell(tx, invoice, "returned");
    return OK;
  });
}

const FOUNDER_ONLY = no("Only the founder can record payments.");

async function setLines(tx: Tx, invoice: Locked, from: "owed" | "paid", data: Prisma.FieldJobEarningUncheckedUpdateManyInput): Promise<boolean> {
  const ids = invoice.Line.map((l) => l.earningId);
  await tx.$queryRaw`SELECT 1 FROM "public"."FieldJobEarning" WHERE "id" = ANY(${ids}) ORDER BY "id" FOR UPDATE`;
  const changed = await tx.fieldJobEarning.updateMany({ where: { id: { in: ids }, status: from }, data });
  return changed.count === ids.length;
}
const jobsOn = (tx: Tx, invoice: Locked) => tx.fieldJobEarning.findMany({ where: { id: { in: invoice.Line.map((l) => l.earningId) } }, orderBy: { id: "asc" }, select: { jobId: true, profileId: true } });
/** Undoes the transaction: half an invoice paid is not something to keep. */
const OUT_OF_STEP = () => new Error("An amount on this invoice does not match it.");

/**
 * Records one payment, already made at the bank, for the whole invoice and
 * every amount on it. Paying one nobody has checked accepts it, so a slow check
 * never holds up money that is due.
 */
export async function payInvoice(founder: Staff, id: string, paidOn: string, reference: string): Promise<Verdict> {
  if (founder.role !== "SUPER_ADMIN") return FOUNDER_ONLY;
  return onInvoice(id, async (tx, invoice) => {
    if (invoice.status === "paid") return no("That invoice is already recorded as paid.");
    if (invoice.status !== "received" && invoice.status !== "accepted") return no("That invoice was sent back or withdrawn. Record the payment against the job under Earnings.");
    const paid = paymentDetails(paidOn, reference);
    if (!paid.ok) return paid;
    const details = { paidOn: paid.date, paidReference: paid.reference, paidById: founder.id };
    if (!(await setLines(tx, invoice, "owed", { status: "paid", ...details }))) throw OUT_OF_STEP();
    await tx.engineerInvoice.update({
      where: { id },
      data: { status: "paid", ...details, ...(invoice.status === "received" ? { reviewedById: founder.id, reviewedAt: new Date() } : {}) },
    });
    for (const e of await jobsOn(tx, invoice)) await recordPayment(tx, founder, e, "paid", `Paid on ${paidOn} with invoice ${invoice.number}, reference ${paid.reference}.`, true);
    await audit(tx, founder.id, "paid", id);
    await tell(tx, invoice, "paid");
    return OK;
  });
}

/** For a payment recorded by mistake. Both entries stay in the history. */
export async function undoInvoicePaid(founder: Staff, id: string, reason: string): Promise<Verdict> {
  if (founder.role !== "SUPER_ADMIN") return FOUNDER_ONLY;
  return onInvoice(id, async (tx, invoice) => {
    if (invoice.status !== "paid") return no("That invoice is not recorded as paid.");
    if (!invoice.Profile) return no("This engineer's account has been deleted, so the record is closed.");
    if (reason.trim().length < 10) return no("Say why, in at least 10 characters.");
    const none = { paidOn: null, paidReference: null, paidById: null };
    if (!(await setLines(tx, invoice, "paid", { status: "owed", ...none }))) throw OUT_OF_STEP();
    await tx.engineerInvoice.update({ where: { id }, data: { status: "accepted", ...none } });
    for (const e of await jobsOn(tx, invoice)) await recordPayment(tx, founder, e, "payment_corrected", `Invoice ${invoice.number}: ${reason.trim()}`, true);
    await audit(tx, founder.id, "payment_corrected", id);
    await tell(tx, invoice, "payment_corrected");
    return OK;
  });
}

// ── Reading ────────────────────────────────────────────────────────────────

export const myInvoices = (profileId: string) =>
  prisma.engineerInvoice.findMany({
    where: { profileId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
    select: { id: true, number: true, issuedOn: true, totalPence: true, status: true, paidOn: true },
  });

/** Who at CYVRIX dealt with it is for us only. */
export const invoiceForEngineer = (profileId: string, id: string) =>
  prisma.engineerInvoice.findFirst({ where: { id, profileId }, omit: { reviewedById: true, paidById: true }, include: { Line: withLines.Line } });

export const INVOICE_VIEWS = {
  open: { label: "To check or pay", status: ["received", "accepted"] },
  paid: { label: "Paid", status: ["paid"] },
  closed: { label: "Sent back or withdrawn", status: ["returned", "withdrawn"] },
} as const satisfies Record<string, { label: string; status: readonly InvoiceStatus[] }>;
export type InvoiceView = keyof typeof INVOICE_VIEWS;

/** Oldest first while there is something to do, so nobody waits longest by accident. */
export const staffInvoices = (view: InvoiceView) =>
  prisma.engineerInvoice.findMany({
    where: { status: { in: [...INVOICE_VIEWS[view].status] } },
    orderBy: [{ createdAt: view === "open" ? "asc" : "desc" }, { id: "asc" }],
    take: 200,
    select: { id: true, number: true, engineerName: true, profileId: true, issuedOn: true, totalPence: true, vatPence: true, status: true, paidOn: true, paidReference: true, createdAt: true },
  });

export const openInvoices = () => prisma.engineerInvoice.count({ where: { status: { in: [...INVOICE_VIEWS.open.status] } } });

export async function invoiceForStaff(staff: Staff, id: string) {
  if (!canReviewEngineers(staff.role)) return null;
  const invoice = await prisma.engineerInvoice.findUnique({
    where: { id },
    include: { Line: { ...withLines.Line, include: { Earning: { select: { jobId: true } } } }, Profile: { select: { id: true, engagementClass: true, vatRegistered: true, businessName: true, companyNumber: true } } },
  });
  if (!invoice) return null;
  const ids = [invoice.reviewedById, invoice.paidById].filter((x): x is string => Boolean(x));
  const people = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } });
  return { invoice, names: new Map(people.map((u) => [u.id, u.name ?? u.email])) };
}
