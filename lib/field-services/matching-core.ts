/**
 * Deterministic, explainable engineer matching. Eligibility is absolute and
 * comes first; only eligible engineers are scored. No protected characteristics
 * or irrelevant personal data are used; limited history scores neutrally, and
 * declining work is never held against anyone.
 */
import { readAvailability, type Availability } from "./core";
import { eligibilityProblems, scheduleNotes, type Slot } from "./jobs-core";

export type MatchingWeights = {
  skillWeightBp: number;
  geographicWeightBp: number;
  availabilityWeightBp: number;
  qualityWeightBp: number;
  commercialWeightBp: number;
};
export const DEFAULT_MATCHING_WEIGHTS: MatchingWeights = {
  skillWeightBp: 3000, geographicWeightBp: 2500, availabilityWeightBp: 2000, qualityWeightBp: 1500, commercialWeightBp: 1000,
};

export function matchingWeightProblems(w: MatchingWeights): string[] {
  const out: string[] = [];
  for (const [name, value] of [
    ["Technical skill", w.skillWeightBp], ["Geographic suitability", w.geographicWeightBp],
    ["Availability", w.availabilityWeightBp], ["Service quality", w.qualityWeightBp], ["Commercial suitability", w.commercialWeightBp],
  ] as const) {
    if (!Number.isInteger(value) || value < 0 || value > 10000) out.push(`${name} weight must be between 0% and 100%.`);
  }
  const sum = w.skillWeightBp + w.geographicWeightBp + w.availabilityWeightBp + w.qualityWeightBp + w.commercialWeightBp;
  if (sum !== 10000) out.push("The five matching weights must add up to 100%.");
  return [...new Set(out)];
}

export type MatchJob = Slot & {
  skills: { id: string; name: string }[];
  payPence: number;
  travelPence: number;
  postcodeDistrict: string;
};

export type MatchCandidate = {
  id: string;
  name: string;
  status: string;
  active: boolean;
  accepting: boolean;
  verifiedSkillIds: string[];
  skillLevels: Record<string, string>;
  availability: unknown;
  visits: Slot[];
  town: string | null;
  postcodeDistrict: string | null;
  travelRadiusMiles: number | null;
  expectedHourlyPence: number | null;
  expectedDailyPence: number | null;
  completedJobs: number;
  returnedReports: number;
};

export type MatchFactorKey = "skill" | "geographic" | "availability" | "quality" | "commercial";
export type MatchFactor = { key: MatchFactorKey; label: string; weightBp: number; score: number; contribution: number; explanation: string };
export type MatchResult = {
  id: string;
  name: string;
  eligible: boolean;
  problems: string[];
  notes: string[];
  score: number;
  breakdown: MatchFactor[];
};

const LEVEL_SCORE: Record<string, number> = { working: 60, experienced: 80, expert: 100 };
const areaOf = (district: string | null) => /^[A-Z]+/.exec(district ?? "")?.[0] ?? null;
const pounds = (pence: number) => `£${(pence / 100).toFixed(2)}`;

function technicalSkill(job: MatchJob, c: MatchCandidate): { score: number; explanation: string } {
  if (job.skills.length === 0) return { score: 50, explanation: "No specific skills were requested; neutral score." };
  const levels = job.skills.map((s) => LEVEL_SCORE[c.skillLevels[s.id] ?? ""] ?? 70);
  const avg = Math.round(levels.reduce((n, x) => n + x, 0) / levels.length);
  const names = job.skills.map((s) => {
    const lvl = c.skillLevels[s.id];
    return lvl ? `${s.name} (${lvl})` : s.name;
  });
  return { score: avg, explanation: `Checked by a person for every required skill: ${names.join(", ")}.` };
}

function geographic(job: MatchJob, c: MatchCandidate): { score: number; explanation: string } {
  const jobArea = areaOf(job.postcodeDistrict);
  const candArea = areaOf(c.postcodeDistrict);
  if (jobArea && candArea && jobArea === candArea) return { score: 100, explanation: `Same postcode area (${jobArea}).` };
  if (!candArea) return { score: 25, explanation: "The engineer has not recorded a service postcode area." };
  const radius = c.travelRadiusMiles ?? 0;
  const score = radius >= 30 ? 60 : radius >= 15 ? 40 : 20;
  return { score, explanation: `Different postcode area (${candArea} vs ${jobArea ?? "unknown"}); recorded travel radius ${radius} miles. Straight-line distance and travel time are not calculated because no routing provider is configured.` };
}

