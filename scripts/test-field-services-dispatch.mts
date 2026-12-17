/**
 * Field services Phase 5 rules with no database: explainable matching and
 * business-calendar SLA arithmetic/status. Run with: npm run test:field-services-dispatch
 */
import {
  DEFAULT_MATCHING_WEIGHTS, matchingWeightProblems, rankCandidates, scoreCandidate,
  type MatchCandidate, type MatchJob, type MatchingWeights,
} from "../lib/field-services/matching-core";
import {
  addBusinessMinutes, slaDeadlines, slaPolicyProblems, slaSnapshot, slaTargetStatus, type SlaPolicyInput,
} from "../lib/field-services/sla-core";

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}

const job: MatchJob = {
  skills: [{ id: "s1", name: "Switch installation" }, { id: "s2", name: "Fibre cabling" }],
  startsAt: new Date("2026-12-21T09:00:00Z"), durationMinutes: 120, payPence: 12000, travelPence: 2000, postcodeDistrict: "SA11",
};
const baseCandidate = (over: Partial<MatchCandidate> = {}): MatchCandidate => ({
  id: "e1", name: "Alex Engineer", status: "approved", active: true, accepting: true,
  verifiedSkillIds: ["s1", "s2"], skillLevels: { s1: "expert", s2: "experienced" },
  availability: { days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], from: "08:00", to: "18:00", nights: false, emergency: false, accepting: true },
  visits: [], town: "Neath", postcodeDistrict: "SA11 1AA", travelRadiusMiles: 20,
  expectedHourlyPence: 5000, expectedDailyPence: null, completedJobs: 4, returnedReports: 0, ...over,
});

console.log("\n  Matching weights and eligibility");
{
  check("default weights are valid and sum to 100%", [matchingWeightProblems(DEFAULT_MATCHING_WEIGHTS), Object.values(DEFAULT_MATCHING_WEIGHTS).reduce((a, b) => a + b, 0)], [[], 10000]);
  check("weights must add to 100% and be non-negative", [matchingWeightProblems({ ...DEFAULT_MATCHING_WEIGHTS, skillWeightBp: 4000 }).length, matchingWeightProblems({ ...DEFAULT_MATCHING_WEIGHTS, commercialWeightBp: -1, skillWeightBp: 4001 }).length], [1, 1]);
  const blocked = scoreCandidate(job, baseCandidate({ status: "submitted" }), DEFAULT_MATCHING_WEIGHTS);
  check("an unapproved engineer is ineligible with score 0", [blocked.eligible, blocked.score, blocked.problems], [false, 0, ["Not an approved engineer."]]);
  const noSkill = scoreCandidate(job, baseCandidate({ verifiedSkillIds: ["s1"] }), DEFAULT_MATCHING_WEIGHTS);
  check("a missing verified skill is absolute", [noSkill.eligible, noSkill.problems.join(" ").includes("Fibre cabling")], [false, true]);
  const clash = scoreCandidate(job, baseCandidate({ visits: [{ startsAt: new Date("2026-12-21T10:00:00Z"), durationMinutes: 60 }] }), DEFAULT_MATCHING_WEIGHTS);
  check("a booking clash is absolute", [clash.eligible, clash.problems.includes("Already has a job at that time.")], [false, true]);
  const notAccepting = scoreCandidate(job, baseCandidate({ accepting: false }), DEFAULT_MATCHING_WEIGHTS);
  check("not accepting work is an offering blocker", [notAccepting.eligible, notAccepting.problems], [false, ["Not available for work at the moment."]]);
  const onLeave = scoreCandidate(job, baseCandidate({
    availability: { days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], from: "08:00", to: "18:00", nights: false, emergency: false, accepting: true, leave: [{ id: "l1", from: "2026-12-21T09:00:00.000Z", to: "2026-12-21T12:00:00.000Z", note: null }] },
  }), DEFAULT_MATCHING_WEIGHTS);
  check("being on leave is an absolute blocker", [onLeave.eligible, onLeave.problems.includes("Is on leave at that time.")], [false, true]);
}

