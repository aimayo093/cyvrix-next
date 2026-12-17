import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { photoPathFor } from "@/lib/field-services/photos";
import { fieldServicesEnabled } from "@/lib/field-services/switch";
import { JOB_PHOTOS_BUCKET, readDocument } from "@/lib/procurement/storage";
import { canReviewEngineers } from "@/lib/roles";

/**
 * Shows one photo. It is passed through here rather than linked to, so there is
 * no link that would work for someone else. Anyone who may not see it gets the
 * same 404 as a photo that does not exist.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ photoId: string }> }) {
  const missing = () => NextResponse.json({ error: "Not found" }, { status: 404 });
  const session = await getSession();
  if (!session) return !fieldServicesEnabled() ? missing() : NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  // Switched off closes the app to engineers. Staff can still look after the records they hold.
  if (!canReviewEngineers(session.user.role) && !fieldServicesEnabled()) return missing();

  const { photoId } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(photoId)) return missing();
  const path = await photoPathFor(session.user, photoId);
  if (!path) return missing();
  const file = await readDocument(path, JOB_PHOTOS_BUCKET);
  if (!file) return NextResponse.json({ error: "The photo could not be opened." }, { status: 503 });
  return new Response(file, {
    headers: { "Content-Type": "image/jpeg", "Content-Disposition": "inline", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