function availabilityScore(job: MatchJob, c: MatchCandidate): { score: number; explanation: string; notes: string[] } {
  const a: Availability = readAvailability(c.availability);
  const notes = scheduleNotes(job, a);
  if (notes.length === 0) return { score: 100, explanation: "Within the days and hours the engineer usually works.", notes };
  return { score: notes.length === 1 ? 55 : 25, explanation: notes.join(" "), notes };
}

function quality(c: MatchCandidate): { score: number; explanation: string } {
  const total = c.completedJobs + c.returnedReports;
  if (total === 0) return { score: 50, explanation: "Limited assignment history; neutral score rather than a penalty." };
  const raw = 50 + Math.min(40, c.completedJobs * 5) - Math.min(50, c.returnedReports * 15);
  return {
    score: Math.max(0, Math.min(100, raw)),
    explanation: `${c.completedJobs} completed assignment${c.completedJobs === 1 ? "" : "s"} and ${c.returnedReports} report${c.returnedReports === 1 ? "" : "s"} returned for rework. Declined offers are not counted.`,
  };
}

function commercial(job: MatchJob, c: MatchCandidate): { score: number; explanation: string } {
  const expected = c.expectedHourlyPence ?? (c.expectedDailyPence !== null ? Math.round(c.expectedDailyPence / 8) : null);
  if (expected === null || expected <= 0) return { score: 50, explanation: "No expected rate recorded; neutral score." };
  const payPerHour = job.durationMinutes > 0 ? Math.round((job.payPence * 60) / job.durationMinutes) : 0;
  const score = payPerHour >= expected ? 100 : Math.max(0, Math.min(100, Math.round((payPerHour / expected) * 100)));
  return { score, explanation: `Expected rate about ${pounds(expected)}/hour; this job pays ${pounds(payPerHour)}/hour${job.travelPence ? ` plus ${pounds(job.travelPence)} travel allowance` : ""}.` };
}

export function scoreCandidate(job: MatchJob, c: MatchCandidate, weights: MatchingWeights): MatchResult {
  const candidateForEligibility = {
    status: c.status, active: c.active, accepting: c.accepting, verifiedSkillIds: c.verifiedSkillIds, visits: c.visits,
    leave: readAvailability(c.availability).leave,
  };
  const problems = eligibilityProblems(job, candidateForEligibility, "offering");
  const skill = technicalSkill(job, c);
  const geo = geographic(job, c);
  const avail = availabilityScore(job, c);
  const qual = quality(c);
  const comm = commercial(job, c);
  const raw: [MatchFactorKey, string, number, { score: number; explanation: string }][] = [
    ["skill", "Technical skill", weights.skillWeightBp, skill],
    ["geographic", "Geographic suitability", weights.geographicWeightBp, geo],
    ["availability", "Availability", weights.availabilityWeightBp, avail],
    ["quality", "Relevant service quality", weights.qualityWeightBp, qual],
    ["commercial", "Commercial suitability", weights.commercialWeightBp, comm],
  ];
  const breakdown: MatchFactor[] = raw.map(([key, label, weightBp, r]) => ({
    key, label, weightBp, score: Math.max(0, Math.min(100, Math.round(r.score))),
    contribution: Math.round(((Math.max(0, Math.min(100, Math.round(r.score))) * weightBp) / 10000) * 10) / 10,
    explanation: r.explanation,
  }));
  const total = raw.reduce((n, [, , weightBp, r]) => n + Math.max(0, Math.min(100, Math.round(r.score))) * weightBp, 0);
  const eligible = problems.length === 0;
  return {
    id: c.id, name: c.name, eligible, problems,
    notes: avail.notes,
    score: eligible ? Math.round(total / 10000) : 0,
    breakdown,
  };
}

export function rankCandidates(job: MatchJob, candidates: MatchCandidate[], weights: MatchingWeights = DEFAULT_MATCHING_WEIGHTS): MatchResult[] {
  return candidates.map((c) => scoreCandidate(job, c, weights)).sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    return b.score - a.score || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  });
}
