/**
 * Commercial rules with no database or framework in them:
 * service rate kinds, versioned rate-card state, deterministic rate resolution,
 * quotation totals and contribution-margin controls.
 */
import type { Verdict } from "./core";
import { VAT_RATE_BP, vatOn } from "./invoices-core";

// ── Rate card vocabulary ───────────────────────────────────────────────────

export const RATE_SIDES = { customer: "Customer billing", engineer: "Engineer compensation" } as const;
export type RateSide = keyof typeof RATE_SIDES;

export const RATE_KINDS = {
  hourly: "Standard hourly rate",
  daily: "Daily rate",
  half_day: "Half-day rate",
  fixed: "Fixed-price assignment",
  min_callout: "Minimum call-out charge",
  emergency_callout: "Emergency call-out",
  evening: "Evening work",
  night: "Night work",
  weekend: "Weekend work",
  public_holiday: "Public holiday",
  overtime: "Overtime",
  travel_time: "Travel time",
  mileage: "Mileage",
  accommodation: "Accommodation",
  materials: "Equipment and materials",
  cancellation: "Cancellation fee",
  no_access: "No-access visit",
  repeat_visit: "Repeat visit",
} as const;
export type RateKind = keyof typeof RATE_KINDS;
export const rateKindLabel = (kind: string) => (Object.hasOwn(RATE_KINDS, kind) ? RATE_KINDS[kind as RateKind] : kind);

export const RATE_KIND_UNIT: Record<RateKind, string> = {
  hourly: "hour",
  daily: "day",
  half_day: "half-day",
  fixed: "job",
  min_callout: "call-out",
  emergency_callout: "call-out",
  evening: "hour",
  night: "hour",
  weekend: "hour",
  public_holiday: "hour",
  overtime: "hour",
  travel_time: "hour",
  mileage: "mile",
  accommodation: "night",
  materials: "item",
  cancellation: "job",
  no_access: "visit",
  repeat_visit: "visit",
};

export const RATE_VERSION_STATUSES = ["draft", "under_review", "approved", "active", "expired", "archived"] as const;
export type RateVersionStatus = (typeof RATE_VERSION_STATUSES)[number];

export const RATE_VERSION_LABEL: Record<RateVersionStatus, string> = {
  draft: "Draft",
  under_review: "Under review",
  approved: "Approved",
  active: "Active",
  expired: "Expired",
  archived: "Archived",
};

const VERSION_MOVES: Record<RateVersionStatus, RateVersionStatus[]> = {
  draft: ["under_review", "archived"],
  under_review: ["approved", "draft", "archived"],
  approved: ["active", "archived"],
  active: ["expired", "archived"],
  expired: ["archived"],
  archived: [],
};

export function nextRateVersionStatuses(from: string): RateVersionStatus[] {
  return Object.hasOwn(VERSION_MOVES, from) ? [...VERSION_MOVES[from as RateVersionStatus]] : [];
}

export function checkRateVersionMove(from: string, to: string): Verdict {
  if (!Object.hasOwn(VERSION_MOVES, from)) return { ok: false, reason: "That rate card version has an unknown status." };
  if (!nextRateVersionStatuses(from).includes(to as RateVersionStatus)) {
    return { ok: false, reason: "That status change is not possible from the rate card's current status." };
  }
  return { ok: true };
}

export const RATE_DIMENSIONS = [
  "region",
  "partnerOrganisationId",
  "contractRef",
  "serviceId",
  "serviceCategory",
  "skillLevel",
  "engagementClass",
  "urgency",
  "serviceLevel",
  "contractDurationMonths",
] as const;
export type RateDimension = (typeof RATE_DIMENSIONS)[number];

/** The date part of a date-only or timestamp value, in UTC (the way @db.Date is stored). */
export const dateOnly = (v: Date | string) => (typeof v === "string" ? v.slice(0, 10) : v.toISOString().slice(0, 10));

export type RateCardEntryInput = { kind: string; amountPence: number; unit?: string | null };

export type RateVersionScope = {
  currency: string;
  country: string;
  region: string | null;
  partnerOrganisationId: string | null;
  contractRef: string | null;
  serviceId: string | null;
  serviceCategory: string | null;
  skillLevel: string | null;
  engagementClass: string | null;
  urgency: string | null;
  serviceLevel: string | null;
  contractDurationMonths: number | null;
  effectiveFrom: Date | string;
  effectiveTo: Date | string | null;
};

