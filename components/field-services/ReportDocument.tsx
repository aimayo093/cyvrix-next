import * as React from "react";
import { OUTCOMES, durationText, jobReference, jobWhen, photoStageLabel, type Outcome } from "@/lib/field-services/jobs-core";
import { reportAnswerEntries } from "@/lib/field-services/report-forms-core";

type ReportDoc = {
  id: string; version: number; engineerName: string; outcome: string; workDone: string; findings: string | null; equipment: string | null;
  materials: string | null; testing: string | null; outstanding: string | null; acknowledgedBy: string | null;
  signaturePng: string | null; answers: unknown; status: string; createdAt: Date;
};
type JobDoc = { number: number; title: string; town: string; postcodeDistrict: string; startsAt: Date; durationMinutes: number; engineerName: string | null; customerName?: string | null };
type PhotoDoc = { id: string; stage: string; note: string | null; width: number; height: number };

const when = (d: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" }).format(d);

/** Print-ready report version. Browsers can Save as PDF from the print dialogue. */
export function ReportDocument({ report, job, photos, labels, brandName, reportTemplate, partnerName, photoBase = "/api/engineer/photos/", showPhotos = true, customerSignature = null }: {
  report: ReportDoc; job: JobDoc; photos: PhotoDoc[]; labels: Record<string, string>;
  brandName?: string | null; reportTemplate?: string | null; partnerName?: string | null; photoBase?: string;
  showPhotos?: boolean; customerSignature?: { signerName: string; signaturePng: string; signedAt: Date } | null;
}) {
  const answers = reportAnswerEntries(report.answers);
  const answerRows = Object.entries(answers).map(([key, value]) => [labels[key] ?? key, typeof value === "boolean" ? (value ? "Yes" : "No") : value] as const).filter(([, value]) => value !== "");
  const rows: [string, string | null][] = [
    ["Work done", report.workDone], ["What was found", report.findings], ["Equipment and serial numbers", report.equipment],
    ["Parts and materials", report.materials], ["How it was checked", report.testing], ["Still to be done", report.outstanding],
  ];
  return (
    <article id="report-document" className="mx-auto max-w-3xl space-y-6 rounded-2xl bg-white p-8 text-sm text-slate-900 print:max-w-none print:rounded-none print:p-0">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-300 pb-4">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-[#1678CC]">{brandName || "CYVRIX"}</p>
          <h1 className="mt-1 font-outfit text-2xl font-black text-[#041635]">Field service report</h1>
          <p className="mt-1 text-slate-600">Report version {report.version} · {report.status === "approved" ? "Approved" : report.status === "returned" ? "Sent back" : "Under review"}</p>
        </div>
        <dl className="text-right text-xs text-slate-600">
          <div><dt className="font-bold text-slate-500">Job</dt><dd>{jobReference(job.number)}</dd></div>
          <div><dt className="font-bold text-slate-500">Submitted</dt><dd>{when(report.createdAt)}</dd></div>
        </dl>
      </header>

      {(partnerName || reportTemplate) && (
        <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
          {partnerName ? `Prepared for ${partnerName}. ` : ""}{reportTemplate || "White-label report template recorded by CYVRIX."}
        </p>
      )}

      <section className="grid gap-3 sm:grid-cols-2">
        <div><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Work order</p><p className="font-bold text-[#041635]">{job.title}</p><p>{job.town}, {job.postcodeDistrict}</p></div>
        <div><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Appointment</p><p>{jobWhen(job.startsAt)} · about {durationText(job.durationMinutes)}</p><p>Engineer: {report.engineerName || job.engineerName || "Not recorded"}</p></div>
      </section>

      <section>
        <h2 className="font-outfit text-lg font-black text-[#041635]">Outcome</h2>
        <p className="mt-1 font-bold">{OUTCOMES[report.outcome as Outcome] ?? report.outcome}</p>
        <dl className="mt-3 space-y-2">
          {rows.filter(([, v]) => v).map(([k, v]) => (
            <div key={k}><dt className="text-xs font-bold uppercase tracking-wide text-slate-500">{k}</dt><dd className="mt-0.5 whitespace-pre-line break-words">{v}</dd></div>
          ))}
        </dl>
      </section>

      {answerRows.length > 0 && (
        <section>
          <h2 className="font-outfit text-lg font-black text-[#041635]">Service details</h2>
          <dl className="mt-2 space-y-2">
            {answerRows.map(([k, v]) => (
              <div key={k}><dt className="text-xs font-bold uppercase tracking-wide text-slate-500">{k}</dt><dd className="mt-0.5 whitespace-pre-line break-words">{v}</dd></div>
            ))}
          </dl>
        </section>
      )}

      <section className="grid gap-4 sm:grid-cols-2">
        <div>
          <h2 className="font-outfit text-lg font-black text-[#041635]">Acknowledged on site</h2>
          <p className="mt-1">{report.acknowledgedBy || "No name recorded."}</p>
          {report.signaturePng ? (
            <div className="mt-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- inline signature PNG validated on upload */}
              <img src={report.signaturePng} alt={`Signature of ${report.acknowledgedBy ?? "customer"}`} className="h-24 w-auto max-w-full rounded border border-slate-200 bg-white" />
              <p className="mt-1 text-xs text-slate-500">Signature captured with this report version.</p>
            </div>
          ) : <p className="mt-1 text-xs text-slate-500">No signature was captured.</p>}
        </div>
        <div>
          <h2 className="font-outfit text-lg font-black text-[#041635]">Quality</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">This report is the engineer&apos;s record of the visit. Report versions are preserved; approved historical versions are not overwritten.</p>
        </div>
      </section>

      {customerSignature && (
        <section className="rounded-lg border border-slate-200 bg-slate-50 p-4">
          <h2 className="font-outfit text-lg font-black text-[#041635]">Customer signature</h2>
          <p className="mt-1 text-sm font-bold">{customerSignature.signerName}</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- inline signature PNG validated on signing */}
          <img src={customerSignature.signaturePng} alt={`Signature of ${customerSignature.signerName}`} className="mt-2 h-24 w-auto max-w-full rounded border border-slate-200 bg-white" />
          <p className="mt-1 text-xs text-slate-500">Signed through a single-use CYVRIX signing link on {when(customerSignature.signedAt)}. This records what the signer drew and typed; it is not a verified digital certificate.</p>
        </section>
      )}

      {showPhotos && (photos.length > 0 ? (
        <section>
          <h2 className="font-outfit text-lg font-black text-[#041635]">Photographic evidence</h2>
          <ul className="mt-2 grid grid-cols-2 gap-4 sm:grid-cols-3">
            {photos.map((p) => (
              <li key={p.id} className="break-inside-avoid">
                {/* eslint-disable-next-line @next/next/no-img-element -- private photo checked per request */}
                <img src={`${photoBase}${p.id}`} alt={`${photoStageLabel(p.stage)}${p.note ? `: ${p.note}` : ""}`} width={p.width} height={p.height} className="aspect-square w-full rounded-lg border border-slate-200 object-cover" />
                <p className="mt-1 text-xs text-slate-600">{photoStageLabel(p.stage)}{p.note ? `: ${p.note}` : ""}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : <p className="text-xs text-slate-500">No photos were included with this report version.</p>)}

      <footer className="border-t border-slate-300 pt-3 text-xs text-slate-500">Generated from the CYVRIX Field Services record. Report versions are immutable; a correction is a new version.</footer>
    </article>
  );
}
