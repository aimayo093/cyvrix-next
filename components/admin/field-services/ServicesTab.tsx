import * as React from "react";
import { card, field, label, primaryButton, secondaryButton } from "@/components/admin/procurement/ui";
import { REPORT_FIELD_KINDS, reportFieldKindLabel } from "@/lib/field-services/report-forms-core";
import { saveServiceItemAction, setServiceActiveAction } from "@/lib/field-services/staff-partner-actions";
import { saveReportFieldAction, setReportFieldActiveAction } from "@/lib/field-services/staff-report-actions";
import { prisma } from "@/lib/prisma";

type Skill = { id: string; name: string; category: string };
type ServiceDefaults = {
  id?: string; name?: string; category?: string; description?: string | null; minExperienceYears?: number | null;
  requiredCertifications?: string | null; requiredTools?: string | null; insuranceRequirements?: string | null;
  securityRequirements?: string | null; standardDurationMinutes?: number | null; slaRequirements?: string | null;
  pricingNotes?: string | null; reportingRequirements?: string | null; evidenceRequirements?: string | null;
  minimumPhotos?: number | null; regionalAvailability?: string | null; skillIds?: string[];
};

const textArea = `${field} min-h-20`;

function Fields({ service = {}, skills }: { service?: ServiceDefaults; skills: Skill[] }) {
  const byCategory = [...new Set(skills.map((s) => s.category))];
  return (
    <>
      {service.id && <input type="hidden" name="serviceId" value={service.id} />}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1"><label className={label} htmlFor={`name-${service.id ?? "new"}`}>Service name</label><input id={`name-${service.id ?? "new"}`} name="name" required maxLength={120} defaultValue={service.name ?? ""} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`cat-${service.id ?? "new"}`}>Category</label><select id={`cat-${service.id ?? "new"}`} name="category" required defaultValue={service.category ?? ""} className={field}><option value="" disabled>Choose a category</option>{["End-user computing", "Data centre engineering", "Network engineering", "Infrastructure services", "Enterprise projects", "Specialist services"].map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
        <div className="space-y-1"><label className={label} htmlFor={`dur-${service.id ?? "new"}`}>Standard duration (minutes)</label><input id={`dur-${service.id ?? "new"}`} name="standardDurationMinutes" type="number" min={15} max={1440} step={15} defaultValue={service.standardDurationMinutes ?? ""} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`exp-${service.id ?? "new"}`}>Minimum experience (years)</label><input id={`exp-${service.id ?? "new"}`} name="minExperienceYears" type="number" min={0} max={60} defaultValue={service.minExperienceYears ?? ""} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`photos-${service.id ?? "new"}`}>Minimum report photos</label><input id={`photos-${service.id ?? "new"}`} name="minimumPhotos" type="number" min={0} max={20} defaultValue={service.minimumPhotos ?? 0} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`reg-${service.id ?? "new"}`}>Regional availability</label><input id={`reg-${service.id ?? "new"}`} name="regionalAvailability" maxLength={4000} defaultValue={service.regionalAvailability ?? ""} className={field} placeholder="Leave blank for wherever approved engineers cover" /></div>
        <div className="space-y-1 lg:col-span-3"><label className={label} htmlFor={`desc-${service.id ?? "new"}`}>Description</label><textarea id={`desc-${service.id ?? "new"}`} name="description" maxLength={4000} rows={2} defaultValue={service.description ?? ""} className={textArea} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`cert-${service.id ?? "new"}`}>Required certifications</label><textarea id={`cert-${service.id ?? "new"}`} name="requiredCertifications" maxLength={4000} rows={2} defaultValue={service.requiredCertifications ?? ""} className={textArea} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`tools-${service.id ?? "new"}`}>Required tools</label><textarea id={`tools-${service.id ?? "new"}`} name="requiredTools" maxLength={4000} rows={2} defaultValue={service.requiredTools ?? ""} className={textArea} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`ins-${service.id ?? "new"}`}>Insurance requirements</label><textarea id={`ins-${service.id ?? "new"}`} name="insuranceRequirements" maxLength={4000} rows={2} defaultValue={service.insuranceRequirements ?? ""} className={textArea} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`sec-${service.id ?? "new"}`}>Security requirements</label><textarea id={`sec-${service.id ?? "new"}`} name="securityRequirements" maxLength={4000} rows={2} defaultValue={service.securityRequirements ?? ""} className={textArea} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`sla-${service.id ?? "new"}`}>Service-level requirements</label><textarea id={`sla-${service.id ?? "new"}`} name="slaRequirements" maxLength={4000} rows={2} defaultValue={service.slaRequirements ?? ""} className={textArea} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`price-${service.id ?? "new"}`}>Pricing notes</label><textarea id={`price-${service.id ?? "new"}`} name="pricingNotes" maxLength={4000} rows={2} defaultValue={service.pricingNotes ?? ""} className={textArea} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`rep-${service.id ?? "new"}`}>Reporting requirements</label><textarea id={`rep-${service.id ?? "new"}`} name="reportingRequirements" maxLength={4000} rows={2} defaultValue={service.reportingRequirements ?? ""} className={textArea} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`ev-${service.id ?? "new"}`}>Evidence requirements</label><textarea id={`ev-${service.id ?? "new"}`} name="evidenceRequirements" maxLength={4000} rows={2} defaultValue={service.evidenceRequirements ?? ""} className={textArea} /></div>
      </div>
      <fieldset className="space-y-2">
        <legend className={label}>Skills this service needs</legend>
        <div className="grid gap-x-4 gap-y-1 rounded-xl border border-slate-200 p-3 sm:grid-cols-2 lg:grid-cols-3">
          {byCategory.map((cat) => (
            <div key={cat}>
              <p className="text-xs font-bold text-slate-500">{cat}</p>
              {skills.filter((s) => s.category === cat).map((s) => (
                <label key={s.id} className="flex min-h-8 items-center gap-2 text-sm text-slate-800">
                  <input type="checkbox" name="skillIds" value={s.id} defaultChecked={service.skillIds?.includes(s.id)} className="h-4 w-4 accent-[#0f5aab]" />
                  {s.name}
                </label>
              ))}
            </div>
          ))}
        </div>
      </fieldset>
    </>
  );
}

