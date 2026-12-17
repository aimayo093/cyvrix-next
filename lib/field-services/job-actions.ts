"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { enforceRateLimit, RateLimitError } from "@/lib/rate-limit";
import type { Verdict } from "./core";
import { withdrawExpense } from "./expenses";
import { acceptOffer, declineOffer, giveUpJob, moveJob, submitReport } from "./jobs";
import { jobStatusLabel, OUTCOMES, type Outcome, type ReportInput } from "./jobs-core";
import { drainQuietly } from "./outbox";
import { removeMyPhoto } from "./photos";
import { requireEngineer } from "./session";

/** What an engineer can do with a job. The service checks on every one that it is theirs and that the step is allowed. */

const JOBS = "/engineer-app/jobs";
const go = (path: string, status: "success" | "error", message: string): never =>
  redirect(`${path}?status=${status}&message=${encodeURIComponent(message)}`);
const text = (fd: FormData, key: string, max = 1000) => {
  const v = fd.get(key);
  return typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").trim().slice(0, max) : "";
};

/** What to tell someone pressing far too often, or null. */
async function tooMany(userId: string): Promise<string | null> {
  try {
    await enforceRateLimit(`engineer-job:${userId}`, { limit: 60, windowMs: 600_000 });
    return null;
  } catch (error) {
    if (error instanceof RateLimitError) return "That is a lot of changes at once. Wait a few minutes and try again.";
    throw error;
  }
}

async function onJob(fd: FormData, act: (userId: string, jobId: string) => Promise<Verdict>, message: string, gone = false) {
  const { user } = await requireEngineer();
  const id = text(fd, "jobId", 64);
  if (!z.uuid().safeParse(id).success) return go(JOBS, "error", "That job could not be found.");
  const path = `${JOBS}/${id}`;
  const wait = await tooMany(user.id);
  if (wait) return go(path, "error", wait);
  const result = await act(user.id, id);
  if (!result.ok) return go(path, "error", result.reason);
  after(drainQuietly);
  return go(gone ? JOBS : path, "success", message);
}

export async function acceptOfferAction(fd: FormData) {
  await onJob(fd, acceptOffer, "Accepted. The site details are below.");
}

export async function declineOfferAction(fd: FormData) {
  await onJob(fd, (userId, jobId) => declineOffer(userId, jobId, text(fd, "reason", 300)), "Offer declined. Thank you for telling us.", true);
}

export async function moveJobAction(fd: FormData) {
  const to = text(fd, "to", 40);
  await onJob(fd, (userId, jobId) => moveJob(userId, jobId, to, text(fd, "reason", 500)), `Recorded: ${jobStatusLabel(to).toLowerCase()}.`);
}

export async function giveUpJobAction(fd: FormData) {
  await onJob(fd, (userId, jobId) => giveUpJob(userId, jobId, text(fd, "reason", 500)), "You are no longer on that job. We will find someone else.", true);
}

export async function withdrawExpenseAction(fd: FormData) {
  await onJob(fd, (userId, jobId) => withdrawExpense(userId, jobId, text(fd, "expenseId", 64)), "Claim withdrawn. Any receipt has been deleted.");
}

const REPORT_FIELDS = ["outcome", "workDone", "findings", "equipment", "materials", "testing", "outstanding", "acknowledgedBy"] as const;
export type ReportState = { error: string | null; values: Record<string, string> };

/** Answers with what was typed, so a refusal never loses a report written on a phone. */
export async function submitReportAction(_previous: ReportState, fd: FormData): Promise<ReportState> {
  const { user } = await requireEngineer();
  const values: Record<string, string> = Object.fromEntries(REPORT_FIELDS.map((k) => [k, text(fd, k, k === "acknowledgedBy" ? 120 : 4000)]));
  const answers: Record<string, string> = {};
  for (const [key, value] of fd.entries()) {
    if (key.startsWith("field_") && typeof value === "string") {
      const fieldKey = key.slice(6);
      if (/^[a-z][a-z0-9_]{0,40}$/.test(fieldKey)) {
        const clean = text(fd, key, 4000);
        answers[fieldKey] = clean;
        values[key] = clean;
      }
    }
  }
  const signatureRaw = fd.get("signaturePng");
  const signaturePng = typeof signatureRaw === "string" && signatureRaw.trim() ? signatureRaw.trim().slice(0, 180_000) : null;
  const id = text(fd, "jobId", 64);
  if (!z.uuid().safeParse(id).success) return { error: "That job could not be found.", values };
  if (!Object.hasOwn(OUTCOMES, values.outcome)) return { error: "Choose how the job went.", values };
  const input: ReportInput = {
    outcome: values.outcome as Outcome,
    workDone: values.workDone,
    findings: values.findings || null,
    equipment: values.equipment || null,
    materials: values.materials || null,
    testing: values.testing || null,
    outstanding: values.outstanding || null,
    acknowledgedBy: values.acknowledgedBy || null,
    answers,
    signaturePng,
  };
  const wait = await tooMany(user.id);
  if (wait) return { error: wait, values };
  const result = await submitReport(user.id, id, input);
  if (!result.ok) return { error: result.reason, values };
  after(drainQuietly);
  redirect(`${JOBS}/${id}?status=success&message=${encodeURIComponent("Report sent. We will check it and email you.")}`);
}

/** Answers in place, so a half-written report on the same page is not disturbed. */
export async function removePhotoAction(jobId: string, photoId: string): Promise<{ error: string | null }> {
  const { user } = await requireEngineer();
  if (!z.uuid().safeParse(jobId).success || !z.uuid().safeParse(photoId).success) return { error: "That photo could not be found." };
  const wait = await tooMany(user.id);
  if (wait) return { error: wait };
  const result = await removeMyPhoto(user.id, jobId, photoId);
  return { error: result.ok ? null : result.reason };
}
