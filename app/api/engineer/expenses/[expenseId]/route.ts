import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { receiptPathFor } from "@/lib/field-services/expenses";
import { fieldServicesEnabled } from "@/lib/field-services/switch";
import { EXPENSE_RECEIPTS_BUCKET, readDocument } from "@/lib/procurement/storage";
import { canReviewEngineers } from "@/lib/roles";

/** Shows one receipt. Passed through here, as job photos are, so there is no link that would work for someone else. */
export async function GET(_req: Request, ctx: { params: Promise<{ expenseId: string }> }) {
  const missing = () => NextResponse.json({ error: "Not found" }, { status: 404 });
  const session = await getSession();
  if (!session) return !fieldServicesEnabled() ? missing() : NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  // Switched off closes the app to engineers. Staff can still look after the records they hold.
  if (!canReviewEngineers(session.user.role) && !fieldServicesEnabled()) return missing();

  const { expenseId } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(expenseId)) return missing();
  const path = await receiptPathFor(session.user, expenseId);
  if (!path) return missing();
  const file = await readDocument(path, EXPENSE_RECEIPTS_BUCKET);
  if (!file) return NextResponse.json({ error: "The receipt could not be opened." }, { status: 503 });
  return new Response(file, {
    headers: { "Content-Type": "image/jpeg", "Content-Disposition": "inline", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
