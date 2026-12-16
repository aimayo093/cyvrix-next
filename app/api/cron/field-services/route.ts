import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { drainOutbox, type DrainResult } from "@/lib/field-services/outbox";
import { purgeUnconfirmed } from "@/lib/field-services/service";
import { fieldServicesEnabled } from "@/lib/field-services/switch";
import { availableTransports } from "@/lib/send-email";

/**
 * Daily: sends engineer emails that are due (retries and installation
 * reminders) and deletes registrations nobody confirmed within 30 days.
 * New registrations are emailed straight away; this only covers what is left.
 */
export const maxDuration = 60;

function isAuthorised(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

export async function GET(req: Request) {
  if (!isAuthorised(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!fieldServicesEnabled()) return NextResponse.json({ ok: true, skipped: true, reason: "Field services is switched off (FIELD_SERVICES_ENABLED)." });

  const problems: string[] = [];
  let total: DrainResult = { sent: 0, skipped: 0, retrying: 0, failed: 0 };
  let purged: number | null = null;
  try {
    purged = await purgeUnconfirmed();
  } catch (error) {
    problems.push("purge");
    console.error("[cron/field-services] purge failed", error instanceof Error ? error.name : "error");
  }
  if (availableTransports().length === 0) problems.push("no email transport");
  try {
    // One email can take 30 seconds (two transports, 15 each), so none starts
    // after 25. What is left waits for the next run.
    total = await drainOutbox({ limit: 500, stopAt: Date.now() + 25_000 });
  } catch (error) {
    problems.push("outbox");
    console.error("[cron/field-services] outbox failed", error instanceof Error ? error.name : "error");
  }
  // Counts only: no names or addresses in the cron log. 500 shows a failure in the platform's monitoring.
  const ok = problems.length === 0 && total.failed === 0;
  return NextResponse.json({ ok, ...total, purged, problems }, { status: ok ? 200 : 500 });
}
