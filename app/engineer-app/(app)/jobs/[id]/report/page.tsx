import * as React from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ReportForm } from "@/components/engineer/ReportForm";
import { AppLoading, textLinkClass } from "@/components/engineer/ui";
import { jobForEngineer } from "@/lib/field-services/job-views";
import { jobReference, REPORT_STATUSES } from "@/lib/field-services/jobs-core";
import { formFieldsForJob, minimumPhotosForJob } from "@/lib/field-services/report-forms";
import { reportAnswerEntries } from "@/lib/field-services/report-forms-core";
import { requireEngineer } from "@/lib/field-services/session";

export const metadata = { title: "Job report" };

type Props = { params: Promise<{ id: string }> };

export default function ReportPage(props: Props) {
  return (
    <React.Suspense fallback={<AppLoading />}>
      <Content {...props} />
    </React.Suspense>
  );
}

async function Content({ params }: Props) {
  const { profile } = await requireEngineer();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const shown = await jobForEngineer(profile, id);
  if (!shown) notFound();
  const path = `/engineer-app/jobs/${id}`;
  if (shown.view !== "mine" || profile.status !== "approved" || !REPORT_STATUSES.includes(shown.job.status)) redirect(path);
  // Changing a report that came back starts from what was sent, not from nothing.
  const last = shown.job.status === "rework_required" ? shown.reports[0] : undefined;
  const [fields, minimumPhotos] = await Promise.all([formFieldsForJob(id), minimumPhotosForJob(id)]);
  const previous = reportAnswerEntries(last?.answers);
  const initial: Record<string, string> = {
    outcome: last?.outcome ?? "", workDone: last?.workDone ?? "", findings: last?.findings ?? "", equipment: last?.equipment ?? "", materials: last?.materials ?? "",
    testing: last?.testing ?? "", outstanding: last?.outstanding ?? "", acknowledgedBy: last?.acknowledgedBy ?? "",
  };
  for (const f of fields) {
    const value = previous[f.key];
    initial[`field_${f.key}`] = typeof value === "boolean" ? (value ? "on" : "") : value ?? "";
  }
  return (
    <div className="space-y-4">
      <Link href={path} className={`${textLinkClass} inline-flex min-h-11 items-center text-base`}>Back to the job</Link>
      <header>
        <p className="text-sm text-slate-300">{jobReference(shown.job.number)}</p>
        <h1 className="text-2xl font-bold text-balance">Report: {shown.job.title}</h1>
      </header>
      {last?.reviewNote && (
        <blockquote className="whitespace-pre-line rounded-xl bg-white/5 p-4 text-base leading-relaxed text-slate-200">
          <span className="mb-1 block text-sm font-bold text-slate-300">From our reviewer</span>
          {last.reviewNote}
        </blockquote>
      )}
      <ReportForm
        key={id}
        jobId={id}
        photos={shown.photos.filter((p) => p.reportId === null)}
        fields={fields.map((f) => ({ id: f.id, key: f.key, label: f.label, kind: f.kind, required: f.required, options: f.options, helpText: f.helpText, sortOrder: f.sortOrder, serviceId: f.serviceId, serviceCategory: f.serviceCategory }))}
        minimumPhotos={minimumPhotos}
        initial={initial}
      />
    </div>
  );
}
