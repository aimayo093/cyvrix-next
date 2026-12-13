import type { Metadata } from "next";
import { connection } from "next/server";
import * as React from "react";
import { PrivateRouteFallback } from "@/components/shared/PrivateRouteFallback";
import { canManageSecurityCenter, requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { buildAnalystReport } from "@/lib/security-analyst";
import { readScanResult } from "@/lib/security-scan";
import { StatusClient } from "./StatusClient";

export const metadata: Metadata = { title: "System Status" };

function readAlertReason(metadata: unknown): string | null {
  let value: unknown = metadata;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const reason = (value as Record<string, unknown>).reason;
  return typeof reason === "string" && reason.trim() ? reason.trim() : null;
}

export default function AdminStatusPage() {
  return (
    <React.Suspense fallback={<PrivateRouteFallback />}>
      <AdminStatusPageContent />
    </React.Suspense>
  );
}

async function AdminStatusPageContent() {
  await connection();
  const user = await requireAdmin();
  const canSeeSecurity = canManageSecurityCenter(user.role);

  // seq is the tamper-evident audit chain's indexed insertion order. Ordering
  // by it walks the unique index backwards and stops at the first match,
  // instead of sorting the append-only table by the unindexed createdAt.
  const alertQuery = canSeeSecurity
    ? prisma.auditLog.findFirst({
        where: {
          action: { in: ["SECURITY_SCAN_ALERT_SENT", "SECURITY_SCAN_ALERT_SKIPPED"] },
          seq: { not: null },
        },
        orderBy: { seq: "desc" },
        select: { action: true, metadata: true, createdAt: true },
      })
    : Promise.resolve(null);

  const [scanQuery, alertResult] = await Promise.allSettled([
    prisma.auditLog.findFirst({
      where: { action: "SECURITY_SCAN_RUN", seq: { not: null } },
      orderBy: { seq: "desc" },
      select: { metadata: true, createdAt: true },
    }),
    alertQuery,
  ]);

  const lastScan = scanQuery.status === "fulfilled" ? scanQuery.value : null;
  const lastAlert = alertResult.status === "fulfilled" ? alertResult.value : null;
  const scanReadFailed = scanQuery.status === "rejected";
  const alertReadFailed = alertResult.status === "rejected";

  const result = lastScan ? readScanResult(lastScan.metadata) : null;
  const analyst = result && canSeeSecurity ? await buildAnalystReport(result).catch(() => null) : null;
  const alert = lastAlert
    ? {
        action: lastAlert.action,
        createdAt: lastAlert.createdAt,
        reason: readAlertReason(lastAlert.metadata),
      }
    : null;

  return (
    <div className="space-y-5 pb-16">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="admin-eyebrow">Platform status</p>
          <h1 className="admin-title mt-1" id="admin-status-heading">
            System Status
          </h1>
          <p className="admin-subtitle mt-1 max-w-3xl">
            {canSeeSecurity
              ? "The latest verified Security Center check. This is a point-in-time result, not continuous uptime, an SLA or an incident feed."
              : "Route availability from the latest Security Center check. Security findings and alert details are restricted to roles that can access the Security Center."}
          </p>
        </div>
        <span className="admin-pill w-fit">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--admin-accent)]" aria-hidden="true" />
          {canSeeSecurity ? "Point-in-time check" : "Route availability"}
        </span>
      </header>

      <StatusClient
        result={result}
        scanRecorded={Boolean(lastScan)}
        scanAt={lastScan?.createdAt ?? null}
        scanReadFailed={scanReadFailed}
        alertReadFailed={alertReadFailed}
        analyst={analyst}
        canSeeSecurity={canSeeSecurity}
        alert={alert}
      />
    </div>
  );
}
