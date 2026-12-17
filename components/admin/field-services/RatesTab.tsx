import * as React from "react";
import { card, field, label, primaryButton, secondaryButton } from "@/components/admin/procurement/ui";
import { ENGAGEMENT_CLASSES, SKILL_LEVELS, penceToPounds } from "@/lib/field-services/core";
import {
  commercialSettingProblems, dateOnly, DEFAULT_COMMERCIAL_SETTINGS, nextRateVersionStatuses,
  RATE_KINDS, RATE_KIND_UNIT, RATE_SIDES, RATE_VERSION_LABEL, rateKindLabel,
} from "@/lib/field-services/commercial-core";
import { moveRateVersionAction, createRateCardAction, saveCommercialSettingsAction, saveRateVersionAction } from "@/lib/field-services/staff-partner-actions";
import { prisma } from "@/lib/prisma";

const h2 = "font-outfit text-lg font-black text-[#041635]";

type Option = { id: string; name: string };
type VersionDefaults = {
  id?: string; rateCardId: string; currency?: string; country?: string; region?: string | null;
  partnerOrganisationId?: string | null; contractRef?: string | null; serviceId?: string | null;
  serviceCategory?: string | null; skillLevel?: string | null; engagementClass?: string | null;
  urgency?: string | null; serviceLevel?: string | null; contractDurationMonths?: number | null;
  effectiveFrom?: Date; effectiveTo?: Date | null; notes?: string | null; entries?: { kind: string; amountPence: number }[];
};

