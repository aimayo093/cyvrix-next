import Link from "next/link";
import type { ReactNode } from "react";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  BellRing,
  CheckCircle2,
  Clock,
  LockKeyhole,
  MinusCircle,
  Radar,
  ShieldCheck,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import type { AnalystFinding, AnalystReport, Severity } from "@/lib/security-analyst";
import type { SecurityScanCheck, SecurityScanResult } from "@/lib/security-scan";
import { cn } from "@/lib/utils";

export type StatusAlertEvent = {
  action: string;
  createdAt: Date;
  reason: string | null;
};

type StatusProps = {
  result: SecurityScanResult | null;
  scanRecorded: boolean;
  scanAt: Date | null;
  scanReadFailed: boolean;
  alertReadFailed: boolean;
  analyst: AnalystReport | null;
  canSeeSecurity: boolean;
  alert: StatusAlertEvent | null;
};

const SCAN_STATUS: Record<
  SecurityScanResult["overallStatus"],
  { label: string; chip: string; icon: LucideIcon; tone: string }
> = {
  pass: {
    label: "Checks passed",
    chip: "admin-chip-success",
    icon: CheckCircle2,
    tone: "text-[var(--admin-success)]",
  },
  warn: {
    label: "Needs review",
    chip: "admin-chip-warning",
    icon: AlertCircle,
    tone: "text-[var(--admin-warning)]",
  },
  fail: {
    label: "Action required",
    chip: "admin-chip-danger",
    icon: XCircle,
    tone: "text-[var(--admin-error)]",
  },
};

const SEVERITY: Record<Severity, { label: string; chip: string }> = {
  critical: { label: "Critical", chip: "admin-chip-danger" },
  high: { label: "High", chip: "admin-chip-danger" },
  medium: { label: "Medium", chip: "admin-chip-warning" },
  low: { label: "Low", chip: "admin-chip-info" },
  info: { label: "Clear", chip: "admin-chip-success" },
};

const BAND: Record<AnalystReport["band"], { label: string; chip: string }> = {
  healthy: { label: "No open findings", chip: "admin-chip-success" },
  attention: { label: "Needs attention", chip: "admin-chip-warning" },
  "at-risk": { label: "Action required", chip: "admin-chip-danger" },
  unknown: { label: "Incomplete picture", chip: "admin-chip-sage" },
};

/** Most serious first, matching the analyst report order. */
const SEVERITY_ORDER: Severity[] = ["critical", "high", "medium", "low", "info"];

function formatDateTime(value: string | Date) {
  return new Date(value).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/London",
  });
}

function checkState(check: SecurityScanCheck | null) {
  if (!check) {
    return {
      label: "No result",
      chip: "admin-chip-sage",
      icon: Clock,
      tone: "text-[var(--admin-muted)]",
    };
  }
  if (check.notApplicable) {
    return {
      label: "Not applicable",
      chip: "admin-chip-sage",
      icon: MinusCircle,
      tone: "text-[var(--admin-muted)]",
    };
  }
  if (check.assessed === false) {
    return {
      label: "Not assessed",
      chip: "admin-chip-warning",
      icon: AlertCircle,
      tone: "text-[var(--admin-warning)]",
    };
  }
  if (check.status === "pass") {
    return {
      label: "Passed",
      chip: "admin-chip-success",
      icon: CheckCircle2,
      tone: "text-[var(--admin-success)]",
    };
  }
  if (check.status === "fail") {
    return {
      label: "Failed",
      chip: "admin-chip-danger",
      icon: XCircle,
      tone: "text-[var(--admin-error)]",
    };
  }
  return {
    label: "Review",
    chip: "admin-chip-warning",
    icon: AlertCircle,
    tone: "text-[var(--admin-warning)]",
  };
}

