/**
 * Service-level rules with no database in them. Deadline arithmetic uses
 * business minutes in Europe/London, skipping non-working days, non-working
 * hours and configured holidays. Other time zones are refused in this build.
 */
import { londonParts, londonToUtc } from "./jobs-core";

export const SLA_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type SlaDay = (typeof SLA_DAYS)[number];

export type SlaCalendar = {
  timeZone: string;
  workingDays: string[];
  startTime: string;
  endTime: string;
  holidays: string[];
};

export type SlaPolicyInput = SlaCalendar & {
  name: string;
  serviceLevel: string | null;
  partnerOrganisationId: string | null;
  serviceCategory: string | null;
  country: string;
  acknowledgeMinutes: number;
  acceptMinutes: number;
  arriveMinutes: number;
  restoreMinutes: number;
  resolveMinutes: number;
  escalationMinutes: number;
  active: boolean;
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function slaPolicyProblems(p: SlaPolicyInput): string[] {
  const out: string[] = [];
  if (p.name.trim().length < 2 || p.name.trim().length > 120) out.push("Give the SLA policy a name of 2 to 120 characters.");
  if (!/^[A-Z]{2}$/.test(p.country.trim().toUpperCase())) out.push("Use a two-letter country code, for example GB.");
  if (p.timeZone !== "Europe/London") out.push("Only the Europe/London time zone is supported in this build.");
  if (p.workingDays.length === 0 || p.workingDays.some((d) => !(SLA_DAYS as readonly string[]).includes(d))) out.push("Choose at least one valid working day.");
  if (!TIME.test(p.startTime) || !TIME.test(p.endTime)) out.push("Enter working hours as HH:MM.");
  else if (p.startTime >= p.endTime) out.push("The working day must end after it starts.");
  for (const h of p.holidays) {
    if (!DATE.test(h) || Number.isNaN(new Date(`${h}T00:00:00Z`).getTime()) || new Date(`${h}T00:00:00Z`).toISOString().slice(0, 10) !== h) {
      out.push(`Holiday "${h}" is not a valid date. Use YYYY-MM-DD, one per line.`);
      break;
    }
  }
  for (const [label, value] of [
    ["Acknowledgement", p.acknowledgeMinutes], ["Acceptance", p.acceptMinutes], ["Arrival", p.arriveMinutes],
    ["Restoration", p.restoreMinutes], ["Resolution", p.resolveMinutes],
  ] as const) {
    if (!Number.isInteger(value) || value < 0 || value > 525_600) out.push(`${label} target must be between 0 and 525,600 minutes.`);
  }
  if (!Number.isInteger(p.escalationMinutes) || p.escalationMinutes < 0 || p.escalationMinutes > 10_080) out.push("The warning lead time must be between 0 and 10,080 minutes.");
  if (p.resolveMinutes < p.restoreMinutes || p.restoreMinutes < p.arriveMinutes) out.push("Targets must be in order: arrival, then restoration, then resolution.");
  return [...new Set(out)];
}

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const timeMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/**
 * Resolve a UK wall-clock date and time to a UTC instant. During the spring
 * clock change some local times do not exist (for example 01:30 on 28 March
 * 2027); a nonexistent opening/closing time is moved forward to the first
 * valid local minute after the skipped hour.
 */
function ukLocal(date: string, time: string): Date {
  const direct = londonToUtc(`${date}T${time}`);
  if (direct) return direct;
  const startMin = timeMinutes(time);
  for (let step = 1; step <= 180 && startMin + step < 24 * 60; step += 1) {
    const total = startMin + step;
    const candidate = `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
    const resolved = londonToUtc(`${date}T${candidate}`);
    if (resolved) return resolved;
  }
  return londonToUtc(`${date}T12:00`)!;
}

/**
 * Add whole business minutes to a moment in London. Business days and hours are
 * interpreted as wall-clock time on the UK day, including BST/GMT changes.
 */
export function addBusinessMinutes(start: Date, minutes: number, cal: SlaCalendar): Date {
  if (!Number.isInteger(minutes) || minutes <= 0) return new Date(start);
  let remaining = minutes;
  let cursor = new Date(start);
  const openMin = timeMinutes(cal.startTime);
  const closeMin = timeMinutes(cal.endTime);
  for (let guard = 0; guard < 5000 && remaining > 0; guard += 1) {
    const p = londonParts(cursor);
    if (!cal.workingDays.includes(p.day) || cal.holidays.includes(p.date)) {
      cursor = ukLocal(addDays(p.date, 1), cal.startTime);
      continue;
    }
    const open = ukLocal(p.date, cal.startTime);
    const close = ukLocal(p.date, cal.endTime);
    if (cursor < open) cursor = open;
    if (cursor >= close) {
      cursor = ukLocal(addDays(p.date, 1), cal.startTime);
      continue;
    }
    const currentMin = timeMinutes(p.time);
    if (currentMin < openMin) { cursor = open; continue; }
    if (currentMin >= closeMin) {
      cursor = ukLocal(addDays(p.date, 1), cal.startTime);
      continue;
    }
    const availableMs = close.getTime() - cursor.getTime();
    const needMs = remaining * 60_000;
    if (needMs <= availableMs) return new Date(cursor.getTime() + needMs);
    remaining -= Math.floor(availableMs / 60_000);
    cursor = ukLocal(addDays(p.date, 1), cal.startTime);
  }
  return cursor;
}

export type SlaDurations = Pick<SlaPolicyInput, "acknowledgeMinutes" | "acceptMinutes" | "arriveMinutes" | "restoreMinutes" | "resolveMinutes">;
export type SlaSnapshotFacts = SlaCalendar & SlaDurations & { escalationMinutes: number };

export type SlaDeadlines = {
  acknowledgeDueAt: Date;
  acceptDueAt: Date;
  arriveDueAt: Date;
  restoreDueAt: Date;
  resolveDueAt: Date;
};

export function slaDeadlines(job: { createdAt: Date; startsAt: Date }, policy: SlaSnapshotFacts): SlaDeadlines {
  return {
    acknowledgeDueAt: addBusinessMinutes(job.createdAt, policy.acknowledgeMinutes, policy),
    acceptDueAt: addBusinessMinutes(job.createdAt, policy.acceptMinutes, policy),
    arriveDueAt: addBusinessMinutes(job.startsAt, policy.arriveMinutes, policy),
    restoreDueAt: addBusinessMinutes(job.startsAt, policy.restoreMinutes, policy),
    resolveDueAt: addBusinessMinutes(job.startsAt, policy.resolveMinutes, policy),
  };
}

export type SlaMilestones = {
  acknowledgedAt: Date | null;
  acceptedAt: Date | null;
  arrivedAt: Date | null;
  restoredAt: Date | null;
  resolvedAt: Date | null;
};

export const SLA_TARGETS = [
  { key: "acknowledge", label: "Acknowledgement" },
  { key: "accept", label: "Engineer acceptance" },
  { key: "arrive", label: "Arrival" },
  { key: "restore", label: "Restoration" },
  { key: "resolve", label: "Resolution" },
] as const;
export type SlaTargetKey = (typeof SLA_TARGETS)[number]["key"];
export type SlaTargetState = "met" | "met_late" | "on_track" | "due_soon" | "breached";

export type SlaTargetStatus = {
  key: SlaTargetKey;
  label: string;
  dueAt: Date;
  metAt: Date | null;
  state: SlaTargetState;
  minutesLate: number;
  minutesLeft: number | null;
};

const minutesBetween = (a: Date, b: Date) => Math.floor((a.getTime() - b.getTime()) / 60_000);

export function slaTargetStatus(dueAt: Date, metAt: Date | null, now: Date, escalationMinutes: number): Pick<SlaTargetStatus, "state" | "minutesLate" | "minutesLeft"> {
  if (metAt) {
    if (metAt.getTime() > dueAt.getTime()) return { state: "met_late", minutesLate: Math.ceil((metAt.getTime() - dueAt.getTime()) / 60_000), minutesLeft: null };
    return { state: "met", minutesLate: 0, minutesLeft: null };
  }
  if (now.getTime() > dueAt.getTime()) return { state: "breached", minutesLate: minutesBetween(now, dueAt), minutesLeft: null };
  const minutesLeft = minutesBetween(dueAt, now);
  if (minutesLeft <= escalationMinutes) return { state: "due_soon", minutesLate: 0, minutesLeft };
  return { state: "on_track", minutesLate: 0, minutesLeft };
}

export type SlaOverall = "met" | "on_track" | "due_soon" | "breached";

export function slaSnapshot(
  deadlines: SlaDeadlines, milestones: SlaMilestones, now: Date, escalationMinutes: number
): { overall: SlaOverall; breached: number; dueSoon: number; targets: SlaTargetStatus[] } {
  const pairs: [SlaTargetKey, Date, Date | null][] = [
    ["acknowledge", deadlines.acknowledgeDueAt, milestones.acknowledgedAt],
    ["accept", deadlines.acceptDueAt, milestones.acceptedAt],
    ["arrive", deadlines.arriveDueAt, milestones.arrivedAt],
    ["restore", deadlines.restoreDueAt, milestones.restoredAt],
    ["resolve", deadlines.resolveDueAt, milestones.resolvedAt],
  ];
  const targets: SlaTargetStatus[] = pairs.map(([key, dueAt, metAt]) => {
    const label = SLA_TARGETS.find((t) => t.key === key)!.label;
    return { key, label, dueAt, metAt, ...slaTargetStatus(dueAt, metAt, now, escalationMinutes) };
  });
  const breached = targets.filter((t) => t.state === "breached" || t.state === "met_late").length;
  const dueSoon = targets.filter((t) => t.state === "due_soon").length;
  const overall: SlaOverall = targets.some((t) => t.state === "breached" || t.state === "met_late") ? "breached"
    : dueSoon > 0 ? "due_soon"
    : targets.every((t) => t.metAt) ? "met" : "on_track";
  return { overall, breached, dueSoon, targets };
}
