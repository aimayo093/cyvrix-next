"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { normalisePhone, postcodeDistrict, poundsToPence, type Verdict } from "./core";
import { decideExpense } from "./expenses";
import { cancelJob, createJob, markPaid, offerJob, releaseJob, reviewReport, undoPaid, updateJob, updateSite, withdrawOffers, type JobInput, type Staff } from "./jobs";
import { londonToUtc } from "./jobs-core";
import { drainQuietly } from "./outbox";
import { createJobFromWorkOrder } from "./partners";
import { removePhoto } from "./photos";

/** Job actions for administrators. The service checks the role again on every one. */

const HOME = "/admin/field-services";
const JOBS = `${HOME}/jobs`;
const go = (path: string, status: "success" | "error", message: string): never =>
  redirect(`${path}${path.includes("?") ? "&" : "?"}status=${status}&message=${encodeURIComponent(message)}`);
const text = (fd: FormData, key: string, max = 2000) => {
  const v = fd.get(key);
  return typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").trim().slice(0, max) : "";
};
const isId = (id: string) => z.uuid().safeParse(id).success;

async function staffMember(): Promise<Staff> {
  const user = await requireAdmin();
  return { id: user.id, role: user.role };
}

/** "0" is an answer here, unlike a rate of pay. */
const pence = (raw: string) => (/^£?\s*0+(\.0{1,2})?$/.test(raw) ? 0 : poundsToPence(raw));

// ── The job form ───────────────────────────────────────────────────────────

const JOB_FIELDS = [
  "title", "description", "requirements", "terms", "town", "postcode", "startsAt", "hours", "minutes", "pay", "travel", "engineersRequired",
  "customerName", "siteAddress", "contactName", "contactPhone", "instructions", "internalNote",
] as const;
export type JobFormValues = Partial<Record<(typeof JOB_FIELDS)[number], string>> & { skillIds?: string[] };
export type JobFormState = { error: string | null; values: JobFormValues };

function readJob(v: Record<(typeof JOB_FIELDS)[number], string>, skillIds: string[]): JobInput | string {
  if (v.title.length < 5) return "Give the job a title.";
  if (v.description.length < 20) return "Describe the work in at least 20 characters, so an engineer can decide.";
  if (v.terms.length < 10) return "Say how expenses and cancellation work for this job.";
  if (v.town.length < 2) return "Enter the town.";
  const district = postcodeDistrict(v.postcode);
  if (!district) return "Enter the first half of the postcode, for example SA11.";
  const startsAt = londonToUtc(v.startsAt);
  if (!startsAt) return "Enter the date and time it starts.";
  if (startsAt <= new Date()) return "The start time must be in the future.";
  const durationMinutes = Number(v.hours || 0) * 60 + Number(v.minutes || 0);
  if (!Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 1440) return "Enter how long it should take, from 15 minutes to 24 hours.";
  const payPence = poundsToPence(v.pay);
  if (payPence === null || payPence === "invalid") return "Enter what the engineer is paid, in pounds.";
  const travelPence = v.travel ? pence(v.travel) : 0;
  if (travelPence === null || travelPence === "invalid") return "Enter the travel allowance in pounds, or leave it blank.";
  if (v.customerName.length < 2) return "Enter the customer.";
  if (v.siteAddress.length < 8) return "Enter the full site address.";
  const contactPhone = v.contactPhone ? normalisePhone(v.contactPhone) : null;
  if (v.contactPhone && !contactPhone) return "Check the site contact's phone number.";
  const engineersRequired = v.engineersRequired.trim() ? Number(v.engineersRequired) : Number.NaN;
  if (!Number.isInteger(engineersRequired) || engineersRequired < 1 || engineersRequired > 20) return "Enter how many engineers the job needs, between 1 and 20.";
  return {
    title: v.title, description: v.description, requirements: v.requirements || null, terms: v.terms, town: v.town, postcodeDistrict: district, startsAt, durationMinutes,
    payPence, travelPence, customerName: v.customerName, siteAddress: v.siteAddress, contactName: v.contactName || null, contactPhone,
    instructions: v.instructions || null, internalNote: v.internalNote || null, skillIds, engineersRequired,
  };
}

/** Creates or changes a job. A refusal answers with what was typed, so nothing is lost. */
export async function saveJobAction(_previous: JobFormState, fd: FormData): Promise<JobFormState> {
  const staff = await staffMember();
  const values = Object.fromEntries(JOB_FIELDS.map((k) => [k, text(fd, k, ["title", "town", "customerName", "contactName"].includes(k) ? 120 : 4000)])) as Record<(typeof JOB_FIELDS)[number], string>;
  const skillIds = fd.getAll("skillIds").filter((x): x is string => typeof x === "string" && isId(x));
  const refuse = (error: string): JobFormState => ({ error, values: { ...values, skillIds } });
  const input = readJob(values, skillIds);
  if (typeof input === "string") return refuse(input);

  const id = text(fd, "jobId", 64);
  if (id) {
    if (!isId(id)) return refuse("That job could not be found.");
    const result = await updateJob(staff, id, input);
    if (!result.ok) return refuse(result.reason);
    return go(`${JOBS}/${id}`, "success", "Job saved.");
  }
  const workOrderId = text(fd, "workOrderId", 64);
  if (workOrderId) {
    if (!isId(workOrderId)) return refuse("That partner work order could not be found.");
    const made = await createJobFromWorkOrder(staff, workOrderId, input);
    if (!made.ok) return refuse(made.reason);
    return go(`${JOBS}/${made.id}`, "success", "Job created from the partner work order, with its commercial details saved.");
  }
  const made = await createJob(staff, input);
  if (!made.ok) return refuse(made.reason);
  return go(`${JOBS}/${made.id}`, "success", "Job created. Now choose who to offer it to.");
}