function VersionFields({ v, orgs, services, categories }: { v: VersionDefaults; orgs: Option[]; services: Option[]; categories: string[] }) {
  const amounts = new Map((v.entries ?? []).map((e) => [e.kind, e.amountPence]));
  const key = v.id ?? `new-${v.rateCardId}`;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      {v.id ? <input type="hidden" name="versionId" value={v.id} /> : null}
      <input type="hidden" name="rateCardId" value={v.rateCardId} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1"><label className={label} htmlFor={`from-${key}`}>Effective from</label><input id={`from-${key}`} name="effectiveFrom" type="date" required defaultValue={v.effectiveFrom ? dateOnly(v.effectiveFrom) : today} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`to-${key}`}>Effective to (blank = open)</label><input id={`to-${key}`} name="effectiveTo" type="date" defaultValue={v.effectiveTo ? dateOnly(v.effectiveTo) : ""} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`cur-${key}`}>Currency</label><input id={`cur-${key}`} name="currency" required maxLength={3} defaultValue={v.currency ?? "GBP"} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`ctry-${key}`}>Country</label><input id={`ctry-${key}`} name="country" required maxLength={2} defaultValue={v.country ?? "GB"} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`reg-${key}`}>Region (optional)</label><input id={`reg-${key}`} name="region" maxLength={120} defaultValue={v.region ?? ""} className={field} placeholder="For example SA" /></div>
        <div className="space-y-1"><label className={label} htmlFor={`org-${key}`}>Customer organisation (optional)</label><select id={`org-${key}`} name="partnerOrganisationId" defaultValue={v.partnerOrganisationId ?? ""} className={field}><option value="">Any customer</option>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></div>
        <div className="space-y-1"><label className={label} htmlFor={`ref-${key}`}>Contract reference (optional)</label><input id={`ref-${key}`} name="contractRef" maxLength={120} defaultValue={v.contractRef ?? ""} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`svc-${key}`}>Service (optional)</label><select id={`svc-${key}`} name="serviceId" defaultValue={v.serviceId ?? ""} className={field}><option value="">Any service</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div className="space-y-1"><label className={label} htmlFor={`scat-${key}`}>Service category (optional)</label><select id={`scat-${key}`} name="serviceCategory" defaultValue={v.serviceCategory ?? ""} className={field}><option value="">Any category</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
        <div className="space-y-1"><label className={label} htmlFor={`lvl-${key}`}>Skill level (optional)</label><select id={`lvl-${key}`} name="skillLevel" defaultValue={v.skillLevel ?? ""} className={field}><option value="">Any level</option>{Object.keys(SKILL_LEVELS).map((k) => <option key={k} value={k}>{SKILL_LEVELS[k as keyof typeof SKILL_LEVELS]}</option>)}</select></div>
        <div className="space-y-1"><label className={label} htmlFor={`eng-${key}`}>Engineer classification (optional)</label><select id={`eng-${key}`} name="engagementClass" defaultValue={v.engagementClass ?? ""} className={field}><option value="">Any classification</option>{Object.entries(ENGAGEMENT_CLASSES).map(([k, text]) => <option key={k} value={k}>{text}</option>)}</select></div>
        <div className="space-y-1"><label className={label} htmlFor={`urg-${key}`}>Urgency (optional)</label><select id={`urg-${key}`} name="urgency" defaultValue={v.urgency ?? ""} className={field}><option value="">Any urgency</option><option value="standard">Standard</option><option value="urgent">Urgent</option><option value="emergency">Emergency</option></select></div>
        <div className="space-y-1"><label className={label} htmlFor={`sl-${key}`}>Service level (optional)</label><input id={`sl-${key}`} name="serviceLevel" maxLength={120} defaultValue={v.serviceLevel ?? ""} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`term-${key}`}>Contract duration in months (optional)</label><input id={`term-${key}`} name="contractDurationMonths" type="number" min={1} max={120} defaultValue={v.contractDurationMonths ?? ""} className={field} /></div>
        <div className="space-y-1 sm:col-span-2 lg:col-span-2"><label className={label} htmlFor={`notes-${key}`}>Notes (internal)</label><input id={`notes-${key}`} name="notes" maxLength={2000} defaultValue={v.notes ?? ""} className={field} /></div>
      </div>
      <fieldset className="space-y-2">
        <legend className={label}>Rates in this version (leave a row blank to omit it)</legend>
        <div className="grid gap-x-4 gap-y-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-2 lg:grid-cols-3">
          {(Object.keys(RATE_KINDS) as (keyof typeof RATE_KINDS)[]).map((kind) => (
            <div key={kind} className="flex items-center gap-2">
              <input type="hidden" name="entryKind" value={kind} />
              <label htmlFor={`amt-${key}-${kind}`} className="min-w-0 flex-1 text-sm text-slate-700">{rateKindLabel(kind)} <span className="text-xs text-slate-400">per {RATE_KIND_UNIT[kind]}</span></label>
              <div className="flex items-center gap-1"><span className="text-xs text-slate-500">£</span><input id={`amt-${key}-${kind}`} name="entryAmount" inputMode="decimal" maxLength={12} defaultValue={amounts.has(kind) ? penceToPounds(amounts.get(kind)!) : ""} className={`${field} w-28`} /></div>
            </div>
          ))}
        </div>
      </fieldset>
    </>
  );
}

