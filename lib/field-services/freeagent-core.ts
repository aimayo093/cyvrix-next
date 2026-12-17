/**
 * FreeAgent accounting rules with no database or network in them, so
 * `npm run test:field-services-freeagent` covers them directly.
 */
import { customerInvoiceReference, isoDay } from "./billing-core";

export type FreeAgentConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  apiBase: string;
  sandbox: boolean;
};

export const FREEAGENT_PRODUCTION_BASE = "https://api.freeagent.com";
export const FREEAGENT_SANDBOX_BASE = "https://api.sandbox.freeagent.com";
const REQUIRED_ENV = ["FREEAGENT_CLIENT_ID", "FREEAGENT_CLIENT_SECRET", "FREEAGENT_REDIRECT_URI"] as const;

/** Configuration for the FreeAgent OAuth app. Null unless every value is present and the redirect is safe. */
export function freeAgentConfig(env: Record<string, string | undefined> = process.env): FreeAgentConfig | null {
  const clientId = env.FREEAGENT_CLIENT_ID?.trim();
  const clientSecret = env.FREEAGENT_CLIENT_SECRET?.trim();
  const redirectUri = env.FREEAGENT_REDIRECT_URI?.trim();
  if (!clientId || !clientSecret || !redirectUri) return null;
  try {
    const redirect = new URL(redirectUri);
    const localDev = env.NODE_ENV !== "production" && redirect.protocol === "http:" && ["localhost", "127.0.0.1"].includes(redirect.hostname);
    if (redirect.protocol !== "https:" && !localDev) return null;
  } catch {
    return null;
  }
  const sandbox = ["true", "1", "on"].includes((env.FREEAGENT_SANDBOX ?? "").trim().toLowerCase());
  return { clientId, clientSecret, redirectUri, sandbox, apiBase: sandbox ? FREEAGENT_SANDBOX_BASE : FREEAGENT_PRODUCTION_BASE };
}

/** Which environment variables are still needed, for the admin connection card. */
export function freeAgentMissingEnv(env: Record<string, string | undefined> = process.env): string[] {
  return REQUIRED_ENV.filter((key) => !env[key]?.trim());
}

export function freeAgentAuthorizationUrl(config: FreeAgentConfig, state: string): string {
  const url = new URL(`${config.apiBase}/v2/approve_app`);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("state", state);
  return url.toString();
}

export function freeAgentTokenBody(input: { grantType: "authorization_code"; code: string; redirectUri: string } | { grantType: "refresh_token"; refreshToken: string }): string {
  const params = new URLSearchParams();
  params.set("grant_type", input.grantType);
  if (input.grantType === "authorization_code") {
    params.set("code", input.code);
    params.set("redirect_uri", input.redirectUri);
  } else {
    params.set("refresh_token", input.refreshToken);
  }
  return params.toString();
}

