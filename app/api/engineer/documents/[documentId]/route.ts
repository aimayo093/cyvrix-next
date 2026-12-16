import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { fieldServicesEnabled } from "@/lib/field-services/switch";
import { prisma } from "@/lib/prisma";
import { ENGINEER_DOCUMENTS_BUCKET, signedDocumentUrl } from "@/lib/procurement/storage";
import { canReviewEngineers } from "@/lib/roles";

/**
 * Opens an engineer's document through a five-minute signed link: for the
 * engineer it belongs to, or an administrator reviewing them. Anyone else gets
 * the same 404 as a document that does not exist. Each staff open is audited.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ documentId: string }> }) {
  const missing = () => NextResponse.json({ error: "Not found" }, { status: 404 });
  const session = await getSession();
  if (!session) return !fieldServicesEnabled() ? missing() : NextResponse.json({ error: "Unauthenticated" }, { status: 401 });

  // Switched off closes the app to engineers. Staff can still look after the records they hold.
  const staff = canReviewEngineers(session.user.role);
  if (!staff && !fieldServicesEnabled()) return missing();

  const { documentId } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(documentId)) return missing();
  const doc = await prisma.engineerDocument.findUnique({ where: { id: documentId }, include: { Profile: { select: { id: true, userId: true } } } });
  if (!doc || (!staff && doc.Profile.userId !== session.user.id)) return missing();

  const url = await signedDocumentUrl(doc.storagePath, doc.filename, ENGINEER_DOCUMENTS_BUCKET);
  if (!url) return NextResponse.json({ error: "The document could not be opened. Storage may not be configured." }, { status: 503 });

  if (staff) {
    await prisma.auditLog.create({
      data: {
        id: crypto.randomUUID(),
        userId: session.user.id,
        action: "engineer.document_opened",
        entityType: "EngineerProfile",
        entityId: doc.Profile.id,
        metadata: { documentId: doc.id, kind: doc.kind },
      },
    });
  }
  return NextResponse.redirect(url, 302);
}
