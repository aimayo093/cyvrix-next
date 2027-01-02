import "server-only";
import crypto from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/password";
import { canReviewEngineers } from "@/lib/roles";
import { postcodeDistrict, type Verdict } from "./core";
import type { Staff } from "./jobs";
import { createJobWithHook, holder, record, type JobInput } from "./jobs";
import { londonToUtc } from "./jobs-core";
import { saveJobCommercialTx } from "./commercial";
import { quotationItemProblems, quotationTotals } from "./commercial-core";
import { applySlaPolicyTx, matchSlaPolicyFor } from "./sla";
import { queueEmail } from "./outbox";
import {
  canApprovePartnerQuotation, canCreatePartnerWorkOrder, canManagePartnerMembers, canManagePartnerSites,
  canMessagePartner, checkPartnerApplicationMove, checkWorkOrderMove, partnerApplicationProblems, partnerCancelProblem,
  partnerOwns, parseWorkOrderCsv, workOrderProblems, type PartnerApplicationInput, type WorkOrderInput,
} from "./partners-core";

type Tx = Prisma.TransactionClient;
const OK: Verdict = { ok: true };
const no = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const REFUSED = no("Only an administrator can manage this.");
const NO_APPLICATION = no("That partner application could not be found.");
const NO_ORG = no("That partner organisation could not be found.");
const NO_ORDER = no("That work order could not be found.");

const audit = (tx: Tx, userId: string | null, action: string, entityId: string, metadata: Record<string, string | number> = {}) =>
  tx.auditLog.create({ data: { id: crypto.randomUUID(), userId, action: `field_partner.${action}`, entityType: "PartnerWorkOrder", entityId, metadata } });

export type PartnerActor = {
  userId: string;
  membershipId: string;
  organisationId: string;
  role: string;
  status: string;
  name: string;
  orgStatus: string;
};

const writeRefusedFor = (actor: PartnerActor): string | null => {
  if (actor.status !== "active") return "Your partner account is suspended.";
  if (actor.orgStatus !== "active") return "Your organisation's partner account is not active. Contact CYVRIX.";
  return null;
};

// ── Partner applications ───────────────────────────────────────────────────

export function cleanPartnerApplication(raw: Partial<PartnerApplicationInput>): PartnerApplicationInput {
  const text = (v: unknown, max = 4000) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, " ").trim().slice(0, max) : "");
  const orNull = (v: unknown, max = 4000) => text(v, max) || null;
  return {
    organisationName: text(raw.organisationName, 160),
    registrationNumber: orNull(raw.registrationNumber, 80),
    registeredAddress: text(raw.registeredAddress, 400),
    country: text(raw.country, 2).toUpperCase() || "GB",
    website: orNull(raw.website, 300),
    businessContactName: text(raw.businessContactName, 120),
    businessContactEmail: text(raw.businessContactEmail, 254).toLowerCase(),
    businessContactPhone: orNull(raw.businessContactPhone, 40),
    financeContactName: orNull(raw.financeContactName, 120),
    financeContactEmail: orNull(raw.financeContactEmail, 254)?.toLowerCase() ?? null,
    serviceDeliveryContactName: orNull(raw.serviceDeliveryContactName, 120),
    serviceDeliveryContactEmail: orNull(raw.serviceDeliveryContactEmail, 254)?.toLowerCase() ?? null,
    serviceCategories: Array.isArray(raw.serviceCategories) ? [...new Set(raw.serviceCategories.filter((x): x is string => typeof x === "string"))].slice(0, 20) : [],
    expectedJobVolume: orNull(raw.expectedJobVolume, 500),
    geographicRequirements: orNull(raw.geographicRequirements, 2000),
    requiredServiceLevels: orNull(raw.requiredServiceLevels, 2000),
    purchaseOrderRequired: raw.purchaseOrderRequired === true,
    billingPreferences: orNull(raw.billingPreferences, 2000),
    commercialRequirements: orNull(raw.commercialRequirements, 2000),
    insuranceCompliance: orNull(raw.insuranceCompliance, 4000),
  };
}

export async function submitPartnerApplication(raw: Partial<PartnerApplicationInput>): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  const input = cleanPartnerApplication(raw);
  const problems = partnerApplicationProblems(input);
  if (problems.length) return no(problems[0]);
  return prisma.$transaction(async (tx) => {
    const id = crypto.randomUUID();
    await tx.partnerApplication.create({ data: { id, ...input } });
    await audit(tx, null, "application_submitted", id, { categories: input.serviceCategories.length });
    return { ok: true as const, id };
  });
}

