import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { drainOutbox } from "@/lib/field-services/outbox";
import { purgeUnconfirmed } from "@/lib/field-services/service";
import { fieldServicesEnabled } from "@/lib/field-services/switch";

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
  const total = { sent: 0, skipped: 0, retrying: 0, failed: 0 };
  let purged: number | null = null;
  try {
    // Small batches within the function's time limit; the rest waits for the next run.
    const stopAt = Date.now() + 40_000;
    for (;;) {
      const batch = await drainOutbox({ limit: 10 });
      for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += batch[key];
      if (batch.sent + batch.skipped + batch.retrying + batch.failed < 10 || Date.now() > stopAt) break;
    }
  } catch (error) {
    problems.push("outbox");
    console.error("[cron/field-services] outbox failed", error instanceof Error ? error.name : "error");
  }
  try {
    purged = await purgeUnconfirmed();
  } catch (error) {
    problems.push("purge");
    console.error("[cron/field-services] purge failed", error instanceof Error ? error.name : "error");
  }
  // Counts only: no names or addresses in the cron log. 500 shows a failure in the platform's monitoring.
  const ok = problems.length === 0 && total.failed === 0;
  return NextResponse.json({ ok, ...total, purged, problems }, { status: ok ? 200 : 500 });
}
