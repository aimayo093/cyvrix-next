import "server-only";
import crypto from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { canManageCommercial, canViewCommercial } from "@/lib/roles";
import type { Staff } from "./jobs";
import type { Verdict } from "./core";
import {
  checkRateVersionMove, commercialProblems, commercialSettingProblems, dateOnly, DEFAULT_COMMERCIAL_SETTINGS,
  marginSummary, nextRateVersionStatuses, rateVersionProblems, rateVersionsConflict, resolveJobRate, RATE_KIND_UNIT,
  type CommercialSettingFacts, type RateCardEntryInput, type RateContext, type RateKind,
  type RateVersionCandidate, type RateVersionScope,
} from "./commercial-core";

type Tx = Prisma.TransactionClient;
const OK: Verdict = { ok: true };
const no = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const REFUSED = no("Only an administrator can manage commercial settings.");
const NO_SERVICE = no("That service could not be found.");
const NO_CARD = no("That rate card could not be found.");

const audit = (tx: Tx, userId: string, action: string, entityId: string, metadata: Record<string, string | number> = {}) =>
  tx.auditLog.create({ data: { id: crypto.randomUUID(), userId, action: `field_commercial.${action}`, entityType: "FieldCommercial", entityId, metadata } });

// ── Service catalogue ──────────────────────────────────────────────────────

export type ServiceItemInput = {
  name: string;
  category: string;
  description: string | null;
  minExperienceYears: number | null;
  requiredCertifications: string | null;
  requiredTools: string | null;
  insuranceRequirements: string | null;
  securityRequirements: string | null;
  standardDurationMinutes: number | null;
  slaRequirements: string | null;
  pricingNotes: string | null;
  reportingRequirements: string | null;
  evidenceRequirements: string | null;
  /// Minimum photos required with a report; omitted or 0 means no minimum.
  minimumPhotos?: number;
  regionalAvailability: string | null;
  skillIds: string[];
};

const serviceKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);

export function serviceItemProblems(i: ServiceItemInput): string | null {
  if (i.name.trim().length < 2 || i.name.trim().length > 120) return "Give the service a name of 2 to 120 characters.";
  if (i.category.trim().length < 2 || i.category.trim().length > 80) return "Give the service a category.";
  if (i.minExperienceYears !== null && (!Number.isInteger(i.minExperienceYears) || i.minExperienceYears < 0 || i.minExperienceYears > 60)) return "Minimum experience must be between 0 and 60 years.";
  if (i.standardDurationMinutes !== null && (!Number.isInteger(i.standardDurationMinutes) || i.standardDurationMinutes < 15 || i.standardDurationMinutes > 1440)) return "Standard duration must be between 15 minutes and 24 hours.";
  if (i.minimumPhotos !== undefined && (!Number.isInteger(i.minimumPhotos) || i.minimumPhotos < 0 || i.minimumPhotos > 20)) return "Minimum photos must be a whole number between 0 and 20.";
  for (const [label, value] of [["description", i.description], ["required certifications", i.requiredCertifications], ["required tools", i.requiredTools], ["insurance requirements", i.insuranceRequirements], ["security requirements", i.securityRequirements], ["SLA requirements", i.slaRequirements], ["pricing notes", i.pricingNotes], ["reporting requirements", i.reportingRequirements], ["evidence requirements", i.evidenceRequirements], ["regional availability", i.regionalAvailability]] as const) {
    if (value !== null && value.length > 4000) return `The ${label} is too long.`;
  }
  if (i.skillIds.length === 0) return "Choose at least one skill this service needs.";
  return null;
}

