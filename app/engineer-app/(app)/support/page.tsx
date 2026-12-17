import * as React from "react";
import Link from "next/link";
import { AppLoading, cardClass, primaryClass, secondaryClass, textLinkClass } from "@/components/engineer/ui";
import { requireEngineer } from "@/lib/field-services/session";

export const metadata = { title: "Support" };

const HELP = [
  { q: "I have a problem on a job", a: <>Once you are on site, open the job and press <strong>I cannot start</strong> or <strong>Pause work</strong> to tell us what is wrong. Before you get there, press <strong>Message us about this job</strong>. In an emergency, call 999 first.</> },
  { q: "I can no longer do a job I accepted", a: <>Before you set off, open the job and choose <strong>I can no longer do this job</strong>. After that, message us from the job.</> },
  { q: "I have not been paid for a job", a: <>Check <a href="/engineer-app/earnings" className={textLinkClass}>Earnings</a> first, then open the job and message us from there.</> },
  { q: "I need to change my name, email or phone number", a: <>Use the <a href="/privacy-request" className={textLinkClass}>privacy request form</a> and say what is wrong.</> },
  { q: "I cannot change my application", a: <>It is fixed while we review it and once it is decided. Write to us if something in it is wrong. You can still change where and when you work.</> },
  { q: "I think a decision is wrong", a: <>Write to us and say why. A person will look at it again.</> },
  { q: "I want a new password", a: <><a href="/forgot-password" className={textLinkClass}>Ask for a reset link</a>. Changing your password signs you out everywhere.</> },
  { q: "I want the app on my home screen", a: <>The steps for your phone are on the <a href="/engineer-app/install" className={textLinkClass}>install page</a>.</> },
  { q: "I want a copy of my details, or to have them deleted", a: <>Use the <a href="/privacy-request" className={textLinkClass}>privacy request form</a>.</> },
];

export default function SupportPage() {
  return (
    <React.Suspense fallback={<AppLoading />}>
      <Content />
    </React.Suspense>
  );
}

async function Content() {
  await requireEngineer();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Support</h1>
      <section className={`${cardClass} space-y-4`}>
        <h2 className="text-lg font-bold">Write to us</h2>
        <p className="text-base leading-relaxed text-slate-300">
          A person at CYVRIX reads and answers your messages, and we email you when there is a reply. If you would rather write by email, use the address you registered with. Please do not send identity documents or bank details either way.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link href="/engineer-app/messages/general" className={primaryClass}>Send a message</Link>
          <a href="mailto:support@cyvrix.co.uk?subject=Engineer%20Network" className={secondaryClass}>Email support@cyvrix.co.uk</a>
        </div>
      </section>
      <section className={cardClass}>
        <h2 className="text-lg font-bold">Common questions</h2>
        <dl className="mt-2 divide-y divide-white/10">
          {HELP.map((h) => (
            <div key={h.q} className="py-3">
              <dt className="text-base font-bold">{h.q}</dt>
              <dd className="mt-1 text-base leading-relaxed text-slate-300">{h.a}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