export async function reviewPartnerApplication(
  staff: Staff, id: string, to: string, note: string
): Promise<{ ok: true; inviteEmail?: string; organisationId?: string } | { ok: false; reason: string }> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  return prisma.$transaction(async (tx): Promise<{ ok: true; inviteEmail?: string; organisationId?: string } | { ok: false; reason: string }> => {
    await tx.$queryRaw`SELECT 1 FROM "public"."PartnerApplication" WHERE "id" = ${id} FOR UPDATE`;
    const app = await tx.partnerApplication.findUnique({ where: { id } });
    if (!app) return NO_APPLICATION;
    const verdict = checkPartnerApplicationMove(app.status, to, "staff", note);
    if (!verdict.ok) return verdict;
    const now = new Date();
    if (to !== "approved") {
      await tx.partnerApplication.update({ where: { id }, data: { status: to, reviewNote: note.trim() || null, reviewedById: staff.id, reviewedAt: now } });
      await audit(tx, staff.id, "application_reviewed", id, { status: to });
      return OK;
    }
    const email = app.businessContactEmail.trim().toLowerCase();
    let user = await tx.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true, role: true, active: true } });
    let inviteEmail: string | undefined;
    if (user) {
      if (user.role !== "CLIENT" || !user.active) return no("An account with that email already exists but is not an active client account. Ask them to use a different email.");
      const other = await tx.partnerMembership.findFirst({ where: { userId: user.id, organisationId: { not: app.organisationId ?? "" } }, select: { id: true } });
      if (other) return no("That email already belongs to another partner organisation.");
    } else {
      const userId = crypto.randomUUID();
      await tx.user.create({
        data: {
          id: userId, email, name: app.businessContactName, passwordHash: hashPassword(crypto.randomBytes(32).toString("base64url")),
          role: "CLIENT", active: true, updatedAt: now,
        },
      });
      user = { id: userId, role: "CLIENT", active: true };
      inviteEmail = email;
    }
    let organisationId = app.organisationId;
    if (!organisationId) {
      organisationId = crypto.randomUUID();
      await tx.partnerOrganisation.create({
        data: {
          id: organisationId, name: app.organisationName, registrationNumber: app.registrationNumber,
          registeredAddress: app.registeredAddress, country: app.country, website: app.website, status: "active",
        },
      });
    }
    const membership = await tx.partnerMembership.findUnique({ where: { organisationId_userId: { organisationId, userId: user.id } }, select: { id: true } });
    if (!membership) {
      await tx.partnerMembership.create({ data: { id: crypto.randomUUID(), organisationId, userId: user.id, role: "org_admin", status: "active" } });
    }
    await tx.partnerApplication.update({
      where: { id }, data: { status: "approved", reviewNote: note.trim() || null, reviewedById: staff.id, reviewedAt: now, organisationId, createdUserId: user.id },
    });
    await audit(tx, staff.id, "application_approved", id, { organisationId });
    return { ok: true as const, inviteEmail, organisationId };
  });
}

// ── Staff: partner organisations ───────────────────────────────────────────

export type PartnerOrgSettingsInput = {
  name: string;
  registrationNumber: string | null;
  registeredAddress: string;
  country: string;
  website: string | null;
  whiteLabelBrandName: string | null;
  whiteLabelReportTemplate: string | null;
  whiteLabelContactRules: string | null;
  whiteLabelOnSiteId: string | null;
  whiteLabelEscalation: string | null;
  whiteLabelConfidentiality: string | null;
  /// Default customer invoice payment terms in days (0 to 120).
  paymentTermsDays: number;
};

export async function updatePartnerOrganisation(staff: Staff, id: string, input: PartnerOrgSettingsInput): Promise<Verdict> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  if (input.name.trim().length < 2 || input.name.trim().length > 160) return no("Enter the organisation's name.");
  if (input.registeredAddress.trim().length < 10 || input.registeredAddress.trim().length > 400) return no("Enter the registered address.");
  if (!/^[A-Z]{2}$/.test(input.country.trim().toUpperCase())) return no("Use a two-letter country code, for example GB.");
  if (input.website && !/^https?:\/\/[^\s]+$/i.test(input.website.trim())) return no("Enter the website starting with https://, or leave it blank.");
  for (const v of [input.whiteLabelBrandName, input.whiteLabelReportTemplate, input.whiteLabelContactRules, input.whiteLabelOnSiteId, input.whiteLabelEscalation, input.whiteLabelConfidentiality]) {
    if (v !== null && v.length > 4000) return no("One of the white-label answers is too long.");
  }
  if (!Number.isInteger(input.paymentTermsDays) || input.paymentTermsDays < 0 || input.paymentTermsDays > 120) return no("Payment terms must be a whole number of days between 0 and 120.");
  return prisma.$transaction(async (tx) => {
    const changed = await tx.partnerOrganisation.updateMany({
      where: { id },
      data: {
        name: input.name.trim(), registrationNumber: input.registrationNumber?.trim() || null,
        registeredAddress: input.registeredAddress.trim(), country: input.country.trim().toUpperCase(),
        website: input.website?.trim() || null,
        whiteLabelBrandName: input.whiteLabelBrandName?.trim() || null,
        whiteLabelReportTemplate: input.whiteLabelReportTemplate?.trim() || null,
        whiteLabelContactRules: input.whiteLabelContactRules?.trim() || null,
        whiteLabelOnSiteId: input.whiteLabelOnSiteId?.trim() || null,
        whiteLabelEscalation: input.whiteLabelEscalation?.trim() || null,
        whiteLabelConfidentiality: input.whiteLabelConfidentiality?.trim() || null,
        paymentTermsDays: input.paymentTermsDays,
      },
    });
    if (changed.count === 0) return NO_ORG;
    await audit(tx, staff.id, "organisation_updated", id);
    return OK;
  });
}

