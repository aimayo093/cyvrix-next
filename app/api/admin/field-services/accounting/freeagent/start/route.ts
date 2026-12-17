import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { FREEAGENT_STATE_COOKIE, freeAgentConnectUrl } from "@/lib/field-services/freeagent";
import { freeAgentMissingEnv } from "@/lib/field-services/freeagent-core";
import { canReviewEngineers } from "@/lib/roles";

const BILLING = "/admin/field-services?tab=billing";
const redirectTo = (origin: string, status: "success" | "error", message: string) =>
  NextResponse.redirect(new URL(`${BILLING}&status=${status}&message=${encodeURIComponent(message)}`, origin));

/** Starts the FreeAgent OAuth authorization-code flow for an administrator. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const session = await getSession();
  if (!session) {
    return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent("/admin/field-services?tab=billing")}`, url.origin));
  }
  if (!canReviewEngineers(session.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const state = crypto.randomBytes(24).toString("base64url");
  const target = freeAgentConnectUrl(state);
  if (!target) {
    const missing = freeAgentMissingEnv();
    return redirectTo(url.origin, "error", `FreeAgent is not configured. Set ${missing.join(", ")}.`);
  }
  const response = NextResponse.redirect(target);
  response.cookies.set(FREEAGENT_STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/admin/field-services/accounting/freeagent",
    maxAge: 600,
  });
  return response;
}
