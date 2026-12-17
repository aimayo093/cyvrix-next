/**
 * Partner portal rules with no database or framework in them, so
 * `npm run test:field-services-partners` covers them directly.
 */
import type { Verdict } from "./core";

// ── Roles and permissions ──────────────────────────────────────────────────

export const PARTNER_ROLES = {
  org_admin: "Organisation administrator",
  dispatch_requester: "Dispatch requester",
  technical_contact: "Technical contact",
  finance_user: "Finance user",
  reporting_user: "Read-only reporting user",
} as const;
export type PartnerRole = keyof typeof PARTNER_ROLES;
export const partnerRoleLabel = (role: string) => (Object.hasOwn(PARTNER_ROLES, role) ? PARTNER_ROLES[role as PartnerRole] : role);

export type PartnerMembershipFacts = { organisationId: string; userId: string; role: string; status: string };

export function canManagePartnerMembers(role: string): boolean {
  return role === "org_admin";
}
export function canManagePartnerSites(role: string): boolean {
  return role === "org_admin" || role === "dispatch_requester";
}
export function canCreatePartnerWorkOrder(role: string): boolean {
  return role === "org_admin" || role === "dispatch_requester" || role === "technical_contact";
}
export function canApprovePartnerQuotation(role: string): boolean {
  return role === "org_admin" || role === "finance_user";
}
export function canViewPartnerReports(role: string): boolean {
  return Object.hasOwn(PARTNER_ROLES, role);
}
export function canSeePartnerCosts(role: string): boolean {
  return role === "org_admin" || role === "finance_user";
}
export function canViewPartnerInvoices(role: string): boolean {
  return role === "org_admin" || role === "finance_user";
}
export function canDisputePartnerInvoice(role: string): boolean {
  return role === "org_admin" || role === "finance_user";
}
export function canMessagePartner(role: string): boolean {
  return role !== "reporting_user";
}

/** Every partner query must first prove the record belongs to the member's organisation. */
export function partnerOwns(membership: PartnerMembershipFacts, record: { organisationId: string } | null | undefined): boolean {
  return Boolean(record) && membership.status === "active" && record!.organisationId === membership.organisationId;
}

// ── Partner application ────────────────────────────────────────────────────

export const PARTNER_APPLICATION_STATUSES = ["submitted", "under_review", "info_requested", "approved", "rejected", "archived"] as const;
export type PartnerApplicationStatus = (typeof PARTNER_APPLICATION_STATUSES)[number];

export const PARTNER_APPLICATION_LABEL: Record<PartnerApplicationStatus, string> = {
  submitted: "Submitted",
  under_review: "Under review",
  info_requested: "More information needed",
  approved: "Approved",
  rejected: "Not approved",
  archived: "Closed",
};

type AppMove = { from: PartnerApplicationStatus; to: PartnerApplicationStatus; by: "staff" | "system"; needsReason?: boolean };
const APP_MOVES: AppMove[] = [
  { from: "submitted", to: "under_review", by: "staff" },
  { from: "submitted", to: "approved", by: "staff" },
  { from: "submitted", to: "rejected", by: "staff", needsReason: true },
  { from: "submitted", to: "archived", by: "staff" },
  { from: "under_review", to: "info_requested", by: "staff", needsReason: true },
  { from: "under_review", to: "approved", by: "staff" },
  { from: "under_review", to: "rejected", by: "staff", needsReason: true },
  { from: "under_review", to: "archived", by: "staff" },
  { from: "info_requested", to: "under_review", by: "staff" },
  { from: "info_requested", to: "approved", by: "staff" },
  { from: "info_requested", to: "archived", by: "staff" },
  { from: "rejected", to: "under_review", by: "staff" },
  { from: "rejected", to: "archived", by: "staff" },
  { from: "approved", to: "archived", by: "staff" },
];

