"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { sendPasswordResetIfAccount } from "@/lib/password-reset";
import { poundsToPence, type Verdict } from "./core";
import { saveCommercialSettings, saveJobCommercial, saveRateCard, saveRateCardVersion, saveServiceItem, setServiceItemActive, moveRateCardVersion, type RateVersionInput } from "./commercial";
import { createQuotation, replyToPartner, reviewPartnerApplication, sendQuotation, setPartnerOrganisationStatus, staffReviewWorkOrder, updatePartnerOrganisation } from "./partners";
import type { Staff } from "./jobs";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://cyvrix.co.uk";
const HOME = "/admin/field-services";
const text = (fd: FormData, key: string, max = 4000) => {
  const v = fd.get(key);
  return typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, " ").trim().slice(0, max) : "";
};
const go = (path: string, status: "success" | "error", message: string): never =>
  redirect(`${path}${path.includes("?") ? "&" : "?"}status=${status}&message=${encodeURIComponent(message)}`);
const money = (raw: string): number | null | "invalid" => (/^£?\s*0+(\.0{1,2})?$/.test(raw.trim()) ? 0 : poundsToPence(raw));
const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

async function staffMember(): Promise<Staff> {
  const user = await requireAdmin();
  return { id: user.id, role: user.role };
}

// ── Partner applications and organisations ─────────────────────────────────

export async function reviewPartnerApplicationAction(fd: FormData) {
  const staff = await staffMember();
  const id = text(fd, "applicationId", 64);
  const result = await reviewPartnerApplication(staff, id, text(fd, "to", 40), text(fd, "note", 1000));
  if (!result.ok) return go(`${HOME}?tab=partners`, "error", result.reason);
  if (result.inviteEmail) {
    const email = result.inviteEmail;
    after(() => sendPasswordResetIfAccount(email, SITE_URL).catch(() => undefined));
  }
  go(`${HOME}?tab=partners`, "success", result.inviteEmail ? "Partner approved. A link to set the first administrator's password has been emailed." : "Partner application updated.");
}

export async function updatePartnerOrgAction(fd: FormData) {
  const staff = await staffMember();
  const id = text(fd, "organisationId", 64);
  const result = await updatePartnerOrganisation(staff, id, {
    name: text(fd, "name", 160), registrationNumber: text(fd, "registrationNumber", 80) || null,
    registeredAddress: text(fd, "registeredAddress", 400), country: text(fd, "country", 2) || "GB",
    website: text(fd, "website", 300) || null,
    whiteLabelBrandName: text(fd, "whiteLabelBrandName", 200) || null,
    whiteLabelReportTemplate: text(fd, "whiteLabelReportTemplate", 4000) || null,
    whiteLabelContactRules: text(fd, "whiteLabelContactRules", 4000) || null,
    whiteLabelOnSiteId: text(fd, "whiteLabelOnSiteId", 4000) || null,
    whiteLabelEscalation: text(fd, "whiteLabelEscalation", 4000) || null,
    whiteLabelConfidentiality: text(fd, "whiteLabelConfidentiality", 4000) || null,
    paymentTermsDays: Number(text(fd, "paymentTermsDays", 4) || "30"),
  });
  if (!result.ok) return go(`${HOME}/partners/${id}`, "error", result.reason);
  go(`${HOME}/partners/${id}`, "success", "Partner organisation saved.");
}

export async function setPartnerOrgStatusAction(fd: FormData) {
  const staff = await staffMember();
  const id = text(fd, "organisationId", 64);
  const result = await setPartnerOrganisationStatus(staff, id, text(fd, "status", 20));
  if (!result.ok) return go(`${HOME}/partners/${id}`, "error", result.reason);
  go(`${HOME}/partners/${id}`, "success", "Partner organisation updated.");
}

// ── Service catalogue ──────────────────────────────────────────────────────

export async function saveServiceItemAction(fd: FormData) {
  const staff = await staffMember();
  const id = text(fd, "serviceId", 64) || undefined;
  const minExp = text(fd, "minExperienceYears", 5);
  const duration = text(fd, "standardDurationMinutes", 5);
  const result = await saveServiceItem(staff, {
    name: text(fd, "name", 120), category: text(fd, "category", 80), description: text(fd, "description", 4000) || null,
    minExperienceYears: minExp ? Number(minExp) : null,
    requiredCertifications: text(fd, "requiredCertifications", 4000) || null,
    requiredTools: text(fd, "requiredTools", 4000) || null,
    insuranceRequirements: text(fd, "insuranceRequirements", 4000) || null,
    securityRequirements: text(fd, "securityRequirements", 4000) || null,
    standardDurationMinutes: duration ? Number(duration) : null,
    slaRequirements: text(fd, "slaRequirements", 4000) || null,
    pricingNotes: text(fd, "pricingNotes", 4000) || null,
    reportingRequirements: text(fd, "reportingRequirements", 4000) || null,
    evidenceRequirements: text(fd, "evidenceRequirements", 4000) || null,
    minimumPhotos: Number(text(fd, "minimumPhotos", 3) || "0"),
    regionalAvailability: text(fd, "regionalAvailability", 4000) || null,
    skillIds: fd.getAll("skillIds").filter((x): x is string => typeof x === "string" && isId(x)),
  }, id);
  if (!result.ok) return go(`${HOME}?tab=services`, "error", result.reason);
  go(`${HOME}?tab=services`, "success", "Service saved.");
}

