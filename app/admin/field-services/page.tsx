import * as React from "react";
import Link from "next/link";
import { forbidden } from "next/navigation";
import { connection } from "next/server";
import { AdminStatusNotice } from "@/components/admin/AdminStatusNotice";
import { card, field, label, pill, primaryButton, secondaryButton, when } from "@/components/admin/procurement/ui";
import { PrivateRouteFallback } from "@/components/shared/PrivateRouteFallback";
import { requireAdmin } from "@/lib/auth";
import { ENGINEER_STATUSES, installState, STATUS_LABEL, type EngineerStatus } from "@/lib/field-services/core";
import { addSkillAction, setSkillActiveAction } from "@/lib/field-services/staff-actions";
import { recruitmentClosedReason } from "@/lib/field-services/session";
import { fieldServicesEnabled, installRemindersEnabled } from "@/lib/field-services/switch";
import { prisma } from "@/lib/prisma";
import { availableTransports } from "@/lib/send-email";
import { canReviewEngineers } from "@/lib/roles";

export const metadata = { title: "Field services" };

type Search = { tab?: string; view?: string; q?: string; status?: string; message?: string };
type Props = { searchParams: Promise<Search> };

const TABS = [
  { key: "engineers", label: "Engineers" },
  { key: "skills", label: "Skills catalogue" },
  { key: "emails", label: "Emails" },
] as const;

