import * as React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ArrowRight, BriefcaseBusiness, CalendarDays, Check, ChevronDown, ClipboardList, FileText, Headphones, Home, MessageCircle, Network, UserRound, WalletCards } from "lucide-react";
import { APPLICATION_RETENTION_MONTHS } from "@/lib/field-services/core";
import { pushKeys } from "@/lib/field-services/push-core";
import { recruitmentClosedReason } from "@/lib/field-services/session";
import { fieldServicesEnabled } from "@/lib/field-services/switch";

/**
 * How joining the Engineer Network works. Public even while field services is
 * switched off, because it collects nothing; the Register and Sign in links
 * appear only once they lead somewhere (DECISIONS §21).
 */
export const metadata: Metadata = {
  title: "Join the Engineer Network",
  description: "IT field engineers: how to join the CYVRIX Engineer Network, what we check, how work and pay are agreed, and what the Cyvrix Engineer app does.",
  alternates: { canonical: "/engineer-network" },
};

const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2691F0] focus-visible:ring-offset-2 focus-visible:ring-offset-[#020817]";
const primary = `inline-flex min-h-13 items-center justify-center gap-2 rounded-xl bg-[#2691F0] px-6 py-3.5 text-sm font-black text-white transition-colors hover:bg-white hover:text-[#041635] ${focus}`;
const secondary = `inline-flex min-h-13 items-center justify-center gap-2 rounded-xl border border-white/15 px-6 py-3.5 text-sm font-black text-white transition-colors hover:bg-white/10 ${focus}`;
const link = `rounded font-bold text-[#7ab8f4] underline underline-offset-4 hover:text-white ${focus}`;
const wide = "mx-auto max-w-7xl px-5 lg:px-8";
const h2 = "font-outfit text-3xl font-black text-balance md:text-4xl";
const body = "text-base font-medium leading-relaxed text-slate-300";

const WORK = [
  { title: "Desktops, laptops and printers", detail: "Rollouts and refreshes, hardware break-fix, operating system faults, moves and changes." },
  { title: "Networks", detail: "Installing switches, routers, firewalls and wireless access points, and finding out why something is slow or down." },
  { title: "Cabling and sites", detail: "Copper and fibre cabling, site surveys, office moves and telephony." },
  { title: "Data centres", detail: "Rack and stack, smart hands for a remote team, server and storage installation, decommissioning." },
  { title: "Specialist skills", detail: "Microsoft 365, server administration, cloud and cybersecurity engineering." },
];

const STEPS = [
  { title: "Register on this website", you: "Give your name, email address and mobile number, choose a password, and confirm you have the right to work in the UK.", we: "We email you a link to confirm the address is yours, with instructions for putting the app on your phone." },
  { title: "Complete your application", you: "Sign in and fill in five parts: your experience, your skills, where and when you work, how you would like to be engaged, and your documents. Each part saves on its own, so you can stop and come back.", we: "The app shows how much is done and what is still needed." },
  { title: "Submit it", you: "Check it over and send it. It is then fixed, so that we review what you sent. You can still change where and when you work.", we: "Your application shows as submitted, and moves to under review when someone picks it up." },
  { title: "A person reviews it", you: "Answer if we ask for something. You will see the request in the app and by email.", we: "We read your application and look at your documents. We may ask to talk through your experience, or check a certification with whoever issued it. Software does not make the decision." },
  { title: "You get a decision", you: "If you think a refusal is wrong, write to us and a person will look at it again.", we: "We tell you either way. Approval can come with conditions, such as insurance we need to see first, and we say what they are." },
  { title: "We offer you work", you: "Keep your schedule up to date, or switch yourself to not available. Accept or decline each job in the app. Saying no is fine.", we: "When something may suit your skills, area and schedule, we email you and the offer appears in the app, with what it involves and what it pays." },
];

const CHECKS = [
  "Your email address is confirmed",
  "Every part of your application is complete",
  "We have read and accepted your CV",
  "We have checked at least one of your skills, and recorded how",
  "No document is still waiting for us to look at it",
  "We have assessed how you would be engaged for the work",
];

const READY = [
  { title: "Your CV", detail: "PDF, Word, OpenDocument, RTF or plain text, up to 4 MB." },
  { title: "Certificates and insurance, if you have them", detail: "With expiry dates, so the app can warn you before they run out. They are not required to register." },
  { title: "The first half of your postcode", detail: "And how many miles you will travel. We do not ask for your full address." },
  { title: "The days and hours you work", detail: "Including whether you take nights or urgent call-outs." },
  { title: "What you expect to be paid", detail: "By the hour or by the day. It is optional, and it is where the conversation starts." },
];

const IN_THE_APP = [
  { title: "Follow your application", detail: "See where it is, what we have asked for and every step it has been through." },
  { title: "Say when you are free", detail: "One switch for available or not, and a schedule for your days, hours and travel." },
  { title: "Accept jobs", detail: "Each offer shows the town, the time, the work and the pay. You see the full address once the job is yours." },
  { title: "Work through a job", detail: "Tell us when you are on your way, on site and finished, then send your report, with photos, from your phone." },
  { title: "Claim agreed costs", detail: "Where a job's terms cover something like parking, claim it with a photo of the receipt. We approve or refuse each claim, and say why if not." },
  { title: "See what you have earned", detail: "What each approved job pays, and whether it has been paid." },
  { title: "Keep documents together", detail: "Upload your CV and certificates, and see which expire soon." },
  { title: "Reach a person", detail: "Support is one tap away, with answers to the usual questions." },
];

const TERMS = [
  { title: "Joining is not a promise of work", detail: "We are a small company building this up, starting in South Wales. When something fits we will contact you. That may take time." },
  { title: "Pay is agreed before you accept", detail: "We tell you what a job pays, and nothing is booked until you have said yes to it. Joining costs you nothing." },
  { title: "How you are engaged depends on the work", detail: "Contractor, through an agency or employed is assessed for the work itself, including for tax. You tell us what you would prefer, but ticking a box does not decide it." },
  { title: "You are not bidding against anyone", detail: "We do not run auctions or ask engineers to undercut each other. We contact the people who suit the job." },
];

const FAQ = [
  { q: "Do I need to download the app?", a: "No. Cyvrix Engineer opens in your phone's browser. You can add it to your home screen straight from this website, without an app store, and it opens like any other app." },
  { q: "Can I use a computer instead?", a: "Yes. It is the same account and the same pages on a phone, tablet or computer." },
  { q: "Do I need certifications?", a: "No certification is needed to register. Tell us about the ones you hold, because some work calls for them. We say which have been checked and which have not." },
  { q: "Can I apply as a limited company or sole trader?", a: "Yes. You can tell us you would like to work through your own company, as a sole trader, through an agency, as an employee, or that you are not sure yet." },
  { q: "Does the app track where I am?", a: "No. We ask for your postcode area and how far you travel. The app does not read your location." },
  { q: "Will you ask for my passport or bank details?", a: "Not when you register. Please do not email them to us either. If we need to check your right to work before a job, we will tell you how." },
  { q: "What if I only want work now and then?", a: "That is fine. Choose the days that suit you, and switch yourself to not available whenever you like." },
  { q: "Can I change my mind?", a: "Yes. You can withdraw from your profile in the app at any time." },
];

/** Why registration is closed is for the admin page. Here it is only open or not. */
const isOpen = React.cache(async () => {
  if (!fieldServicesEnabled()) return false;
  await connection();
  try {
    return (await recruitmentClosedReason()) === null;
  } catch {
    // Without the database nobody could register either.
    return false;
  }
});

async function Join() {
  const open = await isOpen();
  // Someone who has already registered can always sign in while the app is on.
  const signIn = fieldServicesEnabled() && <Link href="/engineer-app/sign-in" className={secondary}>Sign in to your dashboard</Link>;
  if (open) {
    return (
      <div className="flex flex-col gap-3 sm:flex-row">
        <Link href="/engineer-app/register" className={primary}>Register as an engineer <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
        {signIn}
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <p className="max-w-xl border-l-2 border-amber-300 pl-4 text-base font-medium leading-relaxed text-slate-200">
        <strong className="text-white">Registration is not open yet.</strong> This page explains how it will work, so you can decide whether it suits you and get your documents together.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Link href="/contact" className={primary}>Ask us a question <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
        {signIn}
      </div>
    </div>
  );
}

const JoinWhenKnown = () => (
  <React.Suspense fallback={<div className="min-h-13" />}>
    <Join />
  </React.Suspense>
);

export default function EngineerNetworkPage() {
  return (
    <div className="bg-[#020817] text-white">
      <section className="border-b border-white/10 bg-[#041635] pb-20 pt-32 md:pb-28 md:pt-40">
        <div className={`${wide} grid items-center gap-14 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-20`}>
          <div>
            <p className="text-xs font-black uppercase tracking-[0.18em] text-[#7ab8f4]">CYVRIX Engineer Network</p>
            <h1 className="mt-5 font-outfit text-4xl font-black text-balance md:text-6xl">Your expertise. Opportunities near you.</h1>
            <p className="mb-9 mt-6 max-w-2xl text-lg font-medium leading-relaxed text-slate-200">
              If you install, fix or cable IT for a living, tell us what you can do, where and when. You register on this website, then follow everything from your own dashboard on your phone. We are starting in South Wales.
            </p>
            <JoinWhenKnown />
          </div>
          <AppPreview />
        </div>
      </section>

      <section className="py-20" aria-labelledby="work">
        <div className={`${wide} grid gap-12 lg:grid-cols-[1fr_2fr]`}>
          <div>
            <h2 id="work" className={h2}>Who it is for</h2>
            <p className={`mt-4 max-w-md ${body}`}>
              People who go to site and leave it working. You do not need every skill here. Pick the ones you would be happy to be sent out on, and say how well you know each.
            </p>
          </div>
          <dl className="divide-y divide-white/10 border-y border-white/10">
            {WORK.map((w) => (
              <div key={w.title} className="grid gap-1 py-5 sm:grid-cols-[15rem_1fr] sm:gap-6">
                <dt className="text-lg font-bold">{w.title}</dt>
                <dd className={body}>{w.detail}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="border-y border-white/10 bg-[#050F27] py-20" aria-labelledby="steps">
        <div className={wide}>
          <h2 id="steps" className={h2}>How joining works, step by step</h2>
          <p className={`mt-4 max-w-2xl ${body}`}>What you do, and what we do, from registering to your first job.</p>
          <ol className="mt-10">
            {STEPS.map((s, i) => (
              <li key={s.title} className="grid gap-x-8 gap-y-4 border-t border-white/15 py-8 lg:grid-cols-[3rem_15rem_1fr_1fr]">
                <span className="font-outfit text-3xl font-black tabular-nums text-[#7ab8f4]" aria-hidden="true">{i + 1}</span>
                <h3 className="font-outfit text-xl font-black text-balance">{s.title}</h3>
                <p className={body}><strong className="mb-1 block text-white">You</strong>{s.you}</p>
                <p className={body}><strong className="mb-1 block text-white">CYVRIX</strong>{s.we}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="py-20">
        <div className={`${wide} grid gap-16 lg:grid-cols-2`}>
          <div>
            <h2 className={h2}>What we check before approving anyone</h2>
            <p className={`mt-4 ${body}`}>All of these have to be true. Nobody is approved automatically, and engineers who are not approved are not offered work.</p>
            <ul className="mt-7 space-y-4">
              {CHECKS.map((c) => (
                <li key={c} className="flex gap-3 text-base font-medium leading-relaxed text-slate-200">
                  <Check className="mt-1 h-5 w-5 shrink-0 text-[#7ab8f4]" aria-hidden="true" />
                  {c}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className={h2}>What to have ready</h2>
            <dl className="mt-7 space-y-6">
              {READY.map((r) => (
                <div key={r.title}>
                  <dt className="text-lg font-bold">{r.title}</dt>
                  <dd className={`mt-1 ${body}`}>{r.detail}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <section className="border-y border-white/10 bg-[#050F27] py-20" aria-labelledby="app">
        <div className={wide}>
          <h2 id="app" className={h2}>Your dashboard, on your phone</h2>
          <p className={`mt-4 max-w-2xl ${body}`}>
            Cyvrix Engineer is where you sign in once you have registered. It installs from this website, without an app store, and works in any modern browser.
          </p>
          <dl className="mt-10 grid gap-x-12 gap-y-8 sm:grid-cols-2">
            {IN_THE_APP.map((f) => (
              <div key={f.title} className="border-t border-white/15 pt-5">
                <dt className="text-lg font-bold">{f.title}</dt>
                <dd className={`mt-1 ${body}`}>{f.detail}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-10 max-w-3xl border-l-2 border-[#2691F0] pl-4 text-base font-medium leading-relaxed text-slate-200">
            <strong className="text-white">Not in the app yet:</strong> {pushKeys() ? "messages" : "messages and notifications on your phone"}. Offers come by email as well as in the app, and you reach us by email.
          </p>
        </div>
      </section>

      <section className="py-20" aria-labelledby="terms">
        <div className={wide}>
          <h2 id="terms" className={h2}>Work, pay and how you are engaged</h2>
          <dl className="mt-10 grid gap-x-12 gap-y-9 md:grid-cols-2">
            {TERMS.map((t) => (
              <div key={t.title}>
                <dt className="text-lg font-bold">{t.title}</dt>
                <dd className={`mt-1 max-w-xl ${body}`}>{t.detail}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="border-y border-white/10 bg-[#050F27] py-20">
        <div className={`${wide} grid gap-16 lg:grid-cols-[1fr_1.5fr]`}>
          <div>
            <h2 className={h2}>Your information</h2>
            <div className={`mt-5 space-y-4 ${body}`}>
              <p>We ask for as little as we need. Your documents are kept in private storage, and only you and the CYVRIX administrators who review applications can open them.</p>
              <p>If you withdraw, or we say no, your account, details and documents are deleted {APPLICATION_RETENTION_MONTHS} months later. An application you never finish is deleted {APPLICATION_RETENTION_MONTHS} months after you last changed it, and routine location fields on a closed application are kept with it until then. You can ask for that sooner. If you have done jobs for us, our proposed retention policy (subject to final legal and data protection review) keeps the essential record of that work — the work order, completion reports, customer acknowledgements, times recorded and messages about the job — for six years after the job is finally closed. Accounting records such as invoices, expenses and payments are kept for six years from the end of the relevant financial year, or longer where the law requires. Non-essential photographs are kept for six years after closure. A legal hold pauses automatic deletion where there is a dispute, investigation, insurance claim, litigation, regulatory requirement or money still owed. After the retention period personal details are irreversibly anonymised.</p>
              <p>Read our <Link href="/privacy-policy" className={link}>privacy policy</Link>, or use the <Link href="/privacy-request" className={link}>privacy request form</Link>.</p>
            </div>
          </div>
          <div>
            <h2 className={h2}>Questions engineers ask</h2>
            <div className="mt-6 divide-y divide-white/10 border-y border-white/10">
              {FAQ.map((f) => (
                <details key={f.q} className="group">
                  <summary className={`flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 text-base font-bold [&::-webkit-details-marker]:hidden ${focus}`}>
                    {f.q}
                    <ChevronDown className="h-5 w-5 shrink-0 text-[#7ab8f4] transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
                  </summary>
                  <p className={`pb-5 pr-9 ${body}`}>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="py-20">
        <div className={`${wide} space-y-7`}>
          <h2 className={`${h2} max-w-2xl`}>Tell us what you can do</h2>
          <JoinWhenKnown />
        </div>
      </section>
    </div>
  );
}

const MINI = [
  { label: "Schedule", icon: CalendarDays },
  { label: "Documents", icon: FileText },
  { label: "Application", icon: ClipboardList },
  { label: "Support", icon: Headphones },
];
const BAR = [
  { label: "Home", icon: Home },
  { label: "Jobs", icon: BriefcaseBusiness },
  { label: "Support", icon: MessageCircle },
  { label: "Earnings", icon: WalletCards },
  { label: "Profile", icon: UserRound },
];

/**
 * The app's home page, drawn. It shows only what the app does today and no
 * jobs, ratings or pay, because any figure here would be an invented one.
 */
function AppPreview() {
  const panel = "rounded-xl bg-[#17243a] p-3.5";
  return (
    <figure className="mx-auto w-full max-w-84">
      <div aria-hidden="true" className="overflow-hidden rounded-3xl border-4 border-white/15 bg-[#0a1322] text-sm font-medium text-white shadow-2xl shadow-black/50">
        <div className="space-y-3 p-4">
          <div className="flex items-center gap-2.5 border-b border-white/15 pb-3.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1f5fc8]"><Network className="h-5 w-5" /></span>
            <span className="leading-tight"><span className="block font-bold">CYVRIX</span><span className="block text-xs text-slate-300">ENGINEER</span></span>
          </div>
          <p className="pt-1 text-lg font-bold">Welcome, Alex</p>
          <div className="flex items-center gap-2.5 rounded-xl bg-[#14303a] p-3.5">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            <span className="flex-1 font-bold">Available for work</span>
            <span className="flex h-5 w-9 items-center justify-end rounded-full bg-emerald-700 p-0.5"><span className="h-4 w-4 rounded-full bg-white" /></span>
          </div>
          <div className={panel}>
            <div className="flex items-center justify-between"><span className="font-bold">Your application</span><span className="rounded-full bg-amber-400/10 px-2.5 py-0.5 text-xs font-bold text-amber-200">In progress</span></div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full w-1/2 rounded-full bg-[#2691F0]" /></div>
            <div className="mt-3.5 rounded-xl bg-[#1f5fc8] py-2.5 text-center font-bold">Continue</div>
          </div>
          <div className={panel}>
            <p className="font-bold">Quick actions</p>
            <div className="-mx-2 mt-3 grid grid-cols-4 text-center text-xs">
              {MINI.map(({ label, icon: Icon }) => <span key={label} className="space-y-1.5"><Icon className="mx-auto h-5 w-5 text-[#7ab8f4]" /><span className="block">{label}</span></span>)}
            </div>
          </div>
        </div>
        <div className="grid grid-cols-5 border-t border-white/15 px-2 py-3 text-center text-xs text-slate-300">
          {BAR.map(({ label, icon: Icon }, i) => <span key={label} className={`space-y-1 ${i === 0 ? "text-[#7ab8f4]" : ""}`}><Icon className="mx-auto h-5 w-5" /><span className="block">{label}</span></span>)}
        </div>
      </div>
      <figcaption className="mt-4 text-center text-sm font-medium text-slate-300">The Cyvrix Engineer home page, with an example name.</figcaption>
    </figure>
  );
}
