import "server-only";
import crypto from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { JOB_PHOTOS_BUCKET, removeDocument } from "@/lib/procurement/storage";
import { canReviewEngineers } from "@/lib/roles";
import type { Verdict } from "./core";
import { manage, onMyJob, type Staff } from "./jobs";
import { HELD_STATUSES, MAX_PHOTOS, PHOTO_STATUSES, type PhotoStage } from "./jobs-core";
import type { Picture } from "./photo-image";

/**
 * Photos of the work. An engineer adds them during the visit; sending the
 * report makes them part of it (submitReport in jobs.ts), and from then on only
 * an administrator can remove one, with a reason.
 */

const OK: Verdict = { ok: true };
const no = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const CLOSED = no("Photos can be added from when you reach the site until you send the report.");

const audit = (tx: Prisma.TransactionClient, userId: string, action: string, jobId: string, metadata: Record<string, string | boolean>) =>
  tx.auditLog.create({ data: { id: crypto.randomUUID(), userId, action: `field_job.${action}`, entityType: "FieldJob", entityId: jobId, metadata } });

/**
 * Asked before a file is read or stored; addPhoto asks again. The limit waits
 * until then, because the last photo sent twice is not one too many.
 */
export const mayAddPhoto = (userId: string, jobId: string) => onMyJob(userId, jobId, async (_tx, job) => (PHOTO_STATUSES.includes(job.status) ? OK : CLOSED));

export type PhotoInput = Omit<Picture, "buffer"> & { id: string; storagePath: string; stage: PhotoStage; note: string | null };

/** Records a stored photo. `duplicate` means we already had this picture, so the new file is not needed. */
export async function addPhoto(userId: string, jobId: string, photo: PhotoInput): Promise<Verdict & { duplicate?: boolean }> {
  let duplicate = false;
  const verdict = await onMyJob(userId, jobId, async (tx, job, me) => {
    if (!PHOTO_STATUSES.includes(job.status)) return CLOSED;
    // Sent again after a lost connection, or chosen twice.
    if (await tx.fieldJobPhoto.findFirst({ where: { jobId, profileId: me.id, sha256: photo.sha256, removedAt: null }, select: { id: true } })) {
      duplicate = true;
      return OK;
    }
    const waiting = await tx.fieldJobPhoto.count({ where: { jobId, profileId: me.id, reportId: null, removedAt: null } });
    if (waiting >= MAX_PHOTOS) return no(`You can send up to ${MAX_PHOTOS} photos with a report. Remove one first.`);
    await tx.fieldJobPhoto.create({ data: { ...photo, jobId, profileId: me.id, engineerName: job.engineerName ?? "" } });
    await audit(tx, userId, "photo_added", jobId, { photoId: photo.id });
    return OK;
  });
  return { ...verdict, duplicate };
}

/**
 * The file goes first, inside the transaction: if it cannot be deleted the photo
 * stays on the record, rather than leaving a file that nothing points at. If
 * the record then fails to save, removing it again finishes the job: deleting a
 * file that has already gone counts as done.
 */
async function drop(tx: Prisma.TransactionClient, photo: { id: string; storagePath: string }, by: string, reason: string | null, remove: typeof removeDocument): Promise<Verdict> {
  if (!(await remove(photo.storagePath, JOB_PHOTOS_BUCKET))) return no("The photo could not be deleted just now. Please try again.");
  await tx.fieldJobPhoto.update({ where: { id: photo.id }, data: { removedAt: new Date(), removedById: by, removeReason: reason, note: null } });
  return OK;
}

/** An engineer may take back a photo they have not sent yet. */
export const removeMyPhoto = (userId: string, jobId: string, photoId: string, remove = removeDocument) =>
  onMyJob(userId, jobId, async (tx, job, me) => {
    const photo = await tx.fieldJobPhoto.findFirst({ where: { id: photoId, jobId, profileId: me.id } });
    if (!photo) return no("That photo could not be found.");
    if (photo.removedAt) return OK;
    if (photo.reportId || !PHOTO_STATUSES.includes(job.status)) return no("That photo has been sent with your report. Write to support@cyvrix.co.uk if it needs to be removed.");
    const gone = await drop(tx, photo, userId, null, remove);
    if (gone.ok) await audit(tx, userId, "photo_removed", jobId, { photoId, sent: false });
    return gone;
  });

/** For a photo that should not be kept, such as one that shows a person or a password. */
export const removePhoto = (staff: Staff, jobId: string, photoId: string, reason: string, remove = removeDocument) =>
  manage(staff, jobId, async (tx) => {
    const photo = await tx.fieldJobPhoto.findFirst({ where: { id: photoId, jobId } });
    if (!photo) return no("That photo could not be found.");
    if (photo.removedAt) return no("That photo has already been removed.");
    if (reason.trim().length < 10) return no("Say why, in at least 10 characters. It stays on the job's record.");
    const gone = await drop(tx, photo, staff.id, reason.trim(), remove);
    if (gone.ok) await audit(tx, staff.id, "photo_removed", jobId, { photoId, sent: Boolean(photo.reportId) });
    return gone;
  });

/**
 * Where a photo is stored, if this person may see it. Administrators may. So may
 * the engineer who took it, on the same terms as the site details: while the job
 * is theirs, not over, and they are approved.
 */
export async function photoPathFor(user: { id: string; role: Staff["role"] }, photoId: string): Promise<string | null> {
  const photo = await prisma.fieldJobPhoto.findUnique({
    where: { id: photoId },
    select: {
      storagePath: true, removedAt: true, profileId: true,
      Profile: { select: { userId: true, status: true } },
      Job: {
        select: {
          engineerId: true, status: true,
          Assignment: { select: { profileId: true, status: true } },
        },
      },
    },
  });
  if (!photo || photo.removedAt) return null;
  if (canReviewEngineers(user.role)) return photo.storagePath;
  const active = photo.Job.Assignment.some((a) => a.profileId === photo.profileId && HELD_STATUSES.includes(a.status));
  const legacy = photo.Job.Assignment.length === 0 && photo.Job.engineerId === photo.profileId && HELD_STATUSES.includes(photo.Job.status);
  const theirs = photo.Profile?.userId === user.id && photo.Profile.status === "approved" && (active || legacy);
  return theirs ? photo.storagePath : null;
}
