import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

export const metadata: Metadata = {
  title: "Field services for IT partners",
  description: "On-site IT engineering for MSPs, technology partners and multi-site organisations: deployments, smart hands, networks, cabling and hardware support across South Wales.",
  alternates: { canonical: "/field-services" },
};

const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2691F0] focus-visible:ring-offset-2 focus-visible:ring-offset-[#020817]";
const primary = `inline-flex min-h-13 items-center justify-center gap-2 rounded-xl bg-[#2691F0] px-6 py-3.5 text-sm font-black text-white transition-colors hover:bg-white hover:text-[#041635] ${focus}`;
const secondary = `inline-flex min-h-13 items-center justify-center gap-2 rounded-xl border border-white/15 px-6 py-3.5 text-sm font-black text-white transition-colors hover:bg-white/10 ${focus}`;

const WORK = [
  { title: "Deployments and refreshes", detail: "Desktops, laptops and peripherals installed, swapped and moved, with asset details recorded as we go." },
  { title: "Smart hands", detail: "Someone on site for your remote team: racking, patching, console access and visual checks, to your instructions." },
  { title: "Networks", detail: "Switches, routers, firewalls and wireless access points installed and tested against your design." },
  { title: "Structured cabling", detail: "Copper and fibre, patch panels and testing, from a single cabinet to a full floor." },
  { title: "Hardware break-fix", detail: "Diagnosis and part replacement on the devices you support, with the fault and the fix written down." },
  { title: "Site surveys and moves", detail: "What is there, what it needs and what will get in the way, before the work is booked." },
];

const FAQ = [
  { q: "Where do you cover?", a: "On-site work concentrates around Neath, Swansea, Port Talbot and the rest of South Wales. Tell us the postcode for anything further away and we will say honestly whether we can do it." },
  { q: "Will you work under our name?", a: "Yes, where that is agreed in writing first: how our engineer introduces themselves, whose paperwork is used and who speaks to your customer." },
  { q: "How is it priced?", a: "We quote each piece of work, or agree a rate card with you for regular work. We do not publish prices." },
  { q: "Do you commit to arrival times?", a: "Appointment times are agreed for each visit. We will not offer a fixed response time for an area unless we have the engineers there to keep it." },
];

/** Public commercial page for field services. Partner registration remains gated by the launch switch and privacy policy. */
export default function FieldServicesPage() {
  return (
    <div className="bg-[#020817] text-white">
      <section className="border-b border-white/10 bg-[#041635] pb-20 pt-32 md:pb-28 md:pt-40">
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <p className="text-xs font-black uppercase tracking-[0.18em] text-[#7ab8f4]">CYVRIX Field Services</p>
          <h1 className="mt-5 max-w-4xl font-outfit text-4xl font-black text-balance md:text-6xl">On-site IT engineering for the teams that cannot be there</h1>
          <p className="mt-6 max-w-2xl text-lg font-medium leading-relaxed text-slate-200">
            For MSPs, technology partners and organisations with several sites. You plan the work; we turn up, do it to your instructions and tell you exactly what was done.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Link href="/request-quote" className={primary}>Request an engineer <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
            <Link href="/contact" className={secondary}>Talk about regular work</Link>
          </div>
        </div>
      </section>

      <section className="py-20" aria-labelledby="work">
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <h2 id="work" className="font-outfit text-3xl font-black text-balance md:text-4xl">What we do on site</h2>
          <dl className="mt-10 grid gap-x-12 gap-y-9 md:grid-cols-2 lg:grid-cols-3">
            {WORK.map((w) => (
              <div key={w.title} className="border-t border-white/15 pt-5">
                <dt className="font-outfit text-xl font-black">{w.title}</dt>
                <dd className="mt-2 text-base font-medium leading-relaxed text-slate-300">{w.detail}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-10 text-base text-slate-300">
            More about the engineering itself is on our <Link href="/services" className={`rounded font-bold text-[#7ab8f4] underline-offset-4 hover:underline ${focus}`}>services page</Link>.
          </p>
        </div>
      </section>

      <section className="border-y border-white/10 bg-[#050F27] py-20" aria-labelledby="how">
        <div className="mx-auto grid max-w-7xl gap-12 px-5 lg:grid-cols-2 lg:px-8">
          <div>
            <h2 id="how" className="font-outfit text-3xl font-black text-balance md:text-4xl">How a visit works</h2>
            <ol className="mt-8 space-y-6 text-base font-medium leading-relaxed text-slate-300">
              <li><strong className="block text-white">You send the job.</strong>The address, what needs doing, when, and anything we need for access.</li>
              <li><strong className="block text-white">We confirm who, when and how much.</strong>Or we tell you it is not one for us.</li>
              <li><strong className="block text-white">An engineer does the work.</strong>If something on site is not as described, you hear about it then, not afterwards.</li>
              <li><strong className="block text-white">You get a written report.</strong>What was done, serial numbers where they matter, and anything left outstanding.</li>
            </ol>
          </div>
          <div>
            <h2 className="font-outfit text-3xl font-black text-balance md:text-4xl">Questions partners ask</h2>
            <dl className="mt-8 space-y-6">
              {FAQ.map((f) => (
                <div key={f.q}>
                  <dt className="text-base font-bold">{f.q}</dt>
                  <dd className="mt-1 text-base font-medium leading-relaxed text-slate-300">{f.a}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <section className="border-t border-white/10 bg-[#050F27] py-20" aria-labelledby="partners">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-8 px-5 md:flex-row md:items-center lg:px-8">
          <div>
            <h2 id="partners" className="font-outfit text-3xl font-black text-balance">Are you a partner?</h2>
            <p className="mt-3 max-w-xl text-base font-medium leading-relaxed text-slate-300">Managed service providers, technology partners and multi-site organisations can apply for a partner account to request engineers, raise work orders and follow service delivery.</p>
          </div>
          <Link href="/partner-registration" className={secondary}>Partner registration</Link>
        </div>
      </section>

      <section className="py-20">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-8 px-5 md:flex-row md:items-center lg:px-8">
          <div>
            <h2 className="font-outfit text-3xl font-black text-balance">Are you an engineer?</h2>
            <p className="mt-3 max-w-xl text-base font-medium leading-relaxed text-slate-300">We are building a network of people we can send with confidence.</p>
          </div>
          <Link href="/engineer-network" className={secondary}>Join the Engineer Network</Link>
        </div>
      </section>
    </div>
  );
}
