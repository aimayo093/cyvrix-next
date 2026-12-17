import "server-only";
import crypto from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { EXPENSE_RECEIPTS_BUCKET, removeDocument } from "@/lib/procurement/storage";
import { canReviewEngineers } from "@/lib/roles";
import type { Verdict } from "./core";
import { holder, manage, onJobIHeld, record, type Staff } from "./jobs";
import { expenseProblem, londonParts, MAX_OPEN_EXPENSES, type ExpenseInput, type JobStatus } from "./jobs-core";
import type { Picture } from "./photo-image";

/**
 * Costs an engineer claims back on a job. An administrator approves or refuses
 * each one; approving records it as owed, and the founder pays and records it
 * like any other amount (markPaid in jobs.ts). Nothing here pays anyone.
 *
 * Every function works under the lock on the job, so a claim cannot be
 * withdrawn and approved at the same time.
 */

type Tx = Prisma.TransactionClient;
const OK: Verdict = { ok: true };
const no = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

const TOO_MANY = `You have ${MAX_OPEN_EXPENSES} claims waiting on this job. We need to answer some of them first.`;
const problemWith = (input: ExpenseInput, hasReceipt: boolean, arranged: Date) => expenseProblem(input, hasReceipt, londonParts(new Date()).date, londonParts(arranged).date);
const tooMany = async (tx: Tx, jobId: string, profileId: string) => (await tx.fieldJobExpense.count({ where: { jobId, profileId, status: "claimed" } })) >= MAX_OPEN_EXPENSES;

/** Everything that can be known before the receipt is read and stored. claimExpense asks it all again. */
export const mayClaimExpense = (userId: string, jobId: string, id: string, input: ExpenseInput, hasReceipt: boolean) =>
  onJobIHeld(userId, jobId, async (tx, job, me) => {
    const problem = problemWith(input, hasReceipt, job.createdAt);
    if (problem) return no(problem);
    // One sent again is already among those waiting.
    if (await tx.fieldJobExpense.count({ where: { id } })) return OK;
    return (await tooMany(tx, jobId, me.id)) ? no(TOO_MANY) : OK;
  });

export type Receipt = Omit<Picture, "buffer"> & { storagePath: string };

/** Records a claim. `duplicate` means we already had it, so a file just stored for it is not needed. */
export async function claimExpense(userId: string, jobId: string, id: string, input: ExpenseInput, receipt: Receipt | null): Promise<Verdict & { duplicate?: boolean }> {
  let duplicate = false;
  const verdict = await onJobIHeld(userId, jobId, async (tx, job, me) => {
    const problem = problemWith(input, Boolean(receipt), job.createdAt);
    if (problem) return no(problem);
    const spentOn = new Date(`${input.spentOn}T00:00:00Z`);
    const noReceipt = receipt ? null : input.noReceipt;
    const before = await tx.fieldJobExpense.findUnique({ where: { id } });
    if (before) {
      // Sent again after a lost connection. If it was changed in between, the first one stands.
      const same =
        before.jobId === jobId && before.profileId === me.id && before.category === input.category && before.amountPence === input.amountPence &&
        before.spentOn.getTime() === spentOn.getTime() && before.description === input.description && before.noReceipt === noReceipt && before.sha256 === (receipt?.sha256 ?? null);
      if (!same) return no("We already have an earlier version of this claim. Reload the page, withdraw that one if it is wrong, and claim again.");
      duplicate = true;
      return OK;
    }
    if (await tooMany(tx, jobId, me.id)) return no(TOO_MANY);
    await tx.fieldJobExpense.create({
      data: { id, jobId, profileId: me.id, engineerName: me.User.name?.trim() || me.User.email, category: input.category, amountPence: input.amountPence, spentOn, description: input.description, noReceipt, ...receipt },
    });
    await record(tx, job, { kind: "expense_claimed", toStatus: job.status as JobStatus, by: "engineer", actorId: userId, engineer: me }, { expenseId: id });
    return OK;
  });
  return { ...verdict, duplicate };
}

/**
 * An engineer may take back a claim nobody has answered. The receipt goes
 * first: if it cannot be deleted the claim stays, rather than leaving a file
 * nobody would look for. Deleting one that has already gone counts as done.
 */
export const withdrawExpense = (userId: string, jobId: string, expenseId: string, remove = removeDocument) =>
  onJobIHeld(userId, jobId, async (tx, job, me) => {
    const claim = await tx.fieldJobExpense.findFirst({ where: { id: expenseId, jobId, profileId: me.id } });
    if (!claim) return no("That claim could not be found.");
    if (claim.status === "withdrawn") return OK;
    if (claim.status !== "claimed") return no("We have already answered that claim.");
    if (claim.storagePath && !(await remove(claim.storagePath, EXPENSE_RECEIPTS_BUCKET))) return no("The receipt could not be deleted just now. Please try again.");
    await tx.fieldJobExpense.update({ where: { id: claim.id }, data: { status: "withdrawn" } });
    await record(tx, job, { kind: "expense_withdrawn", toStatus: job.status as JobStatus, by: "engineer", actorId: userId, engineer: me }, { expenseId });
    return OK;
  });

/** Yes to the whole amount, or no with a reason. Never a different amount: the engineer can claim again. */
export const decideExpense = (staff: Staff, jobId: string, expenseId: string, approve: boolean, note: string) =>
  manage(staff, jobId, async (tx, job, now) => {
    const claim = await tx.fieldJobExpense.findFirst({ where: { id: expenseId, jobId } });
    if (!claim) return no("That claim could not be found.");
    if (claim.status === "withdrawn") return no("The engineer has withdrawn that claim.");
    if (claim.status !== "claimed" || !claim.profileId) return no("That claim has already been answered. Reload the page.");
    if (!approve && note.trim().length < 10) return no("Say why, in at least 10 characters. The engineer will see it.");
    const earningId = approve ? crypto.randomUUID() : null;
    if (earningId) {
      await tx.fieldJobEarning.create({
        data: { id: earningId, jobId, profileId: claim.profileId, engineerName: claim.engineerName, kind: "expense", payPence: claim.amountPence, createdById: staff.id },
      });
    }
    await tx.fieldJobExpense.update({
      where: { id: claim.id },
      data: { status: approve ? "approved" : "refused", reviewNote: note.trim() || null, reviewedById: staff.id, reviewedAt: now, earningId },
    });
    const engineer = await holder(tx, claim.profileId);
    await record(tx, job, { kind: approve ? "expense_approved" : "expense_refused", toStatus: job.status as JobStatus, by: "staff", actorId: staff.id, engineer }, { expenseId });
    return OK;
  });

/** Where a receipt is stored, if this person may see it: an administrator, or the approved engineer who claimed it. A withdrawn one has been deleted. */
export async function receiptPathFor(user: { id: string; role: Staff["role"] }, expenseId: string): Promise<string | null> {
  const claim = await prisma.fieldJobExpense.findUnique({
    where: { id: expenseId },
    select: { storagePath: true, status: true, Profile: { select: { userId: true, status: true } } },
  });
  if (!claim?.storagePath || claim.status === "withdrawn") return null;
  if (canReviewEngineers(user.role)) return claim.storagePath;
  return claim.Profile?.userId === user.id && claim.Profile.status === "approved" ? claim.storagePath : null;
}
