import { card, field, label, pill, primaryButton, secondaryButton, when } from "@/components/admin/procurement/ui";
import { prisma } from "@/lib/prisma";
import { canManageCommercial } from "@/lib/roles";
import {
  disableDestructiveRetentionAction,
  enableDestructiveRetentionAction,
  placeLegalHoldAction,
  releaseLegalHoldAction,
  runRetentionDryRunAction,
  saveRetentionSettingsAction,
} from "@/lib/field-services/retention-actions";
import {
  DEFAULT_RETENTION_SETTINGS,
  LEGAL_HOLD_CATEGORIES,
  LEGAL_HOLD_CATEGORY_LABEL,
  RETENTION_SCOPES,
  RETENTION_SCOPE_LABEL,
} from "@/lib/field-services/retention-core";

const h2 = "font-outfit text-lg font-black text-[#041635]";

type Summary = {
  failures?: number;
  jobsDue?: number;
  jobsAnonymised?: number;
  jobsHeld?: number;
  photosDue?: number;
  photosRemoved?: number;
  invoicesDue?: number;
  invoicesAnonymised?: number;
  workOrdersDue?: number;
  workOrdersAnonymised?: number;
  locationsDue?: number;
  locationsCleared?: number;
  expenseReceiptsRemoved?: number;
  stoppedEarly?: boolean;
};

function summaryText(value: unknown): string {
  const s = (value ?? {}) as Summary;
  const parts = [
    `${s.jobsDue ?? 0} job(s) due`,
    `${s.jobsHeld ?? 0} held`,
    `${s.photosDue ?? 0} photo(s)`,
    `${s.invoicesDue ?? 0} invoice(s)`,
    `${s.workOrdersDue ?? 0} work order(s)`,
    `${s.locationsDue ?? 0} location record(s)`,
    `${s.failures ?? 0} failure(s)`,
  ];
  if (s.stoppedEarly) parts.push("stopped early");
  return parts.join(" · ");
}

