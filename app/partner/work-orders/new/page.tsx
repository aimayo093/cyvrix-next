import * as React from "react";
import Link from "next/link";
import { connection } from "next/server";
import { bulkWorkOrdersAction, createWorkOrderAction } from "@/lib/field-services/partner-actions";
import { canCreatePartnerWorkOrder, MAX_BULK_ROWS, WORK_ORDER_PRIORITIES } from "@/lib/field-services/partners-core";
import { requirePartnerUser } from "@/lib/field-services/partner-session";
import { cardClass, Field, hintClass, inputClass, linkClass, Notice, PageHeading, primaryButton, secondaryButton } from "@/components/partner/ui";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "New work order" };

export default function NewPartnerWorkOrderPage({ searchParams }: { searchParams: Promise<{ status?: string; message?: string }> }) {
  return (
    <React.Suspense fallback={<div className="text-sm text-slate-500">Loading...</div>}>
      <Content searchParams={searchParams} />
    </React.Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<{ status?: string; message?: string }> }) {
  await connection();
  const actor = await requirePartnerUser();
  const sp = await searchParams;
  const [services, sites] = await Promise.all([
    prisma.serviceCatalogueItem.findMany({ where: { active: true }, orderBy: [{ category: "asc" }, { name: "asc" }], select: { id: true, name: true, category: true, standardDurationMinutes: true } }),
    prisma.partnerSite.findMany({ where: { organisationId: actor.organisationId }, orderBy: { name: "asc" }, select: { id: true, name: true, town: true, postcode: true } }),
  ]);
  const allowed = actor.orgStatus === "active" && canCreatePartnerWorkOrder(actor.role);
  const area = `${inputClass} min-h-24`;
  return (
    <div className="space-y-5">
      <PageHeading title="New work order" intro="Tell us the work, the site and when it is needed. CYVRIX will review it and come back with confirmation or a quotation." />
      <Notice status={sp.status} message={sp.message} />
      {!allowed ? (
        <p className={`${cardClass} text-sm leading-relaxed text-slate-700`}>Your role can read work orders but cannot create one{actor.orgStatus !== "active" ? ", and your organisation's account is not active" : ""}. Contact an organisation administrator.</p>
      ) : sites.length === 0 ? (
        <p className={`${cardClass} text-sm leading-relaxed text-slate-700`}>Add at least one <Link href="/partner/sites" className={linkClass}>site</Link> before raising a work order.</p>
      ) : (
        <>
          <form action={createWorkOrderAction} className={`${cardClass} space-y-5`}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2"><Field id="title" label="What is the request?"><input id="title" name="title" required minLength={5} maxLength={160} className={inputClass} /></Field></div>
              <div className="sm:col-span-2"><Field id="description" label="Describe the work" hint="What needs doing, the equipment and the fault or outcome."><textarea id="description" name="description" required minLength={20} maxLength={4000} rows={5} className={area} /></Field></div>
              <Field id="siteId" label="Site"><select id="siteId" name="siteId" required defaultValue="" className={inputClass}><option value="" disabled>Choose a site</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}, {s.town} ({s.postcode})</option>)}</select></Field>
              <Field id="serviceId" label="Service (optional)"><select id="serviceId" name="serviceId" defaultValue="" className={inputClass}><option value="">Not sure / other</option>{services.map((s) => <option key={s.id} value={s.id}>{s.category}: {s.name}</option>)}</select></Field>
              <Field id="requestedStart" label="Requested start (UK time, optional)"><input id="requestedStart" name="requestedStart" type="datetime-local" className={inputClass} /></Field>
              <Field id="durationMinutes" label="Estimated duration in minutes (optional)"><input id="durationMinutes" name="durationMinutes" type="number" min={15} max={1440} step={15} className={inputClass} /></Field>
              <Field id="priority" label="Priority"><select id="priority" name="priority" defaultValue="standard" className={inputClass}>{Object.entries(WORK_ORDER_PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field id="serviceLevel" label="Service level required (optional)"><input id="serviceLevel" name="serviceLevel" maxLength={200} className={inputClass} /></Field>
              <Field id="externalReference" label="Your reference (optional)"><input id="externalReference" name="externalReference" maxLength={100} className={inputClass} /></Field>
              <Field id="endCustomerReference" label="End-customer reference (optional)"><input id="endCustomerReference" name="endCustomerReference" maxLength={120} className={inputClass} /></Field>
              <Field id="purchaseOrderReference" label="Purchase order reference (optional)"><input id="purchaseOrderReference" name="purchaseOrderReference" maxLength={100} className={inputClass} /></Field>
              <div className="sm:col-span-2"><Field id="requirements" label="Access, tools or other requirements (optional)"><textarea id="requirements" name="requirements" maxLength={4000} rows={3} className={area} /></Field></div>
              <Field id="requiredCertifications" label="Required certifications (optional)"><input id="requiredCertifications" name="requiredCertifications" maxLength={2000} className={inputClass} /></Field>
              <Field id="requiredTools" label="Required tools (optional)"><input id="requiredTools" name="requiredTools" maxLength={2000} className={inputClass} /></Field>
              <div className="sm:col-span-2"><Field id="equipmentDetails" label="Equipment and asset details (optional)"><textarea id="equipmentDetails" name="equipmentDetails" maxLength={2000} rows={2} className={area} /></Field></div>
            </div>
            <p className={hintClass}>Do not include passwords, alarm codes or payment details. CYVRIX will ask for anything else it needs.</p>
            <button type="submit" className={primaryButton}>Submit work order</button>
          </form>

          <details className={`${cardClass}`}>
            <summary className="cursor-pointer font-outfit text-lg font-black text-[#041635]">Upload several work orders (CSV)</summary>
            <form action={bulkWorkOrdersAction} className="mt-4 space-y-3">
              <p className={hintClass}>
                Header: <code>title,description,town,postcode,startsAt,durationMinutes,priority</code>. Use a site already in your list with the same town and postcode area. Up to {MAX_BULK_ROWS} rows. Start times look like <code>2026-12-20T09:00</code>.
              </p>
              <label htmlFor="csv" className="block text-sm font-bold text-[#041635]">CSV rows</label>
              <textarea id="csv" name="csv" required rows={8} className={`${area} font-mono text-xs`} placeholder="title,description,town,postcode,startsAt,durationMinutes,priority" />
              <button type="submit" className={secondaryButton}>Import work orders</button>
            </form>
          </details>
        </>
      )}
    </div>
  );
}