function ReportFieldFields({ f, services, categories }: { f?: { id?: string; serviceId?: string | null; serviceCategory?: string | null; key?: string; label?: string; kind?: string; required?: boolean; options?: string[]; helpText?: string | null; sortOrder?: number; active?: boolean }; services: { id: string; name: string }[]; categories: string[] }) {
  const key = f?.id ?? "new";
  return (
    <div className="space-y-4">
      {f?.id && <input type="hidden" name="fieldId" value={f.id} />}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1"><label className={label} htmlFor={`rf-key-${key}`}>Field key</label><input id={`rf-key-${key}`} name="fieldKey" required maxLength={41} defaultValue={f?.key ?? ""} placeholder="e.g. serial_numbers" className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`rf-label-${key}`}>Question / label</label><input id={`rf-label-${key}`} name="label" required maxLength={160} defaultValue={f?.label ?? ""} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`rf-kind-${key}`}>Type</label><select id={`rf-kind-${key}`} name="kind" defaultValue={f?.kind ?? "text"} className={field}>{Object.entries(REPORT_FIELD_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div className="space-y-1"><label className={label} htmlFor={`rf-sort-${key}`}>Sort order</label><input id={`rf-sort-${key}`} name="sortOrder" type="number" min={0} max={10000} defaultValue={f?.sortOrder ?? 10} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`rf-service-${key}`}>Service (optional)</label><select id={`rf-service-${key}`} name="serviceId" defaultValue={f?.serviceId ?? ""} className={field}><option value="">Any service</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div className="space-y-1"><label className={label} htmlFor={`rf-cat-${key}`}>Service category (optional)</label><select id={`rf-cat-${key}`} name="serviceCategory" defaultValue={f?.serviceCategory ?? ""} className={field}><option value="">Any category</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
        <div className="space-y-1"><label className={label} htmlFor={`rf-help-${key}`}>Help text (optional)</label><input id={`rf-help-${key}`} name="helpText" maxLength={500} defaultValue={f?.helpText ?? ""} className={field} /></div>
        <div className="space-y-1"><label className={label} htmlFor={`rf-options-${key}`}>Options for choose-from-list (one per line)</label><textarea id={`rf-options-${key}`} name="options" rows={2} className={`${field} min-h-16`} defaultValue={(f?.options ?? []).join("\n")} /></div>
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex min-h-9 items-center gap-2"><input type="checkbox" name="required" defaultChecked={f?.required} className="h-4 w-4 accent-[#0f5aab]" /> Required</label>
      </div>
    </div>
  );
}

export async function ServicesTab() {
  const [services, skills, reportFields] = await Promise.all([
    prisma.serviceCatalogueItem.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }], include: { Skill: { select: { skillId: true } } } }),
    prisma.skillCatalogueItem.findMany({ where: { active: true }, orderBy: [{ category: "asc" }, { name: "asc" }], select: { id: true, name: true, category: true } }),
    prisma.reportFormField.findMany({ orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
  ]);
  const categories = [...new Set(services.map((s) => s.category))];
  const serviceOptions = services.map((s) => ({ id: s.id, name: s.name }));
  return (
    <div className="space-y-5">
      <p className="max-w-3xl text-sm leading-relaxed text-slate-600">
        The configurable service catalogue. Every service records the skills, experience, certifications, tools, insurance, security, SLA, pricing, reporting, evidence and regional requirements. The database starts with a catalogue; administrators can edit or retire any entry here without a deploy.
      </p>
      <details className={card}>
        <summary className="cursor-pointer font-outfit text-lg font-black text-[#041635]">Add a service</summary>
        <form action={saveServiceItemAction} className="mt-4 space-y-4">
          <Fields skills={skills} />
          <button type="submit" className={primaryButton}>Add service</button>
        </form>
      </details>
      <div className="space-y-3">
        {services.map((s) => (
          <details key={s.id} className={card}>
            <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
              <span className="font-outfit text-base font-black text-[#041635]">{s.name} <span className="text-sm font-semibold text-slate-500">· {s.category}</span></span>
              <span className={`${s.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"} rounded-full px-2.5 py-0.5 text-xs font-bold`}>{s.active ? "Offered" : "Retired"}</span>
            </summary>
            <div className="mt-4 space-y-4">
              <p className="text-xs text-slate-500">Key: {s.key} · {s.Skill.length} skill{s.Skill.length === 1 ? "" : "s"}</p>
              <form action={saveServiceItemAction} className="space-y-4">
                <Fields service={{ ...s, skillIds: s.Skill.map((x) => x.skillId) }} skills={skills} />
                <button type="submit" className={primaryButton}>Save service</button>
              </form>
              <form action={setServiceActiveAction}>
                <input type="hidden" name="serviceId" value={s.id} />
                <input type="hidden" name="active" value={s.active ? "no" : "yes"} />
                <button type="submit" className={secondaryButton}>{s.active ? "Retire service" : "Offer service again"}</button>
              </form>
            </div>
          </details>
        ))}
      </div>

      <section className="space-y-3" aria-labelledby="report-fields">
        <div>
          <h2 id="report-fields" className="font-outfit text-lg font-black text-[#041635]">Report form fields</h2>
          <p className="mt-1 max-w-4xl text-sm leading-relaxed text-slate-600">Extra questions on the engineer&apos;s report form. A field can apply to one service, one service category, or all work. A service-specific field with the same key overrides a category or global field. Answers, signatures and report versions are frozen once the report is sent.</p>
        </div>
        <details className={card}>
          <summary className="cursor-pointer font-outfit text-base font-black text-[#041635]">Add a report field</summary>
          <form action={saveReportFieldAction} className="mt-4 space-y-4">
            <ReportFieldFields services={serviceOptions} categories={categories} />
            <button type="submit" className={primaryButton}>Add report field</button>
          </form>
        </details>
        {reportFields.length === 0 ? <p className={`${card} text-sm text-slate-600`}>No extra report fields are configured. The standard report fields are always shown.</p> : (
          <div className="space-y-3">
            {reportFields.map((f) => (
              <details key={f.id} className={card}>
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
                  <span className="font-outfit text-base font-black text-[#041635]">{f.label} <span className="text-sm font-semibold text-slate-500">· {reportFieldKindLabel(f.kind)}</span></span>
                  <span className="flex flex-wrap gap-2 text-xs font-bold">
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600">{f.serviceId ? serviceOptions.find((s) => s.id === f.serviceId)?.name ?? "Service" : f.serviceCategory ?? "All work"}</span>
                    {f.required && <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-800">Required</span>}
                    <span className={`rounded-full px-2.5 py-0.5 ${f.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{f.active ? "Active" : "Retired"}</span>
                  </span>
                </summary>
                <div className="mt-4 space-y-4">
                  <p className="text-xs text-slate-500">Key: {f.key} · sort order {f.sortOrder}{f.options.length > 0 ? ` · options: ${f.options.join(", ")}` : ""}</p>
                  <form action={saveReportFieldAction} className="space-y-4">
                    <ReportFieldFields f={f} services={serviceOptions} categories={categories} />
                    <button type="submit" className={primaryButton}>Save report field</button>
                  </form>
                  <form action={setReportFieldActiveAction}>
                    <input type="hidden" name="fieldId" value={f.id} />
                    <input type="hidden" name="active" value={f.active ? "no" : "yes"} />
                    <button type="submit" className={secondaryButton}>{f.active ? "Retire field" : "Restore field"}</button>
                  </form>
                </div>
              </details>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