export function rateVersionProblems(scope: RateVersionScope, entries: RateCardEntryInput[]): string[] {
  const out: string[] = [];
  if (!/^[A-Z]{3}$/.test(scope.currency.trim().toUpperCase())) out.push("Use a three-letter currency code, for example GBP.");
  if (!/^[A-Z]{2}$/.test(scope.country.trim().toUpperCase())) out.push("Use a two-letter country code, for example GB.");
  const from = dateOnly(scope.effectiveFrom);
  if (Number.isNaN(new Date(`${from}T00:00:00Z`).getTime())) out.push("Enter the date the rate starts.");
  if (scope.effectiveTo !== null) {
    const to = dateOnly(scope.effectiveTo);
    if (Number.isNaN(new Date(`${to}T00:00:00Z`).getTime())) out.push("Enter a valid end date, or leave it blank for open-ended.");
    else if (to < from) out.push("The end date cannot be before the start date.");
  }
  if (scope.contractDurationMonths !== null && (!Number.isInteger(scope.contractDurationMonths) || scope.contractDurationMonths < 1 || scope.contractDurationMonths > 120)) {
    out.push("Contract duration must be between 1 and 120 months.");
  }
  for (const [k, v] of [["region", scope.region], ["contract reference", scope.contractRef], ["service category", scope.serviceCategory], ["skill level", scope.skillLevel], ["service level", scope.serviceLevel]] as const) {
    if (v !== null && v.trim().length > 120) out.push(`The ${k} is too long.`);
  }
  if (entries.length === 0) out.push("Add at least one rate.");
  const seen = new Set<string>();
  for (const e of entries) {
    if (!Object.hasOwn(RATE_KINDS, e.kind)) { out.push("One of the rate kinds is not recognised."); continue; }
    if (seen.has(e.kind)) { out.push(`Only one ${rateKindLabel(e.kind).toLowerCase()} entry is allowed in a version.`); continue; }
    seen.add(e.kind);
    if (!Number.isInteger(e.amountPence) || e.amountPence < 0 || e.amountPence > 1_000_000_000) out.push(`Enter a valid amount for ${rateKindLabel(e.kind).toLowerCase()}.`);
  }
  return [...new Set(out)];
}

// ── Deterministic rate resolution ──────────────────────────────────────────

