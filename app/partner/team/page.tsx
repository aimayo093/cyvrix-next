import * as React from "react";
import { connection } from "next/server";
import { addMemberAction, changeMemberAction } from "@/lib/field-services/partner-actions";
import { PARTNER_ROLES, canManagePartnerMembers, partnerRoleLabel } from "@/lib/field-services/partners-core";
import { requirePartnerUser } from "@/lib/field-services/partner-session";
import { cardClass, Field, hintClass, inputClass, Notice, PageHeading, pillClass, primaryButton, secondaryButton } from "@/components/partner/ui";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Team" };

export default function PartnerTeamPage({ searchParams }: { searchParams: Promise<{ status?: string; message?: string }> }) {
  return (
    <React.Suspense fallback={<div className="text-sm text-slate-500">Loading...</div>}>
      <Content searchParams={searchParams} />
    </React.Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<{ status?: string; message?: string }> }) {
  await connection();
  const actor = await requirePartnerUser();
  const sp = await searchParams;
  const members = await prisma.partnerMembership.findMany({
    where: { organisationId: actor.organisationId },
    orderBy: [{ createdAt: "asc" }],
    include: { User: { select: { email: true, name: true, active: true } } },
  });
  const canManage = actor.orgStatus === "active" && canManagePartnerMembers(actor.role);
  return (
    <div className="space-y-5">
      <PageHeading title="Team" intro="People in your organisation who can use the partner portal. Access is limited to this organisation's records." />
      <Notice status={sp.status} message={sp.message} />
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full min-w-160 text-left text-sm">
          <thead className="border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500">
            <tr><th scope="col" className="px-4 py-3">Person</th><th scope="col" className="px-4 py-3">Role</th><th scope="col" className="px-4 py-3">Status</th>{canManage && <th scope="col" className="px-4 py-3">Change</th>}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {members.map((m) => (
              <tr key={m.id}>
                <td className="px-4 py-3"><p className="font-bold text-[#041635]">{m.User.name ?? "No name"}{m.userId === actor.userId ? " (you)" : ""}</p><p className="text-xs text-slate-500">{m.User.email}</p></td>
                <td className="px-4 py-3 text-slate-700">{partnerRoleLabel(m.role)}</td>
                <td className="px-4 py-3"><span className={`${pillClass} ${m.status === "active" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>{m.status === "active" ? "Active" : "Suspended"}</span>{!m.User.active && <span className="ml-2 text-xs text-rose-700">Account disabled</span>}</td>
                {canManage && (
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                      <form action={changeMemberAction} className="flex items-center gap-2">
                        <input type="hidden" name="membershipId" value={m.id} />
                        <input type="hidden" name="action" value="role" />
                        <label htmlFor={`role-${m.id}`} className="sr-only">Role for {m.User.email}</label>
                        <select id={`role-${m.id}`} name="role" defaultValue={m.role} className={`${inputClass} min-h-9 py-1 text-xs`}>
                          {Object.entries(PARTNER_ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                        <button type="submit" className={`${secondaryButton} min-h-9 px-3 py-1 text-xs`}>Save</button>
                      </form>
                      <form action={changeMemberAction}>
                        <input type="hidden" name="membershipId" value={m.id} />
                        <input type="hidden" name="action" value="status" />
                        <input type="hidden" name="status" value={m.status === "active" ? "suspended" : "active"} />
                        <button type="submit" className={`${secondaryButton} min-h-9 px-3 py-1 text-xs`}>{m.status === "active" ? "Suspend" : "Reactivate"}</button>
                      </form>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canManage ? (
        <section className={`${cardClass} space-y-4`} aria-labelledby="add-member">
          <h2 id="add-member" className="font-outfit text-lg font-black text-[#041635]">Add a team member</h2>
          <p className={hintClass}>If they do not already have a CYVRIX client account, we create one and email a single-use link to set their password.</p>
          <form action={addMemberAction} className="grid gap-4 sm:grid-cols-3">
            <Field id="member-name" label="Name"><input id="member-name" name="name" required maxLength={120} className={inputClass} /></Field>
            <Field id="member-email" label="Email"><input id="member-email" name="email" type="email" required maxLength={254} className={inputClass} /></Field>
            <Field id="member-role" label="Role"><select id="member-role" name="role" defaultValue="dispatch_requester" className={inputClass}>{Object.entries(PARTNER_ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <div className="sm:col-span-3"><button type="submit" className={primaryButton}>Add team member</button></div>
          </form>
        </section>
      ) : <p className={hintClass}>Only an organisation administrator can add or change team members.</p>}
    </div>
  );
}
