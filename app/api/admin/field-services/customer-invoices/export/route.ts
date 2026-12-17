import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { accountingCsvForRange } from "@/lib/field-services/billing";
import { isoDay } from "@/lib/field-services/billing-core";
import { londonParts } from "@/lib/field-services/jobs-core";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";

/** Customer invoice register for manual accounting. Admin-only, private download. */
export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  if (!canReviewEngineers(session.user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const url = new URL(req.url);
  const fromRaw = url.searchParams.get("from");
  const toRaw = url.searchParams.get("to");
  const from = fromRaw ? isoDay(fromRaw) : null;
  const to = toRaw ? isoDay(toRaw) : null;
  if ((fromRaw && !from) || (toRaw && !to)) return NextResponse.json({ error: "Use real dates in YYYY-MM-DD format." }, { status: 400 });
  if (from && to && from > to) return NextResponse.json({ error: "The from date cannot be after the to date." }, { status: 400 });
  const csv = await accountingCsvForRange(from, to);
  await prisma.auditLog.create({
    data: {
      id: crypto.randomUUID(), userId: session.user.id, action: "field_billing.csv_exported", entityType: "CustomerInvoice",
      entityId: "register", metadata: { from: from ?? "", to: to ?? "" },
    },
  });
  const stamp = londonParts(new Date()).date.replace(/-/g, "");
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="cyvrix-customer-invoices-${stamp}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