export function nextPartnerApplicationStatuses(from: string, by: "staff" | "system" = "staff"): { to: PartnerApplicationStatus; needsReason: boolean }[] {
  return APP_MOVES.filter((m) => m.from === from && m.by === by).map((m) => ({ to: m.to, needsReason: Boolean(m.needsReason) }));
}

export function checkPartnerApplicationMove(from: string, to: string, by: "staff" | "system", reason?: string | null): Verdict {
  const move = APP_MOVES.find((m) => m.from === from && m.to === to && m.by === by);
  if (!move) return { ok: false, reason: "That change is not possible from the application's current status." };
  if (move.needsReason && (reason ?? "").trim().length < 10) return { ok: false, reason: "Give a reason of at least 10 characters." };
  return { ok: true };
}

export type PartnerApplicationInput = {
  organisationName: string;
  registrationNumber: string | null;
  registeredAddress: string;
  country: string;
  website: string | null;
  businessContactName: string;
  businessContactEmail: string;
  businessContactPhone: string | null;
  financeContactName: string | null;
  financeContactEmail: string | null;
  serviceDeliveryContactName: string | null;
  serviceDeliveryContactEmail: string | null;
  serviceCategories: string[];
  expectedJobVolume: string | null;
  geographicRequirements: string | null;
  requiredServiceLevels: string | null;
  purchaseOrderRequired: boolean;
  billingPreferences: string | null;
  commercialRequirements: string | null;
  insuranceCompliance: string | null;
};

export const SERVICE_CATEGORIES = [
  "Managed service provider",
  "IT outsourcing",
  "Systems integrator",
  "Hardware manufacturer",
  "Technology vendor",
  "Enterprise IT",
  "Data centre operator",
  "Telecommunications",
  "Facilities management",
  "Public-sector contractor",
  "Other",
] as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function partnerApplicationProblems(a: PartnerApplicationInput): string[] {
  const out: string[] = [];
  if (a.organisationName.trim().length < 2 || a.organisationName.trim().length > 160) out.push("Enter the organisation's full name.");
  if (a.registeredAddress.trim().length < 10 || a.registeredAddress.trim().length > 400) out.push("Enter the registered address.");
  if (!/^[A-Z]{2}$/.test(a.country.trim().toUpperCase())) out.push("Enter the two-letter country code, for example GB.");
  if (a.website && !/^https?:\/\/[^\s]+$/i.test(a.website.trim())) out.push("Enter the website starting with https://, or leave it blank.");
  if (a.businessContactName.trim().length < 2 || a.businessContactName.trim().length > 120) out.push("Enter the business contact's name.");
  if (!EMAIL.test(a.businessContactEmail.trim())) out.push("Enter a valid business contact email address.");
  if (a.financeContactEmail && !EMAIL.test(a.financeContactEmail.trim())) out.push("Enter a valid finance contact email address, or leave it blank.");
  if (a.serviceDeliveryContactEmail && !EMAIL.test(a.serviceDeliveryContactEmail.trim())) out.push("Enter a valid service delivery contact email address, or leave it blank.");
  if (a.serviceCategories.length === 0) out.push("Choose at least one partner type.");
  for (const cat of a.serviceCategories) if (!(SERVICE_CATEGORIES as readonly string[]).includes(cat)) out.push("Choose partner types from the list.");
  if (a.registeredAddress.trim().length > 400 || (a.insuranceCompliance ?? "").length > 4000) out.push("One of the answers is too long.");
  return [...new Set(out)];
}

// ── Work orders ────────────────────────────────────────────────────────────

export const WORK_ORDER_STATUSES = [
  "draft",
  "submitted",
  "awaiting_quotation",
  "quoted",
  "awaiting_customer_approval",
  "approved",
  "awaiting_dispatch",
  "engineer_matching",
  "offered",
  "accepted",
  "scheduled",
  "en_route",
  "on_site",
  "in_progress",
  "on_hold",
  "escalated",
  "work_completed",
  "report_submitted",
  "quality_review",
  "rework_required",
  "customer_acceptance_pending",
  "closed",
  "cancelled",
] as const;
export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