function alertState(alert: StatusAlertEvent) {
  if (alert.action === "SECURITY_SCAN_ALERT_SENT") {
    return { label: "Alert sent", chip: "admin-chip-info", heading: "Alert email sent" };
  }
  if (alert.action === "SECURITY_SCAN_ALERT_SKIPPED") {
    return { label: "Alert skipped", chip: "admin-chip-warning", heading: "Alert email skipped" };
  }
  return {
    label: alert.action.replaceAll("_", " ").toLowerCase(),
    chip: "admin-chip-sage",
    heading: "Alert event recorded",
  };
}

function StateChip({
  label,
  chip,
  icon: Icon,
  tone,
}: {
  label: string;
  chip: string;
  icon: LucideIcon;
  tone?: string;
}) {
  return (
    <span className={cn("admin-chip", chip)}>
      <Icon className={cn("h-3 w-3", tone)} aria-hidden="true" />
      {label}
    </span>
  );
}

function ScanSummary({ result }: { result: SecurityScanResult }) {
  const status = SCAN_STATUS[result.overallStatus];
  const StatusIcon = status.icon;
  const assessed = result.checks.filter((check) => check.assessed !== false);
  const unassessed = result.checks.filter((check) => check.assessed === false && !check.notApplicable);
  const notApplicable = result.checks.filter((check) => check.notApplicable);
  const counts = {
    pass: assessed.filter((check) => check.status === "pass").length,
    warn: assessed.filter((check) => check.status === "warn").length,
    fail: assessed.filter((check) => check.status === "fail").length,
  };

  return (
    <section className="admin-card overflow-hidden" aria-labelledby="scan-summary-heading">
      <div className="grid lg:grid-cols-[minmax(0,1fr)_250px]">
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <p className="admin-eyebrow">Latest completed scan</p>
            <span className="admin-chip admin-chip-accent">Point-in-time</span>
            <span className="admin-chip admin-chip-sage">
              {result.trigger === "manual" ? "Manual run" : "Scheduled run"}
            </span>
          </div>

          <div className="mt-3 flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--admin-surface-2)]">
              <StatusIcon className={cn("h-5 w-5", status.tone)} aria-hidden="true" />
            </span>
            <div>
              <h2
                id="scan-summary-heading"
                className="font-outfit text-2xl font-black tracking-[-0.03em] text-[var(--admin-text)]"
              >
                {status.label}
              </h2>
              <p className="mt-1 text-xs font-semibold text-[var(--admin-muted)]">
                Completed {formatDateTime(result.timestamp)} UK time in{" "}
                {result.durationMs.toLocaleString("en-GB")} ms
              </p>
            </div>
          </div>

          <p className="mt-4 max-w-3xl text-sm font-medium leading-relaxed text-[var(--admin-muted)]">
            This is one timestamped Security Center check of the configured controls below. It is not continuous
            uptime monitoring, a service-level agreement, or an incident feed.
          </p>

          <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { label: "Passed", value: counts.pass, tone: "text-[var(--admin-success)]" },
              { label: "Warnings", value: counts.warn, tone: "text-[var(--admin-warning)]" },
              { label: "Failed", value: counts.fail, tone: "text-[var(--admin-error)]" },
              { label: "Not assessed", value: unassessed.length, tone: "text-[var(--admin-muted)]" },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface-2)] px-3 py-2"
              >
                <p className="text-[9px] font-black uppercase tracking-[0.14em] text-[var(--admin-muted)]">
                  {item.label}
                </p>
                <p className={cn("mt-1 font-outfit text-xl font-black tabular-nums", item.tone)}>{item.value}</p>
              </div>
            ))}
          </div>

          {notApplicable.length > 0 && (
            <p className="mt-3 text-[11px] font-semibold text-[var(--admin-muted)]">
              {notApplicable.length} check{notApplicable.length === 1 ? " is" : "s are"} not applicable to this
              site and {notApplicable.length === 1 ? "is" : "are"} excluded from the score.
            </p>
          )}
        </div>

        <div className="border-t border-[var(--admin-border)] bg-[var(--admin-surface-2)] px-5 py-5 sm:px-6 lg:border-l lg:border-t-0">
          <p className="admin-eyebrow">Check score</p>
          <p className="mt-2 font-outfit text-6xl font-black leading-none tracking-[-0.05em] text-[var(--admin-text)]">
            {result.score}
            <span className="text-2xl text-[var(--admin-muted)]">%</span>
          </p>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-[var(--admin-surface-3)]">
            <div
              className="h-full rounded-full bg-[var(--admin-accent)]"
              style={{ width: `${Math.min(100, Math.max(0, result.score))}%` }}
            />
          </div>
          <p className="mt-3 text-[11px] font-semibold leading-relaxed text-[var(--admin-muted)]">
            {assessed.length} of {result.checks.length} checks answered. The score covers these checks only.
          </p>
        </div>
      </div>
    </section>
  );
}

