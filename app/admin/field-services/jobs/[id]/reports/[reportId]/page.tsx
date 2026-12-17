import * as React from "react";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { connection } from "next/server";
import { secondaryButton } from "@/components/admin/procurement/ui";
import { PrintButton } from "@/components/field-services/PrintButton";
import { ReportDocument } from "@/components/field-services/ReportDocument";
import { PrivateRouteFallback } from "@/components/shared/PrivateRouteFallback";
import { requireAdmin } from "@/lib/auth";
import { reportAnswerLabels, reportContextForJob } from "@/lib/field-services/report-forms";
import { reportAnswerEntries } from "@/lib/field-services/report-forms-core";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";

export const metadata = { title: "Report" };

type Props = { params: Promise<{ id: string; reportId: string }> };

export default function ReportPrintPage(props: Props) {
  return (
    <React.Suspense fallback={<PrivateRouteFallback />}>
      <Content {...props} />
    </React.Suspense>
  );
}

async function Content({ params }: Props) {
  await connection();
  const user = await requireAdmin();
  if (!canReviewEngineers(user.role)) forbidden();
  const { id, reportId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(reportId)) notFound();
  const report = await prisma.fieldJobReport.findFirst({
    where: { id: reportId, jobId: id },
    include: { Job: { select: { id: true, number: true, title: true, town: true, postcodeDistrict: true, startsAt: true, durationMinutes: true, engineerName: true, customerName: true, WorkOrder: { select: { Organisation: { select: { name: true, whiteLabelBrandName: true, whiteLabelReportTemplate: true } } } } } }, Photo: { where: { removedAt: null }, orderBy: { createdAt: "asc" } } },
  });
  if (!report) notFound();
  const labels = await reportAnswerLabels(Object.keys(reportAnswerEntries(report.answers)), await reportContextForJob(report.Job.id));
  const partner = report.Job.WorkOrder?.Organisation;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/admin/field-services/jobs/${report.Job.id}`} className="text-sm font-bold text-[#0f5aab] hover:underline">← Back to job</Link>
        <PrintButton className={secondaryButton} />
      </div>
      <ReportDocument
        report={{ ...report, answers: report.answers }}
        job={report.Job}
        photos={report.Photo}
        labels={labels}
        brandName={report.status === "approved" && partner?.whiteLabelBrandName ? partner.whiteLabelBrandName : "CYVRIX"}
        reportTemplate={report.status === "approved" ? partner?.whiteLabelReportTemplate ?? null : null}
        partnerName={partner?.name ?? null}
      />
    </div>
  );
}
