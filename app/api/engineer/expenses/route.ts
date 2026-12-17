import crypto from "node:crypto";
import { after, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { poundsToPence } from "@/lib/field-services/core";
import { claimExpense, mayClaimExpense, type Receipt } from "@/lib/field-services/expenses";
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "@/lib/field-services/jobs-core";
import { drainQuietly } from "@/lib/field-services/outbox";
import { preparePhoto } from "@/lib/field-services/photo-image";
import { fieldServicesEnabled } from "@/lib/field-services/switch";
import { prisma } from "@/lib/prisma";
import { EXPENSE_RECEIPTS_BUCKET, removeDocument, storeDocument } from "@/lib/procurement/storage";
import { enforceRateLimit, RateLimitError } from "@/lib/rate-limit";
import { rejectCrossOrigin } from "@/lib/same-origin";

/**
 * An engineer claims back one cost, with a photo of the receipt. The claim and
 * the receipt arrive together, so there is never a claim waiting for its
 * receipt. Only our own re-encoded copy of the picture is stored
 * (photo-image.ts); 4 MB stays below the hosting platform's request limit.
 */
const MAX_BYTES = 4 * 1024 * 1024;

export async function POST(req: Request) {
  if (!fieldServicesEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const crossOrigin = rejectCrossOrigin(req);
  if (crossOrigin) return crossOrigin;
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "You have been signed out. Sign in again, then send the claim." }, { status: 401 });
  if (session.user.role !== "ENGINEER") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const userId = session.user.id;
  const no = (error: string, status = 422) => NextResponse.json({ error }, { status });

  try {
    await enforceRateLimit(`engineer-expense:${userId}`, { limit: 40, windowMs: 3_600_000 });
  } catch (error) {
    if (error instanceof RateLimitError) return no("That is a lot of claims at once. Please wait a while and try again.", 429);
    throw error;
  }
  if (Number(req.headers.get("content-length")) > MAX_BYTES + 64 * 1024) return no("That photo is too large. Photos must be 4 MB or smaller.", 413);

  const data = await req.formData().catch(() => null);
  const text = (key: string, max: number) => {
    const v = data?.get(key);
    return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "";
  };
  const jobId = z.uuid().safeParse(text("jobId", 64));
  const id = z.uuid().safeParse(text("id", 64));
  if (!jobId.success || !id.success) return no("That job could not be found.", 404);
  const category = text("category", 20);
  if (!Object.hasOwn(EXPENSE_CATEGORIES, category)) return no("Choose what the cost was.");
  const amountPence = poundsToPence(text("amount", 12));
  if (typeof amountPence !== "number") return no("Enter what you spent, in pounds.");
  const input = { category: category as ExpenseCategory, amountPence, spentOn: text("spentOn", 10), description: text("description", 300), noReceipt: text("noReceipt", 300) || null };

  const file = data?.get("receipt");
  const hasReceipt = file instanceof File && file.size > 0;
  const may = await mayClaimExpense(userId, jobId.data, id.data, input, hasReceipt);
  if (!may.ok) return no(may.reason);

  let receipt: Receipt | null = null;
  /** Nothing may stay in the bucket without a record pointing at it. */
  const discard = async () => {
    if (receipt && !(await removeDocument(receipt.storagePath, EXPENSE_RECEIPTS_BUCKET))) {
      console.error("[field-services] orphaned upload", { bucket: EXPENSE_RECEIPTS_BUCKET, storagePath: receipt.storagePath });
    }
  };
  if (hasReceipt) {
    if (file.size > MAX_BYTES) return no("That photo is too large. Photos must be 4 MB or smaller.", 413);
    const picture = await preparePhoto(Buffer.from(await file.arrayBuffer()));
    if (!picture) return no("The receipt could not be read as a photo. Use a JPEG or PNG.");
    const { buffer, ...facts } = picture;
    const storagePath = `${jobId.data}/${crypto.randomUUID()}.jpg`;
    const stored = await storeDocument(storagePath, buffer, "image/jpeg", EXPENSE_RECEIPTS_BUCKET);
    if (!stored.ok) return no("The receipt could not be stored. Please try again.", 503);
    receipt = { ...facts, storagePath };
  }

  try {
    const result = await claimExpense(userId, jobId.data, id.data, input, receipt);
    if (!result.ok || result.duplicate) await discard();
    if (!result.ok) return no(result.reason);
  } catch (error) {
    // The commit may have succeeded even though the reply was lost. Look before deleting.
    const saved = await prisma.fieldJobExpense
      .findUnique({ where: { id: id.data }, select: { storagePath: true } })
      .then((row) => (row && row.storagePath === (receipt?.storagePath ?? null) ? "yes" : "no"))
      .catch(() => "unknown" as const);
    console.error("[field-services] expense record failed", { saved, storagePath: receipt?.storagePath ?? null, error: error instanceof Error ? error.name : "error" });
    if (saved === "no") await discard();
    if (saved !== "yes") return no("The claim could not be saved. Please try again.", 503);
  }
  after(drainQuietly);
  return NextResponse.json({ ok: true });
}
