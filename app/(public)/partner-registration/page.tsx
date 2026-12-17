import * as React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { PartnerApplicationForm } from "@/components/partner/PartnerApplicationForm";
import { fieldServicesEnabled, privacyNoticeCoversPartners } from "@/lib/field-services/switch";
import { prisma } from "@/lib/prisma";

export const metadata: Metadata = {
  title: "Partner registration",
  description: "Apply for a CYVRIX field services partner account for managed service providers, technology partners and multi-site organisations.",
  alternates: { canonical: "/partner-registration" },
};

export default function PartnerRegistrationPage() {
  return (
    <div className="bg-slate-50">
      <section className="bg-[#041635] pb-16 pt-28 text-white md:pt-36">
        <div className="mx-auto max-w-4xl px-5 lg:px-8">
          <p className="text-xs font-black uppercase tracking-[0.18em] text-[#7ab8f4]">CYVRIX Partner Portal</p>
          <h1 className="mt-4 font-outfit text-4xl font-black text-balance md:text-5xl">Partner registration</h1>
          <p className="mt-4 max-w-2xl text-base font-medium leading-relaxed text-slate-200">
            Apply for a partner account to request engineers, raise work orders and follow service delivery. Applications are reviewed before access is opened.
          </p>
        </div>
      </section>
      <section className="mx-auto max-w-4xl px-5 py-10 lg:px-8">
        <React.Suspense fallback={<p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Checking whether registration is open...</p>}>
          <RegistrationArea />
        </React.Suspense>
      </section>
    </div>
  );
}

async function RegistrationArea() {
  await connection();
  const policy = await prisma.legalPage.findUnique({ where: { slug: "privacy-policy" }, select: { status: true, body: true } }).catch(() => null);
  const open = fieldServicesEnabled() && privacyNoticeCoversPartners(policy);
  if (open) return <PartnerApplicationForm />;
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm leading-relaxed text-amber-900">
      <h2 className="font-outfit text-xl font-black text-[#041635]">Registration is not open yet</h2>
      <p className="mt-2">Partner registration opens when CYVRIX field services is switched on and the published privacy policy covers partner organisations and their people. You can read how joining works on the <Link href="/engineer-network" className="font-bold underline">engineer network page</Link>, or <Link href="/contact" className="font-bold underline">contact us</Link>.</p>
    </div>
  );
}