export function freeAgentBasicAuth(config: Pick<FreeAgentConfig, "clientId" | "clientSecret">): string {
  return `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`, "utf8").toString("base64")}`;
}

export type FreeAgentTokens = {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
  refreshTokenExpiresAt: Date | null;
};

export function parseFreeAgentTokenResponse(value: unknown, now: Date = new Date()): FreeAgentTokens | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const accessToken = typeof v.access_token === "string" ? v.access_token.trim() : "";
  const refreshToken = typeof v.refresh_token === "string" ? v.refresh_token.trim() : "";
  const expiresIn = typeof v.expires_in === "number" ? v.expires_in : Number(v.expires_in);
  if (!accessToken || !refreshToken || !Number.isFinite(expiresIn) || expiresIn <= 0) return null;
  const refreshExpiresIn = typeof v.refresh_token_expires_in === "number" ? v.refresh_token_expires_in : Number(v.refresh_token_expires_in);
  return {
    accessToken,
    refreshToken,
    expiresAt: new Date(now.getTime() + expiresIn * 1000),
    refreshTokenExpiresAt: Number.isFinite(refreshExpiresIn) && refreshExpiresIn > 0 ? new Date(now.getTime() + refreshExpiresIn * 1000) : null,
  };
}

export type FreeAgentContact = {
  url: string;
  organisation_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  billing_email?: string | null;
};

const tidy = (value: string | null | undefined) => (value ?? "").trim().toLowerCase();
const personName = (contact: FreeAgentContact) => [contact.first_name, contact.last_name].map((x) => (x ?? "").trim()).filter(Boolean).join(" ").toLowerCase();

/** A contact matches by organisation name, personal name or billing email. */
export function contactMatchesInvoice(contact: FreeAgentContact, invoice: { billToName: string; billToEmail: string | null }): boolean {
  const name = tidy(invoice.billToName);
  const email = tidy(invoice.billToEmail);
  if (name && (tidy(contact.organisation_name) === name || personName(contact) === name)) return true;
  return Boolean(email) && (tidy(contact.email) === email || tidy(contact.billing_email) === email);
}

export function findFreeAgentContact(contacts: FreeAgentContact[], invoice: { billToName: string; billToEmail: string | null }): FreeAgentContact | null {
  return contacts.find((contact) => contactMatchesInvoice(contact, invoice)) ?? null;
}

/** Only accept resource URLs on the configured FreeAgent API origin and path. */
export function freeAgentResourceUrl(raw: unknown, apiBase: string, resource: "contacts" | "invoices"): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const url = new URL(raw);
    const base = new URL(apiBase);
    if (url.origin !== base.origin || !url.pathname.startsWith(`/v2/${resource}/`)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export type FreeAgentInvoiceSource = {
  number: number;
  billToName: string;
  billToAddress: string;
  billToEmail: string | null;
  purchaseOrderReference: string | null;
  notes: string | null;
  paymentTermsDays: number;
  issuedOn: Date | string | null;
  dueOn: Date | string | null;
  currency: string;
  vatRateBp: number;
  Line: { description: string; quantity: number; unitPence: number }[];
};

export function freeAgentContactPayload(invoice: Pick<FreeAgentInvoiceSource, "billToName" | "billToAddress" | "billToEmail" | "paymentTermsDays" | "vatRateBp">) {
  const lines = invoice.billToAddress.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const contact: Record<string, string | number> = {
    organisation_name: invoice.billToName.trim().slice(0, 160),
    default_payment_terms_in_days: invoice.paymentTermsDays,
    charge_sales_tax: invoice.vatRateBp > 0 ? "Always" : "Never",
  };
  if (invoice.billToEmail) {
    contact.email = invoice.billToEmail;
    contact.billing_email = invoice.billToEmail;
  }
  if (lines[0]) contact.address1 = lines[0];
  if (lines[1]) contact.address2 = lines[1];
  if (lines[2]) contact.address3 = lines[2];
  const tail = lines.slice(3);
  if (tail[0]) contact.town = tail[0];
  const region = [tail[1], ...tail.slice(4)].filter(Boolean).join(", ");
  if (region) contact.region = region;
  if (tail[2]) contact.postcode = tail[2];
  if (tail[3]) contact.country = tail[3];
  return { contact };
}

/** FreeAgent creates an invoice as a Draft and does not email the customer. */
export function freeAgentInvoicePayload(invoice: FreeAgentInvoiceSource, contactUrl: string) {
  const datedOn = isoDay(invoice.issuedOn);
  const dueOn = isoDay(invoice.dueOn);
  if (!datedOn || !dueOn) throw new Error("An issued invoice needs an issue date and due date before sending to FreeAgent.");
  const invoiceBody: Record<string, unknown> = {
    contact: contactUrl,
    dated_on: datedOn,
    due_on: dueOn,
    payment_terms_in_days: invoice.paymentTermsDays,
    reference: customerInvoiceReference(invoice.number),
    currency: invoice.currency,
    send_new_invoice_emails: false,
    send_reminder_emails: false,
    send_thank_you_emails: false,
    invoice_items: invoice.Line.map((line) => ({
      description: line.description.trim().slice(0, 300),
      item_type: "Services",
      quantity: String(line.quantity),
      price: (line.unitPence / 100).toFixed(2),
      ...(invoice.vatRateBp > 0 ? { sales_tax_rate: String(invoice.vatRateBp / 100) } : { sales_tax_status: "EXEMPT" }),
    })),
  };
  if (invoice.purchaseOrderReference) invoiceBody.po_reference = invoice.purchaseOrderReference;
  if (invoice.notes) invoiceBody.comments = invoice.notes;
  return { invoice: invoiceBody };
}

export function parseFreeAgentUser(value: unknown): { email: string | null; name: string | null } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const user = (value as { user?: unknown }).user;
  if (!user || typeof user !== "object" || Array.isArray(user)) return null;
  const u = user as Record<string, unknown>;
  const email = typeof u.email === "string" ? u.email.trim() || null : null;
  const name = [u.first_name, u.last_name].filter((x): x is string => typeof x === "string" && x.trim().length > 0).join(" ").trim() || null;
  return { email, name };
}

/** The account subdomain used for FreeAgent's web interface, if it is a safe DNS label. */
export function parseFreeAgentCompanySubdomain(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const company = (value as { company?: unknown }).company;
  if (!company || typeof company !== "object" || Array.isArray(company)) return null;
  const subdomain = typeof (company as Record<string, unknown>).subdomain === "string" ? String((company as Record<string, unknown>).subdomain).trim() : "";
  return /^[A-Za-z0-9-]{1,63}$/.test(subdomain) ? subdomain : null;
}

/** Turn the API invoice resource URL into the FreeAgent web-interface URL for the account. */
export function freeAgentWebInvoiceUrl(apiUrl: string, subdomain: string | null | undefined): string | null {
  if (!subdomain || !/^[A-Za-z0-9-]{1,63}$/.test(subdomain)) return null;
  try {
    const url = new URL(apiUrl);
    const match = /^\/v2\/invoices\/([^/]+)$/.exec(url.pathname);
    if (!match) return null;
    const suffix = url.hostname === "api.sandbox.freeagent.com" ? ".sandbox.freeagent.com" : url.hostname === "api.freeagent.com" ? ".freeagent.com" : null;
    if (!suffix) return null;
    return `https://${subdomain}${suffix}/invoices/${encodeURIComponent(match[1])}`;
  } catch {
    return null;
  }
}

