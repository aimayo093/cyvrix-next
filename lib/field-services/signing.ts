import "server-only";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";
import type { UserRole } from "@/generated/prisma";
import type { Verdict } from "./core";
import { signatureProblem } from "./report-forms-core";

export const SIGNING_LINK_DAYS = 7;
const TOKEN = /^[A-Za-z0-9_-]{40,120}$/;

export const signingTokenHash = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

export type SigningActor = { id: string; role: UserRole };

/** A staff member, or the approved engineer who submitted this report version (including a multi-engineer job). */
async function canCreateForReport(actor: SigningActor, report: { profileId: string | null; job: { id: string; engineerId: string | null } }): Promise<boolean> {
  if (canReviewEngineers(actor.role)) return true;
  if (actor.role !== "ENGINEER" || !report.profileId) return false;
  const profile = await prisma.engineerProfile.findUnique({ where: { userId: actor.id }, select: { id: true, status: true } });
  if (!profile || profile.status !== "approved" || profile.id !== report.profileId) return false;
  const assigned = await prisma.fieldJobAssignment.count({ where: { jobId: report.job.id, profileId: profile.id } });
  return assigned > 0 || report.job.engineerId === profile.id;
}

export async function createReportSigningLink(
  actor: SigningActor,
  reportId: string,
  now = new Date()
): Promise<{ ok: true; token: string; expiresAt: Date } | { ok: false; reason: string }> {
  const report = await prisma.fieldJobReport.findUnique({
    where: { id: reportId },
    select: {
      id: true, jobId: true, profileId: true, anonymisedAt: true,
      Job: { select: { id: true, engineerId: true, anonymisedAt: true } },
      SigningLink: { select: { signedAt: true } },
    },
  });
  if (!report || report.anonymisedAt || report.Job.anonymisedAt) return { ok: false, reason: "That report could not be found." };
  if (!(await canCreateForReport(actor, { profileId: report.profileId, job: report.Job }))) {
    return { ok: false, reason: "You cannot create a signing link for this report." };
  }
  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = signingTokenHash(token);
  const expiresAt = new Date(now.getTime() + SIGNING_LINK_DAYS * 86_400_000);
  const kind = actor.role === "ENGINEER" ? "engineer" : "staff";
  return prisma.$transaction(async (tx) => {
    // Serialise link creation and signing per report, so only one live link
    // exists and a report can never collect two customer signatures.
    await tx.$queryRaw`SELECT 1 FROM "public"."FieldJobReport" WHERE "id" = ${reportId} FOR UPDATE`;
    const fresh = await tx.fieldJobReport.findUnique({
      where: { id: reportId },
      select: { id: true, jobId: true, anonymisedAt: true, Job: { select: { anonymisedAt: true } }, SigningLink: { select: { signedAt: true } } },
    });
    if (!fresh || fresh.anonymisedAt || fresh.Job.anonymisedAt) return { ok: false as const, reason: "That report could not be found." };
    if (fresh.SigningLink.some((l) => l.signedAt !== null)) return { ok: false as const, reason: "This report has already been signed by the customer." };
    await tx.fieldReportSigningLink.updateMany({
      where: { reportId, signedAt: null, revokedAt: null, anonymisedAt: null },
      data: { revokedAt: now },
    });
    await tx.fieldReportSigningLink.create({
      data: {
        id: crypto.randomUUID(), reportId, jobId: fresh.jobId, tokenHash, expiresAt,
        createdById: actor.id, createdByKind: kind,
      },
    });
    await tx.auditLog.create({
      data: {
        id: crypto.randomUUID(), userId: actor.id, action: "field_signing.link_created", entityType: "FieldJobReport", entityId: reportId,
        metadata: { jobId: fresh.jobId, by: kind, expiresAt: expiresAt.toISOString() },
      },
    });
    return { ok: true as const, token, expiresAt };
  });
}

export async function getSigningLinkByToken(token: string) {
  if (!TOKEN.test(token)) return null;
  return prisma.fieldReportSigningLink.findFirst({
    where: { tokenHash: signingTokenHash(token) },
    include: {
      Report: {
        include: {
          Job: {
            select: {
              id: true, number: true, title: true, town: true, postcodeDistrict: true, startsAt: true,
              durationMinutes: true, engineerName: true, anonymisedAt: true,
            },
          },
        },
      },
    },
  });
}

