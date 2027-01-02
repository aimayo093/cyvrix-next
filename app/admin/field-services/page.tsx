import * as React from "react";
import Link from "next/link";
import { forbidden } from "next/navigation";
import { connection } from "next/server";
import { AdminStatusNotice } from "@/components/admin/AdminStatusNotice";
import { AgreementsTab } from "@/components/admin/field-services/AgreementsTab";
import { BillingTab } from "@/components/admin/field-services/BillingTab";
import { Earnings, jobFigures, Jobs } from "@/components/admin/field-services/JobTabs";
import { Messages } from "@/components/admin/field-services/MessagesTab";
import { DispatchTab } from "@/components/admin/field-services/DispatchTab";
import { PartnersTab } from "@/components/admin/field-services/PartnersTab";
import { RatesTab } from "@/components/admin/field-services/RatesTab";
import { RetentionTab } from "@/components/admin/field-services/RetentionTab";
import { ServicesTab } from "@/components/admin/field-services/ServicesTab";
import { card, field, label, pill, primaryButton, secondaryButton, when } from "@/components/admin/procurement/ui";
import { PrivateRouteFallback } from "@/components/shared/PrivateRouteFallback";
import { requireAdmin } from "@/lib/auth";
import { APPLICATION_RETENTION_MONTHS, ENGINEER_STATUSES, installState, STATUS_LABEL, type EngineerStatus } from "@/lib/field-services/core";
import { customerInvoiceIssuer } from "@/lib/field-services/billing-core";
import { invoiceAddress } from "@/lib/field-services/invoices-core";
import { money } from "@/lib/field-services/jobs-core";
import { waitingConversations } from "@/lib/field-services/messages";
import { addSkillAction, setSkillActiveAction } from "@/lib/field-services/staff-actions";
import { recruitmentClosedReason } from "@/lib/field-services/session";
import { outboxLabel, pushKeys } from "@/lib/field-services/push-core";
import { fieldServicesEnabled, installRemindersEnabled, privacyNoticeCoversEngineers } from "@/lib/field-services/switch";
import { malwareScannerConfigured } from "@/lib/document-scan";
import { prisma } from "@/lib/prisma";
import { storageConfigured } from "@/lib/procurement/storage";
import { availableTransports } from "@/lib/send-email";
import { canReviewEngineers } from "@/lib/roles";

export const metadata = { title: "Field services" };