export async function RetentionTab({ staff }: { staff: { id: string; role: string } }) {
  const canManage = canManageCommercial(staff.role as Parameters<typeof canManageCommercial>[0]);
  const [row, holds, runs] = await Promise.all([
    prisma.fieldRetentionSetting.findUnique({ where: { id: "default" } }),
    prisma.fieldLegalHold.findMany({ orderBy: [{ releasedAt: "asc" }, { placedAt: "desc" }], take: 60 }),
    prisma.fieldRetentionRun.findMany({ orderBy: { startedAt: "desc" }, take: 12 }),
  ]);
  const settings = row ? {
    workRecordsYears: row.workRecordsYears, accountingYears: row.accountingYears,
    accountingYearEndMonth: row.accountingYearEndMonth, accountingYearEndDay: row.accountingYearEndDay,
    photoMonths: row.photoMonths, locationDays: row.locationDays,
    applicationMonths: row.applicationMonths, unconfirmedDays: row.unconfirmedDays,
    destructiveDeletionEnabled: row.destructiveDeletionEnabled,
  } : { ...DEFAULT_RETENTION_SETTINGS };
  const destructive = settings.destructiveDeletionEnabled;
  const latestDryRun = runs.find((r) => r.mode === "dry_run" && r.status === "completed" && r.settingsRevision === row?.settingsRevision);
  const dryRunFailures = ((latestDryRun?.summary ?? {}) as Summary).failures ?? 0;
  const dryRunReady = Boolean(row && latestDryRun && dryRunFailures === 0);
  const activeHolds = holds.filter((h) => h.releasedAt === null);
  const releasedHolds = holds.filter((h) => h.releasedAt !== null).slice(0, 10);

  return (
    <div className="space-y-6">
      <section className={`${card} space-y-3 border-amber-200 bg-amber-50`}>
        <h2 className={h2}>Retention policy — proposed management policy</h2>
        <p className="max-w-4xl text-sm leading-relaxed text-amber-950">
          This is the proposed management retention policy pending final legal and data protection review. Nothing on this page records or implies professional legal approval. The six-year work-record, accounting, application and photograph periods, legal holds, dry-run and switch are the management proposal only until the adviser confirms the final policy.
        </p>
        <p className="max-w-4xl text-sm leading-relaxed text-slate-700">
          Essential completed work orders, completion reports, customer acknowledgements and contractual service delivery records are proposed for six years after final job closure. Accounting records are proposed for six years after the end of the relevant financial year, or longer where legally required. Non-essential job photographs are proposed for {settings.photoMonths} month(s) after closure; closed applications and their documents for {settings.applicationMonths} month(s); routine location fields on closed applications after {settings.locationDays} day(s). Legal holds pause automatic processing for matching records.
        </p>
        <p className="text-sm text-slate-700">
          Full policy: <code>docs/field-services/03-retention-policy.md</code>. Changes apply to the daily retention job and admin wording together.
        </p>
      </section>

      <section className={`${card} space-y-4`} aria-labelledby="retention-settings">
        <div>
          <h2 id="retention-settings" className={h2}>Configured periods</h2>
          <p className="mt-1 text-sm text-slate-600">Saving different periods turns destructive deletion off until a new dry run is completed and destructive deletion is enabled again.</p>
        </div>
        <form action={saveRetentionSettingsAction} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1">
            <label className={label} htmlFor="workRecordsYears">Essential work records (years)</label>
            <input id="workRecordsYears" name="workRecordsYears" type="number" min={1} max={20} required defaultValue={settings.workRecordsYears} className={field} disabled={!canManage} />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="accountingYears">Accounting records (years)</label>
            <input id="accountingYears" name="accountingYears" type="number" min={1} max={20} required defaultValue={settings.accountingYears} className={field} disabled={!canManage} />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="accountingYearEndMonth">Financial year end month</label>
            <input id="accountingYearEndMonth" name="accountingYearEndMonth" type="number" min={1} max={12} required defaultValue={settings.accountingYearEndMonth} className={field} disabled={!canManage} />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="accountingYearEndDay">Financial year end day</label>
            <input id="accountingYearEndDay" name="accountingYearEndDay" type="number" min={1} max={31} required defaultValue={settings.accountingYearEndDay} className={field} disabled={!canManage} />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="photoMonths">Non-essential photos (months)</label>
            <input id="photoMonths" name="photoMonths" type="number" min={1} max={240} required defaultValue={settings.photoMonths} className={field} disabled={!canManage} />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="locationDays">Routine location fields (days)</label>
            <input id="locationDays" name="locationDays" type="number" min={1} max={2200} required defaultValue={settings.locationDays} className={field} disabled={!canManage} />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="applicationMonths">Closed applications (months)</label>
            <input id="applicationMonths" name="applicationMonths" type="number" min={1} max={240} required defaultValue={settings.applicationMonths} className={field} disabled={!canManage} />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="unconfirmedDays">Unconfirmed registrations (days)</label>
            <input id="unconfirmedDays" name="unconfirmedDays" type="number" min={1} max={90} required defaultValue={settings.unconfirmedDays} className={field} disabled={!canManage} />
          </div>
          <div className="sm:col-span-2 xl:col-span-4">
            <button type="submit" className={primaryButton} disabled={!canManage}>Save retention periods</button>
            {!canManage && <p className="mt-2 text-sm text-slate-600">Only an administrator can change retention settings, legal holds or deletion controls.</p>}
          </div>
        </form>
      </section>

      <section className={`${card} space-y-4`} aria-labelledby="retention-switch">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="retention-switch" className={h2}>Destructive deletion</h2>
          <span className={`${pill} ${destructive ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-700"}`}>{destructive ? "Enabled" : "Disabled — dry run only"}</span>
        </div>
        <p className="max-w-3xl text-sm text-slate-600">
          The daily cron runs a dry run while destructive deletion is off. Before enabling destructive deletion in production, run a dry run with the current settings and review the result. Production destructive deletion is blocked until a clean dry run exists after the latest settings change.
        </p>
        {!destructive && (
          <>
            <p className={`text-sm ${dryRunReady ? "text-emerald-700" : "text-amber-800"}`}>
              {dryRunReady ? `Clean dry run recorded ${when(latestDryRun!.startedAt)}.` : "No clean dry run after the latest settings change yet."}
            </p>
            <form action={runRetentionDryRunAction}>
              <button type="submit" className={secondaryButton} disabled={!canManage}>Run dry run now</button>
            </form>
            <form action={enableDestructiveRetentionAction} className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <label className={label} htmlFor="confirmation">Type ENABLE DESTRUCTIVE RETENTION to confirm</label>
                <input id="confirmation" name="confirmation" required maxLength={120} className={field} disabled={!canManage || !dryRunReady} autoComplete="off" />
              </div>
              <button type="submit" className={primaryButton} disabled={!canManage || !dryRunReady}>Enable destructive deletion</button>
            </form>
          </>
        )}
        {destructive && (
          <form action={disableDestructiveRetentionAction}>
            <button type="submit" className={secondaryButton} disabled={!canManage}>Disable destructive deletion</button>
          </form>
        )}
      </section>

      <section className={`${card} space-y-4`} aria-labelledby="legal-holds">
        <div>
          <h2 id="legal-holds" className={h2}>Legal holds</h2>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            A hold stops automatic retention processing for matching records. Active open invoice disputes and outstanding financial obligations (owed pay, claimed expenses, unpaid issued invoices) also block automatic processing until cleared.
          </p>
        </div>
        <form action={placeLegalHoldAction} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <div className="space-y-1">
            <label className={label} htmlFor="hold-scope">Scope</label>
            <select id="hold-scope" name="scope" defaultValue="job" className={field} disabled={!canManage}>
              {RETENTION_SCOPES.map((s) => <option key={s} value={s}>{RETENTION_SCOPE_LABEL[s]}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="hold-target">Record reference (blank for global)</label>
            <input id="hold-target" name="targetId" maxLength={64} className={field} disabled={!canManage} placeholder="UUID for the chosen scope" />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="hold-category">Category</label>
            <select id="hold-category" name="category" defaultValue="dispute" className={field} disabled={!canManage}>
              {LEGAL_HOLD_CATEGORIES.map((c) => <option key={c} value={c}>{LEGAL_HOLD_CATEGORY_LABEL[c]}</option>)}
            </select>
          </div>
          <div className="space-y-1 sm:col-span-2">
            <label className={label} htmlFor="hold-reason">Reason</label>
            <input id="hold-reason" name="reason" required maxLength={500} className={field} disabled={!canManage} />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="hold-note">Internal note (optional)</label>
            <input id="hold-note" name="note" maxLength={2000} className={field} disabled={!canManage} />
          </div>
          <div className="sm:col-span-2 xl:col-span-3">
            <button type="submit" className={primaryButton} disabled={!canManage}>Place legal hold</button>
          </div>
        </form>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500">
              <tr><th className="py-2 pr-3">Scope / reference</th><th className="py-2 pr-3">Category</th><th className="py-2 pr-3">Reason</th><th className="py-2 pr-3">Placed</th><th className="py-2">Release</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeHolds.length === 0 && <tr><td colSpan={5} className="py-4 text-slate-500">No active legal holds.</td></tr>}
              {activeHolds.map((h) => (
                <tr key={h.id}>
                  <td className="py-3 pr-3 align-top"><strong>{RETENTION_SCOPE_LABEL[h.scope as keyof typeof RETENTION_SCOPE_LABEL] ?? h.scope}</strong><br /><code className="text-xs text-slate-500">{h.targetId ?? "all records"}</code></td>
                  <td className="py-3 pr-3 align-top">{LEGAL_HOLD_CATEGORY_LABEL[h.category as keyof typeof LEGAL_HOLD_CATEGORY_LABEL] ?? h.category}</td>
                  <td className="py-3 pr-3 align-top"><p>{h.reason}</p>{h.note && <p className="mt-1 text-xs text-slate-500">{h.note}</p>}</td>
                  <td className="py-3 pr-3 align-top whitespace-nowrap">{when(h.placedAt)}</td>
                  <td className="py-3 align-top">
                    <form action={releaseLegalHoldAction} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="holdId" value={h.id} />
                      <input name="releaseReason" required maxLength={500} placeholder="Release reason" className={`${field} min-w-40`} disabled={!canManage} aria-label="Release reason" />
                      <button type="submit" className={secondaryButton} disabled={!canManage}>Release</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {releasedHolds.length > 0 && (
          <details className="text-sm text-slate-600">
            <summary className="cursor-pointer font-bold">Recently released holds</summary>
            <ul className="mt-2 space-y-1">
              {releasedHolds.map((h) => (
                <li key={h.id}>{RETENTION_SCOPE_LABEL[h.scope as keyof typeof RETENTION_SCOPE_LABEL] ?? h.scope} {h.targetId ?? "all records"} — released {when(h.releasedAt!)}: {h.releaseReason}</li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className={`${card} space-y-4`} aria-labelledby="retention-runs">
        <h2 id="retention-runs" className={h2}>Recent retention runs</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500">
              <tr><th className="py-2 pr-3">Started</th><th className="py-2 pr-3">Mode</th><th className="py-2 pr-3">Trigger</th><th className="py-2 pr-3">Status</th><th className="py-2">Result</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {runs.length === 0 && <tr><td colSpan={5} className="py-4 text-slate-500">No retention runs recorded yet.</td></tr>}
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className="py-3 pr-3 whitespace-nowrap">{when(r.startedAt)}</td>
                  <td className="py-3 pr-3">{r.mode === "dry_run" ? "Dry run" : "Apply"}</td>
                  <td className="py-3 pr-3">{r.trigger}</td>
                  <td className="py-3 pr-3"><span className={`${pill} ${r.status === "completed" ? "bg-emerald-50 text-emerald-700" : r.status === "failed" ? "bg-rose-50 text-rose-700" : "bg-sky-50 text-sky-800"}`}>{r.status}</span></td>
                  <td className="py-3">{r.errorSummary ?? summaryText(r.summary)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-slate-500">Runs contain counts only, never names, addresses or message contents.</p>
      </section>
    </div>
  );
}
