import * as React from "react";
import Link from "next/link";
import { card, field, label, pill, primaryButton, when } from "@/components/admin/procurement/ui";
import { nextPartnerApplicationStatuses, PARTNER_APPLICATION_LABEL } from "@/lib/field-services/partners-core";
import { reviewPartnerApplicationAction } from "@/lib/field-services/staff-partner-actions";
import { prisma } from "@/lib/prisma";

const h2 = "font-outfit text-lg font-black text-[#041635]";
const link = "font-bold text-[#0f5aab] hover:underline";

export async function PartnersTab() {
  const [applications, organisations] = await Promise.all([
    prisma.partnerApplication.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.partnerOrganisation.findMany({
      orderBy: { name: "asc" }, take: 100,
      include: { _count: { select: { Membership: true, Site: true, WorkOrder: true } } },
    }),
  ]);
  return (
    <div className="space-y-6">
      <p className="max-w-4xl text-sm leading-relaxed text-slate-600">
        Partner applications are reviewed here. Approving one creates the organisation and its first organisation administrator, with an emailed single-use link to set a password. Each partner only ever sees records belonging to its own organisation; engineers never see partner commercial details and partners never see engineer pay or margins.
      </p>

      <section className={`${card} space-y-3`} aria-labelledby="orgs">
        <h2 id="orgs" className={h2}>Partner organisations</h2>
        {organisations.length === 0 ? <p className="text-sm text-slate-600">No partner organisations yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-160 text-left text-sm">
              <thead className="border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500">
                <tr><th className="px-3 py-2">Organisation</th><th className="px-3 py-2">Country</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Members</th><th className="px-3 py-2">Sites</th><th className="px-3 py-2">Work orders</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {organisations.map((o) => (
                  <tr key={o.id}>
                    <td className="px-3 py-2"><Link href={`/admin/field-services/partners/${o.id}`} className={link}>{o.name}</Link></td>
                    <td className="px-3 py-2 text-slate-600">{o.country}</td>
                    <td className="px-3 py-2"><span className={`${pill} ${o.status === "active" ? "bg-emerald-50 text-emerald-700" : o.status === "suspended" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-700"}`}>{o.status}</span></td>
                    <td className="px-3 py-2 tabular-nums text-slate-600">{o._count.Membership}</td>
                    <td className="px-3 py-2 tabular-nums text-slate-600">{o._count.Site}</td>
                    <td className="px-3 py-2 tabular-nums text-slate-600">{o._count.WorkOrder}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-4" aria-labelledby="applications">
        <h2 id="applications" className={h2}>Applications</h2>
        {applications.length === 0 ? <p className={`${card} text-sm text-slate-600`}>No partner applications have been submitted.</p> : applications.map((a) => (
          <article key={a.id} className={`${card} space-y-3 text-sm`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-outfit text-base font-black text-[#041635]">{a.organisationName}</h3>
                <p className="text-slate-600">{a.businessContactName} · {a.businessContactEmail}{a.businessContactPhone ? ` · ${a.businessContactPhone}` : ""}</p>
                <p className="text-xs text-slate-500">Submitted {when(a.createdAt)} · {a.country} · {a.serviceCategories.join(", ") || "No type chosen"}</p>
              </div>
              <span className={`${pill} ${a.status === "approved" ? "bg-emerald-50 text-emerald-700" : a.status === "rejected" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800"}`}>{PARTNER_APPLICATION_LABEL[a.status as keyof typeof PARTNER_APPLICATION_LABEL] ?? a.status}</span>
            </div>
            <details>
              <summary className="cursor-pointer font-bold text-[#0f5aab]">Application details</summary>
              <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                <div><dt className="text-xs font-bold text-slate-500">Registered address</dt><dd className="whitespace-pre-line text-slate-700">{a.registeredAddress}</dd></div>
                <div><dt className="text-xs font-bold text-slate-500">Registration / website</dt><dd className="text-slate-700">{a.registrationNumber ?? "No number"} · {a.website ?? "No website"}</dd></div>
                <div><dt className="text-xs font-bold text-slate-500">Finance contact</dt><dd className="text-slate-700">{a.financeContactName ?? "Not given"} · {a.financeContactEmail ?? "No email"}</dd></div>
                <div><dt className="text-xs font-bold text-slate-500">Service delivery contact</dt><dd className="text-slate-700">{a.serviceDeliveryContactName ?? "Not given"} · {a.serviceDeliveryContactEmail ?? "No email"}</dd></div>
                <div><dt className="text-xs font-bold text-slate-500">Expected volume</dt><dd className="text-slate-700">{a.expectedJobVolume ?? "Not given"}</dd></div>
                <div><dt className="text-xs font-bold text-slate-500">Service levels</dt><dd className="text-slate-700">{a.requiredServiceLevels ?? "Not given"}</dd></div>
                <div><dt className="text-xs font-bold text-slate-500">Geographic requirements</dt><dd className="whitespace-pre-line text-slate-700">{a.geographicRequirements ?? "Not given"}</dd></div>
                <div><dt className="text-xs font-bold text-slate-500">Purchase orders</dt><dd className="text-slate-700">{a.purchaseOrderRequired ? "Required" : "Not required"}</dd></div>
                <div><dt className="text-xs font-bold text-slate-500">Billing preferences</dt><dd className="whitespace-pre-line text-slate-700">{a.billingPreferences ?? "Not given"}</dd></div>
                <div><dt className="text-xs font-bold text-slate-500">Commercial requirements</dt><dd className="whitespace-pre-line text-slate-700">{a.commercialRequirements ?? "Not given"}</dd></div>
                <div className="sm:col-span-2"><dt className="text-xs font-bold text-slate-500">Insurance and compliance</dt><dd className="whitespace-pre-line text-slate-700">{a.insuranceCompliance ?? "Not given"}</dd></div>
              </dl>
            </details>
            {a.reviewNote && <p className="rounded-xl bg-slate-50 p-2 text-slate-700">Review note: {a.reviewNote}</p>}
            {nextPartnerApplicationStatuses(a.status).length > 0 && (
              <form action={reviewPartnerApplicationAction} className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-3">
                <input type="hidden" name="applicationId" value={a.id} />
                <div className="space-y-1"><label className={label} htmlFor={`to-${a.id}`}>Move to</label><select id={`to-${a.id}`} name="to" className={field}>{nextPartnerApplicationStatuses(a.status).map((m) => <option key={m.to} value={m.to}>{PARTNER_APPLICATION_LABEL[m.to]}</option>)}</select></div>
                <div className="min-w-60 flex-1 space-y-1"><label className={label} htmlFor={`note-${a.id}`}>Note (required when declining or asking for information)</label><input id={`note-${a.id}`} name="note" maxLength={1000} className={field} /></div>
                <button type="submit" className={primaryButton}>Update application</button>
              </form>
            )}
            {a.status === "approved" && a.organisationId && <Link href={`/admin/field-services/partners/${a.organisationId}`} className={link}>Open partner organisation</Link>}
            {a.status === "approved" && <p className="text-xs text-slate-500">{a.createdUserId ? "Administrator account linked." : "No administrator account linked yet."}</p>}
          </article>
        ))}
      </section>
    </div>
  );
}