export async function saveServiceItem(staff: Staff, input: ServiceItemInput, id?: string): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  if (!canManageCommercial(staff.role)) return REFUSED;
  const problem = serviceItemProblems(input);
  if (problem) return no(problem);
  const skillIds = [...new Set(input.skillIds)];
  const data = {
    name: input.name.trim(), category: input.category.trim(), description: input.description,
    minExperienceYears: input.minExperienceYears, requiredCertifications: input.requiredCertifications,
    requiredTools: input.requiredTools, insuranceRequirements: input.insuranceRequirements,
    securityRequirements: input.securityRequirements, standardDurationMinutes: input.standardDurationMinutes,
    slaRequirements: input.slaRequirements, pricingNotes: input.pricingNotes,
    reportingRequirements: input.reportingRequirements, evidenceRequirements: input.evidenceRequirements,
    minimumPhotos: input.minimumPhotos ?? 0, regionalAvailability: input.regionalAvailability,
  };
  return prisma.$transaction(async (tx): Promise<{ ok: true; id: string } | { ok: false; reason: string }> => {
    const known = await tx.skillCatalogueItem.count({ where: { id: { in: skillIds }, active: true } });
    if (known !== skillIds.length) return no("One of those skills is not offered. Reload the page and try again.");
    if (id) {
      const existing = await tx.serviceCatalogueItem.findUnique({ where: { id }, select: { id: true, Skill: { select: { skillId: true } } } });
      if (!existing) return NO_SERVICE;
      // A retired skill may stay on a service that already has it.
      const held = new Set(existing.Skill.map((s) => s.skillId));
      const fresh = skillIds.filter((s) => !held.has(s));
      const freshKnown = await tx.skillCatalogueItem.count({ where: { id: { in: fresh }, active: true } });
      if (freshKnown !== fresh.length) return no("One of those skills is no longer offered. Reload the page and try again.");
      await tx.serviceCatalogueItem.update({ where: { id }, data });
      await tx.serviceCatalogueSkill.deleteMany({ where: { serviceId: id, skillId: { notIn: skillIds } } });
      await tx.serviceCatalogueSkill.createMany({ data: skillIds.map((skillId) => ({ serviceId: id, skillId })), skipDuplicates: true });
      await audit(tx, staff.id, "service_updated", id, { category: data.category });
      return { ok: true as const, id };
    }
    const key = serviceKey(data.name);
    if (key.length < 2) return no("Give the service a name with letters or numbers.");
    const exists = await tx.serviceCatalogueItem.findUnique({ where: { key }, select: { id: true } });
    if (exists) return no("A service with that name already exists. Edit that one instead.");
    const made = crypto.randomUUID();
    await tx.serviceCatalogueItem.create({ data: { id: made, key, ...data, Skill: { create: skillIds.map((skillId) => ({ skillId })) } } });
    await audit(tx, staff.id, "service_created", made, { category: data.category });
    return { ok: true as const, id: made };
  });
}

export async function setServiceItemActive(staff: Staff, id: string, active: boolean): Promise<Verdict> {
  if (!canManageCommercial(staff.role)) return REFUSED;
  return prisma.$transaction(async (tx) => {
    const changed = await tx.serviceCatalogueItem.updateMany({ where: { id }, data: { active } });
    if (changed.count === 0) return NO_SERVICE;
    await audit(tx, staff.id, active ? "service_restored" : "service_retired", id);
    return OK;
  });
}

// ── Rate cards ─────────────────────────────────────────────────────────────

export async function saveRateCard(staff: Staff, input: { id?: string; side: string; name: string; notes: string | null }): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  if (!canManageCommercial(staff.role)) return REFUSED;
  const name = input.name.trim();
  if (name.length < 2 || name.length > 120) return no("Give the rate card a name of 2 to 120 characters.");
  if (!["customer", "engineer"].includes(input.side)) return no("Choose customer billing or engineer compensation.");
  if ((input.notes ?? "").length > 2000) return no("The notes are too long.");
  return prisma.$transaction(async (tx) => {
    if (input.id) {
      const existing = await tx.rateCard.findUnique({ where: { id: input.id }, select: { id: true } });
      if (!existing) return NO_CARD;
      await tx.rateCard.update({ where: { id: input.id }, data: { name, notes: input.notes?.trim() || null } });
      await audit(tx, staff.id, "rate_card_updated", input.id);
      return { ok: true as const, id: input.id };
    }
    const id = crypto.randomUUID();
    await tx.rateCard.create({ data: { id, side: input.side, name, notes: input.notes?.trim() || null } });
    await audit(tx, staff.id, "rate_card_created", id, { side: input.side });
    return { ok: true as const, id };
  });
}

