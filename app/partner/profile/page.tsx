import * as React from "react";
import { connection } from "next/server";
import { cardClass, PageHeading } from "@/components/partner/ui";
import { partnerRoleLabel } from "@/lib/field-services/partners-core";
import { requirePartnerUser } from "@/lib/field-services/partner-session";

export const metadata = { title: "Profile" };

export default function PartnerProfilePage() {
  return (
    <React.Suspense fallback={<div className="text-sm text-slate-500">Loading...</div>}>
      <Content />
    </React.Suspense>
  );
}

async function Content() {
  await connection();
  const actor = await requirePartnerUser();
  const o = actor.organisation;
  return (
    <div className="space-y-5">
      <PageHeading title="Organisation profile" intro="Your organisation's details and the white-label arrangements CYVRIX has recorded. Contact CYVRIX to change these." />
      <div className="grid gap-6 lg:grid-cols-2">
        <section className={`${cardClass} space-y-2 text-sm text-slate-700`} aria-labelledby="org">
          <h2 id="org" className="font-outfit text-lg font-black text-[#041635]">Organisation</h2>
          <p><strong>Name:</strong> {o.name}</p>
          <p><strong>Registration number:</strong> {o.registrationNumber ?? "Not recorded"}</p>
          <p><strong>Registered address:</strong> <span className="whitespace-pre-line">{o.registeredAddress}</span></p>
          <p><strong>Country:</strong> {o.country}</p>
          <p><strong>Website:</strong> {o.website ?? "Not recorded"}</p>
          <p><strong>Status:</strong> {o.status}</p>
          <p><strong>Your role:</strong> {partnerRoleLabel(actor.role)}</p>
        </section>
        <section className={`${cardClass} space-y-2 text-sm text-slate-700`} aria-labelledby="white-label">
          <h2 id="white-label" className="font-outfit text-lg font-black text-[#041635]">White-label arrangements</h2>
          {!o.whiteLabelBrandName && !o.whiteLabelReportTemplate && !o.whiteLabelContactRules && !o.whiteLabelOnSiteId && !o.whiteLabelEscalation && !o.whiteLabelConfidentiality ? (
            <p>No white-label arrangements are recorded for this organisation.</p>
          ) : (
            <>
              {o.whiteLabelBrandName && <p><strong>Brand name:</strong> {o.whiteLabelBrandName}</p>}
              {o.whiteLabelReportTemplate && <p><strong>Report template:</strong> <span className="whitespace-pre-line">{o.whiteLabelReportTemplate}</span></p>}
              {o.whiteLabelContactRules && <p><strong>Contact rules:</strong> <span className="whitespace-pre-line">{o.whiteLabelContactRules}</span></p>}
              {o.whiteLabelOnSiteId && <p><strong>On-site identification:</strong> <span className="whitespace-pre-line">{o.whiteLabelOnSiteId}</span></p>}
              {o.whiteLabelEscalation && <p><strong>Escalation:</strong> <span className="whitespace-pre-line">{o.whiteLabelEscalation}</span></p>}
              {o.whiteLabelConfidentiality && <p><strong>Confidentiality:</strong> <span className="whitespace-pre-line">{o.whiteLabelConfidentiality}</span></p>}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