console.log("\n  Matching score breakdown");
{
  const good = scoreCandidate(job, baseCandidate(), DEFAULT_MATCHING_WEIGHTS);
  check("an eligible candidate gets a 0-100 score and five weighted factors", [good.eligible, good.score >= 0 && good.score <= 100, good.breakdown.map((b) => b.key)], [true, true, ["skill", "geographic", "availability", "quality", "commercial"]]);
  check("same postcode area scores full geographic suitability", good.breakdown.find((b) => b.key === "geographic")?.score, 100);
  check("a typical in-hours weekday scores full availability", [good.breakdown.find((b) => b.key === "availability")?.score, good.notes], [100, []]);
  check("limited history is neutral, not a penalty", scoreCandidate(job, baseCandidate({ completedJobs: 0, returnedReports: 0 }), DEFAULT_MATCHING_WEIGHTS).breakdown.find((b) => b.key === "quality")?.score, 50);
  check("history and rework change the quality score honestly", [
    scoreCandidate(job, baseCandidate({ completedJobs: 10, returnedReports: 0 }), DEFAULT_MATCHING_WEIGHTS).breakdown.find((b) => b.key === "quality")?.score,
    scoreCandidate(job, baseCandidate({ completedJobs: 4, returnedReports: 1 }), DEFAULT_MATCHING_WEIGHTS).breakdown.find((b) => b.key === "quality")?.score,
  ], [90, 55]);
  check("geography outside the area states the radius and that distance is not calculated", (() => {
    const c = baseCandidate({ postcodeDistrict: "CF10 1AA", travelRadiusMiles: 35 });
    const g = scoreCandidate(job, c, DEFAULT_MATCHING_WEIGHTS).breakdown.find((b) => b.key === "geographic")!;
    return [g.score, g.explanation.includes("Straight-line distance"), g.explanation.includes("35 miles")];
  })(), [60, true, true]);
  check("availability outside usual days and hours is explained and discounted", (() => {
    const c = baseCandidate({ availability: { days: ["tue"], from: "10:00", to: "18:00", nights: false, emergency: false, accepting: true } });
    const r = scoreCandidate(job, c, DEFAULT_MATCHING_WEIGHTS);
    return [r.breakdown.find((b) => b.key === "availability")?.score, r.notes.length];
  })(), [25, 2]);
  check("commercial suitability compares the job hourly pay with the expected rate", (() => {
    const r = scoreCandidate(job, baseCandidate({ expectedHourlyPence: 15000 }), DEFAULT_MATCHING_WEIGHTS);
    const b = r.breakdown.find((x) => x.key === "commercial")!;
    return [b.score, b.explanation.includes("£150.00/hour"), b.explanation.includes("£60.00/hour")];
  })(), [40, true, true]);
  check("no expected rate is neutral", scoreCandidate(job, baseCandidate({ expectedHourlyPence: null, expectedDailyPence: null }), DEFAULT_MATCHING_WEIGHTS).breakdown.find((b) => b.key === "commercial")?.score, 50);
  const a = baseCandidate({ id: "a", name: "A", skillLevels: { s1: "expert", s2: "expert" }, expectedHourlyPence: 15000 });
  const b = baseCandidate({ id: "b", name: "B", skillLevels: { s1: "working", s2: "working" }, expectedHourlyPence: 4000 });
  const skillHeavy: MatchingWeights = { skillWeightBp: 8000, geographicWeightBp: 500, availabilityWeightBp: 500, qualityWeightBp: 500, commercialWeightBp: 500 };
  const commercialHeavy: MatchingWeights = { skillWeightBp: 500, geographicWeightBp: 500, availabilityWeightBp: 500, qualityWeightBp: 500, commercialWeightBp: 8000 };
  const ranking = (w: MatchingWeights) => rankCandidates(job, [a, b], w).map((r) => r.id);
  check("changing weights changes the ranking deterministically", [ranking(skillHeavy), ranking(commercialHeavy)], [["a", "b"], ["b", "a"]]);
  const tied = [baseCandidate({ id: "z", name: "Zoe" }), baseCandidate({ id: "a", name: "Amy" }), baseCandidate({ id: "bad", name: "Aaron", status: "draft" })];
  check("ties break by name and ineligible engineers sort last", rankCandidates(job, tied, DEFAULT_MATCHING_WEIGHTS).map((r) => r.id), ["a", "z", "bad"]);
  check("every eligible factor contributes according to its weight", (() => {
    const r = scoreCandidate(job, baseCandidate(), { skillWeightBp: 10000, geographicWeightBp: 0, availabilityWeightBp: 0, qualityWeightBp: 0, commercialWeightBp: 0 });
    return [r.breakdown.find((b) => b.key === "skill")?.contribution, r.score];
  })(), [90, 90]);
}