// ── Everything else ────────────────────────────────────────────────────────

async function onJob(fd: FormData, act: (staff: Staff, jobId: string) => Promise<Verdict>, message: string) {
  const staff = await staffMember();
  const id = text(fd, "jobId", 64);
  if (!isId(id)) return go(`${HOME}?tab=jobs`, "error", "That job could not be found.");
  const result = await act(staff, id);
  if (result.ok) after(drainQuietly);
  return go(`${JOBS}/${id}`, result.ok ? "success" : "error", result.ok ? message : result.reason);
}

export async function updateSiteAction(fd: FormData) {
  const rawPhone = text(fd, "contactPhone", 40);
  const contactPhone = rawPhone ? normalisePhone(rawPhone) : null;
  const siteAddress = text(fd, "siteAddress");
  await onJob(
    fd,
    async (staff, id) => {
      if (siteAddress.length < 8) return { ok: false, reason: "Enter the full site address." };
      if (rawPhone && !contactPhone) return { ok: false, reason: "Check the site contact's phone number." };
      return updateSite(staff, id, { siteAddress, contactName: text(fd, "contactName", 120) || null, contactPhone, instructions: text(fd, "instructions", 4000) || null, internalNote: text(fd, "internalNote", 4000) || null });
    },
    "Site details saved."
  );
}

export async function offerJobAction(fd: FormData) {
  const chosen = fd.getAll("profileIds").filter((x): x is string => typeof x === "string" && isId(x));
  await onJob(fd, (staff, id) => offerJob(staff, id, chosen, Number(text(fd, "hours", 4))), `Offered to ${chosen.length === 1 ? "one engineer" : `${chosen.length} engineers`}.`);
}

export async function withdrawOffersAction(fd: FormData) {
  await onJob(fd, withdrawOffers, "Offers withdrawn. You can change the job now.");
}

/** Takes a job back from its engineer, or cancels it. Both ask what the engineer is still owed. */
export async function endJobAction(fd: FormData) {
  const owed = fd.has("owed") ? pence(text(fd, "owed", 20)) : undefined;
  const reason = text(fd, "reason");
  const cancel = text(fd, "how", 10) === "cancel";
  await onJob(
    fd,
    async (staff, id) => {
      if (owed !== undefined && typeof owed !== "number") return { ok: false, reason: "Enter the amount owed to the engineer, or 0." };
      return cancel ? cancelJob(staff, id, reason, owed ?? null, text(fd, "holderId", 64)) : releaseJob(staff, id, reason, owed ?? null, text(fd, "holderId", 64));
    },
    cancel ? "Job cancelled." : "The engineer is off the job. You can offer it to someone else."
  );
}

export async function reviewReportAction(fd: FormData) {
  const approve = text(fd, "result", 10) === "approve";
  await onJob(
    fd,
    (staff, id) => reviewReport(staff, id, text(fd, "reportId", 64), approve, text(fd, "note")),
    approve ? "Report approved. What the engineer is owed is now under Earnings." : "Sent back to the engineer."
  );
}

export async function removeJobPhotoAction(fd: FormData) {
  await onJob(fd, (staff, id) => removePhoto(staff, id, text(fd, "photoId", 64), text(fd, "reason", 300)), "Photo removed. The file has been deleted.");
}

export async function decideExpenseAction(fd: FormData) {
  const approve = text(fd, "result", 10) === "approve";
  await onJob(
    fd,
    (staff, id) => decideExpense(staff, id, text(fd, "expenseId", 64), approve, text(fd, "note", 1000)),
    approve ? "Expense approved. It is now under Earnings as owed." : "Expense not approved. The engineer has been told."
  );
}

async function onEarning(fd: FormData, act: (staff: Staff, id: string) => Promise<Verdict>, message: string) {
  const staff = await staffMember();
  const result = await act(staff, text(fd, "earningId", 64));
  if (result.ok) after(drainQuietly);
  return go(`${HOME}?tab=earnings`, result.ok ? "success" : "error", result.ok ? message : result.reason);
}

export async function markPaidAction(fd: FormData) {
  await onEarning(fd, (staff, id) => markPaid(staff, id, text(fd, "paidOn", 10), text(fd, "reference", 60)), "Payment recorded.");
}

export async function undoPaidAction(fd: FormData) {
  await onEarning(fd, (staff, id) => undoPaid(staff, id, text(fd, "reason", 300)), "Put back to owed.");
}
