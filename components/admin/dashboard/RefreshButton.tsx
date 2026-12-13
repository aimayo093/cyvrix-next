"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

/** Re-runs the server reads on the current page. It never posts or mutates data. */
export function RefreshButton() {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();

  return (
    <button
      type="button"
      onClick={() => startTransition(() => router.refresh())}
      disabled={pending}
      aria-busy={pending}
      aria-label="Refresh dashboard data"
      className="admin-button admin-button-quiet disabled:cursor-wait disabled:opacity-70"
    >
      <RefreshCw className={`h-3.5 w-3.5 ${pending ? "animate-spin" : ""}`} aria-hidden="true" />
      <span className="hidden sm:inline">{pending ? "Refreshing" : "Refresh"}</span>
    </button>
  );
}
