import * as React from "react";
import { card, field, label, primaryButton, secondaryButton } from "@/components/admin/procurement/ui";
import { saveServiceItemAction, setServiceActiveAction } from "@/lib/field-services/staff-partner-actions";
import { prisma } from "@/lib/prisma";

type Skill = { id: string; name: string; category: string };
type ServiceDefaults = {
  id?: string; name?: string; category?: string; description?: string | null; minExperienceYears?: number | null;
  requiredCertifications?: string | null; requiredTools?: string | null; insuranceRequirements?: string | null;
  securityRequirements?: string | null; standardDurationMinutes?: number | null; slaRequirements?: string | null;
  pricingNotes?: string | null; reportingRequirements?: string | null; evidenceRequirements?: string | null;
  regionalAvailability?: string | null; skillIds?: string[];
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
        <div className="space-y-1 lg:col-span-2"><label className={label} htmlFor={`reg-${service.id ?? "new"}`}>Regional availability</label><input id={`reg-${service.id ?? "new"}`} name="regionalAvailability" maxLength={4000} defaultValue={service.regionalAvailability ?? ""} className={field} placeholder="Leave blank for wherever approved engineers cover" /></div>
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

export async function ServicesTab() {
  const [services, skills] = await Promise.all([
    prisma.serviceCatalogueItem.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }], include: { Skill: { select: { skillId: true } } } }),
    prisma.skillCatalogueItem.findMany({ where: { active: true }, orderBy: [{ category: "asc" }, { name: "asc" }], select: { id: true, name: true, category: true } }),
  ]);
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
    </div>
  );
}