export const WORK_ORDER_LABEL: Record<WorkOrderStatus, string> = {
  draft: "Draft",
  submitted: "Submitted",
  awaiting_quotation: "Awaiting quotation",
  quoted: "Quoted",
  awaiting_customer_approval: "Awaiting your approval",
  approved: "Approved",
  awaiting_dispatch: "Awaiting dispatch",
  engineer_matching: "Finding an engineer",
  offered: "Offered to an engineer",
  accepted: "Accepted by an engineer",
  scheduled: "Scheduled",
  en_route: "Engineer on the way",
  on_site: "Engineer on site",
  in_progress: "Work in progress",
  on_hold: "On hold",
  escalated: "Escalated",
  work_completed: "Work completed",
  report_submitted: "Report submitted",
  quality_review: "Quality review",
  rework_required: "Rework required",
  customer_acceptance_pending: "Awaiting your acceptance",
  closed: "Closed",
  cancelled: "Cancelled",
};
export const workOrderStatusLabel = (status: string) => (Object.hasOwn(WORK_ORDER_LABEL, status) ? WORK_ORDER_LABEL[status as WorkOrderStatus] : status);
export const workOrderReference = (number: number) => `CYV-PO-${10_000 + number}`;

type WoMove = { from: WorkOrderStatus; to: WorkOrderStatus; by: ("partner" | "staff" | "system")[]; needsReason?: boolean };
const WO_MOVES: WoMove[] = [
  { from: "draft", to: "submitted", by: ["partner"] },
  { from: "draft", to: "cancelled", by: ["partner", "staff"] },
  { from: "submitted", to: "awaiting_quotation", by: ["staff"] },
  { from: "submitted", to: "approved", by: ["staff"] },
  { from: "submitted", to: "cancelled", by: ["partner", "staff"], needsReason: true },
  { from: "awaiting_quotation", to: "quoted", by: ["staff"] },
  { from: "awaiting_quotation", to: "cancelled", by: ["partner", "staff"], needsReason: true },
  { from: "quoted", to: "awaiting_customer_approval", by: ["staff"] },
  { from: "quoted", to: "cancelled", by: ["partner", "staff"], needsReason: true },
  { from: "awaiting_customer_approval", to: "approved", by: ["partner"] },
  { from: "awaiting_customer_approval", to: "awaiting_quotation", by: ["partner", "staff"] },
  { from: "awaiting_customer_approval", to: "cancelled", by: ["partner", "staff"], needsReason: true },
  { from: "approved", to: "awaiting_dispatch", by: ["staff", "system"] },
  { from: "approved", to: "cancelled", by: ["partner", "staff"], needsReason: true },
  { from: "awaiting_dispatch", to: "engineer_matching", by: ["staff"] },
  { from: "awaiting_dispatch", to: "offered", by: ["system"] },
  { from: "awaiting_dispatch", to: "cancelled", by: ["partner", "staff"], needsReason: true },
  { from: "engineer_matching", to: "offered", by: ["system"] },
  { from: "engineer_matching", to: "cancelled", by: ["partner", "staff"], needsReason: true },
  { from: "offered", to: "accepted", by: ["system"] },
  { from: "offered", to: "awaiting_dispatch", by: ["system"] },
  { from: "offered", to: "cancelled", by: ["staff"], needsReason: true },
  { from: "accepted", to: "scheduled", by: ["system", "staff"] },
  { from: "accepted", to: "en_route", by: ["system"] },
  { from: "accepted", to: "awaiting_dispatch", by: ["system"] },
  { from: "accepted", to: "cancelled", by: ["staff"], needsReason: true },
  { from: "scheduled", to: "en_route", by: ["system"] },
  { from: "scheduled", to: "accepted", by: ["system"] },
  { from: "scheduled", to: "cancelled", by: ["staff"], needsReason: true },
  { from: "en_route", to: "on_site", by: ["system"] },
  { from: "on_site", to: "in_progress", by: ["system"] },
  { from: "on_site", to: "on_hold", by: ["system"] },
  { from: "in_progress", to: "on_hold", by: ["system"] },
  { from: "in_progress", to: "work_completed", by: ["system"] },
  { from: "on_hold", to: "in_progress", by: ["system"] },
  { from: "on_hold", to: "work_completed", by: ["system"] },
  { from: "on_hold", to: "escalated", by: ["staff"] },
  { from: "escalated", to: "in_progress", by: ["staff"] },
  { from: "escalated", to: "cancelled", by: ["staff"], needsReason: true },
  { from: "work_completed", to: "in_progress", by: ["system"] },
  { from: "work_completed", to: "report_submitted", by: ["system"] },
  { from: "work_completed", to: "cancelled", by: ["staff"], needsReason: true },
  { from: "report_submitted", to: "quality_review", by: ["staff", "system"] },
  { from: "report_submitted", to: "rework_required", by: ["staff", "system"] },
  { from: "report_submitted", to: "customer_acceptance_pending", by: ["staff", "system"] },
  { from: "quality_review", to: "rework_required", by: ["staff"], needsReason: true },
  { from: "quality_review", to: "customer_acceptance_pending", by: ["staff"] },
  { from: "rework_required", to: "report_submitted", by: ["system"] },
  { from: "rework_required", to: "customer_acceptance_pending", by: ["staff", "system"] },
  { from: "customer_acceptance_pending", to: "closed", by: ["partner", "staff"] },
  { from: "customer_acceptance_pending", to: "rework_required", by: ["partner", "staff"], needsReason: true },
  { from: "closed", to: "closed", by: ["partner", "staff", "system"] },
  { from: "cancelled", to: "cancelled", by: ["partner", "staff", "system"] },
];
export type WorkOrderActor = "partner" | "staff" | "system";
export function checkWorkOrderMove(from: string, to: string, by: WorkOrderActor, reason?: string | null): Verdict {
  if (from === to) return { ok: true };
  // A cancelled or closed job is terminal; everything else can be cancelled by the system.
  if (by === "system" && to === "cancelled" && !["closed", "cancelled"].includes(from)) return { ok: true };
  const move = WO_MOVES.find((m) => m.from === from && m.to === to && m.by.includes(by));
  if (!move) return { ok: false, reason: "That change is not possible from the work order's current status." };
  if (by !== "system" && move.needsReason && (reason ?? "").trim().length < 10) return { ok: false, reason: "Give a reason of at least 10 characters." };
  return { ok: true };
}

