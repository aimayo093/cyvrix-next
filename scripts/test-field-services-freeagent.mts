/**
 * FreeAgent accounting mapping and OAuth helpers with no network or database.
 * Run with: npm run test:field-services-freeagent
 */
import {
  contactMatchesInvoice, findFreeAgentContact, freeAgentAuthorizationUrl, freeAgentBasicAuth, freeAgentConfig,
  freeAgentContactPayload, freeAgentInvoicePayload, freeAgentMissingEnv, freeAgentResourceUrl, freeAgentTokenBody,
  freeAgentWebInvoiceUrl, parseFreeAgentCompanySubdomain, parseFreeAgentContactResponse, parseFreeAgentContacts,
  parseFreeAgentInvoiceResponse, parseFreeAgentTokenResponse, parseFreeAgentUser,
  type FreeAgentContact, type FreeAgentInvoiceSource,
} from "../lib/field-services/freeagent-core";

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}

console.log("\n  Configuration and OAuth");
{
  const base = { FREEAGENT_CLIENT_ID: "client-id", FREEAGENT_CLIENT_SECRET: "client-secret", FREEAGENT_REDIRECT_URI: "https://www.cyvrix.co.uk/api/admin/field-services/accounting/freeagent/complete" };
  check("configuration needs every required environment value", [freeAgentConfig({}), freeAgentConfig({ ...base, FREEAGENT_CLIENT_SECRET: "" }), freeAgentMissingEnv({ FREEAGENT_CLIENT_ID: "x" })], [null, null, ["FREEAGENT_CLIENT_SECRET", "FREEAGENT_REDIRECT_URI"]]);
  const prod = freeAgentConfig(base)!;
  check("production and sandbox choices select the right API", [prod.apiBase, prod.sandbox, freeAgentConfig({ ...base, FREEAGENT_SANDBOX: "true" })?.apiBase, freeAgentConfig({ ...base, FREEAGENT_SANDBOX: "on" })?.sandbox], ["https://api.freeagent.com", false, "https://api.sandbox.freeagent.com", true]);
  check("a non-https redirect is refused outside local development", [
    freeAgentConfig({ ...base, FREEAGENT_REDIRECT_URI: "http://www.cyvrix.co.uk/callback" }),
    freeAgentConfig({ ...base, FREEAGENT_REDIRECT_URI: "not a url" }),
    Boolean(freeAgentConfig({ ...base, FREEAGENT_REDIRECT_URI: "http://localhost:3000/cb", NODE_ENV: "development" })),
  ], [null, null, true]);
  const auth = new URL(freeAgentAuthorizationUrl(prod, "state-123"));
  check("authorization URL carries the app, redirect and state", [auth.origin + auth.pathname, auth.searchParams.get("client_id"), auth.searchParams.get("response_type"), auth.searchParams.get("redirect_uri"), auth.searchParams.get("state")], ["https://api.freeagent.com/v2/approve_app", "client-id", "code", base.FREEAGENT_REDIRECT_URI, "state-123"]);
  check("token request bodies are form encoded", [
    freeAgentTokenBody({ grantType: "authorization_code", code: "abc", redirectUri: base.FREEAGENT_REDIRECT_URI }),
    freeAgentTokenBody({ grantType: "refresh_token", refreshToken: "ref-1" }),
  ], [
    `grant_type=authorization_code&code=abc&redirect_uri=${encodeURIComponent(base.FREEAGENT_REDIRECT_URI)}`,
    "grant_type=refresh_token&refresh_token=ref-1",
  ]);
  check("basic auth uses the client id and secret", freeAgentBasicAuth({ clientId: "id", clientSecret: "secret" }), `Basic ${Buffer.from("id:secret").toString("base64")}`);
  const now = new Date("2026-12-17T12:00:00Z");
  const tokens = parseFreeAgentTokenResponse({ access_token: "access", refresh_token: "refresh", expires_in: 3600, refresh_token_expires_in: 120 }, now);
  check("valid token responses produce expiries", tokens, { accessToken: "access", refreshToken: "refresh", expiresAt: new Date("2026-12-17T13:00:00Z"), refreshTokenExpiresAt: new Date("2026-12-17T12:02:00Z") });
  check("bad token responses are refused", [parseFreeAgentTokenResponse({ access_token: "a", expires_in: 3600 }, now), parseFreeAgentTokenResponse({ access_token: "a", refresh_token: "r", expires_in: "soon" }, now), parseFreeAgentTokenResponse(null, now)], [null, null, null]);
}