export type RateVersionInput = RateVersionScope & {
  rateCardId: string;
  notes: string | null;
  entries: RateCardEntryInput[];
};

function cleanScope(input: RateVersionInput): { scope: RateVersionScope; entries: RateCardEntryInput[] } | string {
  const from = dateOnly(input.effectiveFrom);
  const fromDate = new Date(`${from}T00:00:00Z`);
  if (Number.isNaN(fromDate.getTime()) || fromDate.toISOString().slice(0, 10) !== from) return "Enter the date the rate starts.";
  let toDate: Date | null = null;
  if (input.effectiveTo) {
    const to = dateOnly(input.effectiveTo);
    toDate = new Date(`${to}T00:00:00Z`);
    if (Number.isNaN(toDate.getTime()) || toDate.toISOString().slice(0, 10) !== to) return "Enter a valid end date, or leave it blank.";
  }
  const scope: RateVersionScope = {
    currency: input.currency.trim().toUpperCase(), country: input.country.trim().toUpperCase(),
    region: input.region?.trim() || null, partnerOrganisationId: input.partnerOrganisationId || null,
    contractRef: input.contractRef?.trim() || null, serviceId: input.serviceId || null,
    serviceCategory: input.serviceCategory?.trim() || null, skillLevel: input.skillLevel?.trim() || null,
    engagementClass: input.engagementClass?.trim() || null, urgency: input.urgency?.trim() || null,
    serviceLevel: input.serviceLevel?.trim() || null, contractDurationMonths: input.contractDurationMonths,
    effectiveFrom: fromDate, effectiveTo: toDate,
  };
  const entries = input.entries.map((e) => ({ kind: e.kind, amountPence: e.amountPence, unit: e.unit?.trim() || RATE_KIND_UNIT[e.kind as RateKind] || null }));
  const problems = rateVersionProblems(scope, entries);
  if (problems.length) return problems[0];
  if ((input.notes ?? "").length > 2000) return "The notes are too long.";
  return { scope, entries };
}

export async function saveRateCardVersion(staff: Staff, versionId: string | null, input: RateVersionInput): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  if (!canManageCommercial(staff.role)) return REFUSED;
  const cleaned = cleanScope(input);
  if (typeof cleaned === "string") return no(cleaned);
  const { scope, entries } = cleaned;
  return prisma.$transaction(async (tx): Promise<{ ok: true; id: string } | { ok: false; reason: string }> => {
    if (scope.partnerOrganisationId) {
      const org = await tx.partnerOrganisation.findUnique({ where: { id: scope.partnerOrganisationId }, select: { id: true } });
      if (!org) return no("That partner organisation could not be found.");
    }
    if (scope.serviceId) {
      const service = await tx.serviceCatalogueItem.findUnique({ where: { id: scope.serviceId }, select: { id: true } });
      if (!service) return no("That service could not be found.");
    }
    const data = {
      currency: scope.currency, country: scope.country, region: scope.region,
      partnerOrganisationId: scope.partnerOrganisationId, contractRef: scope.contractRef,
      serviceId: scope.serviceId, serviceCategory: scope.serviceCategory, skillLevel: scope.skillLevel,
      engagementClass: scope.engagementClass, urgency: scope.urgency, serviceLevel: scope.serviceLevel,
      contractDurationMonths: scope.contractDurationMonths, effectiveFrom: scope.effectiveFrom,
      effectiveTo: scope.effectiveTo, notes: input.notes?.trim() || null,
    };
    if (versionId) {
      await tx.$queryRaw`SELECT 1 FROM "public"."RateCardVersion" WHERE "id" = ${versionId} FOR UPDATE`;
      const existing = await tx.rateCardVersion.findUnique({ where: { id: versionId }, select: { id: true, status: true, rateCardId: true } });
      if (!existing) return no("That rate card version could not be found.");
      if (existing.status !== "draft") return no("Only a draft rate card version can be changed. Create a new version instead.");
      await tx.rateCardVersion.update({ where: { id: versionId }, data });
      await tx.rateCardEntry.deleteMany({ where: { versionId } });
      await tx.rateCardEntry.createMany({ data: entries.map((e) => ({ id: crypto.randomUUID(), versionId, kind: e.kind, amountPence: e.amountPence, unit: e.unit ?? null })) });
      await audit(tx, staff.id, "rate_version_updated", versionId, { rateCardId: existing.rateCardId, entries: entries.length });
      return { ok: true as const, id: versionId };
    }
    await tx.$queryRaw`SELECT 1 FROM "public"."RateCard" WHERE "id" = ${input.rateCardId} FOR UPDATE`;
    const card = await tx.rateCard.findUnique({ where: { id: input.rateCardId }, select: { id: true } });
    if (!card) return NO_CARD;
    const max = await tx.rateCardVersion.aggregate({ where: { rateCardId: input.rateCardId }, _max: { version: true } });
    const next = (max._max.version ?? 0) + 1;
    const id = crypto.randomUUID();
    await tx.rateCardVersion.create({
      data: { id, rateCardId: input.rateCardId, version: next, status: "draft", createdById: staff.id, ...data, Entry: { create: entries.map((e) => ({ id: crypto.randomUUID(), kind: e.kind, amountPence: e.amountPence, unit: e.unit ?? null })) } },
    });
    await audit(tx, staff.id, "rate_version_created", id, { rateCardId: input.rateCardId, version: next });
    return { ok: true as const, id };
  });
}

