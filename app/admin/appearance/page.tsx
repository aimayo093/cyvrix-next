import type { Metadata } from "next";
import * as React from "react";
import { connection } from "next/server";
import { PrivateRouteFallback } from "@/components/shared/PrivateRouteFallback";
import { requireAdmin } from "@/lib/auth";
import { AppearanceSettings } from "@/components/admin/appearance/AppearanceSettings";

export const metadata: Metadata = {
  title: "Appearance",
  description: "Choose the admin palette, typography and interface density.",
};

/**
 * The identity read is cookies-backed, so it lives inside its own Suspense
 * boundary. Next can then render the admin frame immediately and stream the
 * settings in, instead of treating the whole route as blocking.
 */
export default function AppearancePage() {
  return (
    <React.Suspense fallback={<PrivateRouteFallback />}>
      <AppearanceContent />
    </React.Suspense>
  );
}

async function AppearanceContent() {
  await connection();
  const user = await requireAdmin();
  return (
    <div className="space-y-5 pb-16">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="admin-eyebrow">Personal workspace</p>
          <h1 className="admin-title mt-1">Appearance</h1>
          <p className="admin-subtitle mt-1 max-w-2xl">
            Tune the admin to your working style. The preview and the workspace use the same tokens, and
            the choice is saved for you in this browser.
          </p>
        </div>
        <span className="admin-pill w-fit">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--admin-accent)]" aria-hidden="true" />
          Live theme preview
        </span>
      </header>
      <AppearanceSettings identity={{ name: user.name, email: user.email, role: user.role }} />
    </div>
  );
}