export async function setServiceActiveAction(fd: FormData) {
  const staff = await staffMember();
  const result = await setServiceItemActive(staff, text(fd, "serviceId", 64), text(fd, "active", 5) === "yes");
  if (!result.ok) return go(`${HOME}?tab=services`, "error", result.reason);
  go(`${HOME}?tab=services`, "success", "Service updated.");
}

// ── Rate cards and commercial settings ─────────────────────────────────────

export async function createRateCardAction(fd: FormData) {
  const staff = await staffMember();
  const result = await saveRateCard(staff, { side: text(fd, "side", 20), name: text(fd, "name", 120), notes: text(fd, "notes", 2000) || null });
  if (!result.ok) return go(`${HOME}?tab=rates`, "error", result.reason);
  go(`${HOME}?tab=rates`, "success", "Rate card created. Add its first version below.");
}

export async function saveRateVersionAction(fd: FormData) {
  const staff = await staffMember();
  const versionId = text(fd, "versionId", 64) || null;
  const rateCardId = text(fd, "rateCardId", 64);
  const gross = fd.getAll("entryAmount").map((x) => (typeof x === "string" ? x.trim() : ""));
  const kinds = fd.getAll("entryKind").map((x) => (typeof x === "string" ? x.trim() : ""));
  const entries: RateVersionInput["entries"] = [];
  for (let i = 0; i < Math.max(gross.length, kinds.length); i += 1) {
    const kind = kinds[i] ?? "";
    const amountRaw = gross[i] ?? "";
    if (!amountRaw) continue;
    if (!kind) return go(`${HOME}?tab=rates`, "error", "Each rate row needs a kind and an amount.");
    const amount = money(amountRaw);
    if (amount === null || amount === "invalid") return go(`${HOME}?tab=rates`, "error", "Enter a valid rate amount.");
    entries.push({ kind, amountPence: amount, unit: null });
  }
  const duration = text(fd, "contractDurationMonths", 5);
  const result = await saveRateCardVersion(staff, versionId, {
    rateCardId,
    currency: text(fd, "currency", 3) || "GBP",
    country: text(fd, "country", 2) || "GB",
    region: text(fd, "region", 120) || null,
    partnerOrganisationId: text(fd, "partnerOrganisationId", 64) || null,
    contractRef: text(fd, "contractRef", 120) || null,
    serviceId: text(fd, "serviceId", 64) || null,
    serviceCategory: text(fd, "serviceCategory", 120) || null,
    skillLevel: text(fd, "skillLevel", 120) || null,
    engagementClass: text(fd, "engagementClass", 120) || null,
    urgency: text(fd, "urgency", 120) || null,
    serviceLevel: text(fd, "serviceLevel", 120) || null,
    contractDurationMonths: duration ? Number(duration) : null,
    effectiveFrom: text(fd, "effectiveFrom", 10),
    effectiveTo: text(fd, "effectiveTo", 10) || null,
    notes: text(fd, "notes", 2000) || null,
    entries,
  });
  if (!result.ok) return go(`${HOME}?tab=rates`, "error", result.reason);
  go(`${HOME}?tab=rates`, "success", "Rate card version saved.");
}

export async function moveRateVersionAction(fd: FormData) {
  const staff = await staffMember();
  const result = await moveRateCardVersion(staff, text(fd, "versionId", 64), text(fd, "to", 20));
  if (!result.ok) return go(`${HOME}?tab=rates`, "error", result.reason);
  go(`${HOME}?tab=rates`, "success", "Rate card version updated.");
}

export async function saveCommercialSettingsAction(fd: FormData) {
  const staff = await staffMember();
  const target = Number(text(fd, "targetMargin", 10));
  const minimum = Number(text(fd, "minimumMargin", 10));
  const threshold = money(text(fd, "approvalThreshold", 20));
  if (!Number.isFinite(target) || !Number.isFinite(minimum) || threshold === null || threshold === "invalid") {
    return go(`${HOME}?tab=rates`, "error", "Enter valid margin percentages and an approval threshold.");
  }
  const result = await saveCommercialSettings(staff, { targetMarginBp: Math.round(target * 100), minimumMarginBp: Math.round(minimum * 100), approvalThresholdPence: threshold });
  if (!result.ok) return go(`${HOME}?tab=rates`, "error", result.reason);
  go(`${HOME}?tab=rates`, "success", "Commercial settings saved.");
}