function RestrictedScanSummary({ result }: { result: SecurityScanResult }) {
  return (
    <section className="admin-card admin-card-pad" aria-labelledby="scan-restricted-heading">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--admin-surface-2)] text-[var(--admin-muted)]">
          <LockKeyhole className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="admin-eyebrow">Security posture</p>
          <h2
            id="scan-restricted-heading"
            className="mt-1 font-outfit text-xl font-black tracking-[-0.02em] text-[var(--admin-text)]"
          >
            Security status is restricted
          </h2>
          <p className="mt-2 max-w-3xl text-sm font-medium leading-relaxed text-[var(--admin-muted)]">
            Only roles that can open the Security Center can see the scan score, overall result, findings and
            alert-delivery details. Route availability below is drawn from the latest recorded check.
          </p>
          <p className="mt-3 text-xs font-semibold leading-relaxed text-[var(--admin-muted)]">
            Latest check recorded {formatDateTime(result.timestamp)} UK time.
          </p>
        </div>
      </div>
    </section>
  );
}

function EmptyScan({
  scanRecorded,
  scanAt,
  canSeeSecurity,
  scanReadFailed,
}: Pick<StatusProps, "scanRecorded" | "scanAt" | "canSeeSecurity" | "scanReadFailed">) {
  return (
    <section className="admin-card admin-card-pad" aria-labelledby="scan-empty-heading">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--admin-surface-2)] text-[var(--admin-muted)]">
          <Radar className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="admin-eyebrow">Latest completed scan</p>
          <h2
            id="scan-empty-heading"
            className="mt-1 font-outfit text-xl font-black tracking-[-0.02em] text-[var(--admin-text)]"
          >
            {scanReadFailed
              ? "Scan records could not be read"
              : scanRecorded
                ? "The latest scan result could not be read"
                : "No completed scan recorded yet"}
          </h2>
          <p className="mt-2 max-w-3xl text-sm font-medium leading-relaxed text-[var(--admin-muted)]">
            {scanReadFailed
              ? "The audit log could not be read, so this page cannot say whether a scan exists. Nothing is inferred from the failure."
              : scanRecorded
                ? `A scan entry was recorded${
                    scanAt ? ` on ${formatDateTime(scanAt)} UK time` : ""
                  }, but its stored result is incomplete or unreadable. Nothing is inferred from it.`
                : "System Status has no timestamped Security Center result to show, so it does not report a status, uptime or availability figure."}
          </p>
          <p className="mt-3 text-xs font-semibold leading-relaxed text-[var(--admin-muted)]">
            This page reports a point-in-time scan result when one exists. It is not continuous uptime monitoring, a
            service-level agreement, or an incident feed.
          </p>
          {scanReadFailed ? (
            <p className="mt-4 text-xs font-semibold text-[var(--admin-muted)]">Reload the page to try again.</p>
          ) : canSeeSecurity ? (
            <Link
              href="/admin/security-center"
              className="mt-4 inline-flex items-center gap-1 text-sm font-black text-[var(--admin-accent-strong)] hover:underline"
            >
              Open the Security Center
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          ) : (
            <p className="mt-4 text-xs font-semibold text-[var(--admin-muted)]">
              A scan can be run by an administrator with Security Center access.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function RouteAvailability({
  result,
  scanRecorded,
  scanReadFailed,
}: Pick<StatusProps, "result" | "scanRecorded" | "scanReadFailed">) {
  const routeCheck =
    result?.checks.find((check) => check.id === "website_routes") ??
    result?.checks.find((check) => check.id === "website_base_url") ??
    null;
  const state = routeCheck
    ? checkState(routeCheck)
    : scanReadFailed || (scanRecorded && !result)
      ? {
          label: "Not readable",
          chip: "admin-chip-warning",
          icon: AlertCircle,
          tone: "text-[var(--admin-warning)]",
        }
      : result
        ? {
            label: "Not in scan",
            chip: "admin-chip-sage",
            icon: Clock,
            tone: "text-[var(--admin-muted)]",
          }
        : checkState(null);

  return (
    <section className="admin-card admin-card-pad" aria-labelledby="route-availability-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="admin-eyebrow">Route availability</p>
          <h2
            id="route-availability-heading"
            className="mt-1 font-outfit text-xl font-black tracking-[-0.02em] text-[var(--admin-text)]"
          >
            Website Error Monitoring
          </h2>
        </div>
        <StateChip label={state.label} chip={state.chip} icon={state.icon} tone={state.tone} />
      </div>

      <p className="mt-3 text-sm font-medium leading-relaxed text-[var(--admin-text)]">
        {routeCheck
          ? routeCheck.detail
          : scanReadFailed
            ? "The audit log could not be read, so route availability cannot be checked. Nothing is inferred from the failure."
            : result
              ? "The latest scan did not include a public-route check. Website monitoring may be turned off, or the configured routes were not checked on this run."
              : scanRecorded
                ? "A scan entry exists, but its stored result is incomplete or unreadable, so the route check cannot be shown."
                : "No public-route result yet. A route check runs as part of the Security Center scan."}
      </p>

      {result && routeCheck && (
        <p className="mt-3 text-xs font-semibold text-[var(--admin-muted)]">
          Sampled {formatDateTime(result.timestamp)} UK time
        </p>
      )}

      <p className="mt-4 border-t border-[var(--admin-border)] pt-3 text-[11px] font-semibold leading-relaxed text-[var(--admin-muted)]">
        Each configured public route is requested once during the scan. A passing sample is not continuous
        availability monitoring.
      </p>
    </section>
  );
}

function RestrictedNotice({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-6 py-6">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--admin-surface-2)] text-[var(--admin-muted)]">
        <LockKeyhole className="h-4 w-4" aria-hidden="true" />
      </span>
      <div>
        <p className="text-sm font-bold text-[var(--admin-text)]">Restricted</p>
        <p className="mt-1 max-w-2xl text-xs font-medium leading-relaxed text-[var(--admin-muted)]">{children}</p>
      </div>
    </div>
  );
}

function AlertDelivery({
  alert,
  alertReadFailed,
  canSeeSecurity,
}: Pick<StatusProps, "alert" | "alertReadFailed" | "canSeeSecurity">) {
  const meta = alert ? alertState(alert) : null;

  return (
    <section className="admin-card admin-card-pad" aria-labelledby="alert-delivery-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="admin-eyebrow">Alert delivery</p>
          <h2
            id="alert-delivery-heading"
            className="mt-1 font-outfit text-xl font-black tracking-[-0.02em] text-[var(--admin-text)]"
          >
            {!canSeeSecurity
              ? "Alert details are restricted"
              : alertReadFailed
                ? "Alert event could not be read"
                : meta
                  ? meta.heading
                  : "No alert event recorded"}
          </h2>
        </div>
        {canSeeSecurity && meta && (
          <span className={cn("admin-chip", meta.chip)}>
            <BellRing className="h-3 w-3" aria-hidden="true" />
            {meta.label}
          </span>
        )}
      </div>

      {!canSeeSecurity ? (
        <div className="mt-4 flex items-start gap-3 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface-2)] p-4">
          <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-[var(--admin-muted)]" aria-hidden="true" />
          <p className="text-xs font-medium leading-relaxed text-[var(--admin-muted)]">
            Alert-delivery events come from the Security Center and are visible only to roles that can open it.
          </p>
        </div>
      ) : alertReadFailed ? (
        <div className="mt-4 flex items-start gap-3 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface-2)] p-4">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--admin-warning)]" aria-hidden="true" />
          <p className="text-xs font-medium leading-relaxed text-[var(--admin-muted)]">
            Alert-delivery events could not be read from the audit log. Reload to try again; this is not a report that
            no alert was sent.
          </p>
        </div>
      ) : alert ? (
        <>
          <p className="mt-3 text-sm font-medium leading-relaxed text-[var(--admin-text)]">
            {alert.reason?.trim()
              ? alert.reason
              : alert.action === "SECURITY_SCAN_ALERT_SENT"
                ? "The most recent recorded Security Center event was an alert email sent to the configured recipient."
                : "The most recent recorded Security Center alert event was skipped."}
          </p>
          <p className="mt-3 text-xs font-semibold text-[var(--admin-muted)]">
            Recorded {formatDateTime(alert.createdAt)} UK time
          </p>
        </>
      ) : (
        <p className="mt-3 text-sm font-medium leading-relaxed text-[var(--admin-muted)]">
          No Security Center alert-delivery event has been recorded yet. Alert settings are managed in the Security
          Center.
        </p>
      )}

      <p className="mt-4 border-t border-[var(--admin-border)] pt-3 text-[11px] font-semibold leading-relaxed text-[var(--admin-muted)]">
        This shows the most recent recorded alert event. It is not a live delivery test.
      </p>
    </section>
  );
}

