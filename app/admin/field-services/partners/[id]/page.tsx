import * as React from "react";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { connection } from "next/server";
import { AdminStatusNotice } from "@/components/admin/AdminStatusNotice";
import { card, field, label, pill, primaryButton, secondaryButton, when } from "@/components/admin/procurement/ui";
import { PrivateRouteFallback } from "@/components/shared/PrivateRouteFallback";
import { requireAdmin } from "@/lib/auth";
import { partnerRoleLabel, workOrderReference, workOrderStatusLabel } from "@/lib/field-services/partners-core";
import { replyPartnerMessageAction, setPartnerOrgStatusAction, updatePartnerOrgAction } from "@/lib/field-services/staff-partner-actions";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";

export const metadata = { title: "Partner organisation" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ status?: string; message?: string }> };
const h2 = "font-outfit text-lg font-black text-[#041635]";
const link = "font-bold text-[#0f5aab] hover:underline";
const area = `${field} min-h-20`;

export default function PartnerOrganisationPage(props: Props) {
  return (
    <React.Suspense fallback={<PrivateRouteFallback />}>
      <Content {...props} />
    </React.Suspense>
  );
}

async function Content({ params, searchParams }: Props) {
  await connection();
  const user = await requireAdmin();
  if (!canReviewEngineers(user.role)) forbidden();
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const org = await prisma.partnerOrganisation.findUnique({
    where: { id },
    include: {
      Membership: { orderBy: { createdAt: "asc" }, include: { User: { select: { email: true, name: true, active: true } } } },
      Site: { orderBy: { name: "asc" } },
      WorkOrder: { orderBy: { createdAt: "desc" }, take: 50, include: { Site: { select: { name: true } }, Service: { select: { name: true } }, Job: { select: { status: true, engineerName: true, number: true } } } },
      Message: { where: { workOrderId: null }, orderBy: { createdAt: "asc" }, take: 100 },
    },
  });
  if (!org) notFound();
  return (
    <div className="space-y-6">
      <Link href="/admin/field-services?tab=partners" className={`text-sm ${link}`}>← Partners</Link>
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="font-outfit text-2xl font-black text-[#041635]">{org.name}</h1>
        <span className={`${pill} ${org.status === "active" ? "bg-emerald-50 text-emerald-700" : org.status === "suspended" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-700"}`}>{org.status}</span>
      </header>
      <AdminStatusNotice status={sp.status} message={sp.message} />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <section className={`${card} space-y-4`} aria-labelledby="details">
            <h2 id="details" className={h2}>Organisation and white-label settings</h2>
            <form action={updatePartnerOrgAction} className="space-y-4">
              <input type="hidden" name="organisationId" value={org.id} />
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1"><label className={label} htmlFor="org-name">Name</label><input id="org-name" name="name" required maxLength={160} defaultValue={org.name} className={field} /></div>
                <div className="space-y-1"><label className={label} htmlFor="org-reg">Registration number</label><input id="org-reg" name="registrationNumber" maxLength={80} defaultValue={org.registrationNumber ?? ""} className={field} /></div>
                <div className="space-y-1"><label className={label} htmlFor="org-country">Country</label><input id="org-country" name="country" required maxLength={2} defaultValue={org.country} className={field} /></div>
                <div className="space-y-1"><label className={label} htmlFor="org-website">Website</label><input id="org-website" name="website" maxLength={300} defaultValue={org.website ?? ""} className={field} /></div>
                <div className="space-y-1 sm:col-span-2"><label className={label} htmlFor="org-address">Registered address</label><textarea id="org-address" name="registeredAddress" required minLength={10} maxLength={400} rows={2} defaultValue={org.registeredAddress} className={area} /></div>
                <div className="space-y-1"><label className={label} htmlFor="org-terms">Customer payment terms (days)</label><input id="org-terms" name="paymentTermsDays" type="number" min={0} max={120} required defaultValue={org.paymentTermsDays} className={field} /></div>
                <div className="space-y-1 sm:col-span-2"><label className={label} htmlFor="wl-brand">White-label brand name</label><input id="wl-brand" name="whiteLabelBrandName" maxLength={200} defaultValue={org.whiteLabelBrandName ?? ""} className={field} /></div>
                <div className="space-y-1"><label className={label} htmlFor="wl-report">Approved report template</label><textarea id="wl-report" name="whiteLabelReportTemplate" maxLength={4000} rows={2} defaultValue={org.whiteLabelReportTemplate ?? ""} className={area} /></div>
                <div className="space-y-1"><label className={label} htmlFor="wl-contact">Customer communication rules</label><textarea id="wl-contact" name="whiteLabelContactRules" maxLength={4000} rows={2} defaultValue={org.whiteLabelContactRules ?? ""} className={area} /></div>
                <div className="space-y-1"><label className={label} htmlFor="wl-id">On-site identification</label><textarea id="wl-id" name="whiteLabelOnSiteId" maxLength={4000} rows={2} defaultValue={org.whiteLabelOnSiteId ?? ""} className={area} /></div>
                <div className="space-y-1"><label className={label} htmlFor="wl-esc">Escalation procedure</label><textarea id="wl-esc" name="whiteLabelEscalation" maxLength={4000} rows={2} defaultValue={org.whiteLabelEscalation ?? ""} className={area} /></div>
                <div className="space-y-1 sm:col-span-2"><label className={label} htmlFor="wl-conf">Confidentiality requirements</label><textarea id="wl-conf" name="whiteLabelConfidentiality" maxLength={4000} rows={2} defaultValue={org.whiteLabelConfidentiality ?? ""} className={area} /></div>
              </div>
              <p className="text-xs text-slate-500">White-label arrangements only apply where contractually authorised. CYVRIX does not impersonate another organisation.</p>
              <button type="submit" className={primaryButton}>Save organisation</button>
            </form>
          </section>

          <section className={`${card} space-y-3`} aria-labelledby="orders">
            <h2 id="orders" className={h2}>Work orders</h2>
            {org.WorkOrder.length === 0 ? <p className="text-sm text-slate-600">No work orders yet.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-160 text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2">Work order</th><th className="px-3 py-2">Site / service</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Job</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {org.WorkOrder.map((w) => (
                      <tr key={w.id}>
                        <td className="px-3 py-2"><Link href={`/admin/field-services/partner-work-orders/${w.id}`} className={link}>{w.title}</Link><span className="block text-xs text-slate-500">{workOrderReference(w.number)} · {when(w.createdAt)}</span></td>
                        <td className="px-3 py-2 text-slate-600">{w.Site?.name ?? "No site"}<span className="block text-xs text-slate-500">{w.Service?.name ?? "No service"}</span></td>
                        <td className="px-3 py-2 text-slate-700">{workOrderStatusLabel(w.status)}</td>
                        <td className="px-3 py-2 text-slate-600">{w.Job ? `CYV-FS-${10_000 + w.Job.number} · ${w.Job.engineerName ?? "unassigned"}` : "No job"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={`${card} space-y-3`} aria-labelledby="sites">
            <h2 id="sites" className={h2}>Sites</h2>
            {org.Site.length === 0 ? <p className="text-sm text-slate-600">No sites recorded.</p> : (
              <ul className="space-y-2 text-sm">
                {org.Site.map((s) => <li key={s.id} className="rounded-xl border border-slate-100 p-3"><strong>{s.name}</strong> · {s.address}, {s.town}, {s.postcode}, {s.country}{s.contactName ? ` · ${s.contactName}` : ""}{s.contactPhone ? ` (${s.contactPhone})` : ""}</li>)}
              </ul>
            )}
          </section>

          <section className={`${card} space-y-3`} aria-labelledby="messages">
            <h2 id="messages" className={h2}>General messages with the partner</h2>
            {org.Message.length === 0 ? <p className="text-sm text-slate-600">No general messages yet.</p> : (
              <ul className="space-y-2 text-sm">
                {org.Message.map((m) => (
                  <li key={m.id} className={`rounded-xl p-3 ${m.fromPartner ? "bg-slate-100 mr-8" : "bg-sky-50 ml-8"}`}>
                    <p className="text-xs font-bold text-slate-500">{m.fromPartner ? `Partner · ${m.authorName}` : `CYVRIX · ${m.authorName}`} · {when(m.createdAt)}</p>
                    <p className="mt-1 whitespace-pre-line text-slate-800">{m.body}</p>
                  </li>
                ))}
              </ul>
            )}
            <form action={replyPartnerMessageAction} className="space-y-2">
              <input type="hidden" name="organisationId" value={org.id} />
              <label htmlFor="reply" className={label}>Reply to the partner</label>
              <textarea id="reply" name="body" required maxLength={4000} rows={3} className={area} />
              <button type="submit" className={secondaryButton}>Send reply</button>
            </form>
          </section>
        </div>

        <aside className="space-y-6 text-sm">
          <section className={`${card} space-y-3`} aria-labelledby="status">
            <h2 id="status" className={h2}>Account status</h2>
            <div className="flex flex-wrap gap-2">
              {(["active", "suspended", "closed"] as const).filter((s) => s !== org.status).map((s) => (
                <form key={s} action={setPartnerOrgStatusAction}>
                  <input type="hidden" name="organisationId" value={org.id} />
                  <input type="hidden" name="status" value={s} />
                  <button type="submit" className={secondaryButton}>{s === "active" ? "Reactivate" : s === "suspended" ? "Suspend" : "Close account"}</button>
                </form>
              ))}
            </div>
            <p className="text-xs leading-relaxed text-slate-500">A suspended organisation can still sign in and read its records, but cannot create work orders or change sites; closing removes portal access.</p>
          </section>
          <section className={`${card} space-y-2`} aria-labelledby="members">
            <h2 id="members" className={h2}>Team</h2>
            {org.Membership.length === 0 ? <p className="text-slate-600">No members.</p> : (
              <ul className="space-y-2">
                {org.Membership.map((m) => (
                  <li key={m.id} className="rounded-xl border border-slate-100 p-2">
                    <p className="font-bold text-[#041635]">{m.User.name ?? "No name"} <span className="font-normal text-slate-500">· {m.User.email}</span></p>
                    <p className="text-xs text-slate-500">{partnerRoleLabel(m.role)} · {m.status}{!m.User.active ? " · account disabled" : ""}</p>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-slate-500">The partner&apos;s organisation administrator manages their own team in the portal.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
