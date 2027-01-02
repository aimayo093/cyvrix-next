import * as React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CustomerSignForm } from "@/components/field-services/CustomerSignForm";
import { ReportDocument } from "@/components/field-services/ReportDocument";
import { jobReference } from "@/lib/field-services/jobs-core";
import { reportAnswerLabels, reportContextForJob } from "@/lib/field-services/report-forms";
import { reportAnswerEntries } from "@/lib/field-services/report-forms-core";
import { getSigningLinkByToken, signingLinkState } from "@/lib/field-services/signing";
import { fieldServicesEnabled } from "@/lib/field-services/switch";

export const metadata: Metadata = {
  title: "Sign a field service report",
  robots: { index: false, follow: false },
};

const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/London" });

export default function ReportSignPage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <React.Suspense fallback={<main className="min-h-screen bg-slate-50 px-4 py-12"><p className="mx-auto max-w-3xl text-slate-600">Loading report...</p></main>}>
      <Content params={params} />
    </React.Suspense>
  );
}

async function Content({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  if (!fieldServicesEnabled()) notFound();
  const { token } = await params;
  const link = await getSigningLinkByToken(token);
  const state = link ? signingLinkState(link) : "closed";
  if (!link || state === "closed") {
    return (
      <main className="min-h-screen bg-slate-50 px-4 py-16">
        <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <p className="text-xs font-black uppercase tracking-[0.18em] text-[#1678CC]">CYVRIX</p>
          <h1 className="mt-3 font-outfit text-2xl font-black text-[#041635]">This signing link is not available</h1>
          <p className="mt-3 text-base leading-relaxed text-slate-600">It may have expired, been cancelled or already been used. Ask your CYVRIX contact for a new link if you still need to sign.</p>
        </div>
      </main>
    );
  }
  const report = link.Report;
  const labels = await reportAnswerLabels(Object.keys(reportAnswerEntries(report.answers)), await reportContextForJob(report.jobId));
  const signed = state === "signed" && link.signedAt && link.signerName && link.signaturePng
    ? { signerName: link.signerName, signaturePng: link.signaturePng, signedAt: link.signedAt }
    : null;
  return (
    <main className="min-h-screen bg-slate-100 px-4 py-10 print:bg-white print:p-0">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="text-center">
          <p className="text-xs font-black uppercase tracking-[0.18em] text-[#1678CC]">CYVRIX Field Services</p>
          <h1 className="mt-2 font-outfit text-3xl font-black text-[#041635]">{signed ? "Report signed" : "Review and sign your report"}</h1>
          <p className="mt-2 text-base text-slate-600">{jobReference(report.Job.number)}</p>
        </header>
        {signed ? (
          <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-900">
            <p className="text-base font-bold">Signed by {signed.signerName} on {when.format(signed.signedAt)}.</p>
            <p className="mt-1 text-sm leading-relaxed">A copy of this signed report version is held by CYVRIX. This link cannot be used to sign again.</p>
          </section>
        ) : (
          <p className="rounded-2xl border border-slate-200 bg-white p-5 text-base leading-relaxed text-slate-700">
            Read the report below. If it is correct, sign it using the form. If something is wrong, do not sign: contact your CYVRIX or partner contact so the report can be corrected first. Photographs, if any, are held by CYVRIX and are not shown on this link.
          </p>
        )}
        <ReportDocument
          report={{ ...report, answers: report.answers, acknowledgedBy: null, signaturePng: null }}
          job={report.Job}
          photos={[]}
          labels={labels}
          brandName="CYVRIX"
          showPhotos={false}
          customerSignature={signed}
        />
        {!signed && <CustomerSignForm token={token} />}
        <p className="text-center text-xs text-slate-500">This page is a single-use signing link. Report versions are fixed; a correction is a new version.</p>
      </div>
    </main>
  );
}
