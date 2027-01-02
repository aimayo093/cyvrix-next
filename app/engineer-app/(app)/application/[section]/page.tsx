import * as React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { QueryNotice } from "@/components/engineer/QueryNotice";
import { AppLoading, cardClass, Check, Field, inputClass, labelClass, hintClass, primaryClass, secondaryClass, Tag, textLinkClass } from "@/components/engineer/ui";
import {
  acceptAgreementAction,
  addCertificationAction,
  addLeaveAction,
  addReferenceAction,
  removeCertificationAction,
  removeLeaveAction,
  removeReferenceAction,
  saveCoverageAction,
  saveProfessionalAction,
  saveSkillsAction,
  saveTermsAction,
  withdrawDocumentAction,
} from "@/lib/field-services/actions";
import {
  agreementFacts,
  canEditApplication,
  canEditAvailability,
  DAYS,
  DOCUMENT_KINDS,
  ENGAGEMENT_PREFERENCES,
  penceToPounds,
  readAvailability,
  REFERENCE_STATUS_LABEL,
  SKILL_LEVELS,
  type DocumentKindKey,
  type SectionKey,
} from "@/lib/field-services/core";
import { requireEngineer, type EngineerRecord } from "@/lib/field-services/session";
import { prisma } from "@/lib/prisma";

const TITLES: Record<SectionKey, string> = {
  professional: "Your experience",
  skills: "Skills and certifications",
  coverage: "Where and when you work",
  terms: "How you want to work",
  documents: "Documents",
  references: "References",
  agreements: "Agreements",
};

type Props = { params: Promise<{ section: string }> };

export const metadata = { title: "My application" };

const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
const leaveTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" });

export default function SectionPage(props: Props) {
  return (
    <React.Suspense fallback={<AppLoading />}>
      <Content {...props} />
    </React.Suspense>
  );
}

async function Content({ params }: Props) {
  const { section } = await params;
  if (!Object.hasOwn(TITLES, section)) notFound();
  const key = section as SectionKey;
  const { profile } = await requireEngineer();
  const editable = key === "coverage" || key === "agreements" ? canEditAvailability(profile.status) : canEditApplication(profile.status);
  const publishedAgreements = key === "agreements"
    ? await prisma.engineerAgreement.findMany({
        where: { status: "published" },
        orderBy: { key: "asc" },
        select: { id: true, key: true, title: true, version: true, required: true, body: true },
      })
    : [];

  return (
    <div className="space-y-6">
      <Link href="/engineer-app/application" className={`${textLinkClass} inline-flex min-h-11 items-center gap-1 text-base`}>
        <ChevronLeft className="h-5 w-5" aria-hidden="true" /> My application
      </Link>
      <h1 className="text-2xl font-bold text-balance">{TITLES[key]}</h1>
      <QueryNotice />
      {!editable && <p className="rounded-2xl bg-white/5 p-4 text-base text-slate-300">This part cannot be changed at the moment.</p>}
      {/* Disabled for the browser; the server refuses a change here as well. */}
      <fieldset disabled={!editable} className="space-y-6 disabled:opacity-80">
        <legend className="sr-only">{TITLES[key]}</legend>
        {key === "professional" && <Professional p={profile} />}
        {key === "skills" && <Skills p={profile} />}
        {key === "coverage" && <Coverage p={profile} />}
        {key === "terms" && <Terms p={profile} />}
        {key === "documents" && <Documents p={profile} />}
        {key === "references" && <References p={profile} />}
        {key === "agreements" && <Agreements p={profile} published={publishedAgreements} />}
      </fieldset>
    </div>
  );
}

const Save = ({ children = "Save" }: { children?: React.ReactNode }) => (
  <button type="submit" className={`${primaryClass} disabled:opacity-50`}>{children}</button>
);

function Professional({ p }: { p: EngineerRecord }) {
  return (
    <form action={saveProfessionalAction} className={`${cardClass} space-y-5`}>
      <Field id="professionalTitle" label="Job title">
        <input id="professionalTitle" name="professionalTitle" required maxLength={100} defaultValue={p.professionalTitle ?? ""} className={inputClass} />
      </Field>
      <Field id="yearsExperience" label="Years of experience">
        <input id="yearsExperience" name="yearsExperience" type="number" inputMode="numeric" required min={0} max={60} defaultValue={p.yearsExperience ?? ""} className={inputClass} />
      </Field>
      <Field id="summary" label="Your work, in your own words" hint="The kind of sites and equipment you know, and the work you want. Leave out client names and anything confidential.">
        <textarea id="summary" name="summary" required minLength={40} maxLength={2000} rows={7} aria-describedby="summary-hint" defaultValue={p.summary ?? ""} className={inputClass} />
      </Field>
      <Save />
    </form>
  );
}