/** A work order may only be closed from the acceptance stage; cancelled is terminal. */
export function workOrderIsOpen(status: string): boolean {
  return !["closed", "cancelled"].includes(status);
}

/** How the linked field job's state reads on the partner's work order. */
export function workOrderStatusForJob(jobStatus: string): WorkOrderStatus {
  switch (jobStatus) {
    case "draft":
      return "awaiting_dispatch";
    case "offered":
      return "offered";
    case "accepted":
      return "accepted";
    case "en_route":
      return "en_route";
    case "on_site":
      return "on_site";
    case "in_progress":
      return "in_progress";
    case "on_hold":
      return "on_hold";
    case "work_done":
      return "work_completed";
    case "report_submitted":
      return "report_submitted";
    case "rework_required":
      return "rework_required";
    case "completed":
      return "customer_acceptance_pending";
    case "cancelled":
      return "cancelled";
    default:
      return "in_progress";
  }
}

export const WORK_ORDER_PRIORITIES = { standard: "Standard", urgent: "Urgent", emergency: "Emergency" } as const;
export type WorkOrderPriority = keyof typeof WORK_ORDER_PRIORITIES;

export type WorkOrderInput = {
  title: string;
  description: string;
  externalReference: string | null;
  endCustomerReference: string | null;
  serviceId: string | null;
  siteId: string | null;
  requirements: string | null;
  requiredCertifications: string | null;
  requiredTools: string | null;
  equipmentDetails: string | null;
  requestedStart: Date | null;
  durationMinutes: number | null;
  priority: string;
  serviceLevel: string | null;
  purchaseOrderReference: string | null;
};