function FindingRow({ finding }: { finding: AnalystFinding }) {
  const meta = SEVERITY[finding.severity];

  return (
    <li className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface-2)] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("admin-chip", meta.chip)}>{meta.label}</span>
        <h3 className="font-outfit text-sm font-black text-[var(--admin-text)]">{finding.title}</h3>
        <span className="admin-chip admin-chip-sage">{finding.category}</span>
      </div>
      <dl className="mt-3 space-y-1.5 text-xs leading-5">
        <div>
          <dt className="inline font-black uppercase tracking-wider text-[var(--admin-muted)]">Observed </dt>
          <dd className="inline font-semibold text-[var(--admin-text)]">{finding.observation}</dd>
        </div>
        <div>
          <dt className="inline font-black uppercase tracking-wider text-[var(--admin-muted)]">Why it matters </dt>
          <dd className="inline font-medium text-[var(--admin-muted)]">{finding.impact}</dd>
        </div>
        <div>
          <dt className="inline font-black uppercase tracking-wider text-[var(--admin-accent-strong)]">Next step </dt>
          <dd className="inline font-semibold text-[var(--admin-text)]">{finding.remediation}</dd>
        </div>
      </dl>
    </li>
  );
}

function Findings({
  result,
  analyst,
  canSeeSecurity,
  scanRecorded,
  scanReadFailed,
}: Pick<StatusProps, "result" | "analyst" | "canSeeSecurity" | "scanRecorded" | "scanReadFailed">) {
  const band = analyst ? BAND[analyst.band] : null;
  // analyst.passing also counts clear account, authentication and compliance
  // findings, which are not scan checks. Label the scan's own passes instead.
  const passedChecks =
    result?.checks.filter(
      (check) => check.assessed !== false && !check.notApplicable && check.status === "pass",
    ).length ?? 0;
  const heading = !canSeeSecurity
    ? "Security findings are restricted"
    : !result
      ? scanReadFailed
        ? "Findings could not be read"
        : scanRecorded
          ? "The latest scan result could not be read"
          : "No findings to report"
      : !analyst
        ? "The analyst report could not be built"
        : analyst.triage.length > 0
          ? `${analyst.triage.length} finding${analyst.triage.length === 1 ? "" : "s"} to review`
          : analyst.blindSpots.length > 0
            ? `No open findings, but ${analyst.blindSpots.length} blind spot${
                analyst.blindSpots.length === 1 ? "" : "s"
              }`
            : "No open findings";

  return (
    <section className="admin-card overflow-hidden" aria-labelledby="findings-heading">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--admin-border)] px-5 py-5 sm:px-6">
        <div>
          <p className="admin-eyebrow">Analyst findings</p>
          <h2
            id="findings-heading"
            className="mt-1 font-outfit text-xl font-black tracking-[-0.02em] text-[var(--admin-text)]"
          >
            {heading}
          </h2>
          <p className="mt-1 text-xs font-semibold leading-relaxed text-[var(--admin-muted)]">
            {!canSeeSecurity
              ? "Findings and alert details are shown only to roles that can access the Security Center."
              : !result
                ? scanReadFailed
                  ? "The audit log could not be read, so this panel cannot report findings."
                  : scanRecorded
                    ? "A scan entry exists, but its stored result is unreadable, so no findings can be reported."
                    : "Findings appear after a completed Security Center scan records a result."
                : !analyst
                  ? "The scan was readable but could not be analysed. The raw checks remain in the Security Center."
                  : `${passedChecks} scan check${passedChecks === 1 ? "" : "s"} clear · assessed ${
                      analyst.freshness.label
                    }. Ordered by severity; not a penetration test or security certification.`}
          </p>
        </div>
        {canSeeSecurity && band && (
          <span className={cn("admin-chip", band.chip)}>
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            {band.label}
          </span>
        )}
      </div>

      {!canSeeSecurity ? (
        <RestrictedNotice>
          Open the Security Center with a role that can manage it to review security findings and alert delivery.
          Route availability remains visible to administrators.
        </RestrictedNotice>
      ) : !result ? (
        <div className="flex items-start gap-3 px-5 py-5 sm:px-6">
          {scanReadFailed || scanRecorded ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--admin-warning)]" aria-hidden="true" />
          ) : (
            <Activity className="mt-0.5 h-4 w-4 shrink-0 text-[var(--admin-muted)]" aria-hidden="true" />
          )}
          <p className="text-sm font-medium leading-relaxed text-[var(--admin-muted)]">
            {scanReadFailed
              ? "The audit log could not be read, so findings cannot be shown. Reload to try again; this is not a report that there are no findings."
              : scanRecorded
                ? "A scan entry exists, but its stored result is incomplete or unreadable. Findings cannot be shown, and no pass is inferred."
                : "There is no completed scan to analyse yet. Findings appear here after a Security Center scan records a result."}
          </p>
        </div>
      ) : !analyst ? (
        <div className="flex items-start gap-3 px-5 py-5 sm:px-6">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--admin-warning)]" aria-hidden="true" />
          <p className="text-sm font-medium leading-relaxed text-[var(--admin-muted)]">
            The scan result was readable, but the analyst report could not be built. Open the Security Center to
            review the raw checks.
          </p>
        </div>
      ) : (
        <>
          {analyst.triage.length > 0 ? (
            <>
              <ol className="space-y-3 p-5 sm:p-6">
                {analyst.triage.slice(0, 4).map((finding) => (
                  <FindingRow key={finding.id} finding={finding} />
                ))}
              </ol>
              {analyst.triage.length > 4 && (
                <p className="border-t border-[var(--admin-border)] px-5 py-3 text-xs font-semibold text-[var(--admin-muted)] sm:px-6">
                  Showing 4 of {analyst.triage.length} findings. The full list is in the Security Center.
                </p>
              )}
            </>
          ) : (
            <div className="flex items-start gap-3 px-5 py-5 sm:px-6">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--admin-success)]" aria-hidden="true" />
              <p className="text-sm font-medium leading-relaxed text-[var(--admin-muted)]">
                Every assessed check passed or was not applicable on this run. This covers the configured checks only.
              </p>
            </div>
          )}

          {analyst.blindSpots.length > 0 && (
            <div className="border-t border-[var(--admin-border)] bg-[var(--admin-surface-2)] px-5 py-4 sm:px-6">
              <p className="admin-eyebrow">Could not be assessed</p>
              <ul className="mt-2 space-y-1.5">
                {analyst.blindSpots.slice(0, 5).map((spot) => (
                  <li
                    key={spot}
                    className="flex gap-2 text-xs font-medium leading-5 text-[var(--admin-muted)]"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {spot}
                  </li>
                ))}
              </ul>
              {analyst.blindSpots.length > 5 && (
                <p className="mt-2 text-[11px] font-semibold text-[var(--admin-muted)]">
                  +{analyst.blindSpots.length - 5} more in the Security Center.
                </p>
              )}
            </div>
          )}

          {SEVERITY_ORDER.some((severity) => analyst.counts[severity] > 0) && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--admin-border)] px-5 py-3 sm:px-6">
              <span className="text-[9px] font-black uppercase tracking-[0.14em] text-[var(--admin-muted)]">
                Severity
              </span>
              {SEVERITY_ORDER.map((severity) => (
                <span
                  key={severity}
                  className={cn(
                    "admin-chip",
                    analyst.counts[severity] > 0 ? SEVERITY[severity].chip : "admin-chip-sage"
                  )}
                >
                  {SEVERITY[severity].label} {analyst.counts[severity]}
                </span>
              ))}
            </div>
          )}

          <p className="border-t border-[var(--admin-border)] px-5 py-3 text-[11px] font-semibold leading-relaxed text-[var(--admin-muted)] sm:px-6">
            Scan checks come from the recorded run. Account-hygiene, authentication and compliance findings are
            calculated when this page loads, not from the scan timestamp.
          </p>
        </>
      )}
    </section>
  );
}

