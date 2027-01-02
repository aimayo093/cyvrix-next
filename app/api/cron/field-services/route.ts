import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { expireOffers } from "@/lib/field-services/jobs";
import { drainOutbox, type DrainResult } from "@/lib/field-services/outbox";
import { getRetentionSettings, runRetention, type RetentionSummary } from "@/lib/field-services/retention";
import { DEFAULT_RETENTION_SETTINGS } from "@/lib/field-services/retention-core";
import { purgeFinished, purgeUnconfirmed } from "@/lib/field-services/service";
import { scanSlaAlerts } from "@/lib/field-services/sla-alerts";
import { fieldServicesEnabled } from "@/lib/field-services/switch";
import { availableTransports } from "@/lib/send-email";

/**
 * Daily: marks job offers that ran out, sends engineer emails that are due
 * (retries and installation reminders), deletes registrations nobody confirmed
 * within the configured period, deletes closed or abandoned applications after
 * the configured period, and runs the work-record retention job (dry-run while
 * destructive deletion is disabled, apply once a clean dry-run preceded it).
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

  const startedAt = Date.now();
  const problems: string[] = [];
  let total: DrainResult = { sent: 0, skipped: 0, retrying: 0, failed: 0 };
  let purged: number | null = null;
  let finished: Awaited<ReturnType<typeof purgeFinished>> | null = null;
  let retention: RetentionSummary | null = null;
  let offersEnded = 0;
  let slaAlerts: Awaited<ReturnType<typeof scanSlaAlerts>> | null = null;
  let settings = { ...DEFAULT_RETENTION_SETTINGS };
  try {
    settings = await getRetentionSettings();
  } catch (error) {
    problems.push("retention settings");
    console.error("[cron/field-services] retention settings failed", error instanceof Error ? error.name : "error");
  }
  try {
    purged = await purgeUnconfirmed(new Date(), settings.unconfirmedDays);
  } catch (error) {
    problems.push("purge");
    console.error("[cron/field-services] purge failed", error instanceof Error ? error.name : "error");
  }
  try {
    finished = await purgeFinished({ stopAt: startedAt + 5_000, retentionMonths: settings.applicationMonths });
    if (finished.failed) problems.push("retention");
  } catch (error) {
    problems.push("retention");
    console.error("[cron/field-services] retention failed", error instanceof Error ? error.name : "error");
  }
  try {
    const result = await runRetention({
      mode: settings.destructiveDeletionEnabled ? "apply" : "dry_run",
      trigger: "cron",
      stopAt: startedAt + 10_000,
    });
    if (!result.ok) {
      problems.push("retention");
      console.error("[cron/field-services] work-record retention failed", result.reason);
    } else {
      retention = result.summary;
      if (result.summary.failures > 0) problems.push("retention");
    }
  } catch (error) {
    problems.push("retention");
    console.error("[cron/field-services] work-record retention failed", error instanceof Error ? error.name : "error");
  }
  try {
    offersEnded = await expireOffers({ stopAt: startedAt + 18_000 });
  } catch (error) {
    problems.push("offers");
    console.error("[cron/field-services] expiring offers failed", error instanceof Error ? error.name : "error");
  }
  // Deleting on time is promised to people whose details are held, so it happens
  // whether or not the service is switched on. So does tidying up offers. Nothing else does.
  if (!fieldServicesEnabled()) {
    const ok = problems.length === 0;
    return NextResponse.json({ ok, switchedOff: true, purged, finished, retention, offersEnded, problems }, { status: ok ? 200 : 500 });
  }
  try {
    // Keep the outbox budget: the scan must finish (or pause between pages)
    // before the drain starts at about 25 seconds.
    slaAlerts = await scanSlaAlerts(new Date(), { stopAt: startedAt + 22_000 });
  } catch (error) {
    problems.push("sla alerts");
    console.error("[cron/field-services] SLA alert scan failed", error instanceof Error ? error.name : "error");
  }
  if (availableTransports().length === 0) problems.push("no email transport");
  try {
    // One email can take 30 seconds (two transports, 15 each), so none starts
    // after 25 of the 60 allowed. The steps above end by about 18, so there
    // is always time for some; what is left waits for the next run.
    total = await drainOutbox({ limit: 500, stopAt: startedAt + 25_000 });
  } catch (error) {
    problems.push("outbox");
    console.error("[cron/field-services] outbox failed", error instanceof Error ? error.name : "error");
  }
  // Counts only: no names or addresses in the cron log. 500 shows a failure in the platform's monitoring.
  const ok = problems.length === 0 && total.failed === 0;
  return NextResponse.json({ ok, ...total, purged, finished, retention, offersEnded, slaAlerts, problems }, { status: ok ? 200 : 500 });
}
