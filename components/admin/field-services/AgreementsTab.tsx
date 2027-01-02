import * as React from "react";
import { card, field, label, pill, primaryButton, secondaryButton, when } from "@/components/admin/procurement/ui";
import { AGREEMENT_STATUS_LABEL } from "@/lib/field-services/core";
import {
  createAgreementDraftAction,
  publishAgreementAction,
  retireAgreementAction,
  updateAgreementDraftAction,
} from "@/lib/field-services/staff-agreement-actions";
import { prisma } from "@/lib/prisma";

const textArea = `${field} min-h-48`;

export async function AgreementsTab() {
  const agreements = await prisma.engineerAgreement.findMany({ orderBy: [{ key: "asc" }, { version: "desc" }] });
  const accepted = await prisma.engineerAgreementAcceptance.groupBy({ by: ["agreementId"], _count: { _all: true } });
  const acceptedCount = new Map(accepted.map((a) => [a.agreementId, a._count._all]));
  const keys = [...new Set(agreements.map((a) => a.key))];
  return (
    <div className="space-y-5">
      <p className="max-w-3xl text-sm leading-relaxed text-slate-600">
        The wording engineers are asked to accept, such as a subcontractor agreement, confidentiality terms or a code of conduct. Drafts can be edited. Publishing a version freezes its wording and retires the previous published version for the same key; existing acceptances are kept. The wording is yours: the system does not write or legally review agreements. Engineers see published versions in their app and an approval is refused while a required version is unaccepted.
      </p>

      <details className={card} open={agreements.length === 0}>
        <summary className="cursor-pointer font-outfit text-lg font-black text-[#041635]">Create a draft agreement</summary>
        <form action={createAgreementDraftAction} className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label className={label} htmlFor="agreement-key">Key (optional)</label>
              <input id="agreement-key" name="key" maxLength={61} placeholder="e.g. subcontractor_terms" className={field} />
              <p className="text-xs text-slate-500">Lowercase letters, numbers and underscores. Leave blank to derive one from the title.</p>
            </div>
            <div className="space-y-1">
              <label className={label} htmlFor="agreement-title">Title</label>
              <input id="agreement-title" name="title" required minLength={3} maxLength={160} className={field} />
            </div>
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="agreement-body">Wording</label>
            <textarea id="agreement-body" name="body" required minLength={20} maxLength={20000} rows={12} className={textArea} />
          </div>
          <label className="flex min-h-9 items-center gap-2 text-sm text-slate-800">
            <input type="checkbox" name="required" defaultChecked className="h-4 w-4 accent-[#0f5aab]" />
            Required before approval
          </label>
          <button type="submit" className={primaryButton}>Save draft</button>
        </form>
      </details>

      {keys.length === 0 && <p className={`${card} text-sm text-slate-600`}>No agreements yet. Add the reviewed wording here when it is ready.</p>}

      {keys.map((key) => {
        const versions = agreements.filter((a) => a.key === key);
        const current = versions.find((a) => a.status === "published");
        return (
          <section key={key} className={`${card} space-y-4`} aria-labelledby={`agreement-${key}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id={`agreement-${key}`} className="font-outfit text-lg font-black text-[#041635]">{current?.title ?? versions[0].title}</h2>
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">{key}</span>
            </div>
            <ul className="divide-y divide-slate-100 text-sm">
              {versions.map((a) => (
                <li key={a.id} className="space-y-3 py-4 first:pt-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-800">Version {a.version}: {a.title}</span>
                    <span className={`${pill} ${a.status === "published" ? "bg-emerald-50 text-emerald-700" : a.status === "draft" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
                      {AGREEMENT_STATUS_LABEL[a.status as keyof typeof AGREEMENT_STATUS_LABEL] ?? a.status}
                    </span>
                    {a.required && <span className={`${pill} bg-slate-100 text-slate-700`}>Required</span>}
                    <span className="text-xs text-slate-500">
                      {a.publishedAt ? `Published ${when(a.publishedAt)}` : `Created ${when(a.createdAt)}`}
                      {a.retiredAt ? ` · retired ${when(a.retiredAt)}` : ""}
                      {" · "}{acceptedCount.get(a.id) ?? 0} accepted
                    </span>
                  </div>
                  <details>
                    <summary className="cursor-pointer text-sm font-bold text-[#0f5aab]">Read the wording</summary>
                    <p className="mt-2 whitespace-pre-line rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">{a.body}</p>
                  </details>
                  {a.status === "draft" && (
                    <>
                      <details>
                        <summary className="cursor-pointer text-sm font-bold text-[#0f5aab]">Edit draft</summary>
                        <form action={updateAgreementDraftAction} className="mt-3 space-y-3">
                          <input type="hidden" name="agreementId" value={a.id} />
                          <div className="space-y-1">
                            <label className={label} htmlFor={`title-${a.id}`}>Title</label>
                            <input id={`title-${a.id}`} name="title" required minLength={3} maxLength={160} defaultValue={a.title} className={field} />
                          </div>
                          <div className="space-y-1">
                            <label className={label} htmlFor={`body-${a.id}`}>Wording</label>
                            <textarea id={`body-${a.id}`} name="body" required minLength={20} maxLength={20000} rows={10} defaultValue={a.body} className={textArea} />
                          </div>
                          <label className="flex min-h-9 items-center gap-2 text-sm text-slate-800">
                            <input type="checkbox" name="required" defaultChecked={a.required} className="h-4 w-4 accent-[#0f5aab]" />
                            Required before approval
                          </label>
                          <button type="submit" className={secondaryButton}>Save draft</button>
                        </form>
                      </details>
                      <form action={publishAgreementAction}>
                        <input type="hidden" name="agreementId" value={a.id} />
                        <button type="submit" className={primaryButton}>Publish version {a.version}</button>
                      </form>
                    </>
                  )}
                  {a.status === "published" && (
                    <form action={retireAgreementAction}>
                      <input type="hidden" name="agreementId" value={a.id} />
                      <button type="submit" className={secondaryButton}>Retire</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
            <form action={createAgreementDraftAction} className="space-y-3 border-t border-slate-100 pt-3">
              <input type="hidden" name="key" value={key} />
              <input type="hidden" name="title" value={current?.title ?? versions[0].title} />
              <input type="hidden" name="body" value={current?.body ?? versions[0].body} />
              <label className="flex min-h-9 items-center gap-2 text-sm text-slate-800">
                <input type="checkbox" name="required" defaultChecked={current?.required ?? versions[0].required} className="h-4 w-4 accent-[#0f5aab]" />
                Required before approval
              </label>
              <button type="submit" className={secondaryButton}>Create new version draft</button>
            </form>
          </section>
        );
      })}
    </div>
  );
}
