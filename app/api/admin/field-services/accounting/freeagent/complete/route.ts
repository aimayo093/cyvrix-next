import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { connectFreeAgent, FREEAGENT_STATE_COOKIE } from "@/lib/field-services/freeagent";
import { canReviewEngineers } from "@/lib/roles";

const BILLING = "/admin/field-services?tab=billing";
const redirectTo = (origin: string, status: "success" | "error", message: string) =>
  NextResponse.redirect(new URL(`${BILLING}&status=${status}&message=${encodeURIComponent(message)}`, origin));

function sameState(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/** Completes the FreeAgent OAuth callback and stores the encrypted connection. */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const session = await getSession();
  if (!session) {
    return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent("/admin/field-services?tab=billing")}`, url.origin));
  }
  if (!canReviewEngineers(session.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const error = url.searchParams.get("error");
  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";
  const expected = req.cookies.get(FREEAGENT_STATE_COOKIE)?.value ?? "";
  const clearState = (response: NextResponse) => {
    response.cookies.set(FREEAGENT_STATE_COOKIE, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/admin/field-services/accounting/freeagent",
      maxAge: 0,
    });
    return response;
  };
  if (error) return clearState(redirectTo(url.origin, "error", "FreeAgent authorization was cancelled or refused."));
  if (!code || !state || !expected || !sameState(state, expected)) {
    return clearState(redirectTo(url.origin, "error", "The FreeAgent sign-in could not be verified. Try connecting again."));
  }
  const result = await connectFreeAgent({ id: session.user.id, role: session.user.role }, code);
  return clearState(
    result.ok
      ? redirectTo(url.origin, "success", "FreeAgent connected. Customer invoices can now be sent as drafts.")
      : redirectTo(url.origin, "error", result.reason)
  );
}