export async function setPartnerOrganisationStatus(staff: Staff, id: string, status: string): Promise<Verdict> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  if (!["active", "suspended", "closed"].includes(status)) return no("Unknown organisation status.");
  return prisma.$transaction(async (tx) => {
    const changed = await tx.partnerOrganisation.updateMany({ where: { id }, data: { status } });
    if (changed.count === 0) return NO_ORG;
    await audit(tx, staff.id, `organisation_${status}`, id);
    return OK;
  });
}

// ── Partner: sites ─────────────────────────────────────────────────────────

export type PartnerSiteInput = { name: string; address: string; town: string; postcode: string; country: string; contactName: string | null; contactPhone: string | null; accessInstructions: string | null };

export async function savePartnerSite(actor: PartnerActor, input: PartnerSiteInput, id?: string): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  if (!canManagePartnerSites(actor.role)) return no("Only an organisation administrator or dispatch requester can manage sites.");
  const refused = writeRefusedFor(actor);
  if (refused) return no(refused);
  if (input.name.trim().length < 2 || input.name.trim().length > 120) return no("Give the site a name of 2 to 120 characters.");
  if (input.address.trim().length < 8 || input.address.trim().length > 400) return no("Enter the site address.");
  if (input.town.trim().length < 2 || input.town.trim().length > 120) return no("Enter the town.");
  if (!postcodeDistrict(input.postcode)) return no("Enter a valid UK postcode.");
  if (!/^[A-Z]{2}$/.test(input.country.trim().toUpperCase())) return no("Use a two-letter country code, for example GB.");
  if ((input.accessInstructions ?? "").length > 2000) return no("The access instructions are too long.");
  return prisma.$transaction(async (tx) => {
    const data = { ...input, name: input.name.trim(), address: input.address.trim(), town: input.town.trim(), postcode: input.postcode.trim().toUpperCase(), country: input.country.trim().toUpperCase(), contactName: input.contactName?.trim() || null, contactPhone: input.contactPhone?.trim() || null, accessInstructions: input.accessInstructions?.trim() || null };
    if (id) {
      await tx.$queryRaw`SELECT 1 FROM "public"."PartnerSite" WHERE "id" = ${id} FOR UPDATE`;
      const site = await tx.partnerSite.findUnique({ where: { id }, select: { id: true, organisationId: true } });
      if (!site || !partnerOwns(actor, site)) return no("That site could not be found.");
      await tx.partnerSite.update({ where: { id }, data });
      await audit(tx, actor.userId, "site_updated", id, { organisationId: actor.organisationId });
      return { ok: true as const, id };
    }
    const made = crypto.randomUUID();
    await tx.partnerSite.create({ data: { id: made, organisationId: actor.organisationId, ...data } });
    await audit(tx, actor.userId, "site_created", made, { organisationId: actor.organisationId });
    return { ok: true as const, id: made };
  });
}

export async function removePartnerSite(actor: PartnerActor, id: string): Promise<Verdict> {
  if (!canManagePartnerSites(actor.role)) return no("Only an organisation administrator or dispatch requester can manage sites.");
  const refused = writeRefusedFor(actor);
  if (refused) return no(refused);
  return prisma.$transaction(async (tx) => {
    const site = await tx.partnerSite.findUnique({ where: { id }, select: { id: true, organisationId: true } });
    if (!site || !partnerOwns(actor, site)) return no("That site could not be found.");
    try {
      await tx.partnerSite.delete({ where: { id } });
    } catch {
      return no("That site is used by a work order, so it cannot be removed.");
    }
    await audit(tx, actor.userId, "site_removed", id, { organisationId: actor.organisationId });
    return OK;
  });
}

// ── Partner: team ──────────────────────────────────────────────────────────

export async function addPartnerMember(actor: PartnerActor, input: { email: string; name: string; role: string }): Promise<{ ok: true; inviteEmail?: string } | { ok: false; reason: string }> {
  if (!canManagePartnerMembers(actor.role)) return no("Only an organisation administrator can manage the team.");
  const refused = writeRefusedFor(actor);
  if (refused) return no(refused);
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return no("Enter a valid email address.");
  if (name.length < 2 || name.length > 120) return no("Enter their name.");
  if (!["org_admin", "dispatch_requester", "technical_contact", "finance_user", "reporting_user"].includes(input.role)) return no("Choose a role from the list.");
  return prisma.$transaction(async (tx): Promise<{ ok: true; inviteEmail?: string } | { ok: false; reason: string }> => {
    await tx.$queryRaw`SELECT 1 FROM "public"."PartnerOrganisation" WHERE "id" = ${actor.organisationId} FOR UPDATE`;
    const count = await tx.partnerMembership.count({ where: { organisationId: actor.organisationId } });
    if (count >= 25) return no("This organisation already has the maximum of 25 team members.");
    let user = await tx.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true, role: true, active: true } });
    let inviteEmail: string | undefined;
    if (user) {
      if (user.role !== "CLIENT" || !user.active) return no("That email belongs to an account that is not an active client account.");
      const other = await tx.partnerMembership.findFirst({ where: { userId: user.id, organisationId: { not: actor.organisationId } }, select: { id: true } });
      if (other) return no("That person already belongs to another partner organisation.");
    } else {
      const id = crypto.randomUUID();
      await tx.user.create({ data: { id, email, name, passwordHash: hashPassword(crypto.randomBytes(32).toString("base64url")), role: "CLIENT", active: true, updatedAt: new Date() } });
      user = { id, role: "CLIENT", active: true };
      inviteEmail = email;
    }
    const existing = await tx.partnerMembership.findUnique({ where: { organisationId_userId: { organisationId: actor.organisationId, userId: user.id } }, select: { id: true } });
    if (existing) return no("That person is already on the team.");
    await tx.partnerMembership.create({ data: { id: crypto.randomUUID(), organisationId: actor.organisationId, userId: user.id, role: input.role, status: "active" } });
    await audit(tx, actor.userId, "member_added", user.id, { organisationId: actor.organisationId, role: input.role });
    return { ok: true as const, inviteEmail };
  });
}

