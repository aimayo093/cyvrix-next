"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { ENGAGEMENT_CLASSES, INTERVIEW_MODES, STATUS_LABEL, type EngineerStatus, type Verdict } from "./core";
import { londonToUtc } from "./jobs-core";
import { drainQuietly } from "./outbox";
import {
  addCatalogueSkill,
  cancelInterview,
  changeStatus,
  checkCertification,
  checkReference,
  completeInterview,
  proposeInterview,
  recordEngagementClass,
  resendEmail,
  reviewDocument,
  setCatalogueSkillActive,
  verifySkill,
} from "./service";
import { fieldServicesEnabled } from "./switch";

/** Review actions for administrators. The service checks the role again on every one. */

const HOME = "/admin/field-services";
const go = (path: string, status: "success" | "error", message: string): never =>
  redirect(`${path}${path.includes("?") ? "&" : "?"}status=${status}&message=${encodeURIComponent(message)}`);
const text = (fd: FormData, key: string, max = 2000) => {
  const v = fd.get(key);
  return typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[<>]/g, "").trim().slice(0, max) : "";
};

async function reviewer() {
  const user = await requireAdmin();
  return { id: user.id, role: user.role };
}

/** The record a form belongs to, checked so a bad id cannot end up in a redirect. */
function recordPath(fd: FormData): { id: string; path: string } {
  const id = text(fd, "profileId", 64);
  if (!z.uuid().safeParse(id).success) return go(HOME, "error", "That engineer record could not be found.");
  return { id, path: `${HOME}/${id}` };
}

const done = (path: string, result: Verdict, message: string): never => go(path, result.ok ? "success" : "error", result.ok ? message : result.reason);

export async function changeStatusAction(fd: FormData) {
  const who = await reviewer();
  const { id, path } = recordPath(fd);
  const to = text(fd, "to", 40);
  const result = await changeStatus(who, id, to, text(fd, "reason") || null, text(fd, "internalNote") || null);
  if (result.ok) after(drainQuietly);
  done(path, result, `Status changed to ${STATUS_LABEL[to as EngineerStatus] ?? to}.`);
}

export async function recordEngagementClassAction(fd: FormData) {
  const who = await reviewer();
  const { id, path } = recordPath(fd);
  const value = text(fd, "engagementClass", 40);
  if (!Object.hasOwn(ENGAGEMENT_CLASSES, value)) return go(path, "error", "Choose a classification.");
  done(path, await recordEngagementClass(who, id, value, text(fd, "note")), "Engagement classification recorded.");
}

export async function verifySkillAction(fd: FormData) {
  const who = await reviewer();
  const { id, path } = recordPath(fd);
  const verified = text(fd, "verified", 5) === "true";
  done(`${path}`, await verifySkill(who, id, text(fd, "skillRowId", 64), verified, text(fd, "how", 300)), verified ? "Skill verified." : "Verification removed.");
}

export async function checkCertificationAction(fd: FormData) {
  const who = await reviewer();
  const { id, path } = recordPath(fd);
  const status = text(fd, "result", 20) === "verified" ? "verified" : "not_verified";
  done(path, await checkCertification(who, id, text(fd, "certificationId", 64), status, text(fd, "how", 300)), "Certification check recorded.");
}

export async function checkReferenceAction(fd: FormData) {
  const who = await reviewer();
  const { id, path } = recordPath(fd);
  const status = text(fd, "result", 20) === "verified" ? "verified" : "not_verified";
  done(path, await checkReference(who, id, text(fd, "referenceId", 64), status, text(fd, "how", 300)), "Reference check recorded.");
}

export async function proposeInterviewAction(fd: FormData) {
  const who = await reviewer();
  const { id, path } = recordPath(fd);
  const startsAt = londonToUtc(text(fd, "startsAt", 40));
  if (!startsAt) return go(path, "error", "Enter a valid interview date and time.");
  const durationMinutes = Number(text(fd, "durationMinutes", 10) || 30);
  const mode = text(fd, "mode", 20);
  if (!Object.hasOwn(INTERVIEW_MODES, mode)) return go(path, "error", "Choose phone, video or in person.");
  const result = await proposeInterview(who, id, {
    startsAt,
    durationMinutes,
    mode,
    details: text(fd, "details", 500) || null,
  });
  if (result.ok) after(drainQuietly);
  done(path, result, "Interview time proposed.");
}

export async function cancelInterviewAction(fd: FormData) {
  const who = await reviewer();
  const { id, path } = recordPath(fd);
  const result = await cancelInterview(who, id, text(fd, "interviewId", 64), text(fd, "reason", 500) || null);
  if (result.ok) after(drainQuietly);
  done(path, result, "Interview cancelled.");
}

export async function completeInterviewAction(fd: FormData) {
  const who = await reviewer();
  const { id, path } = recordPath(fd);
  done(path, await completeInterview(who, id, text(fd, "interviewId", 64), text(fd, "note", 500)), "Interview marked complete.");
}

export async function reviewDocumentAction(fd: FormData) {
  const who = await reviewer();
  const { id, path } = recordPath(fd);
  const status = text(fd, "result", 20) === "accepted" ? "accepted" : "rejected";
  done(path, await reviewDocument(who, id, text(fd, "documentId", 64), status, text(fd, "note", 500) || null), "Document review recorded.");
}

export async function resendEmailAction(fd: FormData) {
  const who = await reviewer();
  const { path } = recordPath(fd);
  const result = await resendEmail(who, text(fd, "outboxId", 64));
  if (result.ok) after(drainQuietly);
  done(path, result, fieldServicesEnabled() ? "The email is being sent again." : "The email will go once field services is switched on.");
}

export async function addSkillAction(fd: FormData) {
  const who = await reviewer();
  const name = text(fd, "name", 80);
  const category = text(fd, "category", 60);
  const path = `${HOME}?tab=skills`;
  if (name.length < 2 || category.length < 2) return go(path, "error", "Give the skill a name and a category.");
  done(path, await addCatalogueSkill(who, name, category), "Skill added.");
}

export async function setSkillActiveAction(fd: FormData) {
  const who = await reviewer();
  const active = text(fd, "active", 5) === "true";
  done(`${HOME}?tab=skills`, await setCatalogueSkillActive(who, text(fd, "id", 64), active), active ? "Skill offered again." : "Skill retired. Engineers who have it keep it.");
}