export function StatusClient({
  result,
  scanRecorded,
  scanAt,
  scanReadFailed,
  alertReadFailed,
  analyst,
  canSeeSecurity,
  alert,
}: StatusProps) {
  return (
    <div className="space-y-[var(--admin-gap)]">
      {result && canSeeSecurity ? (
        <ScanSummary result={result} />
      ) : result ? (
        <RestrictedScanSummary result={result} />
      ) : (
        <EmptyScan
          scanRecorded={scanRecorded}
          scanAt={scanAt}
          canSeeSecurity={canSeeSecurity}
          scanReadFailed={scanReadFailed}
        />
      )}

      <div className="grid grid-cols-1 gap-[var(--admin-gap)] xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <RouteAvailability
          result={result}
          scanRecorded={scanRecorded}
          scanReadFailed={scanReadFailed}
        />
        <AlertDelivery alert={alert} alertReadFailed={alertReadFailed} canSeeSecurity={canSeeSecurity} />
      </div>

      <Findings
        result={result}
        analyst={analyst}
        canSeeSecurity={canSeeSecurity}
        scanRecorded={scanRecorded}
        scanReadFailed={scanReadFailed}
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-bold">
        {canSeeSecurity && (
          <Link
            href="/admin/security-center"
            className="inline-flex items-center gap-1 text-[var(--admin-accent-strong)] hover:underline"
          >
            Open the Security Center
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        )}
        <Link
          href="/admin/audit-logs"
          className="inline-flex items-center gap-1 text-[var(--admin-accent-strong)] hover:underline"
        >
          Review the audit log
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Link>
        <span className="ml-auto text-[var(--admin-muted)]">
          Read from stored scan records when this page loads.
        </span>
      </div>
    </div>
  );
}
