import * as React from "react";
import Link from "next/link";
import { forbidden } from "next/navigation";
import { connection } from "next/server";
import { JobForm } from "@/components/admin/field-services/JobForm";
import { PrivateRouteFallback } from "@/components/shared/PrivateRouteFallback";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";

export const metadata = { title: "New job" };

export default function NewJobPage() {
  return (
    <React.Suspense fallback={<PrivateRouteFallback />}>
      <Content />
    </React.Suspense>
  );
}

async function Content() {
  await connection();
  const user = await requireAdmin();
  if (!canReviewEngineers(user.role)) forbidden();
  const skills = await prisma.skillCatalogueItem.findMany({ where: { active: true }, orderBy: [{ category: "asc" }, { name: "asc" }], select: { id: true, name: true, category: true } });
  return (
    <div className="space-y-6">
      <Link href="/admin/field-services?tab=jobs" className="text-sm font-bold text-[#0f5aab] hover:underline">← Jobs</Link>
      <header>
        <h1 className="font-outfit text-2xl font-black text-[#041635]">New job</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">Creating a job tells nobody. You choose who to offer it to on the next page.</p>
      </header>
      <JobForm skills={skills} initial={{}} />
    </div>
  );
}
