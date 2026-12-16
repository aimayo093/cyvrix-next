"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { Notice } from "./ui";

function Content() {
  const query = useSearchParams();
  return <Notice status={query.get("status") ?? undefined} message={query.get("message") ?? undefined} />;
}

/** The result of the last form, carried in the address as the admin does (DECISIONS §10). Works in layouts, which cannot read it themselves. */
export function QueryNotice() {
  return (
    <React.Suspense fallback={null}>
      <Content />
    </React.Suspense>
  );
}
