import { NextResponse } from "next/server";
import { ADMIN_ROLES, homePathFor } from "@/lib/roles";
import type { NextRequest } from "next/server";
import { verifySessionToken } from "@/lib/auth-edge";

// Basic in-memory rate limiter. A durable edge limiter should be configured before
// horizontally scaling the deployment; this protects individual runtime instances.
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_WINDOW = 60 * 1000; // 1 minute
const MAX_REQUESTS = 60; // 60 requests per minute
const MAX_TRACKED_CLIENTS = 10_000;

/**
 * Ticket threads poll for new messages, and the limiter counts by IP.
 *
 * One open conversation is fifteen requests a minute. A client and an analyst
 * both watching a ticket from the same office - one NAT address - is thirty
 * before anyone loads a page, and the general ceiling is sixty. The chat would
 * have stopped updating with no visible error, which is precisely the symptom
 * this polling was added to fix.
 *
 * A separate bucket rather than a raised general ceiling: this endpoint is
 * authenticated, read-only, and answers an indexed query, so it can afford a
 * higher allowance than the public form handlers sharing the default.
 */
const POLLING_PREFIX = "/api/tickets/";
const MAX_POLLING_REQUESTS = 240;

// Routes that require authentication (any role)
const SESSION_COOKIE = "cyvrix_session";

const PROTECTED_ROUTES = ["/portal", "/partner", "/admin", "/security-setup"];

// Routes that require an internal/admin role
const ADMIN_ROUTES = ["/admin"];

// Imported rather than mirrored. lib/roles.ts has no Prisma or
// server-only import, so it is safe here.

function getClientAddress(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const direct = request.headers.get("x-real-ip")?.trim() || request.headers.get("cf-connecting-ip")?.trim();
  return (forwarded || direct || "unknown").slice(0, 512);
}

function pruneRateLimitMap(now: number) {
  if (rateLimitMap.size < MAX_TRACKED_CLIENTS) return;

  for (const [key, record] of rateLimitMap) {
    if (record.resetAt <= now) rateLimitMap.delete(key);
  }

  if (rateLimitMap.size >= MAX_TRACKED_CLIENTS) {
    const oldestKey = rateLimitMap.keys().next().value;
    if (oldestKey) rateLimitMap.delete(oldestKey);
  }
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const response = NextResponse.next();

  // ── 1. Rate Limiting for API routes ────────────────────────────────────
  if (pathname.startsWith("/api")) {
    const ip = getClientAddress(request);
    const now = Date.now();
    const polling = pathname.startsWith(POLLING_PREFIX);
    // Separate keys, so a busy conversation cannot exhaust the allowance a
    // contact form submission needs, or the other way round.
    const key = polling ? `poll:${ip}` : ip;
    const ceiling = polling ? MAX_POLLING_REQUESTS : MAX_REQUESTS;

    const record = rateLimitMap.get(key);
    if (!record || record.resetAt <= now) {
      pruneRateLimitMap(now);
      rateLimitMap.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW });
    } else {
      if (record.count >= ceiling) {
        return new NextResponse(
          JSON.stringify({ error: "Too many requests. Please try again later." }),
          {
            status: 429,
            headers: {
              "Content-Type": "application/json",
              "Retry-After": String(Math.max(1, Math.ceil((record.resetAt - now) / 1_000))),
              "Cache-Control": "no-store",
            },
          }
        );
      }
      record.count += 1;
    }
  }

  // ── 2. Route protection ───────────────────────────────────────────────
  const isProtected = PROTECTED_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));

  if (isProtected) {
    const token = request.cookies.get(SESSION_COOKIE)?.value;
    const session = await verifySessionToken(token);

    // No valid session → redirect to login, preserving destination, and drop
    // any cookie that failed the check so it cannot be offered again.
    if (!session) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", pathname);
      const redirect = NextResponse.redirect(loginUrl);
      if (token) redirect.cookies.delete(SESSION_COOKIE);
      return redirect;
    }

    // Admin routes require an internal role
    const isAdminRoute = ADMIN_ROUTES.some((r) => pathname.startsWith(r));
    if (isAdminRoute && !ADMIN_ROLES.includes(session.role)) {
      return NextResponse.redirect(new URL(homePathFor(session.role), request.url));
    }
  }

  // ── 3. Redirect already-authenticated users away from /login ─────────
  if (pathname === "/login") {
    const token = request.cookies.get("cyvrix_session")?.value;
    // The server ended this session (signed out from another device, password
    // changed, account disabled). The cookie still has a valid signature, which
    // is all this file can check, so it is deleted here rather than trusted:
    // trusting it would send the browser straight back to a page that refuses it.
    //
    // The login page is always shown for ended=1 (never bounced back to the
    // admin, which would loop). The cookie is deleted only for an arrival this
    // site made: a link elsewhere to /login?ended=1 must not sign a visitor
    // out (the reason sign-out itself is POST-only). Allow-listed, so a client
    // that sends no Fetch Metadata does not get the deletion.
    if (request.nextUrl.searchParams.get("ended") === "1") {
      const site = request.headers.get("sec-fetch-site");
      if (token && (site === "same-origin" || site === "same-site" || site === "none")) {
        response.cookies.delete(SESSION_COOKIE);
      }
      return response;
    }
    const session = await verifySessionToken(token);
    if (session) {
      return NextResponse.redirect(new URL(homePathFor(session.role), request.url));
    }
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
