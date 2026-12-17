"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { poundsToPence } from "./core";
import {
  draftInvoiceForJob, draftInvoiceForWorkOrder, issueCustomerInvoice, openCustomerInvoiceDispute,
  recordCustomerPayment, resolveCustomerInvoiceDispute, reverseCustomerPayment, updateCustomerInvoiceDraft,
  voidCustomerInvoice, withdrawCustomerInvoiceDispute,
} from "./billing";
import { disconnectFreeAgent, syncInvoiceToFreeAgent } from "./freeagent";
import { requirePartnerUser } from "./partner-session";
import type { Staff } from "./jobs";

const HOME = "/admin/field-services";
const BILLING = `${HOME}?tab=billing`;
const text = (fd: FormData, key: string, max = 4000) => {
  const v = fd.get(key);
  return typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, " ").trim().slice(0, max) : "";
};
const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);
const go = (path: string, status: "success" | "error", message: string): never =>
  redirect(`${path}${path.includes("?") ? "&" : "?"}status=${status}&message=${encodeURIComponent(message)}`);
const staffUrl = (id: string) => (isId(id) ? `${HOME}/customer-invoices/${id}` : BILLING);
const partnerUrl = (id: string) => (isId(id) ? `/partner/invoices/${id}` : "/partner/invoices");

async function staffMember(): Promise<Staff> {
  const user = await requireAdmin();
  return { id: user.id, role: user.role };
}

export async function createCustomerInvoiceAction(fd: FormData) {
  const staff = await staffMember();
  const workOrderId = text(fd, "workOrderId", 64);
  const jobId = text(fd, "jobId", 64);
  if (workOrderId && jobId) return go(BILLING, "error", "Choose one source for the invoice.");
  const result = workOrderId
    ? await draftInvoiceForWorkOrder(staff, workOrderId)
    : jobId
      ? await draftInvoiceForJob(staff, jobId)
      : { ok: false as const, reason: "Choose a work order or job to invoice." };
  if (!result.ok) return go(BILLING, "error", result.reason);
  go(staffUrl(result.id), "success", "Draft invoice created. Check the details, then issue it.");
}

export async function updateCustomerInvoiceDraftAction(fd: FormData) {
  const staff = await staffMember();
  const invoiceId = text(fd, "invoiceId", 64);
  const result = await updateCustomerInvoiceDraft(staff, invoiceId, {
    billToName: text(fd, "billToName", 160),
    billToAddress: text(fd, "billToAddress", 400),
    billToEmail: text(fd, "billToEmail", 254) || null,
    purchaseOrderReference: text(fd, "purchaseOrderReference", 80) || null,
    notes: text(fd, "notes", 2000) || null,
    paymentTermsDays: Number(text(fd, "paymentTermsDays", 4) || "30"),
  });
  if (!result.ok) return go(staffUrl(invoiceId), "error", result.reason);
  go(staffUrl(invoiceId), "success", "Draft invoice saved.");
}

export async function issueCustomerInvoiceAction(fd: FormData) {
  const staff = await staffMember();
  const invoiceId = text(fd, "invoiceId", 64);
  const result = await issueCustomerInvoice(staff, invoiceId, text(fd, "issuedOn", 10));
  if (!result.ok) return go(staffUrl(invoiceId), "error", result.reason);
  go(staffUrl(invoiceId), "success", "Invoice issued. It is now frozen and visible to the partner finance users.");
}

export async function voidCustomerInvoiceAction(fd: FormData) {
  const staff = await staffMember();
  const invoiceId = text(fd, "invoiceId", 64);
  const result = await voidCustomerInvoice(staff, invoiceId, text(fd, "reason", 500));
  if (!result.ok) return go(staffUrl(invoiceId), "error", result.reason);
  go(staffUrl(invoiceId), "success", "Invoice voided.");
}

export async function recordCustomerPaymentAction(fd: FormData) {
  const staff = await staffMember();
  const invoiceId = text(fd, "invoiceId", 64);
  const amount = poundsToPence(text(fd, "amount", 20));
  if (amount === null || amount === "invalid") return go(staffUrl(invoiceId), "error", "Enter a valid payment amount.");
  const result = await recordCustomerPayment(staff, invoiceId, {
    amountPence: amount,
    paidOn: text(fd, "paidOn", 10),
    reference: text(fd, "reference", 60),
  });
  if (!result.ok) return go(staffUrl(invoiceId), "error", result.reason);
  go(staffUrl(invoiceId), "success", "Payment recorded.");
}

export async function reverseCustomerPaymentAction(fd: FormData) {
  const staff = await staffMember();
  const invoiceId = text(fd, "invoiceId", 64);
  const result = await reverseCustomerPayment(staff, text(fd, "paymentId", 64), text(fd, "reason", 300));
  if (!result.ok) return go(staffUrl(invoiceId), "error", result.reason);
  go(staffUrl(invoiceId), "success", "Payment reversed. The balance is outstanding again.");
}

export async function resolveCustomerInvoiceDisputeAction(fd: FormData) {
  const staff = await staffMember();
  const invoiceId = text(fd, "invoiceId", 64);
  const result = await resolveCustomerInvoiceDispute(staff, text(fd, "disputeId", 64), text(fd, "note", 1000));
  if (!result.ok) return go(staffUrl(invoiceId), "error", result.reason);
  go(staffUrl(invoiceId), "success", "Dispute resolved.");
}

export async function syncInvoiceToFreeAgentAction(fd: FormData) {
  const staff = await staffMember();
  const invoiceId = text(fd, "invoiceId", 64);
  const result = await syncInvoiceToFreeAgent(staff, invoiceId);
  if (!result.ok) return go(staffUrl(invoiceId), "error", result.reason);
  go(staffUrl(invoiceId), "success", `Draft invoice ${result.reference} created in FreeAgent. Review and send it in FreeAgent.`);
}

export async function disconnectFreeAgentAction() {
  const staff = await staffMember();
  const result = await disconnectFreeAgent(staff);
  if (!result.ok) return go(BILLING, "error", result.reason);
  go(BILLING, "success", "FreeAgent disconnected. The local invoice records are unchanged.");
}

export async function openCustomerInvoiceDisputeAction(fd: FormData) {
  const actor = await requirePartnerUser();
  const invoiceId = text(fd, "invoiceId", 64);
  const result = await openCustomerInvoiceDispute(actor, invoiceId, text(fd, "reason", 1000));
  if (!result.ok) return go(partnerUrl(invoiceId), "error", result.reason);
  go(partnerUrl(invoiceId), "success", "Dispute raised. CYVRIX can now review it; payments are paused until it is resolved.");
}

export async function withdrawCustomerInvoiceDisputeAction(fd: FormData) {
  const actor = await requirePartnerUser();
  const invoiceId = text(fd, "invoiceId", 64);
  const result = await withdrawCustomerInvoiceDispute(actor, text(fd, "disputeId", 64));
  if (!result.ok) return go(partnerUrl(invoiceId), "error", result.reason);
  go(partnerUrl(invoiceId), "success", "Dispute withdrawn.");
}