type VersionWithCard = Prisma.RateCardVersionGetPayload<{ include: { RateCard: true; Entry: true } }>;

const toCandidate = (v: VersionWithCard): RateVersionCandidate => ({
  id: v.id, rateCardId: v.rateCardId, rateCardName: v.RateCard.name, version: v.version,
  side: v.RateCard.side, status: v.status, currency: v.currency, country: v.country, region: v.region,
  partnerOrganisationId: v.partnerOrganisationId, contractRef: v.contractRef, serviceId: v.serviceId,
  serviceCategory: v.serviceCategory, skillLevel: v.skillLevel, engagementClass: v.engagementClass,
  urgency: v.urgency, serviceLevel: v.serviceLevel, contractDurationMonths: v.contractDurationMonths,
  effectiveFrom: v.effectiveFrom, effectiveTo: v.effectiveTo,
  entries: v.Entry.map((e) => ({ kind: e.kind, amountPence: e.amountPence })),
});

export async function moveRateCardVersion(staff: Staff, id: string, to: string): Promise<Verdict> {
  if (!canManageCommercial(staff.role)) return REFUSED;
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "public"."RateCardVersion" WHERE "id" = ${id} FOR UPDATE`;
    const version = await tx.rateCardVersion.findUnique({ where: { id }, include: { RateCard: true, Entry: true } });
    if (!version) return no("That rate card version could not be found.");
    const verdict = checkRateVersionMove(version.status, to);
    if (!verdict.ok) return verdict;
    if (!nextRateVersionStatuses(version.status).includes(to as never)) return no("That status change is not possible from here.");
    if (to === "active") {
      const others = await tx.rateCardVersion.findMany({
        where: { status: "active", id: { not: id }, RateCard: { side: version.RateCard.side } },
        include: { RateCard: true, Entry: true },
      });
      const mine = toCandidate(version);
      const clash = others.map(toCandidate).find((other) => rateVersionsConflict(mine, other));
      if (clash) return no(`This version ties with active rate card ${clash.rateCardName} v${clash.version} for the same precedence and scope. Archive or narrow one so the rate is unambiguous.`);
    }
    const now = new Date();
    await tx.rateCardVersion.update({
      where: { id },
      data: {
        status: to,
        ...(to === "approved" ? { approvedById: staff.id, approvedAt: now } : {}),
        ...(to === "active" ? { activatedAt: now, ...(version.approvedById ? {} : { approvedById: staff.id, approvedAt: now }) } : {}),
      },
    });
    await audit(tx, staff.id, `rate_version_${to}`, id, { rateCardId: version.rateCardId, version: version.version });
    return OK;
  });
}

// ── Settings and resolution ────────────────────────────────────────────────

export async function getCommercialSettings(tx?: Tx): Promise<CommercialSettingFacts> {
  const db = tx ?? prisma;
  const row = await db.fieldCommercialSetting.findUnique({ where: { id: "default" } });
  return row ? { targetMarginBp: row.targetMarginBp, minimumMarginBp: row.minimumMarginBp, approvalThresholdPence: row.approvalThresholdPence } : DEFAULT_COMMERCIAL_SETTINGS;
}

export async function saveCommercialSettings(staff: Staff, input: CommercialSettingFacts): Promise<Verdict> {
  if (!canManageCommercial(staff.role)) return REFUSED;
  const problems = commercialSettingProblems(input);
  if (problems.length) return no(problems[0]);
  return prisma.$transaction(async (tx) => {
    await tx.fieldCommercialSetting.upsert({
      where: { id: "default" },
      create: { id: "default", ...input, updatedById: staff.id },
      update: { ...input, updatedById: staff.id, updatedAt: new Date() },
    });
    await audit(tx, staff.id, "settings_updated", "default");
    return OK;
  });
}

async function activeVersionCandidates(tx: Tx | typeof prisma, side?: "customer" | "engineer"): Promise<RateVersionCandidate[]> {
  const rows = await tx.rateCardVersion.findMany({
    where: { status: "active", ...(side ? { RateCard: { side } } : { RateCard: { side: { in: ["customer", "engineer"] } } }) },
    include: { RateCard: true, Entry: true },
  });
  return rows.map(toCandidate);
}

export type RateContextInput = {
  country?: string | null;
  region?: string | null;
  partnerOrganisationId?: string | null;
  contractRef?: string | null;
  serviceId?: string | null;
  serviceCategory?: string | null;
  skillLevel?: string | null;
  engagementClass?: string | null;
  urgency?: string | null;
  serviceLevel?: string | null;
  contractDurationMonths?: number | null;
};

const rateContext = (i: RateContextInput): RateContext => ({
  currency: "GBP", country: (i.country ?? "GB").trim().toUpperCase() || "GB", region: i.region ?? null,
  partnerOrganisationId: i.partnerOrganisationId ?? null, contractRef: i.contractRef ?? null,
  serviceId: i.serviceId ?? null, serviceCategory: i.serviceCategory ?? null, skillLevel: i.skillLevel ?? null,
  engagementClass: i.engagementClass ?? null, urgency: i.urgency ?? null, serviceLevel: i.serviceLevel ?? null,
  contractDurationMonths: i.contractDurationMonths ?? null,
});

/** Reusable for previews and tests; reads active versions through Prisma. */
export async function resolveJobRateFor(input: { side: "customer" | "engineer"; asOf: Date | string; durationMinutes: number; context: RateContextInput }, tx?: Tx) {
  const candidates = await activeVersionCandidates(tx ?? prisma, input.side);
  return resolveJobRate({ side: input.side, asOf: input.asOf, durationMinutes: input.durationMinutes, context: rateContext(input.context), versions: candidates });
}

// ── Job commercial snapshot ────────────────────────────────────────────────

export type JobCommercialInput = {
  partnerOrganisationId: string | null;
  serviceId: string | null;
  contractRef: string | null;
  /** Null to use the active customer rate card. */
  customerChargePence: number | null;
  otherDirectCostPence: number;
  vatRateBp: number;
  exceptionReason: string;
  /** Set only when a partner has already accepted a quotation for this price. */
  overrideApproved?: boolean;
};

function postcodeArea(district: string | null): string | null {
  return /^[A-Z]+/.exec(district ?? "")?.[0] ?? null;
}

type LockedJob = { id: string; status: string; payPence: number; travelPence: number; engineersRequired: number; postcodeDistrict: string; durationMinutes: number; startsAt: Date };

export async function saveJobCommercialTx(tx: Tx, staff: Staff, job: LockedJob, input: JobCommercialInput): Promise<Verdict> {
  if (job.status !== "draft") return no("Commercial details are fixed once the job is offered.");
  const service = input.serviceId ? await tx.serviceCatalogueItem.findUnique({ where: { id: input.serviceId }, select: { id: true, category: true, active: true } }) : null;
  if (input.serviceId && !service) return no("That service could not be found.");
  const org = input.partnerOrganisationId ? await tx.partnerOrganisation.findUnique({ where: { id: input.partnerOrganisationId }, select: { id: true, country: true, status: true } }) : null;
  if (input.partnerOrganisationId && !org) return no("That partner organisation could not be found.");
  if (org && org.status === "closed") return no("That partner organisation is closed.");
  const context: RateContextInput = {
    country: org?.country ?? "GB", region: postcodeArea(job.postcodeDistrict), partnerOrganisationId: org?.id ?? null,
    contractRef: input.contractRef?.trim() || null, serviceId: service?.id ?? null, serviceCategory: service?.category ?? null,
  };
  const asOf = job.startsAt;
  const customerRate = await resolveJobRateFor({ side: "customer", asOf, durationMinutes: job.durationMinutes, context }, tx);
  const engineerRate = await resolveJobRateFor({ side: "engineer", asOf, durationMinutes: job.durationMinutes, context }, tx);
  let exceptionReason = input.exceptionReason.trim();
  let exceptionNeeded = false;

  let customerChargePence: number;
  let customerRateVersionId: string | null = customerRate.ok ? customerRate.versionId : null;
  if (input.customerChargePence === null) {
    if (!customerRate.ok) return no(`${customerRate.reason} Enter a customer charge instead.`);
    customerChargePence = customerRate.amountPence;
  } else {
    if (!Number.isInteger(input.customerChargePence) || input.customerChargePence < 0 || input.customerChargePence > 1_000_000_000) return no("Enter the customer charge in pounds.");
    customerChargePence = input.customerChargePence;
    if (customerRate.ok && customerRate.amountPence !== customerChargePence) {
      if (!input.overrideApproved) {
        if (staff.role !== "SUPER_ADMIN") return no(`The customer charge is set by the ${customerRate.sourceLabel.toLowerCase()} (${customerRate.rateCardName} v${customerRate.versionNumber}). Ask the founder to override it, or leave the charge blank.`);
        if (exceptionReason.length < 10) return no("Give a reason of at least 10 characters for overriding the rate card charge.");
      } else if (exceptionReason.length < 10) {
        exceptionReason = "The partner accepted this quotation price.";
      }
      exceptionNeeded = true;
      customerRateVersionId = null;
    }
  }

  let payPence = job.payPence;
  let engineerRateVersionId: string | null = null;
  let engineerPaySource: "rate_card" | "manual" = "manual";
  if (engineerRate.ok) {
    if (engineerRate.amountPence <= 0) return no("The engineer rate card resolved to £0. Set a positive rate on the card.");
    payPence = engineerRate.amountPence;
    engineerRateVersionId = engineerRate.versionId;
    engineerPaySource = "rate_card";
  }

  const settings = await getCommercialSettings(tx);
  const staffingPence = (payPence + job.travelPence) * Math.max(1, job.engineersRequired);
  const problem = commercialProblems(
    { revenuePence: customerChargePence, payPence: staffingPence, travelPence: 0, otherDirectCostPence: input.otherDirectCostPence, vatRateBp: input.vatRateBp },
    settings, staff.role, exceptionReason
  );
  if (problem) return no(problem);
  const belowMin = marginSummary({ revenuePence: customerChargePence, payPence: staffingPence, travelPence: 0, otherDirectCostPence: input.otherDirectCostPence, vatRateBp: input.vatRateBp }, settings).belowMinimum;
  if (belowMin) exceptionNeeded = true;

  if (payPence !== job.payPence) {
    await tx.fieldJob.update({ where: { id: job.id }, data: { payPence } });
  }
  const existing = await tx.fieldJobCommercial.findUnique({ where: { jobId: job.id }, select: { id: true } });
  const data = {
    partnerOrganisationId: org?.id ?? null, serviceId: service?.id ?? null, currency: "GBP",
    customerChargePence, vatRateBp: input.vatRateBp, otherDirectCostPence: input.otherDirectCostPence,
    customerRateVersionId, engineerRateVersionId, engineerPaySource,
    exceptionReason: exceptionNeeded ? exceptionReason || null : null,
    approvedById: exceptionNeeded ? staff.id : null,
  };
  if (existing) await tx.fieldJobCommercial.update({ where: { id: existing.id }, data });
  else await tx.fieldJobCommercial.create({ data: { id: crypto.randomUUID(), jobId: job.id, createdById: staff.id, ...data } });
  await audit(tx, staff.id, "job_commercial_saved", job.id, {
    partner: org?.id ?? "", service: service?.id ?? "", customer: customerRateVersionId ? "rate_card" : "manual",
    engineer: engineerPaySource, exception: exceptionNeeded ? "yes" : "no",
  });
  return OK;
}

export async function saveJobCommercial(staff: Staff, jobId: string, input: JobCommercialInput): Promise<Verdict> {
  if (!canManageCommercial(staff.role)) return REFUSED;
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "public"."FieldJob" WHERE "id" = ${jobId} FOR UPDATE`;
    const job = await tx.fieldJob.findUnique({ where: { id: jobId }, select: { id: true, status: true, payPence: true, travelPence: true, engineersRequired: true, postcodeDistrict: true, durationMinutes: true, startsAt: true } });
    if (!job) return no("That job could not be found.");
    return saveJobCommercialTx(tx, staff, job, input);
  });
}

