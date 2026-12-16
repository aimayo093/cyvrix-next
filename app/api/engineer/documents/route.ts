import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { scanDocument } from "@/lib/document-scan";
import { canEditApplication, DOCUMENT_KINDS, type DocumentKindKey } from "@/lib/field-services/core";
import { recordDocument } from "@/lib/field-services/service";
import { fieldServicesEnabled } from "@/lib/field-services/switch";
import { prisma } from "@/lib/prisma";
import { ENGINEER_DOCUMENTS_BUCKET, removeDocument, storeDocument } from "@/lib/procurement/storage";
import { enforceRateLimit, RateLimitError } from "@/lib/rate-limit";
import { rejectCrossOrigin } from "@/lib/same-origin";

/**
 * An engineer uploads a CV or certificate to the private engineer bucket.
 *
 * Scanned first and stored only if accepted. Capped at 4 MB, below the hosting
 * platform's request limit. Uploading never verifies anything: a person reviews
 * each document in the admin.
 */
const MAX_BYTES = 4 * 1024 * 1024;
const PAGE = "/engineer-app/application/documents";

const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
  odt: "application/vnd.oasis.opendocument.text",
  rtf: "application/rtf",
  txt: "text/plain",
};

const expiry = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => {
    const t = new Date(`${d}T00:00:00Z`);
    return !Number.isNaN(t.getTime()) && t.toISOString().startsWith(d);
  });

export async function POST(req: Request) {
  if (!fieldServicesEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const crossOrigin = rejectCrossOrigin(req);
  if (crossOrigin) return crossOrigin;
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  if (session.user.role !== "ENGINEER") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const back = (status: "success" | "error", message: string) =>
    NextResponse.redirect(new URL(`${PAGE}?status=${status}&message=${encodeURIComponent(message)}`, req.url), 303);

  try {
    await enforceRateLimit(`engineer-upload:${session.user.id}`, { limit: 30, windowMs: 3_600_000 });
  } catch (error) {
    if (error instanceof RateLimitError) return back("error", "Too many uploads. Please wait a while and try again.");
    throw error;
  }
  // Refused before the file is read or stored, and again under the record's lock.
  const profile = await prisma.engineerProfile.findUnique({ where: { userId: session.user.id }, select: { id: true, status: true } });
  if (!profile || !canEditApplication(profile.status)) return back("error", "Documents cannot be changed at the moment.");

  const data = await req.formData().catch(() => null);
  const file = data?.get("file");
  const kind = data?.get("kind");
  if (!(file instanceof File) || file.size === 0) return back("error", "Choose a file to upload.");
  if (file.size > MAX_BYTES) return back("error", "Files must be 4 MB or smaller.");
  if (typeof kind !== "string" || !Object.hasOwn(DOCUMENT_KINDS, kind)) return back("error", "Choose what kind of document this is.");
  const rawExpiry = data?.get("expiresOn");
  const expiresOn = typeof rawExpiry === "string" && rawExpiry ? expiry.safeParse(rawExpiry) : null;
  if (expiresOn && !expiresOn.success) return back("error", "That expiry date does not exist.");

  const buffer = Buffer.from(await file.arrayBuffer());
  const verdict = await scanDocument({ buffer, filename: file.name });
  if (!verdict.accepted || !verdict.kind) return back("error", `Not stored: ${verdict.reasons[0] ?? "the file was not recognised as a document."}`);

  const id = crypto.randomUUID();
  const storagePath = `${profile.id}/${id}.${verdict.kind}`;
  const filename = file.name.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || `document.${verdict.kind}`;
  const stored = await storeDocument(storagePath, buffer, CONTENT_TYPES[verdict.kind], ENGINEER_DOCUMENTS_BUCKET);
  if (!stored.ok) return back("error", stored.reason);

  /** Nothing may stay in the bucket without a record pointing at it. */
  const discard = async () => {
    if (!(await removeDocument(storagePath, ENGINEER_DOCUMENTS_BUCKET))) console.error("[field-services] orphaned upload", { storagePath });
  };
  try {
    const result = await recordDocument(session.user.id, {
      id,
      kind: kind as DocumentKindKey,
      filename,
      storagePath,
      sha256: verdict.sha256,
      sizeBytes: verdict.sizeBytes,
      scan: { kind: verdict.kind, notes: verdict.notes, externallyScanned: verdict.externallyScanned },
      expiresOn: expiresOn ? new Date(`${expiresOn.data}T00:00:00Z`) : null,
    });
    if (!result.ok) {
      await discard();
      return back("error", result.reason);
    }
  } catch (error) {
    // The commit may have succeeded even though the reply was lost. Look before deleting.
    const saved = await prisma.engineerDocument
      .findUnique({ where: { id }, select: { id: true } })
      .then((row) => (row ? "yes" : "no"))
      .catch(() => "unknown" as const);
    console.error("[field-services] document record failed", { saved, storagePath, error: error instanceof Error ? error.name : "error" });
    if (saved === "no") await discard();
    if (saved !== "yes") return back("error", "The document could not be saved. Please try again.");
  }
  return back("success", "Uploaded. We will review it with your application.");
}