export function parseFreeAgentInvoiceResponse(value: unknown, apiBase: string): { url: string; reference: string | null; status: string | null } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const invoice = (value as { invoice?: unknown }).invoice;
  if (!invoice || typeof invoice !== "object" || Array.isArray(invoice)) return null;
  const v = invoice as Record<string, unknown>;
  const url = freeAgentResourceUrl(v.url, apiBase, "invoices");
  if (!url) return null;
  return {
    url,
    reference: typeof v.reference === "string" ? v.reference : null,
    status: typeof v.status === "string" ? v.status : null,
  };
}

export function parseFreeAgentContacts(value: unknown, apiBase: string): FreeAgentContact[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const raw = (value as { contacts?: unknown }).contacts;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): FreeAgentContact[] => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const v = item as Record<string, unknown>;
    const url = freeAgentResourceUrl(v.url, apiBase, "contacts");
    if (!url) return [];
    return [{
      url,
      organisation_name: typeof v.organisation_name === "string" ? v.organisation_name : null,
      first_name: typeof v.first_name === "string" ? v.first_name : null,
      last_name: typeof v.last_name === "string" ? v.last_name : null,
      email: typeof v.email === "string" ? v.email : null,
      billing_email: typeof v.billing_email === "string" ? v.billing_email : null,
    }];
  });
}

export function parseFreeAgentContactResponse(value: unknown, apiBase: string): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const contact = (value as { contact?: unknown }).contact;
  if (!contact || typeof contact !== "object" || Array.isArray(contact)) return null;
  return freeAgentResourceUrl((contact as Record<string, unknown>).url, apiBase, "contacts");
}
