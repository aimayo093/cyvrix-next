import * as React from "react";
import { connection } from "next/server";
import { removeSiteAction, saveSiteAction } from "@/lib/field-services/partner-actions";
import { canManagePartnerSites } from "@/lib/field-services/partners-core";
import { requirePartnerUser } from "@/lib/field-services/partner-session";
import { cardClass, Field, hintClass, inputClass, Notice, PageHeading, primaryButton, secondaryButton } from "@/components/partner/ui";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Sites" };

type Search = { status?: string; message?: string };
const area = `${inputClass} min-h-20`;

export default function PartnerSitesPage({ searchParams }: { searchParams: Promise<Search> }) {
  return (
    <React.Suspense fallback={<div className="text-sm text-slate-500">Loading...</div>}>
      <Content searchParams={searchParams} />
    </React.Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Search> }) {
  await connection();
  const actor = await requirePartnerUser();
  const sp = await searchParams;
  const sites = await prisma.partnerSite.findMany({ where: { organisationId: actor.organisationId }, orderBy: { name: "asc" } });
  const canManage = actor.orgStatus === "active" && canManagePartnerSites(actor.role);
  return (
    <div className="space-y-5">
      <PageHeading title="Sites" intro="The locations your organisation sends engineers to. A work order must belong to one of these sites." />
      <Notice status={sp.status} message={sp.message} />
      {sites.length === 0 ? <p className={`${cardClass} text-sm text-slate-600`}>No sites yet.</p> : (
        <div className="space-y-4">
          {sites.map((s) => (
            <section key={s.id} className={cardClass}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-outfit text-lg font-black text-[#041635]">{s.name}</h2>
                  <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{s.address}, {s.town}, {s.postcode}, {s.country}</p>
                  {(s.contactName || s.contactPhone) && <p className="text-sm text-slate-600">Contact: {s.contactName ?? "Not named"}{s.contactPhone ? ` · ${s.contactPhone}` : ""}</p>}
                  {s.accessInstructions && <p className="mt-1 whitespace-pre-line text-sm text-slate-600">Access: {s.accessInstructions}</p>}
                </div>
                {canManage && (
                  <form action={removeSiteAction}>
                    <input type="hidden" name="siteId" value={s.id} />
                    <button type="submit" className={secondaryButton}>Remove site</button>
                  </form>
                )}
              </div>
              {canManage && (
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm font-bold text-[#0f5aab]">Edit site</summary>
                  <form action={saveSiteAction} className="mt-3 grid gap-4 sm:grid-cols-2">
                    <input type="hidden" name="siteId" value={s.id} />
                    <Field id={`name-${s.id}`} label="Site name"><input id={`name-${s.id}`} name="name" required maxLength={120} defaultValue={s.name} className={inputClass} /></Field>
                    <Field id={`country-${s.id}`} label="Country"><input id={`country-${s.id}`} name="country" required maxLength={2} defaultValue={s.country} className={inputClass} /></Field>
                    <div className="sm:col-span-2"><Field id={`address-${s.id}`} label="Address"><textarea id={`address-${s.id}`} name="address" required minLength={8} maxLength={400} rows={2} defaultValue={s.address} className={area} /></Field></div>
                    <Field id={`town-${s.id}`} label="Town"><input id={`town-${s.id}`} name="town" required maxLength={120} defaultValue={s.town} className={inputClass} /></Field>
                    <Field id={`postcode-${s.id}`} label="Postcode"><input id={`postcode-${s.id}`} name="postcode" required maxLength={12} defaultValue={s.postcode} className={inputClass} /></Field>
                    <Field id={`contactName-${s.id}`} label="Site contact (optional)"><input id={`contactName-${s.id}`} name="contactName" maxLength={120} defaultValue={s.contactName ?? ""} className={inputClass} /></Field>
                    <Field id={`contactPhone-${s.id}`} label="Contact phone (optional)"><input id={`contactPhone-${s.id}`} name="contactPhone" maxLength={40} defaultValue={s.contactPhone ?? ""} className={inputClass} /></Field>
                    <div className="sm:col-span-2"><Field id={`access-${s.id}`} label="Access instructions (optional)" hint="Do not put passwords or alarm codes here."><textarea id={`access-${s.id}`} name="accessInstructions" maxLength={2000} rows={2} defaultValue={s.accessInstructions ?? ""} className={area} /></Field></div>
                    <div className="sm:col-span-2"><button type="submit" className={primaryButton}>Save site</button></div>
                  </form>
                </details>
              )}
            </section>
          ))}
        </div>
      )}
      {canManage ? (
        <details className={`${cardClass}`} open={sites.length === 0}>
          <summary className="cursor-pointer font-outfit text-lg font-black text-[#041635]">Add a site</summary>
          <form action={saveSiteAction} className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field id="new-name" label="Site name"><input id="new-name" name="name" required maxLength={120} className={inputClass} /></Field>
            <Field id="new-country" label="Country"><input id="new-country" name="country" required maxLength={2} defaultValue={actor.organisation.country || "GB"} className={inputClass} /></Field>
            <div className="sm:col-span-2"><Field id="new-address" label="Address"><textarea id="new-address" name="address" required minLength={8} maxLength={400} rows={2} className={area} /></Field></div>
            <Field id="new-town" label="Town"><input id="new-town" name="town" required maxLength={120} className={inputClass} /></Field>
            <Field id="new-postcode" label="Postcode"><input id="new-postcode" name="postcode" required maxLength={12} className={inputClass} /></Field>
            <Field id="new-contactName" label="Site contact (optional)"><input id="new-contactName" name="contactName" maxLength={120} className={inputClass} /></Field>
            <Field id="new-contactPhone" label="Contact phone (optional)"><input id="new-contactPhone" name="contactPhone" maxLength={40} className={inputClass} /></Field>
            <div className="sm:col-span-2"><Field id="new-access" label="Access instructions (optional)" hint="Do not put passwords or alarm codes here."><textarea id="new-access" name="accessInstructions" maxLength={2000} rows={2} className={area} /></Field></div>
            <div className="sm:col-span-2"><button type="submit" className={primaryButton}>Add site</button></div>
          </form>
        </details>
      ) : <p className={hintClass}>Only an organisation administrator or dispatch requester can add or change sites.</p>}
    </div>
  );
}