async function changeMember(actor: PartnerActor, membershipId: string, change: { status?: string; role?: string }): Promise<Verdict> {
  if (!canManagePartnerMembers(actor.role)) return no("Only an organisation administrator can manage the team.");
  const refused = writeRefusedFor(actor);
  if (refused) return no(refused);
  if (change.role && !["org_admin", "dispatch_requester", "technical_contact", "finance_user", "reporting_user"].includes(change.role)) return no("Choose a role from the list.");
  if (change.status && !["active", "suspended"].includes(change.status)) return no("Choose active or suspended.");
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "public"."PartnerMembership" WHERE "id" = ${membershipId} FOR UPDATE`;
    const target = await tx.partnerMembership.findUnique({ where: { id: membershipId }, select: { id: true, organisationId: true, role: true, status: true, userId: true } });
    if (!target || target.organisationId !== actor.organisationId) return no("That team member could not be found.");
    const losesAdmin = target.role === "org_admin" && target.status === "active" && ((change.role && change.role !== "org_admin") || change.status === "suspended");
    if (losesAdmin) {
      const admins = await tx.partnerMembership.count({ where: { organisationId: actor.organisationId, role: "org_admin", status: "active", id: { not: target.id } } });
      if (admins === 0) return no("An organisation needs at least one active administrator.");
    }
    await tx.partnerMembership.update({ where: { id: membershipId }, data: change });
    await audit(tx, actor.userId, "member_changed", target.userId, { organisationId: actor.organisationId, status: change.status ?? target.status, role: change.role ?? target.role });
    return OK;
  });
}
export const setPartnerMemberStatus = (actor: PartnerActor, membershipId: string, status: string) => changeMember(actor, membershipId, { status });
export const setPartnerMemberRole = (actor: PartnerActor, membershipId: string, role: string) => changeMember(actor, membershipId, { role });

// ── Partner: work orders ───────────────────────────────────────────────────

async function createWorkOrder(tx: Tx, actor: PartnerActor, input: WorkOrderInput, kind: "partner" | "system" = "partner") {
  const id = crypto.randomUUID();
  const workOrder = await tx.partnerWorkOrder.create({
    data: {
      id, organisationId: actor.organisationId, createdById: actor.userId, createdByName: actor.name || "Partner user",
      title: input.title.trim(), description: input.description.trim(), externalReference: input.externalReference?.trim() || null,
      endCustomerReference: input.endCustomerReference?.trim() || null, serviceId: input.serviceId, siteId: input.siteId,
      requirements: input.requirements?.trim() || null, requiredCertifications: input.requiredCertifications?.trim() || null,
      requiredTools: input.requiredTools?.trim() || null, equipmentDetails: input.equipmentDetails?.trim() || null,
      requestedStart: input.requestedStart, durationMinutes: input.durationMinutes, priority: input.priority,
      serviceLevel: input.serviceLevel?.trim() || null, purchaseOrderReference: input.purchaseOrderReference?.trim() || null,
      status: "submitted",
    },
  });
  await tx.partnerWorkOrderEvent.create({ data: { id: crypto.randomUUID(), workOrderId: id, kind: "submitted", fromStatus: "draft", toStatus: "submitted", actorId: actor.userId, actorKind: kind } });
  await audit(tx, actor.userId, "work_order_submitted", id, { organisationId: actor.organisationId });
  return workOrder;
}

export async function submitWorkOrder(actor: PartnerActor, input: Omit<WorkOrderInput, "siteId"> & { siteId: string | null; siteName?: string }): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  if (!canCreatePartnerWorkOrder(actor.role)) return no("Your role cannot create work orders.");
  const refused = writeRefusedFor(actor);
  if (refused) return no(refused);
  if (!input.siteId) return no("Choose the site where the work is needed.");
  const full: WorkOrderInput = { ...input, siteId: input.siteId };
  const problems = workOrderProblems(full, new Date());
  if (problems.length) return no(problems[0]);
  return prisma.$transaction(async (tx) => {
    const site = await tx.partnerSite.findUnique({ where: { id: input.siteId! }, select: { id: true, organisationId: true, country: true } });
    if (!site || !partnerOwns(actor, site)) return no("Choose one of your organisation's sites.");
    if (input.serviceId) {
      const service = await tx.serviceCatalogueItem.findUnique({ where: { id: input.serviceId }, select: { active: true } });
      if (!service?.active) return no("That service is not offered at the moment. Reload the page and choose again.");
    }
    const made = await createWorkOrder(tx, actor, full);
    return { ok: true as const, id: made.id };
  });
}

export async function cancelWorkOrder(actor: PartnerActor, id: string, reason: string): Promise<Verdict> {
  if (!canCreatePartnerWorkOrder(actor.role)) return no("Your role cannot cancel work orders.");
  const refused = writeRefusedFor(actor);
  if (refused) return no(refused);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "public"."PartnerWorkOrder" WHERE "id" = ${id} FOR UPDATE`;
    const order = await tx.partnerWorkOrder.findUnique({ where: { id }, select: { id: true, organisationId: true, status: true, jobId: true } });
    if (!order || !partnerOwns(actor, order)) return NO_ORDER;
    const blocked = partnerCancelProblem(order.status);
    if (blocked) return no(blocked);
    if (order.jobId) return no("CYVRIX has already started arranging this work. Send a message to cancel it.");
    const verdict = checkWorkOrderMove(order.status, "cancelled", "partner", reason);
    if (!verdict.ok) return verdict;
    await tx.partnerWorkOrder.update({ where: { id }, data: { status: "cancelled", cancelledReason: reason.trim() } });
    await tx.partnerWorkOrderEvent.create({ data: { id: crypto.randomUUID(), workOrderId: id, kind: "cancelled", fromStatus: order.status, toStatus: "cancelled", note: reason.trim(), actorId: actor.userId, actorKind: "partner" } });
    await audit(tx, actor.userId, "work_order_cancelled", id, { organisationId: actor.organisationId });
    return OK;
  });
}

