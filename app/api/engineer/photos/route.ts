import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { PHOTO_STAGES, type PhotoStage } from "@/lib/field-services/jobs-core";
import { preparePhoto } from "@/lib/field-services/photo-image";
import { addPhoto, mayAddPhoto } from "@/lib/field-services/photos";
import { fieldServicesEnabled } from "@/lib/field-services/switch";
import { prisma } from "@/lib/prisma";
import { JOB_PHOTOS_BUCKET, removeDocument, storeDocument } from "@/lib/procurement/storage";
import { enforceRateLimit, RateLimitError } from "@/lib/rate-limit";
import { rejectCrossOrigin } from "@/lib/same-origin";

/**
 * An engineer adds one photo to the job they hold. The app shrinks pictures
 * before sending them; 4 MB stays below the hosting platform's request limit.
 * Only our own re-encoded copy is stored (photo-image.ts).
 */
const MAX_BYTES = 4 * 1024 * 1024;

export async function POST(req: Request) {
  if (!fieldServicesEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const crossOrigin = rejectCrossOrigin(req);
  if (crossOrigin) return crossOrigin;
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "You have been signed out. Sign in again, then add the photo." }, { status: 401 });
  if (session.user.role !== "ENGINEER") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const userId = session.user.id;
  const no = (error: string, status = 422) => NextResponse.json({ error }, { status });

  try {
    await enforceRateLimit(`engineer-photo:${userId}`, { limit: 120, windowMs: 3_600_000 });
  } catch (error) {
    if (error instanceof RateLimitError) return no("That is a lot of photos at once. Please wait a while and try again.", 429);
    throw error;
  }
  if (Number(req.headers.get("content-length")) > MAX_BYTES + 64 * 1024) return no("That photo is too large. Photos must be 4 MB or smaller.", 413);

  const data = await req.formData().catch(() => null);
  const jobId = z.uuid().safeParse(data?.get("jobId"));
  if (!jobId.success) return no("That job could not be found.", 404);
  const may = await mayAddPhoto(userId, jobId.data);
  if (!may.ok) return no(may.reason);

  const file = data?.get("file");
  const stage = data?.get("stage");
  const rawNote = data?.get("note");
  if (!(file instanceof File) || file.size === 0) return no("Choose a photo.");
  if (file.size > MAX_BYTES) return no("That photo is too large. Photos must be 4 MB or smaller.", 413);
  if (typeof stage !== "string" || !Object.hasOwn(PHOTO_STAGES, stage)) return no("Choose what the photo shows.");
  const note = typeof rawNote === "string" ? rawNote.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 200) || null : null;

  const picture = await preparePhoto(Buffer.from(await file.arrayBuffer()));
  if (!picture) return no("That file could not be read as a photo. Use a JPEG or PNG.");

  const { buffer, ...facts } = picture;
  const id = crypto.randomUUID();
  const storagePath = `${jobId.data}/${id}.jpg`;
  const stored = await storeDocument(storagePath, buffer, "image/jpeg", JOB_PHOTOS_BUCKET);
  if (!stored.ok) return no("The photo could not be stored. Please try again.", 503);

  /** Nothing may stay in the bucket without a record pointing at it. */
  const discard = async () => {
    if (!(await removeDocument(storagePath, JOB_PHOTOS_BUCKET))) console.error("[field-services] orphaned upload", { bucket: JOB_PHOTOS_BUCKET, storagePath });
  };
  try {
    const result = await addPhoto(userId, jobId.data, { ...facts, id, storagePath, stage: stage as PhotoStage, note });
    if (!result.ok || result.duplicate) await discard();
    if (!result.ok) return no(result.reason);
  } catch (error) {
    // The commit may have succeeded even though the reply was lost. Look before deleting.
    const saved = await prisma.fieldJobPhoto
      .findUnique({ where: { id }, select: { id: true } })
      .then((row) => (row ? "yes" : "no"))
      .catch(() => "unknown" as const);
    console.error("[field-services] photo record failed", { saved, storagePath, error: error instanceof Error ? error.name : "error" });
    if (saved === "no") await discard();
    if (saved !== "yes") return no("The photo could not be saved. Please try again.", 503);
  }
  return NextResponse.json({ ok: true });
}