export async function RatesTab() {
  const [cards, orgs, services, setting] = await Promise.all([
    prisma.rateCard.findMany({
      orderBy: [{ side: "asc" }, { name: "asc" }],
      include: { Version: { orderBy: { version: "desc" }, include: { Entry: { orderBy: { kind: "asc" } } } } },
    }),
    prisma.partnerOrganisation.findMany({ where: { status: { not: "closed" } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.serviceCatalogueItem.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }], select: { id: true, name: true, category: true } }),
    prisma.fieldCommercialSetting.findUnique({ where: { id: "default" } }),
  ]);
  const settings = setting ? { targetMarginBp: setting.targetMarginBp, minimumMarginBp: setting.minimumMarginBp, approvalThresholdPence: setting.approvalThresholdPence } : DEFAULT_COMMERCIAL_SETTINGS;
  const settingProblems = commercialSettingProblems(settings);
  const categories = [...new Set(services.map((s) => s.category))];
  return (
    <div className="space-y-6">
      <p className="max-w-4xl text-sm leading-relaxed text-slate-600">
        Customer billing and engineer compensation are separate rate cards with independent precedence. Customer order: job quotation or approved override, customer contract (organisation + contract reference), customer, regional, standard. Engineer order: classification, regional, standard. Each card is versioned draft → under review → approved → active → expired → archived; only one active version may match the same scope and rate kind. Rates are snapshot into each job before it is offered; accepted pay never changes when a card changes.
      </p>

      <section className={`${card} space-y-4`} aria-labelledby="settings">
        <div>
          <h2 id="settings" className={h2}>Margin controls</h2>
          <p className="mt-1 text-sm text-slate-600">Contribution is customer charge (excluding VAT) minus engineer pay, travel and other direct costs. Below the minimum margin needs the founder&apos;s written reason; below target is highlighted only.</p>
          {settingProblems.length > 0 && <p className="mt-1 text-sm font-bold text-rose-700">{settingProblems[0]}</p>}
        </div>
        <form action={saveCommercialSettingsAction} className="grid gap-4 sm:grid-cols-4">
          <div className="space-y-1"><label className={label} htmlFor="targetMargin">Target margin (%)</label><input id="targetMargin" name="targetMargin" inputMode="decimal" required defaultValue={(settings.targetMarginBp / 100).toFixed(2)} className={field} /></div>
          <div className="space-y-1"><label className={label} htmlFor="minimumMargin">Minimum margin (%)</label><input id="minimumMargin" name="minimumMargin" inputMode="decimal" required defaultValue={(settings.minimumMarginBp / 100).toFixed(2)} className={field} /></div>
          <div className="space-y-1"><label className={label} htmlFor="approvalThreshold">Approval threshold (£)</label><input id="approvalThreshold" name="approvalThreshold" inputMode="decimal" required defaultValue={penceToPounds(settings.approvalThresholdPence)} className={field} /></div>
          <div className="flex items-end"><button type="submit" className={primaryButton}>Save margin controls</button></div>
        </form>
      </section>

      <details className={card}>
        <summary className="cursor-pointer font-outfit text-lg font-black text-[#041635]">New rate card</summary>
        <form action={createRateCardAction} className="mt-4 grid gap-4 sm:grid-cols-3">
          <div className="space-y-1"><label className={label} htmlFor="card-side">Side</label><select id="card-side" name="side" className={field}><option value="customer">Customer billing</option><option value="engineer">Engineer compensation</option></select></div>
          <div className="space-y-1"><label className={label} htmlFor="card-name">Name</label><input id="card-name" name="name" required maxLength={120} className={field} /></div>
          <div className="space-y-1"><label className={label} htmlFor="card-notes">Notes (internal)</label><input id="card-notes" name="notes" maxLength={2000} className={field} /></div>
          <div className="sm:col-span-3"><button type="submit" className={primaryButton}>Create rate card</button></div>
        </form>
      </details>

      {cards.length === 0 && <p className={`${card} text-sm text-slate-600`}>No rate cards yet. Create one for customer billing and one for engineer compensation.</p>}

      {cards.map((cardRow) => (
        <section key={cardRow.id} className={`${card} space-y-4`} aria-labelledby={`card-${cardRow.id}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id={`card-${cardRow.id}`} className={h2}>{cardRow.name} <span className="text-sm font-semibold text-slate-500">· {RATE_SIDES[cardRow.side as keyof typeof RATE_SIDES] ?? cardRow.side}</span></h2>
            {cardRow.notes && <p className="text-xs text-slate-500">{cardRow.notes}</p>}
          </div>
          {cardRow.Version.length === 0 ? <p className="text-sm text-slate-600">No versions yet.</p> : (
            <div className="space-y-3">
              {cardRow.Version.map((v) => {
                const next = nextRateVersionStatuses(v.status);
                const scope = [
                  v.region && `region ${v.region}`, v.partnerOrganisationId && `organisation ${orgs.find((o) => o.id === v.partnerOrganisationId)?.name ?? v.partnerOrganisationId}`,
                  v.contractRef && `contract ${v.contractRef}`, v.serviceId && `service ${services.find((s) => s.id === v.serviceId)?.name ?? v.serviceId}`,
                  v.serviceCategory && `category ${v.serviceCategory}`, v.skillLevel && `skill ${v.skillLevel}`, v.engagementClass && `classification ${ENGAGEMENT_CLASSES[v.engagementClass as keyof typeof ENGAGEMENT_CLASSES] ?? v.engagementClass}`,
                  v.urgency && `urgency ${v.urgency}`, v.serviceLevel && `SLA ${v.serviceLevel}`, v.contractDurationMonths && `term ${v.contractDurationMonths}m`,
                ].filter(Boolean);
                return (
                  <div key={v.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold text-[#041635]">Version {v.version} <span className="ml-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">{RATE_VERSION_LABEL[v.status as keyof typeof RATE_VERSION_LABEL] ?? v.status}</span></p>
                      <p className="text-xs text-slate-500">{v.currency} · {v.country} · {dateOnly(v.effectiveFrom)} to {v.effectiveTo ? dateOnly(v.effectiveTo) : "open"}</p>
                    </div>
                    {scope.length > 0 && <p className="mt-1 text-xs text-slate-500">{scope.join(" · ")}</p>}
                    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
                      {v.Entry.map((e) => <li key={e.id}><strong>{rateKindLabel(e.kind)}:</strong> £{penceToPounds(e.amountPence)} / {e.unit ?? RATE_KIND_UNIT[e.kind as keyof typeof RATE_KIND_UNIT] ?? "unit"}</li>)}
                    </ul>
                    {next.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {next.map((to) => (
                          <form key={to} action={moveRateVersionAction}>
                            <input type="hidden" name="versionId" value={v.id} />
                            <input type="hidden" name="to" value={to} />
                            <button type="submit" className={secondaryButton}>{to === "under_review" ? "Submit for review" : to === "approved" ? "Approve" : to === "active" ? "Activate" : to === "draft" ? "Back to draft" : to === "expired" ? "Mark expired" : "Archive"}</button>
                          </form>
                        ))}
                      </div>
                    )}
                    {v.status === "draft" && (
                      <details className="mt-3">
                        <summary className="cursor-pointer text-sm font-bold text-[#0f5aab]">Edit draft version</summary>
                        <form action={saveRateVersionAction} className="mt-3 space-y-4">
                          <VersionFields v={{ id: v.id, rateCardId: cardRow.id, currency: v.currency, country: v.country, region: v.region, partnerOrganisationId: v.partnerOrganisationId, contractRef: v.contractRef, serviceId: v.serviceId, serviceCategory: v.serviceCategory, skillLevel: v.skillLevel, engagementClass: v.engagementClass, urgency: v.urgency, serviceLevel: v.serviceLevel, contractDurationMonths: v.contractDurationMonths, effectiveFrom: v.effectiveFrom, effectiveTo: v.effectiveTo, notes: v.notes, entries: v.Entry.map((e) => ({ kind: e.kind, amountPence: e.amountPence })) }} orgs={orgs} services={services} categories={categories} />
                          <button type="submit" className={primaryButton}>Save draft version</button>
                        </form>
                      </details>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <details>
            <summary className="cursor-pointer text-sm font-bold text-[#0f5aab]">Add a new version to {cardRow.name}</summary>
            <form action={saveRateVersionAction} className="mt-3 space-y-4">
              <VersionFields v={{ rateCardId: cardRow.id }} orgs={orgs} services={services} categories={categories} />
              <button type="submit" className={primaryButton}>Save draft version</button>
            </form>
          </details>
        </section>
      ))}
    </div>
  );
}
