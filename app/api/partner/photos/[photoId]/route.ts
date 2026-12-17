import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { fieldServicesEnabled } from "@/lib/field-services/switch";
import { JOB_PHOTOS_BUCKET, readDocument } from "@/lib/procurement/storage";
import { prisma } from "@/lib/prisma";

/**
 * Shows one approved report photo to a signed-in partner whose organisation
 * owns the linked work order. Anyone else gets the same 404 as a missing photo.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ photoId: string }> }) {
  const missing = () => NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!fieldServicesEnabled()) return missing();
  const session = await getSession();
  if (!session || session.user.role !== "CLIENT") return missing();
  const { photoId } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(photoId)) return missing();
  const membership = await prisma.partnerMembership.findFirst({
    where: { userId: session.user.id, status: "active", Organisation: { status: { not: "closed" } } },
    select: { organisationId: true },
  });
  if (!membership) return missing();
  const photo = await prisma.fieldJobPhoto.findFirst({
    where: {
      id: photoId, removedAt: null, storagePath: { not: "" },
      Report: { is: { status: "approved", Job: { WorkOrder: { is: { organisationId: membership.organisationId } } } } },
    },
    select: { storagePath: true },
  });
  if (!photo) return missing();
  const file = await readDocument(photo.storagePath, JOB_PHOTOS_BUCKET);
  if (!file) return NextResponse.json({ error: "The photo could not be opened." }, { status: 503 });
  return new Response(file, {
    headers: { "Content-Type": "image/jpeg", "Content-Disposition": "inline", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
