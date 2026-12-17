"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { enforcePublicSubmissionRateLimit, RateLimitError } from "@/lib/rate-limit";
import { sendPasswordResetIfAccount } from "@/lib/password-reset";
import { prisma } from "@/lib/prisma";
import { londonToUtc } from "./jobs-core";
import { requirePartnerUser } from "./partner-session";
import {
  addPartnerMember, bulkSubmitWorkOrders, cancelWorkOrder, respondToCompletion, respondToQuotation,
  savePartnerSite, sendPartnerMessage, setPartnerMemberRole, setPartnerMemberStatus, submitPartnerApplication,
  submitWorkOrder, removePartnerSite,
} from "./partners";
import { fieldServicesEnabled, privacyNoticeCoversPartners } from "./switch";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://cyvrix.co.uk";

const text = (fd: FormData, key: string, max = 4000) => {
  const v = fd.get(key);
  return typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, " ").trim().slice(0, max) : "";
};
const go = (path: string, status: "success" | "error", message: string): never =>
  redirect(`${path}${path.includes("?") ? "&" : "?"}status=${status}&message=${encodeURIComponent(message)}`);

// ── Public application form ────────────────────────────────────────────────

export type PartnerApplicationFormState = { error: string | null; sent: boolean; values: Record<string, string>; serviceCategories: string[] };

export async function submitPartnerApplicationAction(_previous: PartnerApplicationFormState, fd: FormData): Promise<PartnerApplicationFormState> {
  const keys = [
    "organisationName", "registrationNumber", "registeredAddress", "country", "website", "businessContactName",
    "businessContactEmail", "businessContactPhone", "financeContactName", "financeContactEmail",
    "serviceDeliveryContactName", "serviceDeliveryContactEmail", "expectedJobVolume", "geographicRequirements",
    "requiredServiceLevels", "billingPreferences", "commercialRequirements", "insuranceCompliance",
  ];
  const values: Record<string, string> = Object.fromEntries(keys.map((k) => [k, text(fd, k, k === "registeredAddress" || k === "insuranceCompliance" ? 4000 : 500)]));
  const serviceCategories = fd.getAll("serviceCategories").filter((x): x is string => typeof x === "string");
  const purchaseOrderRequired = ["on", "1", "yes"].includes(String(fd.get("purchaseOrderRequired") ?? ""));
  const keep = (error: string): PartnerApplicationFormState => ({ error, sent: false, values: { ...values, purchaseOrderRequired: purchaseOrderRequired ? "yes" : "" }, serviceCategories });
  if (!fieldServicesEnabled()) return keep("Partner registration is not open yet.");
  const policy = await prisma.legalPage.findUnique({ where: { slug: "privacy-policy" }, select: { status: true, body: true } });
  if (!privacyNoticeCoversPartners(policy)) return keep("Partner registration is not open yet: the published privacy policy does not yet cover partner organisations. The wording to add is in docs/field-services/privacy-notice-draft.md.");
  try {
    await enforcePublicSubmissionRateLimit("partner-application", values.businessContactEmail || "unknown", await headers(), { ipLimit: 10, emailLimit: 3 });
  } catch (error) {
    if (error instanceof RateLimitError) return keep("Too many applications from this connection. Please wait and try again.");
    throw error;
  }
  const result = await submitPartnerApplication({
    ...values,
    country: values.country || "GB",
    registrationNumber: values.registrationNumber || null,
    website: values.website || null,
    businessContactPhone: values.businessContactPhone || null,
    financeContactName: values.financeContactName || null,
    financeContactEmail: values.financeContactEmail || null,
    serviceDeliveryContactName: values.serviceDeliveryContactName || null,
    serviceDeliveryContactEmail: values.serviceDeliveryContactEmail || null,
    serviceCategories,
    expectedJobVolume: values.expectedJobVolume || null,
    geographicRequirements: values.geographicRequirements || null,
    requiredServiceLevels: values.requiredServiceLevels || null,
    purchaseOrderRequired,
    billingPreferences: values.billingPreferences || null,
    commercialRequirements: values.commercialRequirements || null,
    insuranceCompliance: values.insuranceCompliance || null,
  });
  if (!result.ok) return keep(result.reason);
  return { error: null, sent: true, values: {}, serviceCategories: [] };
}

// ── Partner portal actions ─────────────────────────────────────────────────

export async function saveSiteAction(fd: FormData) {
  const actor = await requirePartnerUser();
  const result = await savePartnerSite(actor, {
    name: text(fd, "name", 120), address: text(fd, "address", 400), town: text(fd, "town", 120),
    postcode: text(fd, "postcode", 12), country: text(fd, "country", 2) || actor.organisation.country || "GB",
    contactName: text(fd, "contactName", 120) || null, contactPhone: text(fd, "contactPhone", 40) || null,
    accessInstructions: text(fd, "accessInstructions", 2000) || null,
  }, text(fd, "siteId", 64) || undefined);
  if (!result.ok) return go("/partner/sites", "error", result.reason);
  go("/partner/sites", "success", "Site saved.");
}

export async function removeSiteAction(fd: FormData) {
  const actor = await requirePartnerUser();
  const result = await removePartnerSite(actor, text(fd, "siteId", 64));
  if (!result.ok) return go("/partner/sites", "error", result.reason);
  go("/partner/sites", "success", "Site removed.");
}

