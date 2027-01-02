import * as React from "react";
import Link from "next/link";
import { card, field, label, pill, primaryButton } from "@/components/admin/procurement/ui";
import type { UserRole } from "@/generated/prisma";
import { jobMargin } from "@/lib/field-services/commercial";
import { formatMarginBp } from "@/lib/field-services/commercial-core";
import { penceToPounds } from "@/lib/field-services/core";
import { money } from "@/lib/field-services/jobs-core";
import { saveJobCommercialAction } from "@/lib/field-services/staff-partner-actions";
import { prisma } from "@/lib/prisma";
import { canManageCommercial, canViewCommercial } from "@/lib/roles";

const h2 = "font-outfit text-lg font-black text-[#041635]";
const link = "font-bold text-[#0f5aab] hover:underline";

/** Customer charge, expected direct costs and contribution. Staff-only; never shown in engineer views. */
export async function JobCommercialPanel({ jobId, status, role }: { jobId: string; status: string; role: UserRole }) {
  if (!canViewCommercial(role)) return null;
  const data = await jobMargin(jobId);
  const canManage = canManageCommercial(role) && status === "draft";
  const [orgs, services] = canManage
    ? await Promise.all([
        prisma.partnerOrganisation.findMany({ where: { status: { not: "closed" } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
        prisma.serviceCatalogueItem.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }], select: { id: true, name: true, active: true } }),
      ])
    : [[], []];
  const c = data?.commercial;
  const tone = data ? (data.margin.belowMinimum ? "bg-rose-50 text-rose-800" : data.margin.belowTarget ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800") : "bg-slate-100 text-slate-600";
  return (
    <section className={`${card} space-y-3 text-sm`} aria-labelledby="commercial">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="commercial" className={h2}>Commercial</h2>
        <Link href="/admin/field-services?tab=rates" className={`text-xs ${link}`}>Rate cards</Link>
      </div>
      {data && c ? (
        <>
          <dl className="space-y-1.5">
            <div className="flex justify-between gap-3"><dt className="text-slate-600">Customer charge (net)</dt><dd className="font-bold tabular-nums text-[#041635]">{money(c.customerChargePence)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-600">VAT at {c.vatRateBp / 100}%</dt><dd className="tabular-nums text-slate-700">{money(data.margin.vatPence)}</dd></div>
            <div className="flex justify-between gap-3 border-b border-slate-100 pb-1.5"><dt className="text-slate-600">Total invoice</dt><dd className="font-bold tabular-nums text-[#041635]">{money(data.margin.totalInvoicePence)}</dd></div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-600">Engineer pay + travel{(data.engineersRequired ?? 1) > 1 ? ` × ${data.engineersRequired}` : ""}</dt>
              <dd className="tabular-nums text-slate-700">{money((data.payPence + data.travelPence) * Math.max(1, data.engineersRequired ?? 1))}</dd>
            </div>
            {data.approvedExpensesPence > 0 && <div className="flex justify-between gap-3"><dt className="text-slate-600">Approved expenses</dt><dd className="tabular-nums text-slate-700">{money(data.approvedExpensesPence)}</dd></div>}
            <div className="flex justify-between gap-3"><dt className="text-slate-600">Other direct costs</dt><dd className="tabular-nums text-slate-700">{money(c.otherDirectCostPence)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="font-bold text-[#041635]">Contribution</dt><dd className="font-bold tabular-nums text-[#041635]">{money(data.margin.contributionPence)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="font-bold text-[#041635]">Contribution margin</dt><dd><span className={`${pill} ${tone}`}>{formatMarginBp(data.margin.marginBp)}</span></dd></div>
          </dl>
          <p className="text-xs leading-relaxed text-slate-500">
            Customer source: {c.CustomerRateVersion ? `${c.CustomerRateVersion.RateCard.name} v${c.CustomerRateVersion.version}` : c.exceptionReason ? "approved override or quotation" : "manual"}.
            Engineer pay source: {c.EngineerRateVersion ? `${c.EngineerRateVersion.RateCard.name} v${c.EngineerRateVersion.version}` : "manual"}.
            {c.Service ? ` Service: ${c.Service.name}.` : ""}{c.Organisation ? ` Partner: ${c.Organisation.name}.` : ""}
            {data.margin.belowMinimum ? " Below the minimum margin." : data.margin.belowTarget ? " Below the target margin." : ""}
          </p>
          {c.exceptionReason && <p className="rounded-xl bg-amber-50 p-2 text-xs leading-relaxed text-amber-900">Exception recorded: {c.exceptionReason}</p>}
        </>
      ) : (
        <p className="text-slate-600">No commercial snapshot yet. The customer charge and contribution are not stored for this job.</p>
      )}
      {canManage ? (
        <details open={!c} className="border-t border-slate-100 pt-3">
          <summary className="cursor-pointer font-bold text-[#0f5aab]">{c ? "Change commercial details while draft" : "Set commercial details"}</summary>
          <form action={saveJobCommercialAction} className="mt-3 space-y-3">
            <input type="hidden" name="jobId" value={jobId} />
            <div className="space-y-1">
              <label htmlFor="commercial-org" className={label}>Partner organisation (optional)</label>
              <select id="commercial-org" name="partnerOrganisationId" defaultValue={c?.partnerOrganisationId ?? ""} className={field}>
                <option value="">None</option>
                {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="commercial-service" className={label}>Service (optional)</label>
              <select id="commercial-service" name="serviceId" defaultValue={c?.serviceId ?? ""} className={field}>
                <option value="">None</option>
                {services.map((s) => <option key={s.id} value={s.id}>{s.name}{s.active ? "" : " (retired)"}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="commercial-contract" className={label}>Contract reference (optional)</label>
              <input id="commercial-contract" name="contractRef" maxLength={120} className={field} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="commercial-charge" className={label}>Customer charge £ (blank = rate card)</label>
                <input id="commercial-charge" name="customerCharge" inputMode="decimal" maxLength={12} defaultValue={c ? penceToPounds(c.customerChargePence) : ""} className={field} />
              </div>
              <div className="space-y-1">
                <label htmlFor="commercial-other" className={label}>Other direct costs £</label>
                <input id="commercial-other" name="otherDirectCost" inputMode="decimal" maxLength={12} defaultValue={c ? penceToPounds(c.otherDirectCostPence) : "0.00"} className={field} />
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="commercial-vat" className={label}>VAT treatment</label>
              <select id="commercial-vat" name="vatRateBp" defaultValue={String(c?.vatRateBp ?? 2000)} className={field}>
                <option value="2000">20% VAT</option>
                <option value="0">0% / outside scope</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="commercial-reason" className={label}>Exception reason (below minimum or rate override)</label>
              <textarea id="commercial-reason" name="exceptionReason" maxLength={500} rows={2} className={field} />
            </div>
            <p className="text-xs leading-relaxed text-slate-500">A blank charge uses the active customer rate card. Where an active engineer compensation card matches, its resolved amount becomes the job&apos;s pay. Below the minimum margin only the founder can approve, with a reason.</p>
            <button type="submit" className={primaryButton}>Save commercial details</button>
          </form>
        </details>
      ) : status !== "draft" && !data ? <p className="text-xs text-slate-500">Commercial details can only be set while the job is a draft.</p> : null}
    </section>
  );
}