export async function bulkSubmitWorkOrders(actor: PartnerActor, csv: string): Promise<{ ok: true; created: number; errors: { line: number; reason: string }[] } | { ok: false; reason: string }> {
  if (!canCreatePartnerWorkOrder(actor.role)) return no("Your role cannot create work orders.");
  const refused = writeRefusedFor(actor);
  if (refused) return no(refused);
  const parsed = parseWorkOrderCsv(csv);
  if (parsed.rows.length === 0) return no(parsed.errors[0] ?? "There are no rows to import.");
  const sites = await prisma.partnerSite.findMany({ where: { organisationId: actor.organisationId }, select: { id: true, town: true, postcode: true } });
  const errs: { line: number; reason: string }[] = [];
  let created = 0;
  for (const row of parsed.rows) {
    const site = sites.find((s) => s.town.toLowerCase() === row.town.toLowerCase() && postcodeDistrict(s.postcode) === postcodeDistrict(row.postcode));
    if (!site) { errs.push({ line: row.line, reason: "No site of yours matches that town and postcode." }); continue; }
    const startsAt = londonToUtc(row.requestedStart);
    if (!startsAt) { errs.push({ line: row.line, reason: "Use a start time like 2026-12-20T09:00." }); continue; }
    const durationMinutes = row.durationMinutes ? Number(row.durationMinutes) : null;
    const input: WorkOrderInput = {
      title: row.title, description: row.description, externalReference: null, endCustomerReference: null, serviceId: null, siteId: site.id,
      requirements: null, requiredCertifications: null, requiredTools: null, equipmentDetails: null,
      requestedStart: startsAt, durationMinutes, priority: row.priority || "standard", serviceLevel: null, purchaseOrderReference: null,
    };
    const problems = workOrderProblems(input, new Date());
    if (problems.length) { errs.push({ line: row.line, reason: problems[0] }); continue; }
    await prisma.$transaction((tx) => createWorkOrder(tx, actor, input));
    created += 1;
  }
  if (created === 0) return no(errs[0]?.reason ?? "No work orders were created.");
  return { ok: true, created, errors: errs };
}

// ── Quotations ─────────────────────────────────────────────────────────────

export type QuotationInput = { items: { description: string; quantity: number; unitPence: number }[]; notes: string | null; validUntil: string | null };

export async function createQuotation(staff: Staff, workOrderId: string, input: QuotationInput): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  const problems = quotationItemProblems(input.items);
  if (problems.length) return no(problems[0]);
  if ((input.notes ?? "").length > 2000) return no("The quotation notes are too long.");
  let validUntil: Date | null = null;
  if (input.validUntil) {
    validUntil = new Date(`${input.validUntil}T00:00:00Z`);
    if (Number.isNaN(validUntil.getTime()) || validUntil.toISOString().slice(0, 10) !== input.validUntil) return no("Enter a valid valid-until date, or leave it blank.");
  }
  const items = input.items.map((i) => ({ ...i, description: i.description.trim(), totalPence: i.quantity * i.unitPence }));
  const totals = quotationTotals(input.items);
  return prisma.$transaction(async (tx): Promise<{ ok: true; id: string } | { ok: false; reason: string }> => {
    await tx.$queryRaw`SELECT 1 FROM "public"."PartnerWorkOrder" WHERE "id" = ${workOrderId} FOR UPDATE`;
    const order = await tx.partnerWorkOrder.findUnique({ where: { id: workOrderId }, select: { id: true, status: true } });
    if (!order) return NO_ORDER;
    const verdict = checkWorkOrderMove(order.status, "quoted", "staff");
    if (!verdict.ok) return no("Move the work order to awaiting quotation before preparing a quotation.");
    const max = await tx.workOrderQuotation.aggregate({ where: { workOrderId }, _max: { version: true } });
    const version = (max._max.version ?? 0) + 1;
    const id = crypto.randomUUID();
    await tx.workOrderQuotation.create({
      data: {
        id, workOrderId, version, status: "draft", currency: totals.currency, netPence: totals.netPence,
        vatRateBp: totals.vatRateBp, vatPence: totals.vatPence, totalPence: totals.totalPence,
        notes: input.notes?.trim() || null, validUntil, createdById: staff.id,
        Item: { create: items.map((i) => ({ id: crypto.randomUUID(), description: i.description, quantity: i.quantity, unitPence: i.unitPence, totalPence: i.totalPence })) },
      },
    });
    await tx.partnerWorkOrder.update({ where: { id: workOrderId }, data: { status: "quoted" } });
    await tx.partnerWorkOrderEvent.create({ data: { id: crypto.randomUUID(), workOrderId, kind: "quoted", fromStatus: order.status, toStatus: "quoted", actorId: staff.id, actorKind: "staff" } });
    await audit(tx, staff.id, "quotation_prepared", workOrderId, { version });
    return { ok: true as const, id };
  });
}