console.log("\n  Contacts and invoice mapping");
{
  const contacts: FreeAgentContact[] = [
    { url: "https://api.freeagent.com/v2/contacts/1", organisation_name: "Other Ltd", email: "other@example.test" },
    { url: "https://api.freeagent.com/v2/contacts/2", organisation_name: "Example MSP Ltd", billing_email: "ap@example.test" },
    { url: "https://api.freeagent.com/v2/contacts/3", first_name: "Sam", last_name: "Jones" },
  ];
  check("contacts match by organisation name, person name or billing email", [
    contactMatchesInvoice(contacts[1], { billToName: "example msp ltd", billToEmail: null }),
    contactMatchesInvoice(contacts[2], { billToName: "Sam Jones", billToEmail: null }),
    contactMatchesInvoice(contacts[0], { billToName: "Nobody", billToEmail: "OTHER@example.test" }),
    contactMatchesInvoice(contacts[0], { billToName: "Nobody", billToEmail: "nobody@example.test" }),
  ], [true, true, true, false]);
  check("the matching contact URL is selected", findFreeAgentContact(contacts, { billToName: "Example MSP Ltd", billToEmail: null })?.url, "https://api.freeagent.com/v2/contacts/2");
  check("only same-origin FreeAgent resource URLs are accepted", [
    freeAgentResourceUrl("https://api.freeagent.com/v2/contacts/2", "https://api.freeagent.com", "contacts"),
    freeAgentResourceUrl("https://api.sandbox.freeagent.com/v2/invoices/9", "https://api.sandbox.freeagent.com", "invoices"),
    freeAgentResourceUrl("https://evil.test/v2/contacts/2", "https://api.freeagent.com", "contacts"),
    freeAgentResourceUrl("https://api.freeagent.com/v2/invoices/2", "https://api.freeagent.com", "contacts"),
    freeAgentResourceUrl("javascript:alert(1)", "https://api.freeagent.com", "contacts"),
  ], [
    "https://api.freeagent.com/v2/contacts/2",
    "https://api.sandbox.freeagent.com/v2/invoices/9",
    null, null, null,
  ]);
  const invoice: FreeAgentInvoiceSource = {
    number: 42, billToName: "Example MSP Ltd", billToAddress: "1 High Street\nSwansea\nSA1 1AA", billToEmail: "ap@example.test",
    purchaseOrderReference: "PO-42", notes: "Thanks for your business.", paymentTermsDays: 30,
    issuedOn: new Date("2026-12-17T00:00:00Z"), dueOn: new Date("2027-01-16T00:00:00Z"), currency: "GBP", vatRateBp: 2000,
    Line: [{ description: "Engineer on site", quantity: 2, unitPence: 5000 }, { description: "Travel", quantity: 1, unitPence: 1500 }],
  };
  check("contact payload creates an organisation with address, email and terms", freeAgentContactPayload(invoice), {
    contact: { organisation_name: "Example MSP Ltd", default_payment_terms_in_days: 30, charge_sales_tax: "Always", email: "ap@example.test", billing_email: "ap@example.test", address1: "1 High Street", address2: "Swansea", address3: "SA1 1AA" },
  });
  check("zero-VAT contacts are marked never charging sales tax", freeAgentContactPayload({ ...invoice, vatRateBp: 0, billToEmail: null }).contact, { organisation_name: "Example MSP Ltd", default_payment_terms_in_days: 30, charge_sales_tax: "Never", address1: "1 High Street", address2: "Swansea", address3: "SA1 1AA" });
  const longAddress = freeAgentContactPayload({ ...invoice, billToAddress: "Unit 5\nBusiness Park\nIndustrial Estate\nSwansea\nWest Glamorgan\nSA1 1AA\nUnited Kingdom" }).contact;
  check("billing address lines beyond three are preserved in FreeAgent fields", [longAddress.address1, longAddress.address2, longAddress.address3, longAddress.town, longAddress.region, longAddress.postcode, longAddress.country], ["Unit 5", "Business Park", "Industrial Estate", "Swansea", "West Glamorgan", "SA1 1AA", "United Kingdom"]);
  check("FreeAgent company subdomains and web invoice links are safe and account-scoped", [
    parseFreeAgentCompanySubdomain({ company: { subdomain: "cyvrix-ltd" } }),
    parseFreeAgentCompanySubdomain({ company: { subdomain: "not a domain" } }),
    freeAgentWebInvoiceUrl("https://api.freeagent.com/v2/invoices/81", "cyvrix-ltd"),
    freeAgentWebInvoiceUrl("https://api.sandbox.freeagent.com/v2/invoices/81", "cyvrix-ltd"),
    freeAgentWebInvoiceUrl("https://api.freeagent.com/v2/invoices/81", null),
  ], ["cyvrix-ltd", null, "https://cyvrix-ltd.freeagent.com/invoices/81", "https://cyvrix-ltd.sandbox.freeagent.com/invoices/81", null]);
  const payload = freeAgentInvoicePayload(invoice, "https://api.freeagent.com/v2/contacts/2").invoice as Record<string, unknown>;
  check("invoice payload is a draft that sends no customer email", [payload.contact, payload.dated_on, payload.due_on, payload.payment_terms_in_days, payload.reference, payload.currency, payload.po_reference, payload.comments, payload.send_new_invoice_emails, payload.send_reminder_emails, payload.send_thank_you_emails], [
    "https://api.freeagent.com/v2/contacts/2", "2026-12-17", "2027-01-16", 30, "CYV-INV-10042", "GBP", "PO-42", "Thanks for your business.", false, false, false,
  ]);
  check("invoice items carry quantity, pounds and 20% VAT", payload.invoice_items, [
    { description: "Engineer on site", item_type: "Services", quantity: "2", price: "50.00", sales_tax_rate: "20" },
    { description: "Travel", item_type: "Services", quantity: "1", price: "15.00", sales_tax_rate: "20" },
  ]);
  const zeroVat = freeAgentInvoicePayload({ ...invoice, vatRateBp: 0 }, "https://api.freeagent.com/v2/contacts/2").invoice as Record<string, unknown>;
  check("zero-rated lines are exempt instead of charged at 20%", (zeroVat.invoice_items as Record<string, unknown>[]).map((i) => [i.sales_tax_rate, i.sales_tax_status]), [[undefined, "EXEMPT"], [undefined, "EXEMPT"]]);
  check("an unissued invoice cannot be mapped", (() => {
    try { freeAgentInvoicePayload({ ...invoice, issuedOn: null }, "https://api.freeagent.com/v2/contacts/2"); return "accepted"; }
    catch (error) { return /issued invoice needs/.test(error instanceof Error ? error.message : ""); }
  })(), true);
  check("FreeAgent responses are parsed defensively", [
    parseFreeAgentUser({ user: { first_name: "Sam", last_name: "Jones", email: "sam@example.test" } }),
    parseFreeAgentUser({}),
    parseFreeAgentContacts({ contacts: [{ url: "https://api.freeagent.com/v2/contacts/2", organisation_name: "Example" }, { url: "https://evil.test/v2/contacts/3" }] }, "https://api.freeagent.com"),
    parseFreeAgentContactResponse({ contact: { url: "https://api.freeagent.com/v2/contacts/9" } }, "https://api.freeagent.com"),
    parseFreeAgentInvoiceResponse({ invoice: { url: "https://api.freeagent.com/v2/invoices/5", reference: "CYV-INV-10042", status: "Draft" } }, "https://api.freeagent.com"),
    parseFreeAgentInvoiceResponse({ invoice: { url: "https://evil.test/v2/invoices/5" } }, "https://api.freeagent.com"),
  ], [
    { email: "sam@example.test", name: "Sam Jones" }, null,
    [{ url: "https://api.freeagent.com/v2/contacts/2", organisation_name: "Example", first_name: null, last_name: null, email: null, billing_email: null }],
    "https://api.freeagent.com/v2/contacts/9",
    { url: "https://api.freeagent.com/v2/invoices/5", reference: "CYV-INV-10042", status: "Draft" }, null,
  ]);
}

console.log(`\n  ${passed} passed, ${failed} failed\n`);
if (failed) process.exit(1);
