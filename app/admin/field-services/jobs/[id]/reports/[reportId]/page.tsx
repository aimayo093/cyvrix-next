import * as React from "react";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { connection } from "next/server";
import { secondaryButton } from "@/components/admin/procurement/ui";
import { CreateSigningLink } from "@/components/field-services/CreateSigningLink";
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
    include: {
      Job: { select: { id: true, number: true, title: true, town: true, postcodeDistrict: true, startsAt: true, durationMinutes: true, engineerName: true, customerName: true, WorkOrder: { select: { Organisation: { select: { name: true, whiteLabelBrandName: true, whiteLabelReportTemplate: true } } } } } },
      Photo: { where: { removedAt: null }, orderBy: { createdAt: "asc" } },
      SigningLink: { orderBy: { createdAt: "desc" }, select: { id: true, signedAt: true, signerName: true, signaturePng: true, expiresAt: true, revokedAt: true, createdAt: true } },
    },
  });
  if (!report) notFound();
  const labels = await reportAnswerLabels(Object.keys(reportAnswerEntries(report.answers)), await reportContextForJob(report.Job.id));
  const partner = report.Job.WorkOrder?.Organisation;
  const signedLink = report.SigningLink.find((l) => l.signedAt && l.signerName && l.signaturePng);
  const hasSignedLink = report.SigningLink.some((l) => l.signedAt !== null);
  const customerSignature = signedLink?.signedAt && signedLink.signerName && signedLink.signaturePng
    ? { signerName: signedLink.signerName, signaturePng: signedLink.signaturePng, signedAt: signedLink.signedAt }
    : null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/admin/field-services/jobs/${report.Job.id}`} className="text-sm font-bold text-[#0f5aab] hover:underline">← Back to job</Link>
        <div className="flex flex-wrap items-start gap-3">
          {!hasSignedLink && <CreateSigningLink reportId={report.id} buttonClass={secondaryButton} />}
          {hasSignedLink && <p className="text-sm font-semibold text-emerald-700">{customerSignature ? `Customer signed as ${customerSignature.signerName}` : "Customer signature retained (anonymised)"}</p>}
          <PrintButton className={secondaryButton} />
        </div>
      </div>
      <ReportDocument
        report={{ ...report, answers: report.answers }}
        job={report.Job}
        photos={report.Photo}
        labels={labels}
        brandName={report.status === "approved" && partner?.whiteLabelBrandName ? partner.whiteLabelBrandName : "CYVRIX"}
        reportTemplate={report.status === "approved" ? partner?.whiteLabelReportTemplate ?? null : null}
        partnerName={partner?.name ?? null}
        customerSignature={customerSignature}
      />
    </div>
  );
}
