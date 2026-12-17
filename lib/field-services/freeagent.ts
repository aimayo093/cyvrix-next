import "server-only";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { canManageCommercial, canReviewEngineers } from "@/lib/roles";
import { openSecret, sealSecret } from "@/lib/secret-box";
import type { Verdict } from "./core";
import type { Staff } from "./jobs";
import {
  findFreeAgentContact, freeAgentAuthorizationUrl, freeAgentBasicAuth, freeAgentConfig, freeAgentContactPayload,
  freeAgentInvoicePayload, freeAgentMissingEnv, freeAgentTokenBody, freeAgentWebInvoiceUrl, parseFreeAgentCompanySubdomain,
  parseFreeAgentContactResponse, parseFreeAgentContacts, parseFreeAgentInvoiceResponse, parseFreeAgentTokenResponse,
  parseFreeAgentUser, type FreeAgentContact, type FreeAgentConfig, type FreeAgentTokens,
} from "./freeagent-core";

class SyncRefusal extends Error {}

const CONNECTION_ID = "default";
const TOKEN_INFO = "freeagent-oauth";
export const FREEAGENT_STATE_COOKIE = "freeagent_oauth_state";
const USER_AGENT = "CYVRIX Field Services";
const OK: Verdict = { ok: true };
const no = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

const audit = (userId: string, action: string, entityId: string, metadata: Record<string, string | number> = {}) =>
  prisma.auditLog.create({ data: { id: crypto.randomUUID(), userId, action: `field_billing.${action}`, entityType: "FreeAgent", entityId, metadata } });

export type FreeAgentStatus = {
  configured: boolean;
  missing: string[];
  sandbox: boolean;
  connected: boolean;
  needsReconnect: boolean;
  connectedEmail: string | null;
  connectedName: string | null;
  connectedAt: string | null;
  apiBase: string | null;
};

export async function freeAgentStatus(): Promise<FreeAgentStatus> {
  const config = freeAgentConfig();
  const row = await prisma.freeAgentConnection.findUnique({ where: { id: CONNECTION_ID } }).catch(() => null);
  const access = row ? openSecret(row.accessTokenSealed, TOKEN_INFO) : null;
  const refresh = row ? openSecret(row.refreshTokenSealed, TOKEN_INFO) : null;
  const connected = Boolean(row && access && refresh);
  return {
    configured: Boolean(config),
    missing: freeAgentMissingEnv(),
    sandbox: config?.sandbox ?? ["true", "1", "on"].includes((process.env.FREEAGENT_SANDBOX ?? "").trim().toLowerCase()),
    connected,
    needsReconnect: Boolean(row && !connected),
    connectedEmail: row?.connectedEmail ?? null,
    connectedName: row?.connectedName ?? null,
    connectedAt: row?.createdAt.toISOString() ?? null,
    apiBase: config?.apiBase ?? row?.apiBase ?? null,
  };
}

export function freeAgentConnectUrl(state: string): string | null {
  const config = freeAgentConfig();
  return config ? freeAgentAuthorizationUrl(config, state) : null;
}

type JsonResult = { ok: boolean; status: number; text: string; json: unknown };

async function jsonFetch(url: string, init: RequestInit): Promise<JsonResult> {
  try {
    const response = await fetch(url, init);
    const text = await response.text();
    let json: unknown = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    return { ok: response.ok, status: response.status, text, json };
  } catch {
    return { ok: false, status: 0, text: "", json: null };
  }
}

function freeAgentError(result: JsonResult): string {
  const raw = result.json;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.error === "string" && obj.error.trim()) return obj.error.trim().slice(0, 200);
    if (typeof obj.error_description === "string" && obj.error_description.trim()) return obj.error_description.trim().slice(0, 200);
    const errors = obj.errors;
    if (Array.isArray(errors)) {
      const first = errors.find((x) => typeof x === "string");
      if (typeof first === "string" && first.trim()) return first.trim().slice(0, 200);
    } else if (errors && typeof errors === "object") {
      for (const value of Object.values(errors as Record<string, unknown>)) {
        const first = Array.isArray(value) ? value.find((x) => typeof x === "string") : typeof value === "string" ? value : null;
        if (typeof first === "string" && first.trim()) return first.trim().slice(0, 200);
      }
    }
  }
  return result.status === 0 ? "FreeAgent could not be reached. Try again shortly." : `FreeAgent refused the request (HTTP ${result.status}).`;
}