export async function sendQuotation(staff: Staff, quotationId: string): Promise<Verdict> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "public"."WorkOrderQuotation" WHERE "id" = ${quotationId} FOR UPDATE`;
    const quote = await tx.workOrderQuotation.findUnique({ where: { id: quotationId }, include: { WorkOrder: { select: { id: true, status: true } } } });
    if (!quote) return no("That quotation could not be found.");
    if (quote.status !== "draft") return no("That quotation has already been sent or dealt with.");
    const verdict = checkWorkOrderMove(quote.WorkOrder.status, "awaiting_customer_approval", "staff");
    if (!verdict.ok) return no("The work order is not waiting on this quotation.");
    const now = new Date();
    await tx.workOrderQuotation.update({ where: { id: quotationId }, data: { status: "sent", sentAt: now } });
    await tx.partnerWorkOrder.update({ where: { id: quote.workOrderId }, data: { status: "awaiting_customer_approval" } });
    await tx.partnerWorkOrderEvent.create({ data: { id: crypto.randomUUID(), workOrderId: quote.workOrderId, kind: "quotation_sent", fromStatus: quote.WorkOrder.status, toStatus: "awaiting_customer_approval", actorId: staff.id, actorKind: "staff" } });
    await audit(tx, staff.id, "quotation_sent", quote.workOrderId, { version: quote.version });
    return OK;
  });
}

export async function respondToQuotation(actor: PartnerActor, quotationId: string, accept: boolean, note: string): Promise<Verdict> {
  if (!canApprovePartnerQuotation(actor.role)) return no("Only an organisation administrator or finance user can approve a quotation.");
  const refused = writeRefusedFor(actor);
  if (refused) return no(refused);
  if (!accept && note.trim().length < 5) return no("Say why you are declining, so CYVRIX can respond.");
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "public"."WorkOrderQuotation" WHERE "id" = ${quotationId} FOR UPDATE`;
    const quote = await tx.workOrderQuotation.findUnique({ where: { id: quotationId }, include: { WorkOrder: { select: { id: true, organisationId: true, status: true } } } });
    if (!quote || !partnerOwns(actor, quote.WorkOrder)) return no("That quotation could not be found.");
    if (quote.status !== "sent") return no("That quotation is not waiting for an answer.");
    const today = new Date().toISOString().slice(0, 10);
    const expired = quote.validUntil && quote.validUntil.toISOString().slice(0, 10) < today;
    if (expired && accept) return no("That quotation has expired. Ask CYVRIX for a new one.");
    const now = new Date();
    if (accept) {
      const verdict = checkWorkOrderMove(quote.WorkOrder.status, "approved", "partner");
      if (!verdict.ok) return verdict;
      await tx.workOrderQuotation.update({ where: { id: quotationId }, data: { status: "accepted", respondedById: actor.userId, respondedAt: now, responseNote: note.trim() || null } });
      await tx.partnerWorkOrder.update({ where: { id: quote.workOrderId }, data: { status: "approved" } });
      await tx.partnerWorkOrderEvent.create({ data: { id: crypto.randomUUID(), workOrderId: quote.workOrderId, kind: "quotation_accepted", fromStatus: quote.WorkOrder.status, toStatus: "approved", note: note.trim() || null, actorId: actor.userId, actorKind: "partner" } });
      await audit(tx, actor.userId, "quotation_accepted", quote.workOrderId, { organisationId: actor.organisationId, version: quote.version });
      return OK;
    }
    const verdict = checkWorkOrderMove(quote.WorkOrder.status, "awaiting_quotation", "partner");
    if (!verdict.ok) return verdict;
    await tx.workOrderQuotation.update({ where: { id: quotationId }, data: { status: "declined", respondedById: actor.userId, respondedAt: now, responseNote: note.trim() } });
    await tx.partnerWorkOrder.update({ where: { id: quote.workOrderId }, data: { status: "awaiting_quotation" } });
    await tx.partnerWorkOrderEvent.create({ data: { id: crypto.randomUUID(), workOrderId: quote.workOrderId, kind: "quotation_declined", fromStatus: quote.WorkOrder.status, toStatus: "awaiting_quotation", note: note.trim(), actorId: actor.userId, actorKind: "partner" } });
    await audit(tx, actor.userId, "quotation_declined", quote.workOrderId, { organisationId: actor.organisationId, version: quote.version });
    return OK;
  });
}