console.log("\n  SLA policies and business calendar");
{
  const basePolicy: SlaPolicyInput = {
    name: "Next business day", serviceLevel: "Next business day", partnerOrganisationId: null, serviceCategory: null, country: "GB",
    timeZone: "Europe/London", workingDays: ["mon", "tue", "wed", "thu", "fri"], startTime: "08:00", endTime: "18:00", holidays: [],
    acknowledgeMinutes: 60, acceptMinutes: 120, arriveMinutes: 0, restoreMinutes: 240, resolveMinutes: 480, escalationMinutes: 30, active: true,
  };
  check("a sensible SLA policy passes validation", slaPolicyProblems(basePolicy), []);
  check("bad policies are named", [
    slaPolicyProblems({ ...basePolicy, timeZone: "America/New_York" }).length > 0,
    slaPolicyProblems({ ...basePolicy, workingDays: [] }).length > 0,
    slaPolicyProblems({ ...basePolicy, startTime: "18:00", endTime: "08:00" }).length > 0,
    slaPolicyProblems({ ...basePolicy, holidays: ["21/12/2026"] }).length > 0,
    slaPolicyProblems({ ...basePolicy, resolveMinutes: 60, restoreMinutes: 120 }).length > 0,
    slaPolicyProblems({ ...basePolicy, acceptMinutes: -1 }).length > 0,
  ], [true, true, true, true, true, true]);
  check("business minutes inside a working day", addBusinessMinutes(new Date("2026-12-21T09:00:00Z"), 90, basePolicy).toISOString(), "2026-12-21T10:30:00.000Z");
  check("starting before opening waits for opening", addBusinessMinutes(new Date("2026-12-21T06:00:00Z"), 60, basePolicy).toISOString(), "2026-12-21T09:00:00.000Z");
  check("starting after closing rolls to the next working day", addBusinessMinutes(new Date("2026-12-21T19:00:00Z"), 60, basePolicy).toISOString(), "2026-12-22T09:00:00.000Z");
  check("business minutes skip the weekend", addBusinessMinutes(new Date("2026-12-18T17:00:00Z"), 120, basePolicy).toISOString(), "2026-12-21T09:00:00.000Z");
  check("holiday dates are skipped", addBusinessMinutes(new Date("2026-12-24T17:30:00Z"), 60, { ...basePolicy, holidays: ["2026-12-25", "2026-12-28"] }).toISOString(), "2026-12-29T08:30:00.000Z");
  check("zero minutes stays at the start moment", addBusinessMinutes(new Date("2026-12-21T09:15:00Z"), 0, basePolicy).toISOString(), "2026-12-21T09:15:00.000Z");
  check("a summer BST day keeps UK wall-clock hours", addBusinessMinutes(new Date("2026-07-01T08:30:00Z"), 60, basePolicy).toISOString(), "2026-07-01T09:30:00.000Z");
  check("nonexistent clock-change working hours move to the first valid minute instead of the epoch", addBusinessMinutes(new Date("2027-03-27T12:00:00Z"), 60, { ...basePolicy, workingDays: ["sun"], startTime: "01:30", endTime: "18:00" }).toISOString(), "2027-03-28T02:00:00.000Z");

  const deadlines = slaDeadlines({ createdAt: new Date("2026-12-21T09:00:00Z"), startsAt: new Date("2026-12-22T09:00:00Z") }, basePolicy);
  check("deadlines are calculated from creation for acknowledgement/acceptance and start for arrival/restoration/resolution", [
    deadlines.acknowledgeDueAt.toISOString(), deadlines.acceptDueAt.toISOString(), deadlines.arriveDueAt.toISOString(), deadlines.restoreDueAt.toISOString(), deadlines.resolveDueAt.toISOString(),
  ], ["2026-12-21T10:00:00.000Z", "2026-12-21T11:00:00.000Z", "2026-12-22T09:00:00.000Z", "2026-12-22T13:00:00.000Z", "2026-12-22T17:00:00.000Z"]);

  const now = new Date("2026-12-21T09:30:00Z");
  check("target states cover met, met late, on track, due soon and breached", [
    slaTargetStatus(new Date("2026-12-21T10:00:00Z"), new Date("2026-12-21T09:50:00Z"), now, 30).state,
    slaTargetStatus(new Date("2026-12-21T09:40:00Z"), new Date("2026-12-21T09:50:00Z"), now, 30).state,
    slaTargetStatus(new Date("2026-12-21T12:00:00Z"), null, now, 30).state,
    slaTargetStatus(new Date("2026-12-21T10:00:00Z"), null, now, 30).state,
    slaTargetStatus(new Date("2026-12-21T09:20:00Z"), null, now, 30).state,
  ], ["met", "met_late", "on_track", "due_soon", "breached"]);
  const snap = slaSnapshot(
    deadlines,
    { acknowledgedAt: new Date("2026-12-21T09:45:00Z"), acceptedAt: null, arrivedAt: null, restoredAt: null, resolvedAt: null },
    new Date("2026-12-21T10:30:00Z"), basePolicy.escalationMinutes
  );
  check("snapshot summarises overall state, due soon and breaches", [snap.overall, snap.dueSoon, snap.breached, snap.targets.map((t) => t.state)], ["due_soon", 1, 0, ["met", "due_soon", "on_track", "on_track", "on_track"]]);
  const late = slaSnapshot(deadlines, { acknowledgedAt: new Date("2026-12-21T10:30:00Z"), acceptedAt: new Date("2026-12-21T11:30:00Z"), arrivedAt: new Date("2026-12-22T10:00:00Z"), restoredAt: null, resolvedAt: null }, new Date("2026-12-22T10:30:00Z"), 30);
  check("late completion counts as a breach while open targets stay on track until due", [late.overall, late.breached, late.targets.map((t) => t.state)], ["breached", 3, ["met_late", "met_late", "met_late", "on_track", "on_track"]]);
}

console.log(`\n  ${passed} passed, ${failed} failed\n`);
if (failed) process.exit(1);