export async function jobMargin(jobId: string) {
  const job = await prisma.fieldJob.findUnique({
    where: { id: jobId },
    select: {
      id: true, status: true, payPence: true, travelPence: true, engineersRequired: true,
      Commercial: { include: { CustomerRateVersion: { include: { RateCard: true } }, EngineerRateVersion: { include: { RateCard: true } }, Organisation: { select: { name: true } }, Service: { select: { name: true } } } },
    },
  });
  if (!job?.Commercial) return null;
  const settings = await getCommercialSettings();
  const expenses = await prisma.fieldJobExpense.aggregate({ where: { jobId, status: "approved" }, _sum: { amountPence: true } });
  const approvedExpensesPence = expenses._sum.amountPence ?? 0;
  const staffingPence = (job.payPence + job.travelPence) * Math.max(1, job.engineersRequired);
  const margin = marginSummary({
    revenuePence: job.Commercial.customerChargePence, payPence: staffingPence, travelPence: 0,
    otherDirectCostPence: job.Commercial.otherDirectCostPence + approvedExpensesPence, vatRateBp: job.Commercial.vatRateBp,
  }, settings);
  return { commercial: job.Commercial, margin, settings, approvedExpensesPence, payPence: job.payPence, travelPence: job.travelPence, engineersRequired: job.engineersRequired, canView: true as const };
}

