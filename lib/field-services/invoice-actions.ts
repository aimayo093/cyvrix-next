"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { enforceRateLimit, RateLimitError } from "@/lib/rate-limit";
import type { Verdict } from "./core";
import { payInvoice, reviewInvoice, sendInvoice, undoInvoicePaid, withdrawInvoice } from "./invoices";
import { invoicePath, staffInvoicePath, type InvoiceInput } from "./invoices-core";
import type { Staff } from "./jobs";
import { drainQuietly } from "./outbox";
import { requireEngineer } from "./session";

/** Sending and answering invoices. Who may do what is checked again in invoices.ts. */

const go = (path: string, ok: boolean, message: string): never => redirect(`${path}?status=${ok ? "success" : "error"}&message=${encodeURIComponent(message)}`);
const text = (fd: FormData, key: string, max: number) => {
  const v = fd.get(key);
  return typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").trim().slice(0, max) : "";
};
const isId = (v: unknown): v is string => z.uuid().safeParse(v).success;

async function tooMany(userId: string): Promise<string | null> {
  try {
    await enforceRateLimit(`engineer-invoice:${userId}`, { limit: 30, windowMs: 600_000 });
    return null;
  } catch (error) {
    if (error instanceof RateLimitError) return "That is a lot of changes at once. Wait a few minutes and try again.";
    throw error;
  }
}

// The limits are only to refuse nonsense early; what is wrong with an invoice is said by invoiceProblem.
const Typed = z.object({
  id: z.uuid(),
  earningIds: z.array(z.uuid()).max(200),
  number: z.string().max(200),
  fromName: z.string().max(1000),
  fromAddress: z.string().max(4000),
  vatNumber: z.string().max(200).nullable(),
});

/** Answers in place, so nothing typed is lost when it is refused. */
export async function sendInvoiceAction(typed: InvoiceInput): Promise<{ error: string | null }> {
  const { user } = await requireEngineer();
  const input = Typed.safeParse(typed);
  if (!input.success) return { error: "That invoice could not be sent. Reload the page and try again." };
  const wait = await tooMany(user.id);
  if (wait) return { error: wait };
  const result = await sendInvoice(user.id, input.data);
  if (!result.ok) return { error: result.reason };
  after(drainQuietly);
  return { error: null };
}

export async function withdrawInvoiceAction(fd: FormData) {
  const { user } = await requireEngineer();
  const id = text(fd, "invoiceId", 64);
  if (!isId(id)) return go("/engineer-app/earnings", false, "That invoice could not be found.");
  const wait = await tooMany(user.id);
  if (wait) return go(invoicePath(id), false, wait);
  const result = await withdrawInvoice(user.id, id);
  return go(invoicePath(id), result.ok, result.ok ? "Invoice withdrawn. You can send another for the same jobs." : result.reason);
}

async function asStaff(fd: FormData, act: (staff: Staff, id: string) => Promise<Verdict>, message: string) {
  const user = await requireAdmin();
  const id = text(fd, "invoiceId", 64);
  if (!isId(id)) return go("/admin/field-services", false, "That invoice could not be found.");
  const result = await act({ id: user.id, role: user.role }, id);
  if (result.ok) after(drainQuietly);
  return go(staffInvoicePath(id), result.ok, result.ok ? message : result.reason);
}

export async function acceptInvoiceAction(fd: FormData) {
  await asStaff(fd, (staff, id) => reviewInvoice(staff, id, true, ""), "Invoice accepted. It is ready to pay.");
}

export async function returnInvoiceAction(fd: FormData) {
  await asStaff(fd, (staff, id) => reviewInvoice(staff, id, false, text(fd, "note", 1000)), "Invoice sent back. The engineer will be told why.");
}

export async function payInvoiceAction(fd: FormData) {
  await asStaff(fd, (staff, id) => payInvoice(staff, id, text(fd, "paidOn", 10), text(fd, "reference", 60)), "Payment recorded for the whole invoice.");
}

export async function undoInvoicePaidAction(fd: FormData) {
  await asStaff(fd, (staff, id) => undoInvoicePaid(staff, id, text(fd, "reason", 300)), "Put back to owed.");
}