export type RateContext = {
  currency: string;
  country: string;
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

export type RateVersionCandidate = RateVersionScope & {
  id: string;
  rateCardId: string;
  rateCardName: string;
  version: number;
  side: string;
  status: string;
  entries: RateCardEntryInput[];
};

const norm = (v: unknown) => (v === null || v === undefined ? null : String(v).trim().toLowerCase());
const sameString = (a: unknown, b: unknown) => norm(a) !== null && norm(b) !== null && norm(a) === norm(b);
const sameId = (a: unknown, b: unknown) => a !== null && a !== undefined && b !== null && b !== undefined && String(a) === String(b);

function dimensionMatches(candidate: RateVersionCandidate, context: RateContext, dim: RateDimension): boolean {
  const c = candidate[dim];
  if (c === null || c === undefined) return true; // wildcard
  const x = context[dim];
  if (dim === "partnerOrganisationId" || dim === "serviceId") return sameId(c, x);
  if (dim === "contractDurationMonths") return x !== null && x !== undefined && Number(c) === Number(x);
  if (dim === "contractRef") return sameString(c, x);
  return sameString(c, x);
}

/** Higher wins. Customer: contract > customer > regional > standard. Engineer: classification > regional > standard. */
export function ratePrecedenceTier(side: string, candidate: RateVersionCandidate): number {
  if (side === "customer") {
    if (candidate.contractRef !== null) return 4;
    if (candidate.partnerOrganisationId !== null) return 3;
    if (candidate.region !== null) return 2;
    return 1;
  }
  if (candidate.engagementClass !== null) return 3;
  if (candidate.region !== null) return 2;
  return 1;
}

export function ratePrecedenceLabel(side: string, tier: number): string {
  if (side === "customer") return ["Standard commercial rate", "Standard commercial rate", "Regional service rate", "Customer rate", "Customer contract rate"][tier] ?? "Rate card";
  return ["Standard compensation rate", "Standard compensation rate", "Regional compensation rate", "Classification compensation rate"][tier] ?? "Rate card";
}

function specificity(candidate: RateVersionCandidate): number {
  return RATE_DIMENSIONS.reduce((n, d) => n + (candidate[d] !== null && candidate[d] !== undefined ? 1 : 0), 0);
}

export type RateResolution =
  | { ok: true; versionId: string; rateCardName: string; versionNumber: number; amountPence: number; kind: string; tier: number; sourceLabel: string }
  | { ok: false; reason: string };

/**
 * Resolve one kind of rate for a job context and date. Only active versions
 * covering the date and every non-null scope dimension are considered. The
 * most specific precedence tier and then the most constrained definition wins;
 * an exact tie is refused as ambiguous rather than picked arbitrarily.
 */
function scopeMatches(v: RateVersionCandidate, side: string, asOf: string, context: RateContext): boolean {
  if (v.side !== side || v.status !== "active") return false;
  if (v.currency.toUpperCase() !== context.currency.trim().toUpperCase() || v.country.toUpperCase() !== context.country.trim().toUpperCase()) return false;
  if (dateOnly(v.effectiveFrom) > asOf) return false;
  if (v.effectiveTo !== null && dateOnly(v.effectiveTo) < asOf) return false;
  return RATE_DIMENSIONS.every((d) => dimensionMatches(v, context, d));
}

type Scored = { v: RateVersionCandidate; tier: number; spec: number; amountPence: number; kind: string };
function pickRate(scored: Scored[], side: string): { ok: true; top: Scored } | { ok: false; reason: string } {
  if (scored.length === 0) return { ok: false, reason: "No active rate card matches this combination. Check the rate card's dates and scope." };
  scored.sort((a, b) => b.tier - a.tier || b.spec - a.spec || a.v.rateCardName.localeCompare(b.v.rateCardName) || a.v.version - b.v.version);
  const top = scored[0];
  const tie = scored.filter((s) => s.tier === top.tier && s.spec === top.spec);
  if (tie.length > 1) {
    return { ok: false, reason: `More than one active rate card matches equally: ${tie.map((t) => `${t.v.rateCardName} v${t.v.version}`).join(", ")}. Archive or narrow one so the rate is unambiguous.` };
  }
  void side;
  return { ok: true, top };
}

export function resolveRate(input: {
  side: string;
  kind: string;
  asOf: Date | string;
  context: RateContext;
  versions: RateVersionCandidate[];
}): RateResolution {
  const side = input.side;
  const kind = input.kind;
  if (!Object.hasOwn(RATE_SIDES, side)) return { ok: false, reason: "Unknown rate card side." };
  if (!Object.hasOwn(RATE_KINDS, kind)) return { ok: false, reason: "Unknown rate kind." };
  const at = dateOnly(input.asOf);
  const scored: Scored[] = [];
  for (const v of input.versions) {
    if (!scopeMatches(v, side, at, input.context)) continue;
    const entry = v.entries.find((e) => e.kind === kind);
    if (!entry) continue;
    scored.push({ v, tier: ratePrecedenceTier(side, v), spec: specificity(v), amountPence: entry.amountPence, kind });
  }
  const picked = pickRate(scored, side);
  if (!picked.ok) return picked;
  const { v, tier, amountPence } = picked.top;
  return {
    ok: true,
    versionId: v.id,
    rateCardName: v.rateCardName,
    versionNumber: v.version,
    amountPence,
    kind,
    tier,
    sourceLabel: ratePrecedenceLabel(side, tier),
  };
}

/** How a matched version prices a job of this length: fixed, then hourly pro rata, then half-day/daily. */
export function priceForDuration(entries: RateCardEntryInput[], durationMinutes: number): { kind: string; amountPence: number } | null {
  const map = new Map(entries.map((e) => [e.kind, e.amountPence]));
  if (map.has("fixed")) return { kind: "fixed", amountPence: map.get("fixed")! };
  if (map.has("hourly")) return { kind: "hourly", amountPence: Math.round((map.get("hourly")! * durationMinutes) / 60) };
  if (map.has("half_day") && durationMinutes <= 240) return { kind: "half_day", amountPence: map.get("half_day")! };
  if (map.has("daily")) return { kind: "daily", amountPence: map.get("daily")! };
  if (map.has("half_day")) return { kind: "half_day", amountPence: map.get("half_day")! };
  return null;
}

/** Resolve the job-level charge or pay from all active matching cards, applying scope precedence before the pricing basis. */
export function resolveJobRate(input: {
  side: string;
  asOf: Date | string;
  durationMinutes: number;
  context: RateContext;
  versions: RateVersionCandidate[];
}): RateResolution {
  const side = input.side;
  if (!Object.hasOwn(RATE_SIDES, side)) return { ok: false, reason: "Unknown rate card side." };
  if (!Number.isFinite(input.durationMinutes) || input.durationMinutes <= 0) return { ok: false, reason: "The job has no valid duration." };
  const at = dateOnly(input.asOf);
  const scored: Scored[] = [];
  for (const v of input.versions) {
    if (!scopeMatches(v, side, at, input.context)) continue;
    const price = priceForDuration(v.entries, input.durationMinutes);
    if (!price) continue;
    scored.push({ v, tier: ratePrecedenceTier(side, v), spec: specificity(v), amountPence: price.amountPence, kind: price.kind });
  }
  const picked = pickRate(scored, side);
  if (!picked.ok) return picked;
  const { v, tier, amountPence, kind } = picked.top;
  return {
    ok: true,
    versionId: v.id,
    rateCardName: v.rateCardName,
    versionNumber: v.version,
    amountPence,
    kind,
    tier,
    sourceLabel: ratePrecedenceLabel(side, tier),
  };
}

/**
 * Whether two versions could both match the same job for the same rate kind.
 * Null dimensions are wildcards, so null overlaps any value.
 */
export function rateVersionsOverlap(a: RateVersionCandidate, b: RateVersionCandidate): boolean {
  if (a.side !== b.side) return false;
  if (a.currency.toUpperCase() !== b.currency.toUpperCase() || a.country.toUpperCase() !== b.country.toUpperCase()) return false;
  const aFrom = dateOnly(a.effectiveFrom), aTo = a.effectiveTo ? dateOnly(a.effectiveTo) : "9999-12-31";
  const bFrom = dateOnly(b.effectiveFrom), bTo = b.effectiveTo ? dateOnly(b.effectiveTo) : "9999-12-31";
  if (aFrom > bTo || bFrom > aTo) return false;
  const kindsA = new Set(a.entries.map((e) => e.kind));
  if (!b.entries.some((e) => kindsA.has(e.kind))) return false;
  for (const dim of RATE_DIMENSIONS) {
    const x = a[dim] as unknown, y = b[dim] as unknown;
    if (x === null || x === undefined || y === null || y === undefined) continue;
    if (dim === "contractDurationMonths") { if (Number(x) !== Number(y)) return false; }
    else if (String(x).trim().toLowerCase() !== String(y).trim().toLowerCase()) return false;
  }
  return true;
}

/**
 * Whether two active versions would tie for the same job context and kind.
 * Broader definitions (standard) intentionally overlap narrower ones; that is
 * resolved by precedence. Only an equal tier and equal specificity is ambiguous.
 */
export function rateVersionsConflict(a: RateVersionCandidate, b: RateVersionCandidate): boolean {
  if (!rateVersionsOverlap(a, b)) return false;
  return ratePrecedenceTier(a.side, a) === ratePrecedenceTier(b.side, b) && specificity(a) === specificity(b);
}

// ── Quotations ─────────────────────────────────────────────────────────────

export type QuotationItemInput = { description: string; quantity: number; unitPence: number };

export function quotationItemProblems(items: QuotationItemInput[]): string[] {
  const out: string[] = [];
  if (items.length === 0) out.push("Add at least one line to the quotation.");
  if (items.length > 50) out.push("A quotation can hold up to 50 lines.");
  for (const i of items) {
    if (i.description.trim().length < 2 || i.description.trim().length > 300) out.push("Each quotation line needs a description of 2 to 300 characters.");
    if (!Number.isInteger(i.quantity) || i.quantity < 1 || i.quantity > 10_000) out.push("Each quantity must be a whole number from 1 to 10,000.");
    if (!Number.isInteger(i.unitPence) || i.unitPence < 0 || i.unitPence > 1_000_000_000) out.push("Each unit price must be a valid amount.");
  }
  return [...new Set(out)];
}

export function quotationTotals(items: QuotationItemInput[], vatRateBp: number = VAT_RATE_BP) {
  const netPence = items.reduce((n, i) => n + i.quantity * i.unitPence, 0);
  const vatPence = vatOn(netPence, vatRateBp);
  return { currency: "GBP", netPence, vatRateBp, vatPence, totalPence: netPence + vatPence };
}

// ── Margin controls ────────────────────────────────────────────────────────

export type CommercialSettingFacts = { targetMarginBp: number; minimumMarginBp: number; approvalThresholdPence: number };

export const DEFAULT_COMMERCIAL_SETTINGS: CommercialSettingFacts = { targetMarginBp: 3000, minimumMarginBp: 1500, approvalThresholdPence: 100_000 };

export function commercialSettingProblems(s: CommercialSettingFacts): string[] {
  const out: string[] = [];
  for (const [name, value] of [["Target margin", s.targetMarginBp], ["Minimum margin", s.minimumMarginBp]] as const) {
    if (!Number.isInteger(value) || value < -10_000 || value > 10_000) out.push(`${name} must be between -100% and 100%.`);
  }
  if (s.minimumMarginBp > s.targetMarginBp) out.push("The minimum margin cannot be higher than the target margin.");
  if (!Number.isInteger(s.approvalThresholdPence) || s.approvalThresholdPence < 0) out.push("The approval threshold must be a valid amount.");
  return [...new Set(out)];
}

export type MarginInput = {
  revenuePence: number;
  payPence: number;
  travelPence: number;
  otherDirectCostPence: number;
  vatRateBp: number;
};

export type MarginSummary = {
  revenuePence: number;
  costsPence: number;
  contributionPence: number;
  marginBp: number;
  vatPence: number;
  totalInvoicePence: number;
  belowMinimum: boolean;
  belowTarget: boolean;
};

export function marginSummary(input: MarginInput, settings: CommercialSettingFacts = DEFAULT_COMMERCIAL_SETTINGS): MarginSummary {
  const costsPence = input.payPence + input.travelPence + input.otherDirectCostPence;
  const contributionPence = input.revenuePence - costsPence;
  const marginBp = input.revenuePence > 0 ? Math.round((contributionPence * 10_000) / input.revenuePence) : 0;
  const vatPence = vatOn(input.revenuePence, input.vatRateBp);
  return {
    revenuePence: input.revenuePence,
    costsPence,
    contributionPence,
    marginBp,
    vatPence,
    totalInvoicePence: input.revenuePence + vatPence,
    belowMinimum: marginBp < settings.minimumMarginBp,
    belowTarget: marginBp < settings.targetMarginBp,
  };
}

export function formatMarginBp(marginBp: number): string {
  return `${(marginBp / 100).toFixed(1)}%`;
}

/**
 * Why a job's commercial snapshot may not be saved, or null. A loss-making or
 * below-minimum assignment is never silently blocked for the engineer's pay:
 * the founder may approve it only with a written reason.
 */
export function commercialProblems(input: MarginInput, settings: CommercialSettingFacts, role: string, exceptionReason: string): string | null {
  if (!Number.isInteger(input.revenuePence) || input.revenuePence < 0 || input.revenuePence > 1_000_000_000) return "Enter the customer charge in pounds.";
  if (!Number.isInteger(input.payPence) || input.payPence < 0) return "The engineer's pay is not a valid amount.";
  if (!Number.isInteger(input.travelPence) || input.travelPence < 0) return "The travel allowance is not a valid amount.";
  if (!Number.isInteger(input.otherDirectCostPence) || input.otherDirectCostPence < 0 || input.otherDirectCostPence > 1_000_000_000) return "Enter the other direct costs in pounds, or leave it blank.";
  if (![0, VAT_RATE_BP].includes(input.vatRateBp)) return "Only 0% or 20% VAT is supported.";
  const m = marginSummary(input, settings);
  if (m.belowMinimum) {
    if (role !== "SUPER_ADMIN") {
      return `The contribution margin is ${formatMarginBp(m.marginBp)}, below the ${formatMarginBp(settings.minimumMarginBp)} minimum. Only the founder can approve an exception.`;
    }
    if (exceptionReason.trim().length < 10) {
      return `The contribution margin is ${formatMarginBp(m.marginBp)}, below the ${formatMarginBp(settings.minimumMarginBp)} minimum. Give a reason of at least 10 characters for approving the exception.`;
    }
  }
  return null;
}