export function canViewJobMargins(role: Staff["role"]) {
  return canViewCommercial(role);
}

export type JobCommercialFields = { payPence: number; travelPence: number; engineersRequired: number; startsAt: Date; durationMinutes: number; postcodeDistrict: string };

/**
 * Re-check the commercial snapshot before a draft job edit changes pay, time
 * or location. Rate-card-derived pay must still match the active card, and the
 * margin must stay at or above the minimum (an admin cannot use the job edit
 * form to bypass the founder-only exception).
 */
export async function checkCommercialOnJobEdit(tx: Tx, jobId: string, before: JobCommercialFields, next: JobCommercialFields): Promise<{ ok: true; update?: { engineerRateVersionId?: string | null; engineerPaySource?: string } } | { ok: false; reason: string }> {
  const c = await tx.fieldJobCommercial.findUnique({ where: { jobId } });
  if (!c) return { ok: true };
  const changed = (["payPence", "travelPence", "engineersRequired", "startsAt", "durationMinutes", "postcodeDistrict"] as const).some((k) => {
    const a = before[k], b = next[k];
    return a instanceof Date && b instanceof Date ? a.getTime() !== b.getTime() : a !== b;
  });
  if (!changed) return { ok: true };
  const org = c.partnerOrganisationId ? await tx.partnerOrganisation.findUnique({ where: { id: c.partnerOrganisationId }, select: { id: true, country: true } }) : null;
  const service = c.serviceId ? await tx.serviceCatalogueItem.findUnique({ where: { id: c.serviceId }, select: { id: true, category: true } }) : null;
  const context: RateContextInput = {
    country: org?.country ?? "GB", region: postcodeArea(next.postcodeDistrict), partnerOrganisationId: org?.id ?? null,
    serviceId: service?.id ?? null, serviceCategory: service?.category ?? null,
  };
  const update: { engineerRateVersionId?: string | null; engineerPaySource?: string } = {};
  if (c.engineerRateVersionId) {
    const resolved = await resolveJobRateFor({ side: "engineer", asOf: next.startsAt, durationMinutes: next.durationMinutes, context }, tx);
    if (resolved.ok) {
      if (next.payPence !== resolved.amountPence) {
        return no(`Engineer pay is set by the active rate card (${resolved.rateCardName} v${resolved.versionNumber}): £${(resolved.amountPence / 100).toFixed(2)}. Change the rate card to change pay.`);
      }
      if (resolved.versionId !== c.engineerRateVersionId) {
        update.engineerRateVersionId = resolved.versionId;
        update.engineerPaySource = "rate_card";
      }
    } else {
      update.engineerRateVersionId = null;
      update.engineerPaySource = "manual";
    }
  }
  const settings = await getCommercialSettings(tx);
  const staffingPence = (next.payPence + next.travelPence) * Math.max(1, next.engineersRequired);
  const margin = marginSummary({
    revenuePence: c.customerChargePence, payPence: staffingPence, travelPence: 0,
    otherDirectCostPence: c.otherDirectCostPence, vatRateBp: c.vatRateBp,
  }, settings);
  if (margin.belowMinimum) return no("That change takes the contribution margin below the minimum. Adjust the customer charge or other direct costs in the Commercial panel first.");
  return Object.keys(update).length ? { ok: true, update } : { ok: true };
}

