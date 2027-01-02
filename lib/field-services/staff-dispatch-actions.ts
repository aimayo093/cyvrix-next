"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { canReviewEngineers } from "@/lib/roles";
import { saveMatchingWeights } from "./matching";
import { drainQuietly } from "./outbox";
import { applySlaPolicy, saveSlaPolicy, setSlaPolicyActive } from "./sla";
import { saveSlaAlertRecipients, scanSlaAlerts } from "./sla-alerts";
import type { Staff } from "./jobs";

const HOME = "/admin/field-services";
const text = (fd: FormData, key: string, max = 2000) => {
  const v = fd.get(key);
  return typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim().slice(0, max) : "";
};
const go = (path: string, status: "success" | "error", message: string): never =>
  redirect(`${path}${path.includes("?") ? "&" : "?"}status=${status}&message=${encodeURIComponent(message)}`);

async function staffMember(): Promise<Staff> {
  const user = await requireAdmin();
  return { id: user.id, role: user.role };
}

export async function saveMatchingWeightsAction(fd: FormData) {
  const staff = await staffMember();
  const bp = (key: string) => {
    const raw = text(fd, key, 10);
    const n = Number(raw);
    return Number.isFinite(n) ? Math.round(n * 100) : NaN;
  };
  const result = await saveMatchingWeights(staff, {
    skillWeightBp: bp("skillWeight"), geographicWeightBp: bp("geographicWeight"), availabilityWeightBp: bp("availabilityWeight"),
    qualityWeightBp: bp("qualityWeight"), commercialWeightBp: bp("commercialWeight"),
  });
  if (!result.ok) return go(`${HOME}?tab=dispatch`, "error", result.reason);
  go(`${HOME}?tab=dispatch`, "success", "Matching weights saved.");
}

export async function saveSlaPolicyAction(fd: FormData) {
  const staff = await staffMember();
  const id = text(fd, "policyId", 64) || undefined;
  const minutes = (key: string) => Number(text(fd, key, 8));
  const holidays = text(fd, "holidays", 4000).split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
  const workingDays = fd.getAll("workingDays").filter((x): x is string => typeof x === "string");
  const result = await saveSlaPolicy(staff, {
    name: text(fd, "name", 120), serviceLevel: text(fd, "serviceLevel", 120) || null,
    partnerOrganisationId: text(fd, "partnerOrganisationId", 64) || null,
    serviceCategory: text(fd, "serviceCategory", 120) || null, country: text(fd, "country", 2) || "GB",
    timeZone: text(fd, "timeZone", 60) || "Europe/London", workingDays, startTime: text(fd, "startTime", 5) || "08:00",
    endTime: text(fd, "endTime", 5) || "18:00", holidays,
    acknowledgeMinutes: minutes("acknowledgeMinutes"), acceptMinutes: minutes("acceptMinutes"),
    arriveMinutes: minutes("arriveMinutes"), restoreMinutes: minutes("restoreMinutes"),
    resolveMinutes: minutes("resolveMinutes"), escalationMinutes: minutes("escalationMinutes"),
    active: ["on", "1", "yes"].includes(String(fd.get("active") ?? "")),
  }, id);
  if (!result.ok) return go(`${HOME}?tab=dispatch`, "error", result.reason);
  go(`${HOME}?tab=dispatch`, "success", "SLA policy saved.");
}

export async function setSlaPolicyActiveAction(fd: FormData) {
  const staff = await staffMember();
  const result = await setSlaPolicyActive(staff, text(fd, "policyId", 64), text(fd, "active", 5) === "yes");
  if (!result.ok) return go(`${HOME}?tab=dispatch`, "error", result.reason);
  go(`${HOME}?tab=dispatch`, "success", "SLA policy updated.");
}

export async function applySlaPolicyAction(fd: FormData) {
  const staff = await staffMember();
  const jobId = text(fd, "jobId", 64);
  const result = await applySlaPolicy(staff, jobId, text(fd, "policyId", 64));
  if (!result.ok) return go(`${HOME}/jobs/${jobId}`, "error", result.reason);
  go(`${HOME}/jobs/${jobId}`, "success", "SLA policy applied.");
}

export async function saveSlaAlertRecipientsAction(fd: FormData) {
  const staff = await staffMember();
  const ids = fd.getAll("recipient").filter((x): x is string => typeof x === "string");
  const result = await saveSlaAlertRecipients(staff, ids);
  if (!result.ok) return go(`${HOME}?tab=dispatch`, "error", result.reason);
  go(`${HOME}?tab=dispatch`, "success", ids.length ? "SLA alert recipients saved." : "SLA alert emails are off.");
}

export async function runSlaAlertCheckAction() {
  const staff = await staffMember();
  if (!canReviewEngineers(staff.role)) return go(`${HOME}?tab=dispatch`, "error", "Only an administrator can check SLA alerts.");
  let message: string;
  try {
    const result = await scanSlaAlerts();
    after(drainQuietly);
    message = `SLA alert check finished: ${result.queued} email${result.queued === 1 ? "" : "s"} queued across ${result.checked} job${result.checked === 1 ? "" : "s"}.`;
  } catch {
    return go(`${HOME}?tab=dispatch`, "error", "The SLA alert check could not run. Try again.");
  }
  go(`${HOME}?tab=dispatch`, "success", message);
}