export default function FieldServicesPage(props: Props) {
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

  if (!fieldServicesEnabled()) {
    return (
      <div className="space-y-6">
        <Heading />
        <AdminStatusNotice status={sp.status} message={sp.message} />
        <section className={`${card} max-w-3xl space-y-3 text-sm leading-relaxed text-slate-700`}>
          <h2 className="font-outfit text-lg font-black text-[#041635]">Switched off</h2>
          <p>Engineer recruitment is built but not open. Nothing about it is visible on the website. To open it:</p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Have the recruitment terms and engagement models reviewed (<code>docs/field-services/01-assessment.md</code>, section 6).</li>
            <li>Publish the engineer section of the privacy policy in Legal pages. The wording is in <code>docs/field-services/privacy-notice-draft.md</code>.</li>
            <li>Set <code>FIELD_SERVICES_ENABLED</code> to <code>true</code> in Vercel and redeploy.</li>
          </ol>
        </section>
      </div>
    );
  }

  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? "engineers";
  const closed = await recruitmentClosedReason();
  return (
    <div className="space-y-6">
      <Heading />
      <AdminStatusNotice status={sp.status} message={sp.message} />
      {closed && (
        <p role="status" className="max-w-3xl rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold leading-relaxed text-amber-900">
          Registration is closed. {closed}
        </p>
      )}
      <nav aria-label="Field services" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/admin/field-services?tab=${t.key}`}
            aria-current={tab === t.key ? "page" : undefined}
            className={`inline-flex min-h-11 items-center rounded-xl px-4 text-sm font-bold lg:min-h-9 ${tab === t.key ? "bg-[#041635] text-white" : "border border-slate-200 bg-white text-[#041635] hover:border-[#2691F0]"}`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {tab === "engineers" && <Engineers view={sp.view} q={sp.q} />}
      {tab === "skills" && <Skills />}
      {tab === "emails" && <Emails />}
    </div>
  );
}

const Heading = () => (
  <header>
    <h1 className="font-outfit text-2xl font-black text-[#041635]">Field services</h1>
    <p className="mt-1 max-w-3xl text-sm text-slate-500">Engineers who have registered, and their review. Dispatch, rates and partner work orders are later phases and are not built.</p>
  </header>
);

const STATUS_TONE: Partial<Record<EngineerStatus, string>> = {
  submitted: "bg-amber-50 text-amber-800",
  under_review: "bg-sky-50 text-sky-800",
  info_requested: "bg-amber-50 text-amber-800",
  approved: "bg-emerald-50 text-emerald-700",
  conditionally_approved: "bg-emerald-50 text-emerald-700",
  rejected: "bg-rose-50 text-rose-700",
  suspended: "bg-rose-50 text-rose-700",
};

async function Engineers({ view, q }: { view?: string; q?: string }) {
  const chosen = (ENGINEER_STATUSES as readonly string[]).includes(view ?? "") ? view : undefined;
  const search = (q ?? "").trim().slice(0, 80);
  const [counts, rows] = await Promise.all([
    prisma.engineerProfile.groupBy({ by: ["status"], _count: true }),
    prisma.engineerProfile.findMany({
      where: {
        ...(chosen ? { status: chosen } : {}),
        ...(search
          ? {
              OR: [
                { User: { name: { contains: search, mode: "insensitive" } } },
                { User: { email: { contains: search, mode: "insensitive" } } },
                { town: { contains: search, mode: "insensitive" } },
                { postcodeDistrict: { startsWith: search.toUpperCase() } },
                { Skill: { some: { Skill: { name: { contains: search, mode: "insensitive" } } } } },
              ],
            }
          : {}),
      },
      orderBy: { statusChangedAt: "asc" },
      take: 200,
      select: {
        id: true,
        status: true,
        statusChangedAt: true,
        professionalTitle: true,
        town: true,
        postcodeDistrict: true,
        appInstalledAt: true,
        appStandaloneSeenAt: true,
        User: { select: { name: true, email: true } },
        Skill: { select: { verifiedAt: true } },
      },
    }),
  ]);
  const count = new Map(counts.map((c) => [c.status, c._count]));
  return (
    <section className="space-y-4">
      <form className="flex flex-wrap items-end gap-3" role="search">
        <input type="hidden" name="tab" value="engineers" />
        <div className="space-y-1">
          <label htmlFor="view" className={label}>Status</label>
          <select id="view" name="view" defaultValue={chosen ?? ""} className={`${field} min-w-56`}>
            <option value="">All ({counts.reduce((n, c) => n + c._count, 0)})</option>
            {ENGINEER_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]} ({count.get(s) ?? 0})</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="q" className={label}>Name, email, town, postcode or skill</label>
          <input id="q" name="q" defaultValue={search} className={`${field} min-w-72`} />
        </div>
        <button type="submit" className={primaryButton}>Show</button>
      </form>
      {rows.length === 0 ? (
        <p className={`${card} text-sm text-slate-600`}>{counts.length === 0 ? "Nobody has registered yet." : "No engineers match."}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-200 text-left text-sm">
            <thead className="border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3">Engineer</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3">Since</th>
                <th scope="col" className="px-4 py-3">Area</th>
                <th scope="col" className="px-4 py-3">Skills checked</th>
                <th scope="col" className="px-4 py-3">App</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3">
                    <Link href={`/admin/field-services/${r.id}`} className="font-bold text-[#0f5aab] hover:underline">{r.User.name ?? "No name"}</Link>
                    <span className="block text-xs text-slate-500">{r.professionalTitle ?? r.User.email}</span>
                  </td>
                  <td className="px-4 py-3"><span className={`${pill} ${STATUS_TONE[r.status as EngineerStatus] ?? "bg-slate-100 text-slate-700"}`}>{STATUS_LABEL[r.status as EngineerStatus] ?? r.status}</span></td>
                  <td className="px-4 py-3 text-slate-600">{when(r.statusChangedAt)}</td>
                  <td className="px-4 py-3 text-slate-600">{[r.town, r.postcodeDistrict].filter(Boolean).join(", ") || "—"}</td>
                  <td className="px-4 py-3 tabular-nums text-slate-600">{r.Skill.filter((s) => s.verifiedAt).length} of {r.Skill.length}</td>
                  <td className="px-4 py-3 text-slate-600">{installState(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length === 200 && <p className="text-sm text-slate-500">Showing the first 200. Narrow the search to see others.</p>}
    </section>
  );
}

async function Skills() {
  const skills = await prisma.skillCatalogueItem.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }], include: { _count: { select: { Engineer: { where: { Profile: { status: { notIn: ["rejected", "archived"] } } } } } } } });
  const categories = [...new Set(skills.map((s) => s.category))];
  return (
    <section className="space-y-4">
      <form action={addSkillAction} className={`${card} grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end`}>
        <div className="space-y-1">
          <label htmlFor="skill-name" className={label}>New skill</label>
          <input id="skill-name" name="name" required minLength={2} maxLength={80} className={field} />
        </div>
        <div className="space-y-1">
          <label htmlFor="skill-category" className={label}>Category</label>
          <input id="skill-category" name="category" required minLength={2} maxLength={60} list="skill-categories" className={field} />
          <datalist id="skill-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </div>
        <button type="submit" className={primaryButton}>Add skill</button>
      </form>
      <div className="grid gap-4 lg:grid-cols-2">
        {categories.map((category) => (
          <section key={category} className={card}>
            <h2 className="font-outfit text-lg font-black text-[#041635]">{category}</h2>
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {skills.filter((s) => s.category === category).map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-2">
                  <span className={s.active ? "" : "text-slate-400"}>
                    {s.name} <span className="text-xs text-slate-500">{s.active ? `${s._count.Engineer} ${s._count.Engineer === 1 ? "engineer" : "engineers"}` : "retired"}</span>
                  </span>
                  <form action={setSkillActiveAction}>
                    <input type="hidden" name="id" value={s.id} />
                    <input type="hidden" name="active" value={s.active ? "false" : "true"} />
                    <button type="submit" className="text-xs font-bold text-[#0f5aab] hover:underline">{s.active ? "Retire" : "Offer again"}<span className="sr-only"> {s.name}</span></button>
                  </form>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}

const EMAIL_STATE: Record<string, string> = { pending: "Waiting", sending: "Sending", sent: "Sent", failed: "Failed", cancelled: "Not needed" };

async function Emails() {
  const [counts, rows] = await Promise.all([
    prisma.outboxEmail.groupBy({ by: ["status"], _count: true }),
    prisma.outboxEmail.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { User: { select: { name: true, EngineerProfile: { select: { id: true } } } } },
    }),
  ]);
  return (
    <section className="space-y-4">
      <p className="max-w-3xl text-sm text-slate-600">
        Every email owed to an engineer. &ldquo;Sent&rdquo; means our mail provider accepted it, not that it was read. Installation reminders are {installRemindersEnabled() ? "on" : "off (FIELD_SERVICES_REMINDERS)"}.{" "}
        {counts.map((c) => `${EMAIL_STATE[c.status] ?? c.status}: ${c._count}`).join(" · ")}
      </p>
      {availableTransports().length === 0 && (
        <p className="rounded-xl bg-rose-50 p-4 text-sm font-semibold text-rose-800">
          No email can be sent: set SMTP_HOST, SMTP_USER and SMTP_PASSWORD, or RESEND_API_KEY, in Vercel. Nothing is lost; waiting emails go out once it is set.
        </p>
      )}
      {rows.length === 0 ? (
        <p className={`${card} text-sm text-slate-600`}>No emails yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-200 text-left text-sm">
            <thead className="border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3">Engineer</th>
                <th scope="col" className="px-4 py-3">About</th>
                <th scope="col" className="px-4 py-3">State</th>
                <th scope="col" className="px-4 py-3">When</th>
                <th scope="col" className="px-4 py-3">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3">
                    {r.User.EngineerProfile ? <Link href={`/admin/field-services/${r.User.EngineerProfile.id}`} className="font-bold text-[#0f5aab] hover:underline">{r.User.name ?? "No name"}</Link> : (r.User.name ?? "—")}
                  </td>
                  <td className="px-4 py-3">{r.kind.replace(/_/g, " ")}</td>
                  <td className="px-4 py-3">{EMAIL_STATE[r.status] ?? r.status}{r.attempts > 1 ? ` (${r.attempts} tries)` : ""}</td>
                  <td className="px-4 py-3 text-slate-600">{when(r.sentAt ?? r.dueAt)}</td>
                  <td className="px-4 py-3 text-slate-600">{r.lastError ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Link href="/admin/field-services?tab=engineers" className={secondaryButton}>Back to engineers</Link>
    </section>
  );
}