async function Skills({ p }: { p: EngineerRecord }) {
  const held = new Map(p.Skill.map((s) => [s.skillId, s]));
  const offered = await prisma.skillCatalogueItem.findMany({
    where: { OR: [{ active: true }, { id: { in: [...held.keys()] } }] },
    orderBy: [{ category: "asc" }, { name: "asc" }],
  });
  const groups = Map.groupBy(offered, (s) => s.category);
  return (
    <>
      <form action={saveSkillsAction} className={`${cardClass} space-y-6`}>
        <p className={hintClass}>Choose a level for each skill you would be happy to be sent out on. We check the ones we rely on.</p>
        {[...groups].map(([category, skills]) => (
          <fieldset key={category} className="space-y-3">
            <legend className="text-lg font-bold">{category}</legend>
            {skills.map((s) => {
              const mine = held.get(s.id);
              return (
                <div key={s.id} className="flex flex-col gap-2 border-t border-white/10 pt-3 sm:flex-row sm:items-center sm:justify-between">
                  <label htmlFor={`skill-${s.id}`} className="text-base text-slate-200">
                    {s.name} {mine?.verifiedAt && <Tag tone="good">Checked by us</Tag>}
                  </label>
                  <select id={`skill-${s.id}`} name={`skill:${s.id}`} defaultValue={mine?.level ?? ""} className={`${inputClass} sm:w-56`}>
                    <option value="">Not one of mine</option>
                    {Object.entries(SKILL_LEVELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </div>
              );
            })}
          </fieldset>
        ))}
        <Save>Save skills</Save>
      </form>

      <section className={`${cardClass} space-y-5`} aria-labelledby="certs">
        <h2 id="certs" className="text-lg font-bold">Certifications</h2>
        {p.Certification.length === 0 ? (
          <p className={hintClass}>None added. You can apply without any.</p>
        ) : (
          <ul className="divide-y divide-white/10">
            {p.Certification.map((c) => (
              <li key={c.id} className="space-y-2 py-4 first:pt-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-base font-bold">{c.name}</span>
                  <Tag tone={c.status === "verified" ? "good" : c.status === "not_verified" ? "bad" : "plain"}>
                    {c.status === "verified" ? "Checked by us" : c.status === "not_verified" ? "Could not be confirmed" : "Not checked yet"}
                  </Tag>
                </div>
                <p className={hintClass}>
                  {c.issuer}
                  {c.reference ? ` · ${c.reference}` : ""}
                  {c.expiresOn ? ` · expires ${day.format(c.expiresOn)}` : ""}
                </p>
                <form action={removeCertificationAction}>
                  <input type="hidden" name="id" value={c.id} />
                  <button type="submit" className="min-h-11 text-sm font-bold text-rose-300 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300">
                    Remove <span className="sr-only">{c.name}</span>
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <form action={addCertificationAction} className="space-y-5 border-t border-white/10 pt-5">
          <h3 className="text-base font-bold">Add a certification</h3>
          <Field id="cert-name" label="Name">
            <input id="cert-name" name="name" required maxLength={120} className={inputClass} />
          </Field>
          <Field id="cert-issuer" label="Issued by">
            <input id="cert-issuer" name="issuer" required maxLength={120} className={inputClass} />
          </Field>
          <Field id="cert-reference" label="Credential or certificate number (optional)" hint="Helps us confirm it with the issuer.">
            <input id="cert-reference" name="reference" maxLength={120} aria-describedby="cert-reference-hint" className={inputClass} />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="issuedOn" label="Issued (optional)"><input id="issuedOn" name="issuedOn" type="date" className={inputClass} /></Field>
            <Field id="expiresOn" label="Expires (optional)"><input id="expiresOn" name="expiresOn" type="date" className={inputClass} /></Field>
          </div>
          <button type="submit" className={`${secondaryClass} disabled:opacity-50`}>Add certification</button>
        </form>
      </section>
    </>
  );
}

function Coverage({ p }: { p: EngineerRecord }) {
  const a = readAvailability(p.availability);
  return (
    <div className="space-y-6">
      <form action={saveCoverageAction} className={`${cardClass} space-y-5`}>
        <Field id="town" label="Town or city you work from">
          <input id="town" name="town" required maxLength={80} defaultValue={p.town ?? ""} className={inputClass} />
        </Field>
        <Field id="postcode" label="Postcode" hint="We keep only the first half (for example SA11). It is enough to match work and does not identify your home.">
          <input id="postcode" name="postcode" required maxLength={10} autoComplete="postal-code" aria-describedby="postcode-hint" defaultValue={p.postcodeDistrict ?? ""} className={`${inputClass} uppercase`} />
        </Field>
        <Field id="travelRadiusMiles" label="How far you will travel, in miles">
          <input id="travelRadiusMiles" name="travelRadiusMiles" type="number" inputMode="numeric" required min={1} max={500} defaultValue={p.travelRadiusMiles ?? ""} className={inputClass} />
        </Field>
        <div className="space-y-3">
          <Check name="ownTransport" label="I have my own transport" defaultChecked={p.ownTransport} />
          <Check name="overnightTravel" label="I can stay away overnight" defaultChecked={p.overnightTravel} />
        </div>
        <fieldset className="space-y-3">
          <legend className={labelClass}>Days you usually work</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.entries(DAYS).map(([key, label]) => <Check key={key} name="days" value={key} label={label} defaultChecked={a.days.includes(key as keyof typeof DAYS)} />)}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-5">
          <Field id="from" label="From"><input id="from" name="from" type="time" required defaultValue={a.from} className={inputClass} /></Field>
          <Field id="to" label="To"><input id="to" name="to" type="time" required defaultValue={a.to} className={inputClass} /></Field>
        </div>
        <div className="space-y-3">
          <Check name="nights" label="I can work nights" defaultChecked={a.nights} />
          <Check name="emergency" label="I can take urgent call-outs" defaultChecked={a.emergency} />
        </div>
        <Save />
      </form>

      <section className={`${cardClass} space-y-4`} aria-labelledby="leave">
        <div>
          <h2 id="leave" className="text-lg font-bold">Leave and time off</h2>
          <p className={hintClass}>Add dates when you cannot take work. We will not offer or accept jobs during these times. For a full day, use 00:00 on the first day to 00:00 the next day.</p>
        </div>
        {a.leave.length === 0 ? (
          <p className={hintClass}>No leave recorded.</p>
        ) : (
          <ul className="divide-y divide-white/10">
            {a.leave.map((period) => (
              <li key={period.id} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0">
                <div className="min-w-0">
                  <p className="text-base font-bold">{leaveTime.format(new Date(period.from))} to {leaveTime.format(new Date(period.to))}</p>
                  {period.note && <p className={hintClass}>{period.note}</p>}
                </div>
                <form action={removeLeaveAction}>
                  <input type="hidden" name="id" value={period.id} />
                  <button type="submit" className={`${secondaryClass} disabled:opacity-50`}>Remove leave</button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <form action={addLeaveAction} className="space-y-4 border-t border-white/10 pt-4">
          <h3 className="text-base font-bold">Add leave</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="leaveFrom" label="Starts"><input id="leaveFrom" name="leaveFrom" type="datetime-local" required className={inputClass} /></Field>
            <Field id="leaveTo" label="Ends"><input id="leaveTo" name="leaveTo" type="datetime-local" required className={inputClass} /></Field>
          </div>
          <Field id="leaveNote" label="Note (optional)" hint="A short reminder for you; CYVRIX can see it."><input id="leaveNote" name="note" maxLength={120} className={inputClass} /></Field>
          <button type="submit" className={`${secondaryClass} disabled:opacity-50`}>Add leave</button>
        </form>
      </section>
    </div>
  );
}

function Terms({ p }: { p: EngineerRecord }) {
  return (
    <form action={saveTermsAction} className={`${cardClass} space-y-5`}>
      <Field id="engagementPreference" label="How would you like to be engaged?" hint="Your preference only. How any work is engaged is assessed and agreed separately, and depends on the work itself.">
        <select id="engagementPreference" name="engagementPreference" required aria-describedby="engagementPreference-hint" defaultValue={p.engagementPreference ?? ""} className={inputClass}>
          <option value="" disabled>Choose one</option>
          {Object.entries(ENGAGEMENT_PREFERENCES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </Field>
      <div className="space-y-2">
        <p className={labelClass}>What you expect to be paid (optional)</p>
        <p className={hintClass}>This starts a conversation; it is not an offer by either side. Pay for a job is agreed with you before you accept it.</p>
        <div className="grid grid-cols-2 gap-5 pt-1">
          <Field id="expectedHourly" label="£ an hour"><input id="expectedHourly" name="expectedHourly" inputMode="decimal" maxLength={10} defaultValue={penceToPounds(p.expectedHourlyPence)} className={inputClass} /></Field>
          <Field id="expectedDaily" label="£ a day"><input id="expectedDaily" name="expectedDaily" inputMode="decimal" maxLength={10} defaultValue={penceToPounds(p.expectedDailyPence)} className={inputClass} /></Field>
        </div>
      </div>
      <Field id="businessName" label="Business name (if you have one)">
        <input id="businessName" name="businessName" maxLength={160} autoComplete="organization" defaultValue={p.businessName ?? ""} className={inputClass} />
      </Field>
      <Field id="companyNumber" label="Company number (limited companies)">
        <input id="companyNumber" name="companyNumber" maxLength={12} defaultValue={p.companyNumber ?? ""} className={`${inputClass} uppercase`} />
      </Field>
      <Check name="vatRegistered" label="I am registered for VAT" defaultChecked={p.vatRegistered} />
      <Save />
    </form>
  );
}

function References({ p }: { p: EngineerRecord }) {
  return (
    <>
      <section className={`${cardClass} space-y-4`} aria-labelledby="refs">
        <div>
          <h2 id="refs" className="text-lg font-bold">Your references</h2>
          <p className={hintClass}>Two people who can speak about your work. We check them ourselves and will not ask them to fill in a form. We keep their name, organisation, relationship and contact details only for your application.</p>
        </div>
        {p.Reference.length === 0 ? (
          <p className={hintClass}>None added yet. You need two before you can submit.</p>
        ) : (
          <ul className="divide-y divide-white/10">
            {p.Reference.map((r) => (
              <li key={r.id} className="space-y-2 py-4 first:pt-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-base font-bold">{r.name}</span>
                  <Tag tone={r.status === "verified" ? "good" : r.status === "not_verified" ? "bad" : "plain"}>
                    {REFERENCE_STATUS_LABEL[r.status as keyof typeof REFERENCE_STATUS_LABEL] ?? r.status}
                  </Tag>
                </div>
                <p className={hintClass}>{[r.organisation, r.relationship, r.email, r.phone].filter(Boolean).join(" · ")}</p>
                {r.status === "declared" && (
                  <form action={removeReferenceAction}>
                    <input type="hidden" name="id" value={r.id} />
                    <button type="submit" className="min-h-11 text-sm font-bold text-rose-300 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300">
                      Remove <span className="sr-only">{r.name}</span>
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {p.Reference.length < 5 && (
          <form action={addReferenceAction} className="space-y-5 border-t border-white/10 pt-5">
            <h3 className="text-base font-bold">Add a reference</h3>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="ref-name" label="Name"><input id="ref-name" name="name" required maxLength={120} className={inputClass} /></Field>
              <Field id="ref-org" label="Organisation"><input id="ref-org" name="organisation" required maxLength={160} className={inputClass} /></Field>
            </div>
            <Field id="ref-relationship" label="How they know your work" hint="For example: line manager at a previous contract, or client site lead.">
              <input id="ref-relationship" name="relationship" required maxLength={80} aria-describedby="ref-relationship-hint" className={inputClass} />
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="ref-email" label="Their email (or phone below)"><input id="ref-email" name="email" type="email" maxLength={254} className={inputClass} /></Field>
              <Field id="ref-phone" label="Their phone (or email above)"><input id="ref-phone" name="phone" type="tel" maxLength={40} className={inputClass} /></Field>
            </div>
            <button type="submit" className={`${secondaryClass} disabled:opacity-50`}>Add reference</button>
          </form>
        )}
      </section>
    </>
  );
}

function Agreements({
  p,
  published,
}: {
  p: EngineerRecord;
  published: { id: string; key: string; title: string; version: number; required: boolean; body: string }[];
}) {
  const facts = agreementFacts(published, p.AgreementAcceptance.map((a) => a.agreementId));
  const accepted = new Map(p.AgreementAcceptance.map((a) => [a.agreementId, a]));
  return (
    <div className="space-y-6">
      <section className={`${cardClass} space-y-4`} aria-labelledby="agreements">
        <div>
          <h2 id="agreements" className="text-lg font-bold">Agreements</h2>
          <p className={hintClass}>Read each agreement and accept it if you agree. Accepting records your name, the version and the time. Required agreements must be accepted before your application can be approved.</p>
        </div>
        {facts.length === 0 ? (
          <p className={hintClass}>There are no agreements to accept at the moment.</p>
        ) : (
          <ul className="space-y-4">
            {facts.map((a) => {
              const body = published.find((x) => x.id === a.id)?.body ?? "";
              const record = accepted.get(a.id);
              return (
                <li key={a.id} className="rounded-2xl border border-white/10 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-bold">{a.title} <span className="font-normal text-slate-300">version {a.version}</span></h3>
                    <Tag tone={record ? "good" : a.required ? "wait" : "plain"}>{record ? "Accepted" : a.required ? "Required" : "Optional"}</Tag>
                  </div>
                  {record && (
                    <p className={`${hintClass} mt-2`}>Accepted by {record.acceptedByName} on {leaveTime.format(record.acceptedAt)} (version {record.version}).</p>
                  )}
                  <details className="mt-3">
                    <summary className="min-h-11 cursor-pointer text-sm font-bold text-[#7ab8f4] underline-offset-4 hover:underline">Read the wording</summary>
                    <div className="mt-3 max-h-96 overflow-y-auto whitespace-pre-line rounded-xl bg-black/20 p-4 text-base leading-relaxed text-slate-200">{body}</div>
                  </details>
                  {!record && (
                    <form action={acceptAgreementAction} className="mt-4 space-y-3 border-t border-white/10 pt-4">
                      <input type="hidden" name="agreementId" value={a.id} />
                      <label className="flex items-start gap-3 text-base leading-relaxed text-slate-200">
                        <input type="checkbox" name="agree" required className="mt-1 h-5 w-5 shrink-0 accent-[#2691F0]" />
                        I have read and accept {a.title} version {a.version}.
                      </label>
                      <button type="submit" className={`${secondaryClass} disabled:opacity-50`}>Accept</button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function Documents({ p }: { p: EngineerRecord }) {
  return (
    <>
      <section className={`${cardClass} space-y-4`} aria-labelledby="uploaded">
        <h2 id="uploaded" className="text-lg font-bold">Uploaded</h2>
        {p.Document.length === 0 ? (
          <p className={hintClass}>Nothing yet. Your CV is needed before you can submit.</p>
        ) : (
          <ul className="divide-y divide-white/10">
            {p.Document.map((d) => (
              <li key={d.id} className="space-y-2 py-4 first:pt-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <a href={`/api/engineer/documents/${d.id}`} className={`${textLinkClass} min-w-0 break-all text-base`}>{d.filename}</a>
                  <Tag tone={d.status === "accepted" ? "good" : d.status === "rejected" ? "bad" : "plain"}>
                    {d.status === "accepted" ? "Accepted" : d.status === "rejected" ? "Not accepted" : "Waiting for review"}
                  </Tag>
                </div>
                <p className={hintClass}>
                  {DOCUMENT_KINDS[d.kind as DocumentKindKey] ?? d.kind}
                  {d.expiresOn ? ` · expires ${day.format(d.expiresOn)}` : ""}
                </p>
                {d.status === "rejected" && d.reviewNote && <p className="text-base text-rose-200">{d.reviewNote}</p>}
                {d.status !== "accepted" && (
                  <form action={withdrawDocumentAction}>
                    <input type="hidden" name="id" value={d.id} />
                    <button type="submit" className="min-h-11 text-sm font-bold text-rose-300 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300">
                      Delete <span className="sr-only">{d.filename}</span>
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <form action="/api/engineer/documents" method="post" encType="multipart/form-data" className={`${cardClass} space-y-5`}>
        <h2 className="text-lg font-bold">Add a document</h2>
        <p className="rounded-2xl bg-amber-400/10 p-4 text-base leading-relaxed text-amber-100">
          Please do not upload a passport, driving licence, right-to-work document or bank details. We will ask for those separately if they are ever needed.
        </p>
        <Field id="kind" label="What is it?">
          <select id="kind" name="kind" required defaultValue={p.Document.some((d) => d.kind === "cv" && d.status !== "rejected") ? "certificate" : "cv"} className={inputClass}>
            {Object.entries(DOCUMENT_KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Field>
        <Field id="file" label="File" hint="PDF, Word, OpenDocument, RTF or plain text, up to 4 MB. Photos are not accepted yet.">
          <input
            id="file"
            name="file"
            type="file"
            required
            accept=".pdf,.doc,.docx,.odt,.rtf,.txt"
            aria-describedby="file-hint"
            className={`${inputClass} file:mr-4 file:rounded-xl file:border-0 file:bg-white/10 file:px-4 file:py-2 file:font-bold file:text-white`}
          />
        </Field>
        <Field id="doc-expires" label="Expiry date (insurance and certificates)">
          <input id="doc-expires" name="expiresOn" type="date" className={inputClass} />
        </Field>
        <Save>Upload</Save>
      </form>
    </>
  );
}