export type PublicSigningLink = NonNullable<Awaited<ReturnType<typeof getSigningLinkByToken>>>;

/** Whether the public page may show or accept this link, and why not. */
export function signingLinkState(link: Pick<PublicSigningLink, "signedAt" | "revokedAt" | "expiresAt" | "anonymisedAt"> & { Report: { Job: { anonymisedAt: Date | null } } }, now = new Date()): "open" | "signed" | "closed" {
  if (link.anonymisedAt || link.Report.Job.anonymisedAt) return "closed";
  if (link.signedAt) return "signed";
  if (link.revokedAt || link.expiresAt.getTime() <= now.getTime()) return "closed";
  return "open";
}

export async function submitCustomerSignature(
  token: string,
  input: { signerName: string; signaturePng: string | null; agreed: boolean },
  now = new Date()
): Promise<Verdict> {
  if (!TOKEN.test(token)) return { ok: false, reason: "This signing link is not valid or has expired." };
  const name = input.signerName.replace(/[\u0000-\u001f\u007f<>]+/g, " ").replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 120) return { ok: false, reason: "Enter your full name as the person signing." };
  if (!input.agreed) return { ok: false, reason: "Tick the box to confirm you have read the report and agree to sign it." };
  if (!input.signaturePng) return { ok: false, reason: "Draw your signature in the box." };
  const png = input.signaturePng.trim();
  const problem = signatureProblem(name, png);
  if (problem) return { ok: false, reason: problem };
  return prisma.$transaction(async (tx): Promise<Verdict> => {
    const link = await tx.fieldReportSigningLink.findFirst({
      where: { tokenHash: signingTokenHash(token) },
      select: {
        id: true, reportId: true, jobId: true, signedAt: true, revokedAt: true, expiresAt: true, anonymisedAt: true,
        Report: { select: { version: true, anonymisedAt: true, Job: { select: { anonymisedAt: true } } } },
      },
    });
    if (!link || link.anonymisedAt || link.Report.anonymisedAt || link.Report.Job.anonymisedAt) {
      return { ok: false, reason: "This signing link is not valid or has expired." };
    }
    // The same report-row lock as link creation makes signing single-use even
    // when two links for one report are submitted at the same moment.
    await tx.$queryRaw`SELECT 1 FROM "public"."FieldJobReport" WHERE "id" = ${link.reportId} FOR UPDATE`;
    const fresh = await tx.fieldReportSigningLink.findUnique({
      where: { id: link.id },
      select: { signedAt: true, revokedAt: true, expiresAt: true, anonymisedAt: true },
    });
    if (!fresh || fresh.anonymisedAt) return { ok: false, reason: "This signing link is not valid or has expired." };
    if (fresh.signedAt) return { ok: false, reason: "This report has already been signed." };
    if (fresh.revokedAt || fresh.expiresAt.getTime() <= now.getTime()) {
      return { ok: false, reason: "This signing link is not valid or has expired." };
    }
    const signedOther = await tx.fieldReportSigningLink.count({ where: { reportId: link.reportId, signedAt: { not: null }, id: { not: link.id } } });
    if (signedOther > 0) return { ok: false, reason: "This report has already been signed." };
    const saved = await tx.fieldReportSigningLink.updateMany({
      where: { id: link.id, signedAt: null, revokedAt: null, anonymisedAt: null, expiresAt: { gt: now } },
      data: { signedAt: now, signerName: name, signaturePng: png },
    });
    if (saved.count === 0) return { ok: false, reason: "This signing link has already been used or has expired." };
    await tx.auditLog.create({
      data: {
        id: crypto.randomUUID(), userId: null, action: "field_signing.customer_signed", entityType: "FieldJobReport", entityId: link.reportId,
        metadata: { jobId: link.jobId, linkId: link.id, reportVersion: link.Report.version },
      },
    });
    return { ok: true };
  });
}
