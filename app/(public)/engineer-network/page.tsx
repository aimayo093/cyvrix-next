import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { fieldServicesEnabled } from "@/lib/field-services/switch";

export const metadata: Metadata = {
  title: "Join the Engineer Network",
  description: "Register with the CYVRIX Engineer Network: how applications are reviewed, how work is offered and how pay is agreed.",
  alternates: { canonical: "/engineer-network" },
};

const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2691F0] focus-visible:ring-offset-2 focus-visible:ring-offset-[#020817]";
const primary = `inline-flex min-h-13 items-center justify-center gap-2 rounded-xl bg-[#2691F0] px-6 py-3.5 text-sm font-black text-white transition-colors hover:bg-white hover:text-[#041635] ${focus}`;
const secondary = `inline-flex min-h-13 items-center justify-center gap-2 rounded-xl border border-white/15 px-6 py-3.5 text-sm font-black text-white transition-colors hover:bg-white/10 ${focus}`;

const STEPS = [
  { title: "Create an account", detail: "Your name, email and mobile number. We send a link to confirm the address is yours, and another to install the app." },
  { title: "Complete your application", detail: "Your experience, skills, where you work, when you are free, and your CV. It saves as you go." },
  { title: "We review it", detail: "A person reads every application. We may ask for more, talk through your experience, or check a certification with whoever issued it." },
  { title: "You hear either way", detail: "If the answer is no we tell you, and you can ask for it to be looked at again." },
];

const HONEST = [
  { title: "Registering is not a promise of work", detail: "We are a small company building this up. When something fits your skills and area we will contact you; that may take time." },
  { title: "Pay is agreed before you accept", detail: "You tell us what you expect, we tell you what a job pays, and nothing is booked until you have said yes to it." },
  { title: "How you are engaged depends on the work", detail: "Contractor, through an agency or employed is assessed for the work itself. Choosing one on a form does not decide it." },
  { title: "We ask for as little as we need", detail: "Your postcode area rather than your address, and no identity documents at this stage. The app does not track your location." },
];

const LOOKING_FOR = ["Device deployments and refreshes", "Hardware break-fix", "Rack, stack and smart hands", "Switches, firewalls and wireless", "Copper and fibre cabling", "Site surveys and office moves"];

export default function EngineerNetworkPage() {
  if (!fieldServicesEnabled()) notFound();
  return (
    <div className="bg-[#020817] text-white">
      <section className="border-b border-white/10 bg-[#041635] pb-20 pt-32 md:pb-28 md:pt-40">
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <p className="text-xs font-black uppercase tracking-[0.18em] text-[#7ab8f4]">CYVRIX Engineer Network</p>
          <h1 className="mt-5 max-w-4xl font-outfit text-4xl font-black text-balance md:text-6xl">Your expertise. Opportunities near you.</h1>
          <p className="mt-6 max-w-2xl text-lg font-medium leading-relaxed text-slate-200">
            If you install, fix or cable IT for a living, tell us what you can do and where. We are starting in South Wales.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Link href="/engineer-app/register" className={primary}>Join the Engineer Network <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
            <Link href="/engineer-app" className={secondary}>Continue your application</Link>
          </div>
        </div>
      </section>

      <section className="py-20" aria-labelledby="steps">
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <h2 id="steps" className="font-outfit text-3xl font-black text-balance md:text-4xl">How registering works</h2>
          <ol className="mt-10 grid gap-x-12 gap-y-9 md:grid-cols-2">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-5 border-t border-white/15 pt-5">
                <span className="font-outfit text-3xl font-black tabular-nums text-[#7ab8f4]" aria-hidden="true">{i + 1}</span>
                <div>
                  <h3 className="font-outfit text-xl font-black">{s.title}</h3>
                  <p className="mt-2 text-base font-medium leading-relaxed text-slate-300">{s.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="border-y border-white/10 bg-[#050F27] py-20">
        <div className="mx-auto grid max-w-7xl gap-12 px-5 lg:grid-cols-[2fr_1fr] lg:px-8">
          <div>
            <h2 className="font-outfit text-3xl font-black text-balance md:text-4xl">What to know first</h2>
            <dl className="mt-8 space-y-7">
              {HONEST.map((h) => (
                <div key={h.title}>
                  <dt className="text-lg font-bold">{h.title}</dt>
                  <dd className="mt-1 max-w-2xl text-base font-medium leading-relaxed text-slate-300">{h.detail}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div>
            <h2 className="font-outfit text-2xl font-black text-balance">Work we look for people to do</h2>
            <ul className="mt-6 divide-y divide-white/10 text-base font-medium text-slate-200">
              {LOOKING_FOR.map((x) => <li key={x} className="py-3">{x}</li>)}
            </ul>
          </div>
        </div>
      </section>

      <section className="py-20">
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <h2 className="font-outfit text-3xl font-black text-balance">On your phone, without an app store</h2>
          <p className="mt-3 max-w-2xl text-base font-medium leading-relaxed text-slate-300">
            Cyvrix Engineer installs straight from this website. You can also use it in your browser and never install it.
          </p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <Link href="/engineer-app/install" className={secondary}>How to install it</Link>
            <Link href="/engineer-app/sign-in" className={secondary}>Engineer sign in</Link>
          </div>
        </div>
      </section>
    </div>
  );
}