export async function saveJobCommercialAction(fd: FormData) {
  const staff = await staffMember();
  const jobId = text(fd, "jobId", 64);
  const chargeRaw = text(fd, "customerCharge", 20);
  const otherRaw = text(fd, "otherDirectCost", 20);
  const charge = chargeRaw ? money(chargeRaw) : null;
  const other = otherRaw ? money(otherRaw) : 0;
  if (charge === "invalid" || other === "invalid" || other === null) return go(`${HOME}/jobs/${jobId}`, "error", "Enter valid amounts.");
  const result = await saveJobCommercial(staff, jobId, {
    partnerOrganisationId: text(fd, "partnerOrganisationId", 64) || null,
    serviceId: text(fd, "serviceId", 64) || null,
    contractRef: text(fd, "contractRef", 120) || null,
    customerChargePence: charge,
    otherDirectCostPence: other,
    vatRateBp: Number(text(fd, "vatRateBp", 5)) === 0 ? 0 : 2000,
    exceptionReason: text(fd, "exceptionReason", 500),
  });
  if (!result.ok) return go(`${HOME}/jobs/${jobId}`, "error", result.reason);
  go(`${HOME}/jobs/${jobId}`, "success", "Commercial details saved.");
}

// ── Partner work orders and quotations ─────────────────────────────────────

export async function staffWorkOrderAction(fd: FormData) {
  const staff = await staffMember();
  const id = text(fd, "workOrderId", 64);
  const result = await staffReviewWorkOrder(staff, id, text(fd, "to", 40), text(fd, "note", 1000));
  if (!result.ok) return go(`${HOME}/partner-work-orders/${id}`, "error", result.reason);
  go(`${HOME}/partner-work-orders/${id}`, "success", "Work order updated.");
}

export async function createQuotationAction(fd: FormData) {
  const staff = await staffMember();
  const workOrderId = text(fd, "workOrderId", 64);
  const descriptions = fd.getAll("itemDescription").map((x) => (typeof x === "string" ? x : ""));
  const quantities = fd.getAll("itemQuantity").map((x) => (typeof x === "string" ? x.trim() : ""));
  const amounts = fd.getAll("itemUnit").map((x) => (typeof x === "string" ? x.trim() : ""));
  const items: { description: string; quantity: number; unitPence: number }[] = [];
  for (let i = 0; i < descriptions.length; i += 1) {
    const description = descriptions[i].trim();
    const qtyRaw = quantities[i] ?? "";
    const amountRaw = amounts[i] ?? "";
    if (!description && !qtyRaw && !amountRaw) continue;
    const unit = money(amountRaw);
    const quantity = Number(qtyRaw);
    if (!description || !Number.isInteger(quantity) || unit === null || unit === "invalid") return go(`${HOME}/partner-work-orders/${workOrderId}`, "error", "Each quotation line needs a description, a whole quantity and a valid unit price.");
    items.push({ description, quantity, unitPence: unit });
  }
  const result = await createQuotation(staff, workOrderId, { items, notes: text(fd, "notes", 2000) || null, validUntil: text(fd, "validUntil", 10) || null });
  if (!result.ok) return go(`${HOME}/partner-work-orders/${workOrderId}`, "error", result.reason);
  go(`${HOME}/partner-work-orders/${workOrderId}`, "success", "Quotation prepared. Check it, then send it to the partner.");
}

export async function sendQuotationAction(fd: FormData) {
  const staff = await staffMember();
  const workOrderId = text(fd, "workOrderId", 64);
  const result = await sendQuotation(staff, text(fd, "quotationId", 64));
  if (!result.ok) return go(`${HOME}/partner-work-orders/${workOrderId}`, "error", result.reason);
  go(`${HOME}/partner-work-orders/${workOrderId}`, "success", "Quotation sent to the partner.");
}

export async function replyPartnerMessageAction(fd: FormData) {
  const staff = await staffMember();
  const organisationId = text(fd, "organisationId", 64);
  const workOrderId = text(fd, "workOrderId", 64) || null;
  const result = await replyToPartner(staff, organisationId, workOrderId, text(fd, "body", 4000));
  const to = workOrderId ? `${HOME}/partner-work-orders/${workOrderId}` : `${HOME}/partners/${organisationId}`;
  if (!result.ok) return go(to, "error", result.reason);
  go(to, "success", "Reply sent.");
}

export type { Verdict };
