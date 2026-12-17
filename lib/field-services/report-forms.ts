import "server-only";
import crypto from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";
import type { Staff } from "./jobs";
import type { Verdict } from "./core";
import { reportFieldProblems, resolveReportFields, type ReportFieldInput } from "./report-forms-core";

type Tx = Prisma.TransactionClient;
const OK: Verdict = { ok: true };
const no = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const REFUSED = no("Only an administrator can manage report forms.");

const audit = (tx: Tx, userId: string, action: string, entityId: string, metadata: Record<string, string | number> = {}) =>
  tx.auditLog.create({ data: { id: crypto.randomUUID(), userId, action: `field_report_form.${action}`, entityType: "ReportFormField", entityId, metadata } });

export async function saveReportField(staff: Staff, input: ReportFieldInput, id?: string): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  const clean: ReportFieldInput = {
    ...input, key: input.key.trim(), label: input.label.trim(), kind: input.kind.trim(),
    options: input.kind === "select" ? input.options.map((o) => o.trim()).filter(Boolean) : [],
    helpText: input.helpText?.trim() || null,
    serviceId: input.serviceId || null, serviceCategory: input.serviceCategory?.trim() || null,
  };
  const problems = reportFieldProblems(clean);
  if (problems.length) return no(problems[0]);
  return prisma.$transaction(async (tx): Promise<{ ok: true; id: string } | { ok: false; reason: string }> => {
    if (clean.serviceId) {
      const service = await tx.serviceCatalogueItem.findUnique({ where: { id: clean.serviceId }, select: { id: true } });
      if (!service) return no("That service could not be found.");
    }
    const duplicate = await tx.reportFormField.findFirst({
      where: {
        key: clean.key, serviceId: clean.serviceId, serviceCategory: clean.serviceCategory,
        ...(id ? { id: { not: id } } : {}),
      }, select: { id: true },
    });
    if (duplicate) return no("A field with that key already exists for that scope.");
    const data = {
      key: clean.key, label: clean.label, kind: clean.kind, required: clean.required, options: clean.options,
      helpText: clean.helpText, sortOrder: clean.sortOrder, serviceId: clean.serviceId, serviceCategory: clean.serviceCategory,
    };
    if (id) {
      const existing = await tx.reportFormField.findUnique({ where: { id }, select: { id: true } });
      if (!existing) return no("That report field could not be found.");
      await tx.reportFormField.update({ where: { id }, data });
      await audit(tx, staff.id, "field_updated", id, { kind: clean.kind });
      return { ok: true as const, id };
    }
    const made = crypto.randomUUID();
    await tx.reportFormField.create({ data: { id: made, ...data } });
    await audit(tx, staff.id, "field_created", made, { kind: clean.kind });
    return { ok: true as const, id: made };
  });
}

export async function setReportFieldActive(staff: Staff, id: string, active: boolean): Promise<Verdict> {
  if (!canReviewEngineers(staff.role)) return REFUSED;
  return prisma.$transaction(async (tx) => {
    const changed = await tx.reportFormField.updateMany({ where: { id }, data: { active } });
    if (changed.count === 0) return no("That report field could not be found.");
    await audit(tx, staff.id, active ? "field_restored" : "field_retired", id);
    return OK;
  });
}

/** The service/category context attached to a job, for resolving its form fields and labels. */
export async function reportContextForJob(jobId: string, tx?: Tx): Promise<{ serviceId: string | null; serviceCategory: string | null }> {
  const db = tx ?? prisma;
  const job = await db.fieldJob.findUnique({
    where: { id: jobId },
    select: {
      Commercial: { select: { serviceId: true, Service: { select: { category: true } } } },
      WorkOrder: { select: { Service: { select: { id: true, category: true } } } },
    },
  });
  return {
    serviceId: job?.Commercial?.serviceId ?? job?.WorkOrder?.Service?.id ?? null,
    serviceCategory: job?.Commercial?.Service?.category ?? job?.WorkOrder?.Service?.category ?? null,
  };
}

/** Minimum photos the job's service requires with each report, or 0. */
export async function minimumPhotosForJob(jobId: string, tx?: Tx): Promise<number> {
  const db = tx ?? prisma;
  const job = await db.fieldJob.findUnique({
    where: { id: jobId },
    select: {
      Commercial: { select: { Service: { select: { minimumPhotos: true } } } },
      WorkOrder: { select: { Service: { select: { minimumPhotos: true } } } },
    },
  });
  return job?.Commercial?.Service?.minimumPhotos ?? job?.WorkOrder?.Service?.minimumPhotos ?? 0;
}

/** The active form fields for the service (or its category) attached to a job. */
export async function formFieldsForJob(jobId: string, tx?: Tx) {
  const db = tx ?? prisma;
  const context = await reportContextForJob(jobId, tx);
  const all = await db.reportFormField.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] });
  return resolveReportFields(all, context);
}

/** Labels for report answers within the report's service scope, including retired fields so old reports still read well. */
export async function reportAnswerLabels(keys: string[], context: { serviceId?: string | null; serviceCategory?: string | null } = {}): Promise<Record<string, string>> {
  if (keys.length === 0) return {};
  const serviceId = context.serviceId ?? null;
  const serviceCategory = context.serviceCategory ?? null;
  const fields = await prisma.reportFormField.findMany({ where: { key: { in: keys } }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }], select: { key: true, label: true, serviceId: true, serviceCategory: true } });
  const chosen = new Map<string, { label: string; score: number }>();
  for (const f of fields) {
    if (f.serviceId && f.serviceId !== serviceId) continue;
    if (f.serviceCategory && f.serviceCategory !== serviceCategory) continue;
    const score = (f.serviceId ? 2 : 0) + (f.serviceCategory ? 1 : 0);
    const current = chosen.get(f.key);
    if (!current || score > current.score) chosen.set(f.key, { label: f.label, score });
  }
  return Object.fromEntries([...chosen.entries()].map(([key, v]) => [key, v.label]));
}
