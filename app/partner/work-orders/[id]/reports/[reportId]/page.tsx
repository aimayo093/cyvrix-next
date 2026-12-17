import * as React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cardClass, linkClass, secondaryButton } from "@/components/partner/ui";
import { PrintButton } from "@/components/field-services/PrintButton";
import { ReportDocument } from "@/components/field-services/ReportDocument";
import { reportAnswerLabels, reportContextForJob } from "@/lib/field-services/report-forms";
import { reportAnswerEntries } from "@/lib/field-services/report-forms-core";
import { requirePartnerUser } from "@/lib/field-services/partner-session";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Report" };

type Props = { params: Promise<{ id: string; reportId: string }> };

export default function PartnerReportPrintPage(props: Props) {
  return (
    <React.Suspense fallback={<div className="text-sm text-slate-500">Loading...</div>}>
      <Content {...props} />
    </React.Suspense>
  );
}

async function Content({ params }: Props) {
  await connection();
  const actor = await requirePartnerUser();
  const { id, reportId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(reportId)) notFound();
  const order = await prisma.partnerWorkOrder.findFirst({
    where: { id, organisationId: actor.organisationId },
    select: {
      id: true, number: true, title: true, status: true,
      Organisation: { select: { name: true, whiteLabelBrandName: true, whiteLabelReportTemplate: true } },
      Job: { select: { id: true, number: true, title: true, town: true, postcodeDistrict: true, startsAt: true, durationMinutes: true, engineerName: true, Report: { where: { id: reportId, status: "approved" }, include: { Photo: { where: { removedAt: null }, orderBy: { createdAt: "asc" } } } } } },
    },
  });
  const report = order?.Job?.Report[0];
  if (!order || !order.Job || !report) notFound();
  const labels = await reportAnswerLabels(Object.keys(reportAnswerEntries(report.answers)), await reportContextForJob(order.Job.id));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/partner/work-orders/${order.id}`} className={linkClass}>← Back to work order</Link>
        <PrintButton className={secondaryButton} />
      </div>
      <p className={`${cardClass} text-xs leading-relaxed text-slate-600 print:hidden`}>Print this page or choose “Save as PDF” in the print dialogue.</p>
      <ReportDocument
        report={{ ...report, answers: report.answers }}
        job={order.Job}
        photos={report.Photo}
        labels={labels}
        brandName={order.Organisation.whiteLabelBrandName || "CYVRIX"}
        reportTemplate={order.Organisation.whiteLabelReportTemplate}
        partnerName={order.Organisation.name}
        photoBase="/api/partner/photos/"
      />
    </div>
  );
}
