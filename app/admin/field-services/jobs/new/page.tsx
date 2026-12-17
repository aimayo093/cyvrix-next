import * as React from "react";
import Link from "next/link";
import { forbidden } from "next/navigation";
import { connection } from "next/server";
import { JobForm } from "@/components/admin/field-services/JobForm";
import { PrivateRouteFallback } from "@/components/shared/PrivateRouteFallback";
import { requireAdmin } from "@/lib/auth";
import { resolveJobRateFor } from "@/lib/field-services/commercial";
import { penceToPounds, postcodeDistrict } from "@/lib/field-services/core";
import { londonInput } from "@/lib/field-services/jobs-core";
import type { JobFormValues } from "@/lib/field-services/staff-job-actions";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";

export const metadata = { title: "New job" };

type Props = { searchParams: Promise<{ workOrder?: string }> };

export default function NewJobPage(props: Props) {
  return (
    <React.Suspense fallback={<PrivateRouteFallback />}>
      <Content {...props} />
    </React.Suspense>
  );
}

async function Content({ searchParams }: Props) {
  await connection();
  const user = await requireAdmin();
  if (!canReviewEngineers(user.role)) forbidden();
  const sp = await searchParams;
  const workOrderId = sp.workOrder && /^[0-9a-f-]{36}$/i.test(sp.workOrder) ? sp.workOrder : null;
  const [skills, order] = await Promise.all([
    prisma.skillCatalogueItem.findMany({ where: { active: true }, orderBy: [{ category: "asc" }, { name: "asc" }], select: { id: true, name: true, category: true } }),
    workOrderId
      ? prisma.partnerWorkOrder.findUnique({
          where: { id: workOrderId },
          include: {
            Organisation: { select: { id: true, name: true, country: true } },
            Site: true,
            Service: { include: { Skill: { select: { skillId: true } } } },
            Quotation: { where: { status: "accepted" }, orderBy: { version: "desc" }, take: 1, select: { netPence: true, vatRateBp: true } },
          },
        })
      : Promise.resolve(null),
  ]);
  if (workOrderId && (!order || order.jobId || order.status !== "approved")) {
    return (
      <div className="space-y-5">
        <Link href="/admin/field-services?tab=partners" className="text-sm font-bold text-[#0f5aab] hover:underline">← Partners</Link>
        <p className="max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold leading-relaxed text-amber-900">
          That partner work order cannot have a job created from it. It must be approved, have no job yet, and still exist. Open the work order from the Partners tab to check its status.
        </p>
      </div>
    );
  }
  let initial: JobFormValues = {};
  if (order) {
    const service = order.Service;
    const site = order.Site;
    const duration = order.durationMinutes ?? service?.standardDurationMinutes ?? 120;
    const now = new Date();
    const starts = order.requestedStart && order.requestedStart > now ? order.requestedStart : new Date(now.getTime() + 24 * 3_600_000);
    const district = site ? postcodeDistrict(site.postcode) : null;
    const rate = await resolveJobRateFor({
      side: "engineer", asOf: starts, durationMinutes: duration,
      context: {
        country: order.Organisation.country, region: /^[A-Z]+/.exec(district ?? "")?.[0] ?? null,
        partnerOrganisationId: order.Organisation.id, serviceId: service?.id ?? null, serviceCategory: service?.category ?? null,
      },
    });
    const requirements = [
      order.requirements,
      order.requiredCertifications ? `Required certifications: ${order.requiredCertifications}` : null,
      order.requiredTools ? `Required tools: ${order.requiredTools}` : null,
      order.equipmentDetails ? `Equipment: ${order.equipmentDetails}` : null,
    ].filter(Boolean).join("\n\n");
    initial = {
      title: order.title, description: order.description, requirements,
      terms: "",
      town: site?.town ?? "", postcode: district ?? "",
      startsAt: londonInput(starts), hours: String(Math.floor(duration / 60)), minutes: String(duration % 60),
      pay: rate.ok ? penceToPounds(rate.amountPence) : "", travel: "",
      customerName: order.endCustomerReference || order.Organisation.name,
      siteAddress: site?.address ?? "", contactName: site?.contactName ?? "", contactPhone: site?.contactPhone ?? "",
      instructions: site?.accessInstructions ?? "", internalNote: "",
      skillIds: service?.Skill.map((s) => s.skillId) ?? [],
    };
  }
  return (
    <div className="space-y-6">
      <Link href={order ? `/admin/field-services/partner-work-orders/${order.id}` : "/admin/field-services?tab=jobs"} className="text-sm font-bold text-[#0f5aab] hover:underline">← {order ? `${order.Organisation.name} work order` : "Jobs"}</Link>
      <header>
        <h1 className="font-outfit text-2xl font-black text-[#041635]">New job</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">Creating a job tells nobody. You choose who to offer it to on the next page.</p>
      </header>
      {order && (
        <p className="max-w-3xl rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm leading-relaxed text-slate-800">
          From partner work order <strong>{`CYV-PO-${10_000 + order.number}`}</strong> for {order.Organisation.name}. Check the engineer-facing wording and the terms before creating it: do not name the end customer or site in the offer section. The customer charge will be snapshotted from {order.Quotation[0] ? "the accepted quotation" : "the active customer rate card"}; where a matching engineer rate card is active, the pay below is its resolved figure. You can see the margin on the job page after creating it.
        </p>
      )}
      <JobForm skills={skills} initial={initial} workOrderId={order?.id} />
    </div>
  );
}
