import * as React from "react";
import type { UserRole } from "@/generated/prisma";
import { card, field, label, pill, primaryButton } from "@/components/admin/procurement/ui";
import { jobSlaStatus } from "@/lib/field-services/sla";
import { applySlaPolicyAction } from "@/lib/field-services/staff-dispatch-actions";
import { prisma } from "@/lib/prisma";
import { canReviewEngineers } from "@/lib/roles";

const h2 = "font-outfit text-lg font-black text-[#041635]";
const when = (d: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" }).format(d);

const STATE_STYLE: Record<string, { label: string; tone: string }> = {
  met: { label: "Met", tone: "bg-emerald-50 text-emerald-700" },
  met_late: { label: "Met late", tone: "bg-rose-50 text-rose-800" },
  on_track: { label: "On track", tone: "bg-sky-50 text-sky-800" },
  due_soon: { label: "Due soon", tone: "bg-amber-50 text-amber-800" },
  breached: { label: "Breached", tone: "bg-rose-50 text-rose-800" },
};

export async function JobSlaPanel({ jobId, status, role }: { jobId: string; status: string; role: UserRole }) {
  const canManage = canReviewEngineers(role) && status === "draft";
  const [sla, policies] = await Promise.all([
    jobSlaStatus(jobId),
    canManage ? prisma.fieldSlaPolicy.findMany({ where: { active: true }, orderBy: [{ name: "asc" }], select: { id: true, name: true, serviceLevel: true, country: true } }) : Promise.resolve([]),
  ]);
  if (!sla && !canManage) return null;
  return (
    <section className={`${card} space-y-3 text-sm`} aria-labelledby="sla-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="sla-panel" className={h2}>Service level</h2>
        {sla?.pausedAt && <span className={`${pill} bg-amber-50 text-amber-800`}>Paused on hold</span>}
      </div>
      {sla ? (
        <>
          <p className="text-xs text-slate-500">Policy: <strong className="text-slate-700">{sla.policyName}</strong>. Deadlines use business minutes in Europe/London; the snapshot is fixed once applied.</p>
          <ul className="space-y-2">
            {sla.targets.map((t) => {
              const style = STATE_STYLE[t.state] ?? STATE_STYLE.on_track;
              return (
                <li key={t.key} className="rounded-xl border border-slate-100 p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#041635]">{t.label}</span>
                    <span className={`${pill} ${style.tone}`}>{style.label}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    Due {when(t.dueAt)}{t.metAt ? ` · ${t.metAt > t.dueAt ? "met late" : "met"} ${when(t.metAt)}` : t.state === "breached" ? ` · ${t.minutesLate} minute${t.minutesLate === 1 ? "" : "s"} overdue` : t.minutesLeft !== null ? ` · ${t.minutesLeft} business minute${t.minutesLeft === 1 ? "" : "s"} left` : ""}
                  </p>
                </li>
              );
            })}
          </ul>
          {sla.targets.some((t) => t.state === "breached" || t.state === "met_late") && <p className="text-xs font-bold text-rose-700">{sla.breached} target{sla.breached === 1 ? "" : "s"} breached or met late.</p>}
        </>
      ) : <p className="text-slate-600">No SLA policy is applied to this job.</p>}
      {canManage && (
        <form action={applySlaPolicyAction} className="space-y-2 border-t border-slate-100 pt-3">
          <input type="hidden" name="jobId" value={jobId} />
          <label htmlFor="sla-policy" className={label}>{sla ? "Replace policy while draft" : "Apply an SLA policy"}</label>
          <select id="sla-policy" name="policyId" required defaultValue="" className={field}>
            <option value="" disabled>Choose an active policy</option>
            {policies.map((p) => <option key={p.id} value={p.id}>{p.name}{p.serviceLevel ? ` · ${p.serviceLevel}` : ""} ({p.country})</option>)}
          </select>
          {policies.length === 0 && <p className="text-xs text-slate-500">No active SLA policies exist. Create one in Field services → Dispatch.</p>}
          <button type="submit" className={primaryButton} disabled={policies.length === 0}>Save SLA policy</button>
        </form>
      )}
    </section>
  );
}