type Search = { tab?: string; view?: string; show?: string; q?: string; status?: string; message?: string };
type Props = { searchParams: Promise<Search> };

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "jobs", label: "Jobs" },
  { key: "dispatch", label: "Dispatch" },
  { key: "earnings", label: "Earnings" },
  { key: "billing", label: "Customer billing" },
  { key: "engineers", label: "Engineers" },
  { key: "messages", label: "Messages" },
  { key: "partners", label: "Partners" },
  { key: "services", label: "Services" },
  { key: "agreements", label: "Agreements" },
  { key: "rates", label: "Rates & margins" },
  { key: "retention", label: "Retention" },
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

  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? "overview";
  const on = fieldServicesEnabled();
  const closed = on ? await recruitmentClosedReason() : null;
  return (
    <div className="space-y-6">
      <Heading />
      <AdminStatusNotice status={sp.status} message={sp.message} />
      {!on && (
        <p role="status" className="max-w-3xl rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold leading-relaxed text-amber-900">
          Field services is switched off, so nobody can register or use the engineer app, and no email goes out. You can look around and prepare here. Emails caused by changes you make now wait until it is switched on.
        </p>
      )}
      {on && closed && (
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
      {tab === "overview" && <Overview />}
      {tab === "jobs" && <Jobs view={sp.view} />}
      {tab === "dispatch" && <DispatchTab view={sp.view} />}
      {tab === "earnings" && <Earnings view={sp.view} show={sp.show} founder={user.role === "SUPER_ADMIN"} />}
      {tab === "billing" && <BillingTab staff={{ id: user.id, role: user.role }} show={sp.show} />}
      {tab === "engineers" && <Engineers view={sp.view} q={sp.q} />}
      {tab === "messages" && <Messages view={sp.view} q={sp.q} />}
      {tab === "partners" && <PartnersTab />}
      {tab === "services" && <ServicesTab />}
      {tab === "agreements" && <AgreementsTab />}
      {tab === "rates" && <RatesTab />}
      {tab === "retention" && <RetentionTab staff={{ id: user.id, role: user.role }} />}
      {tab === "skills" && <Skills />}
      {tab === "emails" && <Emails />}
    </div>
  );
}

const adminLink = "font-bold text-[#0f5aab] hover:underline";
const adminH2 = "font-outfit text-lg font-black text-[#041635]";

const Heading = () => (
  <header>
    <h1 className="font-outfit text-2xl font-black text-[#041635]">Field services</h1>
    <p className="mt-1 max-w-3xl text-sm text-slate-500">Recruiting and reviewing engineers, giving them jobs, checking their reports and recording what they are owed.</p>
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

/** What each stage means and whose move it is. "Us" rows are the ones to act on. */
const STAGES: { status: EngineerStatus; who: "Us" | "Them" | "Nobody"; means: string }[] = [
  { status: "email_pending", who: "Them", means: "Registered, but has not followed the link in the welcome email." },
  { status: "draft", who: "Them", means: "Filling in experience, skills, area and hours, how they want to work, and documents." },
  { status: "submitted", who: "Us", means: "Waiting for someone to open it and move it to under review." },
  { status: "under_review", who: "Us", means: "Check skills, certifications and documents, then decide." },
  { status: "info_requested", who: "Them", means: "Can edit the application again, with your message in front of them." },
  { status: "assessment_required", who: "Us", means: "Arrange a conversation about their experience, then decide." },
  { status: "conditionally_approved", who: "Us", means: "Approved subject to the conditions you wrote. Approve fully once they are met." },
  { status: "approved", who: "Nobody", means: "Can be offered jobs." },
  { status: "suspended", who: "Us", means: "Stopped for now, with the reason you gave. Cannot see or accept jobs." },
  { status: "rejected", who: "Nobody", means: `Told why, and can ask for it to be looked at again. Deleted after the configured application period (${APPLICATION_RETENTION_MONTHS} months by default).` },
  { status: "archived", who: "Nobody", means: `Withdrawn or closed. Deleted after the configured application period (${APPLICATION_RETENTION_MONTHS} months by default).` },
];

const APPROVAL = [
  "Email address confirmed and application complete",
  "CV read and accepted, and no document still waiting",
  "At least one skill checked, with how you checked it",
  "The founder has recorded how they would be engaged",
];

const NOT_BUILT = ["Distances, maps and automatic routing", "Self-billing and credit notes", "Nexus integration and AI agents", "Multi-engineer jobs and customer-facing signing portal"];

async function Overview() {
  const [counts, policy, skills, waitingEmails, jobs, messages, partnerReviews, partnerOrders, servicesCount] = await Promise.all([
    prisma.engineerProfile.groupBy({ by: ["status"], _count: true }),
    prisma.legalPage.findUnique({ where: { slug: "privacy-policy" }, select: { status: true, body: true } }),
    prisma.skillCatalogueItem.count({ where: { active: true } }),
    prisma.outboxEmail.count({ where: { status: { in: ["pending", "failed"] }, NOT: { kind: { startsWith: "push_" } } } }),
    jobFigures(),
    waitingConversations(),
    prisma.partnerApplication.count({ where: { status: { in: ["submitted", "under_review"] } } }),
    prisma.partnerWorkOrder.count({ where: { status: { in: ["submitted", "awaiting_quotation", "awaiting_customer_approval"] } } }),
    prisma.serviceCatalogueItem.count({ where: { active: true } }),
  ]);
  const count = new Map(counts.map((c) => [c.status, c._count]));
  const sum = (of: EngineerStatus[]) => of.reduce((n, s) => n + (count.get(s) ?? 0), 0);
  const figures: { label: string; value: string | number; href: string }[] = [
    { label: "Jobs with nobody assigned", value: jobs.unassigned, href: "?tab=jobs&view=unassigned" },
    { label: "Jobs with an engineer", value: jobs.held, href: "?tab=jobs&view=held" },
    { label: "Reports to check", value: jobs.review, href: "?tab=jobs&view=review" },
    { label: "Expense claims to check", value: jobs.expenses, href: "?tab=earnings" },
    { label: "Invoices to check or pay", value: jobs.invoices, href: "?tab=earnings&view=invoices" },
    { label: "Messages waiting for a reply", value: messages, href: "?tab=messages" },
    { label: "Partner applications to review", value: partnerReviews, href: "?tab=partners" },
    { label: "Partner work orders needing action", value: partnerOrders, href: "?tab=partners" },
    { label: "Services offered", value: servicesCount, href: "?tab=services" },
    { label: "Owed to engineers", value: money(jobs.owedPence), href: "?tab=earnings" },
    { label: "Registered", value: counts.reduce((n, c) => n + c._count, 0), href: "?tab=engineers" },
    { label: "Waiting to be reviewed", value: sum(["submitted"]), href: "?tab=engineers&view=submitted" },
    { label: "Approved", value: sum(["approved"]), href: "?tab=engineers&view=approved" },
    { label: "Skills offered", value: skills, href: "?tab=skills" },
    { label: "Emails waiting or failed", value: waitingEmails, href: "?tab=emails" },
  ];
  const reminders = installRemindersEnabled();
  /** `null` is something only a person can confirm, so this page does not pretend to know. */
  const checks: { ok: boolean | null; title: string; detail: React.ReactNode }[] = [
    { ok: null, title: "Advice taken on engagement, IR35, agency rules and insurance", detail: <>This page cannot check it. The questions are in <code>docs/field-services/01-assessment.md</code>, section 6.</> },
    {
      ok: privacyNoticeCoversEngineers(policy),
      title: "Privacy policy covers engineers",
      detail: <>Registration stays closed until it does. Add the wording from <code>docs/field-services/privacy-notice-draft.md</code> in <Link href="/admin/legal-pages" className={adminLink}>Legal pages</Link>. Publishing it emails every account holder.</>,
    },
    { ok: availableTransports().length > 0, title: "Email can be sent", detail: "Needed for confirming addresses and telling engineers about decisions." },
    { ok: storageConfigured(), title: "File storage set up", detail: "Needed for CVs and certificates." },
    { ok: malwareScannerConfigured(), title: "Virus scanner settings added", detail: <>This checks the settings, not that the scanner answers. Without one, files only get basic checks of their type and structure. Set <code>MALWARE_SCAN_URL</code> to the Verisys Antivirus scan endpoint (UK: <code>https://gb1.api.av.ionxsolutions.com/v1/malware/scan/file</code>) and <code>MALWARE_SCAN_API_KEY</code>.</> },
    { ok: pushKeys() !== null, title: "Phone notifications set up", detail: <>Optional: emails go out either way. Set <code>VAPID_PUBLIC_KEY</code> and <code>VAPID_PRIVATE_KEY</code>, as in <code>docs/field-services/02-runbook.md</code>.</> },
    { ok: invoiceAddress() !== null, title: "Address for engineers' invoices", detail: <>Optional: without it engineers cannot send invoices, and you can still record what you pay them. Set <code>FIELD_SERVICES_INVOICE_ADDRESS</code> to the address they should put on an invoice to CYVRIX. They will see it.</> },
    { ok: customerInvoiceIssuer() !== null, title: "Customer invoice issuer details", detail: <>Needed before issuing customer invoices. Set <code>FIELD_SERVICES_CUSTOMER_INVOICE_ISSUER</code> to the issuer name and address lines; optionally set <code>FIELD_SERVICES_CUSTOMER_PAYMENT_DETAILS</code>. They are frozen into each invoice when issued.</> },
    { ok: fieldServicesEnabled(), title: "Switched on", detail: <>Last step. Set <code>FIELD_SERVICES_ENABLED</code> to <code>true</code> in Vercel and redeploy.</> },
  ];
  return (
    <div className="space-y-6">
      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {figures.map((f) => (
          <div key={f.label} className={card}>
            <dt className="text-sm text-slate-600"><Link href={`/admin/field-services${f.href}`} className={adminLink}>{f.label}</Link></dt>
            <dd className="mt-2 font-outfit text-3xl font-black tabular-nums text-[#041635]">{f.value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <section className={card} aria-labelledby="checks">
          <h2 id="checks" className={adminH2}>Before engineers can register</h2>
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {checks.map((c) => (
              <li key={c.title} className="flex items-start justify-between gap-4 py-3">
                <div>
                  <p className="font-bold text-[#041635]">{c.title}</p>
                  <p className="mt-0.5 leading-relaxed text-slate-600">{c.detail}</p>
                </div>
                <span className={`${pill} shrink-0 ${c.ok === null ? "bg-slate-100 text-slate-700" : c.ok ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
                  {c.ok === null ? "Check yourself" : c.ok ? "Done" : "To do"}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <div className="space-y-6">
          <section className={card} aria-labelledby="approval">
            <h2 id="approval" className={adminH2}>What approval needs</h2>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">{APPROVAL.map((x) => <li key={x}>{x}</li>)}</ul>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">The system refuses an approval until all four are met. It never approves anyone itself.</p>
          </section>
          <section className={card} aria-labelledby="see">
            <h2 id="see" className={adminH2}>What engineers see</h2>
            <ul className="mt-3 space-y-2 text-sm leading-relaxed text-slate-700">
              <li><Link href="/engineer-network" className={adminLink}>How joining works</Link>: the public page. It says registration is not open until it is.</li>
              <li>{fieldServicesEnabled() ? <Link href="/engineer-app/sign-in" className={adminLink}>Cyvrix Engineer</Link> : <strong>Cyvrix Engineer</strong>}: the app, for registered engineers{fieldServicesEnabled() ? "" : ". It opens once field services is switched on"}.</li>
              <li>Installation reminders are {reminders ? "on: up to three, and engineers can turn them off" : "off (FIELD_SERVICES_REMINDERS)"}.</li>
            </ul>
          </section>
          <section className={card} aria-labelledby="later">
            <h2 id="later" className={adminH2}>Not built yet</h2>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">{NOT_BUILT.map((x) => <li key={x}>{x}</li>)}</ul>
          </section>
        </div>
      </div>

      <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white" aria-labelledby="stages">
        <h2 id="stages" className={`${adminH2} px-5 pt-5`}>The recruitment process</h2>
        <table className="mt-3 w-full min-w-200 text-left text-sm">
          <thead className="border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-5 py-3">Stage</th>
              <th scope="col" className="px-5 py-3">Engineers</th>
              <th scope="col" className="px-5 py-3">Next move</th>
              <th scope="col" className="px-5 py-3">What it means</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {STAGES.map((s) => (
              <tr key={s.status}>
                <th scope="row" className="px-5 py-3 font-normal"><Link href={`/admin/field-services?tab=engineers&view=${s.status}`} className={adminLink}>{STATUS_LABEL[s.status]}</Link></th>
                <td className="px-5 py-3 tabular-nums text-slate-700">{count.get(s.status) ?? 0}</td>
                <td className="px-5 py-3 text-slate-700">{s.who}</td>
                <td className="px-5 py-3 text-slate-600">{s.means}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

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
        Every email owed to an engineer, or to one of us about a job or a message, and the phone notifications that go with them. &ldquo;Sent&rdquo; means our mail provider, or the phone&apos;s notification service, accepted it, not that it was read. Installation reminders are {installRemindersEnabled() ? "on" : "off (FIELD_SERVICES_REMINDERS)"}.{" "}
        {counts.map((c) => `${EMAIL_STATE[c.status] ?? c.status}: ${c._count}`).join(" · ")}
      </p>
      {availableTransports().length === 0 && (
        <p className="rounded-xl bg-rose-50 p-4 text-sm font-semibold text-rose-800">
          No email can be sent: set SMTP_HOST, SMTP_USER and SMTP_PASSWORD, or RESEND_API_KEY, in Vercel. Waiting emails go out once it is set.
        </p>
      )}
      {rows.length === 0 ? (
        <p className={`${card} text-sm text-slate-600`}>No emails yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-200 text-left text-sm">
            <thead className="border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3">To</th>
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
                  <td className="px-4 py-3">{outboxLabel(r.kind)}</td>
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
