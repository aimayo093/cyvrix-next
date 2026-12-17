import * as React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Logo } from "@/components/nav-main/Logo";
import { PartnerNav } from "@/components/partner/PartnerNav";
import { pillClass } from "@/components/partner/ui";
import { PrivateRouteFallback } from "@/components/shared/PrivateRouteFallback";
import { canViewPartnerInvoices, partnerRoleLabel } from "@/lib/field-services/partners-core";
import { requirePartnerUser } from "@/lib/field-services/partner-session";

export const metadata: Metadata = {
  title: { default: "CYVRIX Partner Portal", template: "%s | CYVRIX Partner Portal" },
  description: "Request field engineers and follow service delivery.",
};

export default function PartnerLayout({ children }: { children: React.ReactNode }) {
  return (
    <React.Suspense fallback={<PrivateRouteFallback />}>
      <PartnerShell>{children}</PartnerShell>
    </React.Suspense>
  );
}

async function PartnerShell({ children }: { children: React.ReactNode }) {
  await connection();
  const actor = await requirePartnerUser();
  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-[#041635] text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-4 lg:px-8">
          <Link href="/partner" className="flex items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7ab8f4]">
            <span className="text-[#2691F0]"><Logo variant="full" /></span>
            <span className="hidden text-xs font-black uppercase tracking-[0.18em] text-[#7ab8f4] sm:inline">Partner Portal</span>
          </Link>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-bold">{actor.organisation.name}</span>
            <span className={`${pillClass} bg-white/10 text-slate-100`}>{partnerRoleLabel(actor.role)}</span>
            <form action="/api/auth/logout" method="POST">
              <button type="submit" className="min-h-9 rounded-lg border border-white/20 px-3 font-bold text-white transition-colors hover:bg-white/10">Log out</button>
            </form>
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-6xl space-y-5 px-5 py-6 lg:px-8">
        <PartnerNav showInvoices={canViewPartnerInvoices(actor.role)} />
        {actor.orgStatus !== "active" && (
          <p role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-900">
            This organisation&apos;s partner account is {actor.orgStatus}. You can read records, but changes and new requests are disabled.
          </p>
        )}
        {children}
      </div>
    </div>
  );
}