export function workOrderProblems(w: WorkOrderInput, now = new Date()): string[] {
  const out: string[] = [];
  if (w.title.trim().length < 5 || w.title.trim().length > 160) out.push("Give the request a title of 5 to 160 characters.");
  if (w.description.trim().length < 20 || w.description.trim().length > 4000) out.push("Describe the work in at least 20 characters.");
  if (!Object.hasOwn(WORK_ORDER_PRIORITIES, w.priority)) out.push("Choose a priority from the list.");
  if (w.durationMinutes !== null && (!Number.isInteger(w.durationMinutes) || w.durationMinutes < 15 || w.durationMinutes > 1440)) out.push("Estimated duration must be between 15 minutes and 24 hours.");
  if (w.requestedStart && Number.isNaN(w.requestedStart.getTime())) out.push("Enter a valid requested start time.");
  if (w.requestedStart && w.requestedStart <= now) out.push("The requested start must be in the future.");
  if ((w.externalReference ?? "").length > 100) out.push("The reference is too long.");
  if ((w.purchaseOrderReference ?? "").length > 100) out.push("The purchase order reference is too long.");
  return out;
}

/** Why a partner may not cancel, or null. Once an engineer has accepted, only CYVRIX can cancel. */
export function partnerCancelProblem(status: string): string | null {
  if (["closed", "cancelled"].includes(status)) return "This work order is already closed.";
  if (["accepted", "scheduled", "en_route", "on_site", "in_progress", "on_hold", "escalated", "work_completed", "report_submitted", "quality_review", "rework_required", "customer_acceptance_pending"].includes(status)) {
    return "An engineer is already working on this. Send CYVRIX a message to cancel it.";
  }
  return null;
}

// ── Bulk upload ────────────────────────────────────────────────────────────

export type BulkWorkOrderRow = { line: number; title: string; description: string; town: string; postcode: string; requestedStart: string; durationMinutes: string; priority: string };

function csvCells(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { cells.push(cell.trim()); cell = ""; }
    else cell += ch;
  }
  cells.push(cell.trim());
  return cells;
}

export const MAX_BULK_ROWS = 25;

/**
 * CSV with header: title,description,town,postcode,startsAt,durationMinutes,priority
 * Dates are UK local "YYYY-MM-DDTHH:MM". Blank lines are ignored.
 */
export function parseWorkOrderCsv(text: string): { rows: BulkWorkOrderRow[]; errors: string[] } {
  const errors: string[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { rows: [], errors: ["Paste at least one row."] };
  const header = csvCells(lines[0]).map((h) => h.toLowerCase());
  const expected = ["title", "description", "town", "postcode", "startsat", "durationminutes", "priority"];
  if (expected.some((h, i) => header[i] !== h)) {
    return { rows: [], errors: ["The first line must be: title,description,town,postcode,startsAt,durationMinutes,priority"] };
  }
  const rows: BulkWorkOrderRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    if (rows.length >= MAX_BULK_ROWS) { errors.push(`Only the first ${MAX_BULK_ROWS} rows are imported at once.`); break; }
    const c = csvCells(lines[i]);
    if (c.length !== expected.length) { errors.push(`Line ${i + 1}: expected ${expected.length} columns.`); continue; }
    rows.push({ line: i + 1, title: c[0], description: c[1], town: c[2], postcode: c[3], requestedStart: c[4], durationMinutes: c[5], priority: (c[6] || "standard").toLowerCase() });
  }
  if (rows.length === 0 && errors.length === 0) errors.push("There are no rows to import.");
  return { rows, errors };
}