// ── Partner: completion acceptance and messages ────────────────────────────

export async function respondToCompletion(actor: PartnerActor, workOrderId: string, accept: boolean, note: string): Promise<Verdict> {
  const refused = writeRefusedFor(actor);
  if (refused) return no(refused);
  if (!canCreatePartnerWorkOrder(actor.role)) return no("Your role cannot respond to completion.");
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "public"."PartnerWorkOrder" WHERE "id" = ${workOrderId} FOR UPDATE`;
    const order = await tx.partnerWorkOrder.findUnique({ where: { id: workOrderId }, select: { id: true, organisationId: true, status: true, jobId: true } });
    if (!order || !partnerOwns(actor, order)) return NO_ORDER;
    const to = accept ? "closed" : "rework_required";
    const verdict = checkWorkOrderMove(order.status, to, "partner", note);
    if (!verdict.ok) return verdict;
    await tx.partnerWorkOrder.update({ where: { id: workOrderId }, data: { status: to } });
    await tx.partnerWorkOrderEvent.create({ data: { id: crypto.randomUUID(), workOrderId, kind: accept ? "accepted_completion" : "rework_requested", fromStatus: order.status, toStatus: to, note: note.trim() || null, actorId: actor.userId, actorKind: "partner" } });
    if (!accept && order.jobId) {
      // Make the rework actionable for the engineer without touching any payment already recorded.
      await tx.$queryRaw`SELECT 1 FROM "public"."FieldJob" WHERE "id" = ${order.jobId} FOR UPDATE`;
      const job = await tx.fieldJob.findUnique({ where: { id: order.jobId }, select: { id: true, createdById: true, status: true, engineerId: true } });
      if (job && job.status === "completed") {
        await tx.fieldJob.update({ where: { id: job.id }, data: { status: "rework_required" } });
        const completedAssignments = await tx.fieldJobAssignment.findMany({
          where: { jobId: job.id, status: "completed" },
          orderBy: { acceptedAt: "asc" },
          select: { id: true, profileId: true },
        });
        if (completedAssignments.length === 0) {
          const engineer = job.engineerId ? await holder(tx, job.engineerId) : null;
          const eventId = await record(tx, job, {
            kind: "report_returned", toStatus: "rework_required", by: "system", actorId: actor.userId, engineer,
            note: `Partner requested rework: ${note.trim()}`,
          }, { partnerRequest: 1 });
          if (engineer) await queueEmail(tx, { dedupeKey: `job:${eventId}`, kind: "job_update", userId: engineer.userId, payload: { eventId } });
        } else {
          for (const assignment of completedAssignments) {
            await tx.fieldJobAssignment.update({ where: { id: assignment.id }, data: { status: "rework_required", statusChangedAt: new Date() } });
            if (!assignment.profileId) continue;
            const engineer = await holder(tx, assignment.profileId);
            const eventId = await record(tx, job, {
              kind: "report_returned", toStatus: "rework_required", by: "system", actorId: actor.userId, engineer,
              note: `Partner requested rework: ${note.trim()}`,
            }, { partnerRequest: 1 });
            await queueEmail(tx, { dedupeKey: `job:${eventId}`, kind: "job_update", userId: engineer.userId, payload: { eventId } });
          }
        }
      }
    }
    await audit(tx, actor.userId, accept ? "completion_accepted" : "rework_requested", workOrderId, { organisationId: actor.organisationId });
    return OK;
  });
}

export async function sendPartnerMessage(actor: PartnerActor, workOrderId: string | null, body: string): Promise<Verdict> {
  if (!canMessagePartner(actor.role)) return no("Read-only reporting users cannot send messages.");
  const refused = writeRefusedFor(actor);
  if (refused) return no(refused);
  const text = body.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, " ").trim();
  if (text.length === 0) return no("Write a message first.");
  if (text.length > 4000) return no("Keep messages to 4,000 characters.");
  return prisma.$transaction(async (tx) => {
    if (workOrderId) {
      const order = await tx.partnerWorkOrder.findUnique({ where: { id: workOrderId }, select: { id: true, organisationId: true } });
      if (!order || !partnerOwns(actor, order)) return NO_ORDER;
    }
    await tx.partnerMessage.create({
      data: { id: crypto.randomUUID(), organisationId: actor.organisationId, workOrderId, fromPartner: true, authorId: actor.userId, authorName: actor.name || "Partner user", body: text },
    });
    await audit(tx, actor.userId, "message_sent", workOrderId ?? actor.organisationId, { organisationId: actor.organisationId });
    return OK;
  });
}

export async function replyToPartner(staff: Staff, organisationId: string, workOrderId: string | null, body: string): Promise<Verdict> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  const text = body.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, " ").trim();
  if (text.length === 0) return no("Write a message first.");
  if (text.length > 4000) return no("Keep messages to 4,000 characters.");
  return prisma.$transaction(async (tx) => {
    const org = await tx.partnerOrganisation.findUnique({ where: { id: organisationId }, select: { id: true } });
    if (!org) return NO_ORG;
    if (workOrderId) {
      const order = await tx.partnerWorkOrder.findUnique({ where: { id: workOrderId }, select: { id: true, organisationId: true } });
      if (!order || order.organisationId !== organisationId) return NO_ORDER;
    }
    const author = await tx.user.findUnique({ where: { id: staff.id }, select: { name: true, email: true } });
    await tx.partnerMessage.create({
      data: { id: crypto.randomUUID(), organisationId, workOrderId, fromPartner: false, authorId: staff.id, authorName: author?.name?.trim() || "CYVRIX", body: text },
    });
    await audit(tx, staff.id, "message_replied", workOrderId ?? organisationId, { organisationId });
    return OK;
  });
}

// ── Staff: work order progression and job creation ─────────────────────────

export async function staffReviewWorkOrder(staff: Staff, id: string, to: string, note: string): Promise<{ ok: true; inviteEmail?: string } | { ok: false; reason: string }> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  return prisma.$transaction(async (tx): Promise<{ ok: true; inviteEmail?: string } | { ok: false; reason: string }> => {
    await tx.$queryRaw`SELECT 1 FROM "public"."PartnerWorkOrder" WHERE "id" = ${id} FOR UPDATE`;
    const order = await tx.partnerWorkOrder.findUnique({ where: { id }, select: { id: true, organisationId: true, status: true, jobId: true } });
    if (!order) return NO_ORDER;
    if (to === "cancelled" && order.jobId) return no("This work order has a field job. Cancel the job from its page so both records stay in step.");
    const verdict = checkWorkOrderMove(order.status, to, "staff", note);
    if (!verdict.ok) return verdict;
    await tx.partnerWorkOrder.update({ where: { id }, data: { status: to, ...(to === "cancelled" ? { cancelledReason: note.trim() } : {}) } });
    await tx.partnerWorkOrderEvent.create({ data: { id: crypto.randomUUID(), workOrderId: id, kind: "status_changed", fromStatus: order.status, toStatus: to, note: note.trim() || null, actorId: staff.id, actorKind: "staff" } });
    await audit(tx, staff.id, "work_order_status", id, { organisationId: order.organisationId, status: to });
    return OK;
  });
}

/**
 * Creates a field job from an approved partner work order in one transaction:
 * job, commercial snapshot (using an accepted quotation if there is one,
 * otherwise the active rate card), work-order link and history/audit.
 */
export async function createJobFromWorkOrder(staff: Staff, workOrderId: string, input: JobInput): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  return createJobWithHook(staff, input, async (tx, job) => {
    await tx.$queryRaw`SELECT 1 FROM "public"."PartnerWorkOrder" WHERE "id" = ${workOrderId} FOR UPDATE`;
    const order = await tx.partnerWorkOrder.findUnique({
      where: { id: workOrderId },
      select: {
        id: true, organisationId: true, status: true, jobId: true, serviceId: true, serviceLevel: true,
        Organisation: { select: { country: true } }, Service: { select: { category: true } },
      },
    });
    if (!order) return NO_ORDER;
    if (order.jobId) return no("That work order already has a field job.");
    const verdict = checkWorkOrderMove(order.status, "awaiting_dispatch", "staff");
    if (!verdict.ok) return no("Approve the work order before arranging a job for it.");
    const quote = await tx.workOrderQuotation.findFirst({ where: { workOrderId, status: "accepted" }, orderBy: { version: "desc" }, select: { netPence: true, vatRateBp: true } });
    const created = await tx.fieldJob.findUniqueOrThrow({ where: { id: job.id }, select: { id: true, status: true, payPence: true, travelPence: true, engineersRequired: true, postcodeDistrict: true, durationMinutes: true, startsAt: true, createdAt: true } });
    const commercial = await saveJobCommercialTx(tx, staff, created, {
      partnerOrganisationId: order.organisationId, serviceId: order.serviceId, contractRef: null,
      customerChargePence: quote?.netPence ?? null, otherDirectCostPence: 0, vatRateBp: quote?.vatRateBp ?? 2000,
      exceptionReason: quote ? "The partner accepted this quotation price." : "", overrideApproved: Boolean(quote),
    });
    if (!commercial.ok) return commercial;
    const policy = await matchSlaPolicyFor(tx, {
      country: order.Organisation.country, partnerOrganisationId: order.organisationId,
      serviceCategory: order.Service?.category ?? null, serviceLevel: order.serviceLevel,
    });
    if (policy) await applySlaPolicyTx(tx, staff.id, created, policy);
    await tx.partnerWorkOrder.update({ where: { id: workOrderId }, data: { status: "awaiting_dispatch", jobId: job.id } });
    await tx.partnerWorkOrderEvent.create({ data: { id: crypto.randomUUID(), workOrderId, kind: "job_created", fromStatus: order.status, toStatus: "awaiting_dispatch", actorId: staff.id, actorKind: "staff" } });
    await audit(tx, staff.id, "job_created", workOrderId, { organisationId: order.organisationId });
    return OK;
  });
}

export async function partnerOrganisationForUser(userId: string) {
  return prisma.partnerMembership.findFirst({
    where: { userId, status: "active", Organisation: { status: { not: "closed" } } },
    orderBy: { createdAt: "asc" },
    include: { Organisation: true },
  });
}