export async function addMemberAction(fd: FormData) {
  const actor = await requirePartnerUser();
  const result = await addPartnerMember(actor, { email: text(fd, "email", 254), name: text(fd, "name", 120), role: text(fd, "role", 40) });
  if (!result.ok) return go("/partner/team", "error", result.reason);
  if (result.inviteEmail) {
    const email = result.inviteEmail;
    after(() => sendPasswordResetIfAccount(email, SITE_URL).catch(() => undefined));
  }
  go("/partner/team", "success", result.inviteEmail ? "Team member added. A link to set their password has been emailed." : "Team member added.");
}

export async function changeMemberAction(fd: FormData) {
  const actor = await requirePartnerUser();
  const membershipId = text(fd, "membershipId", 64);
  const action = text(fd, "action", 20);
  const result = action === "role" ? await setPartnerMemberRole(actor, membershipId, text(fd, "role", 40)) : await setPartnerMemberStatus(actor, membershipId, text(fd, "status", 20));
  if (!result.ok) return go("/partner/team", "error", result.reason);
  go("/partner/team", "success", "Team member updated.");
}

export async function createWorkOrderAction(fd: FormData) {
  const actor = await requirePartnerUser();
  const startRaw = text(fd, "requestedStart", 30);
  const durationRaw = text(fd, "durationMinutes", 10);
  const durationMinutes = durationRaw ? Number(durationRaw) : null;
  const result = await submitWorkOrder(actor, {
    title: text(fd, "title", 160), description: text(fd, "description", 4000),
    externalReference: text(fd, "externalReference", 100) || null,
    endCustomerReference: text(fd, "endCustomerReference", 120) || null,
    serviceId: text(fd, "serviceId", 64) || null, siteId: text(fd, "siteId", 64) || null,
    requirements: text(fd, "requirements", 4000) || null,
    requiredCertifications: text(fd, "requiredCertifications", 2000) || null,
    requiredTools: text(fd, "requiredTools", 2000) || null,
    equipmentDetails: text(fd, "equipmentDetails", 2000) || null,
    requestedStart: startRaw ? londonToUtc(startRaw) : null,
    durationMinutes: durationMinutes !== null && Number.isInteger(durationMinutes) ? durationMinutes : durationMinutes === null ? null : NaN,
    priority: text(fd, "priority", 20) || "standard",
    serviceLevel: text(fd, "serviceLevel", 200) || null,
    purchaseOrderReference: text(fd, "purchaseOrderReference", 100) || null,
  });
  if (!result.ok) return go("/partner/work-orders/new", "error", result.reason);
  go(`/partner/work-orders/${result.id}`, "success", "Work order submitted to CYVRIX.");
}

export async function bulkWorkOrdersAction(fd: FormData) {
  const actor = await requirePartnerUser();
  const result = await bulkSubmitWorkOrders(actor, text(fd, "csv", 50_000));
  if (!result.ok) return go("/partner/work-orders/new", "error", result.reason);
  const note = result.errors.length ? `${result.created} created. ${result.errors.length} row(s) were skipped: line ${result.errors[0].line}: ${result.errors[0].reason}` : `${result.created} work order${result.created === 1 ? "" : "s"} submitted.`;
  go("/partner/work-orders", result.errors.length ? "error" : "success", note);
}

export async function cancelWorkOrderAction(fd: FormData) {
  const actor = await requirePartnerUser();
  const id = text(fd, "workOrderId", 64);
  const result = await cancelWorkOrder(actor, id, text(fd, "reason", 500));
  if (!result.ok) return go(`/partner/work-orders/${id}`, "error", result.reason);
  go(`/partner/work-orders/${id}`, "success", "Work order cancelled.");
}

export async function answerQuotationAction(fd: FormData) {
  const actor = await requirePartnerUser();
  const workOrderId = text(fd, "workOrderId", 64);
  const result = await respondToQuotation(actor, text(fd, "quotationId", 64), text(fd, "answer", 10) === "accept", text(fd, "note", 1000));
  if (!result.ok) return go(`/partner/work-orders/${workOrderId}`, "error", result.reason);
  go(`/partner/work-orders/${workOrderId}`, "success", text(fd, "answer", 10) === "accept" ? "Quotation accepted." : "Quotation declined.");
}

export async function respondCompletionAction(fd: FormData) {
  const actor = await requirePartnerUser();
  const workOrderId = text(fd, "workOrderId", 64);
  const accept = text(fd, "answer", 10) === "accept";
  const result = await respondToCompletion(actor, workOrderId, accept, text(fd, "note", 1000));
  if (!result.ok) return go(`/partner/work-orders/${workOrderId}`, "error", result.reason);
  go(`/partner/work-orders/${workOrderId}`, "success", accept ? "Completion accepted and work order closed." : "Rework requested.");
}

export async function sendPartnerMessageAction(fd: FormData) {
  const actor = await requirePartnerUser();
  const workOrderId = text(fd, "workOrderId", 64) || null;
  const result = await sendPartnerMessage(actor, workOrderId, text(fd, "body", 4000));
  const to = workOrderId ? `/partner/work-orders/${workOrderId}` : "/partner/messages";
  if (!result.ok) return go(to, "error", result.reason);
  go(to, "success", "Message sent.");
}
