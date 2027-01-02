"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { enforcePublicSubmissionRateLimit, RateLimitError } from "@/lib/rate-limit";
import { SITE_URL } from "@/lib/structured-data";
import { createReportSigningLink, signingTokenHash, submitCustomerSignature } from "./signing";
import { fieldServicesEnabled } from "./switch";

export type SigningLinkState = { url: string | null; error: string | null };
export type CustomerSignState = { error: string | null; ok: boolean };

export async function createReportSigningLinkAction(_previous: SigningLinkState, fd: FormData): Promise<SigningLinkState> {
  if (!fieldServicesEnabled()) return { url: null, error: "Field services is switched off." };
  const reportId = typeof fd.get("reportId") === "string" ? String(fd.get("reportId")).trim() : "";
  if (!z.uuid().safeParse(reportId).success) return { url: null, error: "That report could not be found." };
  const session = await getSession();
  if (!session) return { url: null, error: "Sign in again to create a signing link." };
  const result = await createReportSigningLink({ id: session.user.id, role: session.user.role }, reportId);
  if (!result.ok) return { url: null, error: result.reason };
  return { url: `${SITE_URL}/report-sign/${result.token}`, error: null };
}

export async function submitReportSignatureAction(_previous: CustomerSignState, fd: FormData): Promise<CustomerSignState> {
  if (!fieldServicesEnabled()) return { error: "Signing is not available at the moment.", ok: false };
  const token = typeof fd.get("token") === "string" ? String(fd.get("token")).trim() : "";
  try {
    await enforcePublicSubmissionRateLimit("report-sign", token ? signingTokenHash(token) : "missing", await headers(), { ipLimit: 12, emailLimit: 6, windowMs: 3_600_000 });
  } catch (error) {
    if (error instanceof RateLimitError) return { error: "Too many attempts. Please wait an hour and try again.", ok: false };
    throw error;
  }
  const signerName = typeof fd.get("signerName") === "string" ? String(fd.get("signerName")) : "";
  const signatureRaw = fd.get("signaturePng");
  const signaturePng = typeof signatureRaw === "string" && signatureRaw.trim() ? signatureRaw.trim().slice(0, 180_000) : null;
  const agreed = fd.get("agree") === "on";
  const result = await submitCustomerSignature(token, { signerName, signaturePng, agreed });
  return result.ok ? { error: null, ok: true } : { error: result.reason, ok: false };
}