/** Final commercial control before a job is offered. Jobs without a snapshot stay manual and are not blocked. */
export async function commercialOfferProblem(tx: Tx, jobId: string): Promise<string | null> {
  const job = await tx.fieldJob.findUnique({
    where: { id: jobId },
    select: {
      id: true, payPence: true, travelPence: true, engineersRequired: true, postcodeDistrict: true, durationMinutes: true, startsAt: true,
      Commercial: { select: { customerChargePence: true, vatRateBp: true, otherDirectCostPence: true, approvedById: true, exceptionReason: true, engineerRateVersionId: true, partnerOrganisationId: true, serviceId: true } },
    },
  });
  if (!job?.Commercial) return null;
  const c = job.Commercial;
  const settings = await getCommercialSettings(tx);
  const expenses = await tx.fieldJobExpense.aggregate({ where: { jobId, status: "approved" }, _sum: { amountPence: true } });
  const staffingPence = (job.payPence + job.travelPence) * Math.max(1, job.engineersRequired);
  const margin = marginSummary({
    revenuePence: c.customerChargePence, payPence: staffingPence, travelPence: 0,
    otherDirectCostPence: c.otherDirectCostPence + (expenses._sum.amountPence ?? 0), vatRateBp: c.vatRateBp,
  }, settings);
  if (margin.belowMinimum && !(c.approvedById && (c.exceptionReason ?? "").trim().length >= 10)) {
    return "The commercial details are below the minimum contribution margin and need founder approval with a written reason before this job can be offered.";
  }
  if (c.engineerRateVersionId) {
    const org = c.partnerOrganisationId ? await tx.partnerOrganisation.findUnique({ where: { id: c.partnerOrganisationId }, select: { id: true, country: true } }) : null;
    const service = c.serviceId ? await tx.serviceCatalogueItem.findUnique({ where: { id: c.serviceId }, select: { id: true, category: true } }) : null;
    const resolved = await resolveJobRateFor({
      side: "engineer", asOf: job.startsAt, durationMinutes: job.durationMinutes,
      context: { country: org?.country ?? "GB", region: postcodeArea(job.postcodeDistrict), partnerOrganisationId: org?.id ?? null, serviceId: service?.id ?? null, serviceCategory: service?.category ?? null },
    }, tx);
    if (resolved.ok && (resolved.versionId !== c.engineerRateVersionId || resolved.amountPence !== job.payPence)) {
      return "The engineer pay no longer matches the active rate card snapshot. Save the commercial details again before offering this job.";
    }
  }
  return null;
}