async function requestTokens(config: FreeAgentConfig, body: string): Promise<{ ok: true; tokens: FreeAgentTokens } | { ok: false; reason: string }> {
  const result = await jsonFetch(`${config.apiBase}/v2/token_endpoint`, {
    method: "POST",
    headers: {
      Authorization: freeAgentBasicAuth(config),
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    },
    body,
  });
  if (!result.ok) return no(freeAgentError(result));
  const tokens = parseFreeAgentTokenResponse(result.json);
  return tokens ? { ok: true, tokens } : no("FreeAgent returned an unexpected token response.");
}

type ApiSuccess = { ok: true; status: number; json: unknown; text: string; apiBase: string };
type ApiFailure = { ok: false; status: number; reason: string };
type ApiResult = ApiSuccess | ApiFailure;

async function apiRequest(apiBase: string, accessToken: string, method: string, path: string, body?: unknown): Promise<ApiResult> {
  const result = await jsonFetch(`${apiBase}/v2${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
      "User-Agent": USER_AGENT,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return result.ok
    ? { ok: true, status: result.status, json: result.json, text: result.text, apiBase }
    : { ok: false, status: result.status, reason: freeAgentError(result) };
}

async function accessToken(forceRefresh = false): Promise<{ ok: true; token: string; apiBase: string } | { ok: false; reason: string }> {
  const config = freeAgentConfig();
  if (!config) return no(`FreeAgent is not configured. Set ${freeAgentMissingEnv().join(", ")}.`);
  const row = await prisma.freeAgentConnection.findUnique({ where: { id: CONNECTION_ID } });
  if (!row) return no("Connect FreeAgent in Customer billing first.");
  const access = openSecret(row.accessTokenSealed, TOKEN_INFO);
  const refresh = openSecret(row.refreshTokenSealed, TOKEN_INFO);
  if (!access || !refresh) return no("The FreeAgent connection needs reconnecting. Disconnect and connect again.");
  const expiresSoon = row.expiresAt.getTime() <= Date.now() + 5 * 60_000;
  if (!forceRefresh && !expiresSoon) return { ok: true, token: access, apiBase: row.apiBase };
  const refreshed = await requestTokens({ ...config, apiBase: row.apiBase }, freeAgentTokenBody({ grantType: "refresh_token", refreshToken: refresh }));
  if (!refreshed.ok) return no(`The FreeAgent session has expired: ${refreshed.reason} Disconnect and connect again if it continues.`);
  await prisma.freeAgentConnection.update({
    where: { id: CONNECTION_ID },
    data: {
      accessTokenSealed: sealSecret(refreshed.tokens.accessToken, TOKEN_INFO),
      refreshTokenSealed: sealSecret(refreshed.tokens.refreshToken, TOKEN_INFO),
      expiresAt: refreshed.tokens.expiresAt,
      refreshTokenExpiresAt: refreshed.tokens.refreshTokenExpiresAt,
    },
  });
  return { ok: true, token: refreshed.tokens.accessToken, apiBase: row.apiBase };
}

async function freeAgentCall(method: string, path: string, body?: unknown): Promise<ApiResult> {
  const first = await accessToken();
  if (!first.ok) return { ok: false, status: 0, reason: first.reason };
  let result = await apiRequest(first.apiBase, first.token, method, path, body);
  if (!result.ok && result.status === 401) {
    const fresh = await accessToken(true);
    if (!fresh.ok) return { ok: false, status: 0, reason: fresh.reason };
    result = await apiRequest(fresh.apiBase, fresh.token, method, path, body);
  }
  return result;
}

/** Complete the OAuth callback: exchange the code, read the FreeAgent user, and store sealed tokens. */
export async function connectFreeAgent(staff: Staff, code: string): Promise<Verdict> {
  if (!canReviewEngineers(staff.role)) return no("Only an administrator can connect FreeAgent.");
  const config = freeAgentConfig();
  if (!config) return no(`FreeAgent is not configured. Set ${freeAgentMissingEnv().join(", ")}.`);
  if (!code.trim()) return no("FreeAgent did not return an authorization code.");
  const exchanged = await requestTokens(config, freeAgentTokenBody({ grantType: "authorization_code", code: code.trim(), redirectUri: config.redirectUri }));
  if (!exchanged.ok) return exchanged;
  const me = await apiRequest(config.apiBase, exchanged.tokens.accessToken, "GET", "/users/me");
  if (!me.ok) return no(`FreeAgent connected, but the account could not be read: ${me.reason}`);
  const profile = parseFreeAgentUser(me.json);
  const company = await apiRequest(config.apiBase, exchanged.tokens.accessToken, "GET", "/company");
  const companySubdomain = company.ok ? parseFreeAgentCompanySubdomain(company.json) : null;
  const data = {
    apiBase: config.apiBase,
    accessTokenSealed: sealSecret(exchanged.tokens.accessToken, TOKEN_INFO),
    refreshTokenSealed: sealSecret(exchanged.tokens.refreshToken, TOKEN_INFO),
    expiresAt: exchanged.tokens.expiresAt,
    refreshTokenExpiresAt: exchanged.tokens.refreshTokenExpiresAt,
    connectedById: staff.id,
    connectedEmail: profile?.email ?? null,
    connectedName: profile?.name ?? null,
    companySubdomain,
  };
  await prisma.freeAgentConnection.upsert({
    where: { id: CONNECTION_ID },
    create: { id: CONNECTION_ID, ...data },
    update: data,
  });
  await audit(staff.id, "freeagent_connected", CONNECTION_ID, { sandbox: config.sandbox ? "yes" : "no" });
  return OK;
}

export async function disconnectFreeAgent(staff: Staff): Promise<Verdict> {
  if (!canReviewEngineers(staff.role)) return no("Only an administrator can disconnect FreeAgent.");
  const removed = await prisma.freeAgentConnection.deleteMany({ where: { id: CONNECTION_ID } });
  if (removed.count === 0) return no("FreeAgent is not connected.");
  await audit(staff.id, "freeagent_disconnected", CONNECTION_ID);
  return OK;
}

async function readFreeAgentContacts(apiBase: string): Promise<{ ok: true; contacts: FreeAgentContact[] } | { ok: false; reason: string }> {
  const contacts: FreeAgentContact[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const result = await freeAgentCall("GET", `/contacts?view=all&per_page=100&page=${page}`);
    if (!result.ok) return { ok: false, reason: result.reason };
    const batch = parseFreeAgentContacts(result.json, apiBase);
    contacts.push(...batch);
    if (batch.length < 100) break;
  }
  return { ok: true, contacts };
}

export type FreeAgentSyncResult = { ok: true; url: string; reference: string } | { ok: false; reason: string };

/**
 * Create a Draft invoice in FreeAgent, reusing an existing contact where one
 * matches by name or billing email. Nothing is emailed to the customer.
 */
export async function syncInvoiceToFreeAgent(staff: Staff, invoiceId: string): Promise<FreeAgentSyncResult> {
  if (!canManageCommercial(staff.role)) return no("Only an administrator can send invoices to FreeAgent.");
  if (!/^[0-9a-f-]{36}$/i.test(invoiceId)) return no("That customer invoice could not be found.");
  if (!freeAgentConfig()) return no(`FreeAgent is not configured. Set ${freeAgentMissingEnv().join(", ")}.`);
  const connection = await prisma.freeAgentConnection.findUnique({ where: { id: CONNECTION_ID }, select: { apiBase: true, companySubdomain: true } });
  if (!connection) return no("Connect FreeAgent in Customer billing first.");

  let claimed = false;
  try {
    // Reserve the invoice before any external call. A stale claim expires after 10 minutes.
    await prisma.$transaction(async (tx) => {
      await tx.freeAgentSyncClaim.deleteMany({ where: { invoiceId, claimedAt: { lt: new Date(Date.now() - 10 * 60_000) } } });
      const current = await tx.customerInvoice.findUnique({
        where: { id: invoiceId },
        select: { status: true, FreeAgentLink: { select: { invoiceId: true } }, FreeAgentSyncClaim: { select: { invoiceId: true } } },
      });
      if (!current) throw new SyncRefusal("That customer invoice could not be found.");
      if (current.status !== "issued") throw new SyncRefusal("Only an issued customer invoice can be sent to FreeAgent.");
      if (current.FreeAgentLink) throw new SyncRefusal("This invoice has already been sent to FreeAgent.");
      if (current.FreeAgentSyncClaim) throw new SyncRefusal("A FreeAgent sync is already in progress for this invoice.");
      await tx.freeAgentSyncClaim.create({ data: { invoiceId, claimedById: staff.id } });
    });
    claimed = true;

    const invoice = await prisma.customerInvoice.findUnique({
      where: { id: invoiceId },
      include: { Line: { orderBy: { sortOrder: "asc" } }, FreeAgentLink: true },
    });
    if (!invoice) return no("That customer invoice could not be found.");
    if (invoice.status !== "issued") return no("Only an issued customer invoice can be sent to FreeAgent.");
    if (invoice.FreeAgentLink) return no("This invoice has already been sent to FreeAgent.");
    let payload: ReturnType<typeof freeAgentInvoicePayload>;
    try {
      payload = freeAgentInvoicePayload(invoice, "");
    } catch (error) {
      return no(error instanceof Error ? error.message : "The invoice is not ready for FreeAgent.");
    }

    const contacts = await readFreeAgentContacts(connection.apiBase);
    if (!contacts.ok) return no(`FreeAgent contacts could not be read: ${contacts.reason}`);
    let contact = findFreeAgentContact(contacts.contacts, invoice);
    if (!contact) {
      const created = await freeAgentCall("POST", "/contacts", freeAgentContactPayload(invoice));
      if (!created.ok) return no(`The FreeAgent contact could not be created: ${created.reason}`);
      const url = parseFreeAgentContactResponse(created.json, created.apiBase);
      if (!url) return no("FreeAgent returned an unexpected contact response.");
      contact = { url };
    }
    const created = await freeAgentCall("POST", "/invoices", freeAgentInvoicePayload(invoice, contact.url));
    if (!created.ok) return no(`FreeAgent refused the invoice: ${created.reason}`);
    const parsed = parseFreeAgentInvoiceResponse(created.json, created.apiBase);
    if (!parsed) return no("FreeAgent returned an unexpected invoice response.");
    const reference = parsed.reference ?? String(payload.invoice.reference);
    const webUrl = freeAgentWebInvoiceUrl(parsed.url, connection.companySubdomain);
    await prisma.$transaction(async (tx) => {
      await tx.freeAgentInvoiceLink.create({
        data: { invoiceId: invoice.id, url: parsed.url, webUrl, reference, status: parsed.status, syncedById: staff.id },
      });
      await tx.freeAgentSyncClaim.delete({ where: { invoiceId: invoice.id } });
    });
    claimed = false;
    await audit(staff.id, "freeagent_invoice_synced", invoice.id, { freeAgentInvoiceUrl: parsed.url, status: parsed.status ?? "Draft" });
    return { ok: true, url: webUrl ?? parsed.url, reference };
  } catch (error) {
    if (error instanceof SyncRefusal) return no(error.message);
    if (error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "P2002") {
      return no("A FreeAgent sync is already in progress for this invoice.");
    }
    return no("The FreeAgent sync could not be completed. Try again in a moment.");
  } finally {
    if (claimed) await prisma.freeAgentSyncClaim.deleteMany({ where: { invoiceId } }).catch(() => undefined);
  }
}
