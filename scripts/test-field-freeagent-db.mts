/**
 * FreeAgent accounting against a real Postgres with fetch mocked: encrypted
 * OAuth tokens, connection status, Draft invoice sync, contact reuse, refresh,
 * duplicate prevention and server-only tables.
 */
import crypto from "node:crypto";

const url = process.env.FIELD_SERVICES_TEST_DATABASE_URL ?? "";
const target = URL.canParse(url) ? new URL(url) : null;
if (!target || !/^postgres(ql)?:$/.test(target.protocol) || !["127.0.0.1", "localhost"].includes(target.hostname) || target.search) {
  console.error("Set FIELD_SERVICES_TEST_DATABASE_URL to a throwaway database on 127.0.0.1.");
  process.exit(1);
}
process.env.DATABASE_URL = url;
process.env.FIELD_SERVICES_ENABLED = "true";
process.env.AUTH_SECRET = `freeagent-test-${crypto.randomUUID()}`;
process.env.FREEAGENT_CLIENT_ID = "client-id";
process.env.FREEAGENT_CLIENT_SECRET = "client-secret";
process.env.FREEAGENT_REDIRECT_URI = "https://www.cyvrix.co.uk/api/admin/field-services/accounting/freeagent/complete";
process.env.FREEAGENT_SANDBOX = "true";
process.env.FIELD_SERVICES_CUSTOMER_INVOICE_ISSUER = "CYVRIX LIMITED\n1 Test Road\nNeath SA11 1AA";
delete process.env.FREEAGENT_API_BASE;
for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_HOST", "MAIL_USERNAME", "MAIL_PASSWORD", "MAIL_PORT", "RESEND_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[key];

const { prisma } = await import("../lib/prisma");
const billing = await import("../lib/field-services/billing");
const core = await import("../lib/field-services/billing-core");
const jobsCore = await import("../lib/field-services/jobs-core");
const freeagent = await import("../lib/field-services/freeagent");
const { openSecret } = await import("../lib/secret-box");

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}
const reason = (v: { ok: boolean; reason?: string }) => (v.ok ? "ok" : v.reason ?? "refused");
const run = crypto.randomUUID().slice(0, 8);
const today = jobsCore.londonParts(new Date()).date;
const issueDay = core.addDays(today, -3);
const adminId = crypto.randomUUID();
await prisma.user.create({ data: { id: adminId, email: `fa-admin-${run}@example.test`, name: "FreeAgent Admin", passwordHash: "x", role: "ADMIN", updatedAt: new Date() } });
const admin = { id: adminId, role: "ADMIN" as const };
const orgId = crypto.randomUUID();
await prisma.partnerOrganisation.create({
  data: { id: orgId, name: "FreeAgent Test Ltd", registeredAddress: "1 Accounting Way\nSwansea SA1 1AA", country: "GB", paymentTermsDays: 30 },
});
async function makeIssuedInvoice(title: string, description: string) {
  const workOrderId = crypto.randomUUID();
  const quotationId = crypto.randomUUID();
  await prisma.partnerWorkOrder.create({
    data: {
      id: workOrderId, organisationId: orgId, createdById: adminId, createdByName: "FreeAgent Admin", title, description, status: "approved", purchaseOrderReference: "PO-FA-1",
      Quotation: {
        create: {
          id: quotationId, version: 1, status: "draft", currency: "GBP", netPence: 10000, vatRateBp: 2000, vatPence: 2000, totalPence: 12000, createdById: adminId,
          Item: { create: { id: crypto.randomUUID(), description, quantity: 1, unitPence: 10000, totalPence: 10000 } },
        },
      },
    },
  });
  await prisma.workOrderQuotation.update({ where: { id: quotationId }, data: { status: "accepted", sentAt: new Date(), respondedById: adminId, respondedAt: new Date() } });
  const draft = await billing.draftInvoiceForWorkOrder(admin, workOrderId);
  if (!draft.ok) throw new Error(`draft: ${draft.reason}`);
  await billing.updateCustomerInvoiceDraft(admin, draft.id, {
    billToName: "FreeAgent Test Ltd", billToAddress: "1 Accounting Way\nSwansea SA1 1AA", billToEmail: "ap@example.test",
    purchaseOrderReference: "PO-FA-1", notes: "Please pay by BACS.", paymentTermsDays: 30,
  });
  const issued = await billing.issueCustomerInvoice(admin, draft.id, issueDay);
  if (!issued.ok) throw new Error(`issue: ${issued.reason}`);
  const row = await prisma.customerInvoice.findUniqueOrThrow({ where: { id: draft.id } });
  return { id: draft.id, number: row.number, reference: core.customerInvoiceReference(row.number) };
}

const invoice1 = await makeIssuedInvoice("Switch installation", "Install a core switch");
const invoice2 = await makeIssuedInvoice("Wireless survey", "Survey the office wireless");

const originalFetch = globalThis.fetch;
type Call = { url: string; method: string; auth: string; body: string };
let calls: Call[] = [];
let createdContact = "";
let tokenMode: "first" | "refresh" = "first";
let invoiceSeq = 80;
let invoiceGate: { promise: Promise<void>; onStart: (() => void) | null } | null = null;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  const url = new URL(rawUrl);
  const method = init?.method ?? "GET";
  const auth = new Headers(init?.headers).get("authorization") ?? "";
  const body = typeof init?.body === "string" ? init.body : "";
  calls.push({ url: rawUrl, method, auth, body });
  const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
  if (url.pathname === "/v2/token_endpoint") {
    if (auth !== `Basic ${Buffer.from("client-id:client-secret").toString("base64")}`) return json(401, { error: "invalid_client" });
    if (tokenMode === "first") {
      if (!body.includes("grant_type=authorization_code") || !body.includes("code=good-code")) return json(400, { error: "invalid_grant" });
      return json(200, { access_token: "access-token-1", refresh_token: "refresh-token-1", expires_in: 3600, refresh_token_expires_in: 86400 });
    }
    if (!body.includes("grant_type=refresh_token") || !body.includes("refresh_token=refresh-token-1")) return json(400, { error: "invalid_grant" });
    return json(200, { access_token: "access-token-2", refresh_token: "refresh-token-2", expires_in: 3600 });
  }
  if (url.pathname === "/v2/users/me") {
    return auth === "Bearer access-token-1" || auth === "Bearer access-token-2"
      ? json(200, { user: { first_name: "Ada", last_name: "Lovelace", email: "ada@example.test" } })
      : json(401, { error: "invalid_token" });
  }
  if (url.pathname === "/v2/company") {
    return auth === "Bearer access-token-1" || auth === "Bearer access-token-2"
      ? json(200, { company: { id: 1, name: "Cyvrix Test Ltd", subdomain: "cyvrix-test" } })
      : json(401, { error: "invalid_token" });
  }
  if (url.pathname === "/v2/contacts" && method === "GET") {
    const valid = auth === "Bearer access-token-1" || auth === "Bearer access-token-2";
    if (!valid) return json(401, { error: "invalid_token" });
    return json(200, { contacts: createdContact ? [{ url: createdContact, organisation_name: "FreeAgent Test Ltd", billing_email: "ap@example.test" }] : [] });
  }
  if (url.pathname === "/v2/contacts" && method === "POST") {
    const data = JSON.parse(body);
    if (!data.contact?.organisation_name || data.contact?.default_payment_terms_in_days !== 30) return json(422, { error: "invalid_contact" });
    createdContact = "https://api.sandbox.freeagent.com/v2/contacts/77";
    return json(201, { contact: { url: createdContact, organisation_name: data.contact.organisation_name } });
  }
  if (url.pathname === "/v2/invoices" && method === "POST") {
    const data = JSON.parse(body);
    if (!data.invoice?.contact || data.invoice?.send_new_invoice_emails !== false || data.invoice?.invoice_items?.length !== 1) return json(422, { error: "invalid_invoice" });
    if (invoiceGate) {
      invoiceGate.onStart?.();
      await invoiceGate.promise;
    }
    const id = ++invoiceSeq;
    return json(201, { invoice: { url: `https://api.sandbox.freeagent.com/v2/invoices/${id}`, reference: data.invoice.reference, status: "Draft" } });
  }
  return json(404, { error: "not_found" });
}) as typeof fetch;

console.log("\n  Connection and encrypted tokens");
{
  const before = await freeagent.freeAgentStatus();
  check("FreeAgent is configured but not connected", [before.configured, before.sandbox, before.connected, before.missing], [true, true, false, []]);
  check("sync is refused until FreeAgent is connected", /Connect FreeAgent/.test(reason(await freeagent.syncInvoiceToFreeAgent(admin, invoice1.id))), true);
  const bad = await freeagent.connectFreeAgent(admin, "bad-code");
  check("a bad authorization code is refused", bad.ok, false);
  const connected = await freeagent.connectFreeAgent(admin, "good-code");
  check("the admin connects FreeAgent through OAuth", connected.ok, true);
  const row = await prisma.freeAgentConnection.findUniqueOrThrow({ where: { id: "default" } });
  check("tokens are stored sealed, not in plain text", [row.accessTokenSealed.includes("access-token-1"), row.refreshTokenSealed.includes("refresh-token-1"), openSecret(row.accessTokenSealed, "freeagent-oauth"), openSecret(row.refreshTokenSealed, "freeagent-oauth")], [false, false, "access-token-1", "refresh-token-1"]);
  check("the FreeAgent account subdomain is stored for web links", row.companySubdomain, "cyvrix-test");
  const status = await freeagent.freeAgentStatus();
  check("connection status exposes the account but no tokens", [status.connected, status.connectedEmail, status.connectedName, JSON.stringify(status).includes("access-token-1")], [true, "ada@example.test", "Ada Lovelace", false]);
}

console.log("\n  Sending draft invoices");
{
  calls = [];
  const sent = await freeagent.syncInvoiceToFreeAgent(admin, invoice1.id);
  check("an issued invoice becomes a FreeAgent draft", [sent.ok, sent.ok ? sent.url : "", sent.ok ? sent.reference : ""], [true, "https://cyvrix-test.sandbox.freeagent.com/invoices/81", invoice1.reference]);
  const contactCall = calls.find((c) => c.url.includes("/v2/contacts") && c.method === "POST");
  const invoiceCall = calls.find((c) => c.url.includes("/v2/invoices") && c.method === "POST");
  const sentPayload = invoiceCall ? JSON.parse(invoiceCall.body).invoice : {};
  check("the new contact and draft payload carry the billing details", [
    contactCall?.url.includes("/v2/contacts") ?? false,
    sentPayload.contact, sentPayload.reference, sentPayload.dated_on, sentPayload.due_on, sentPayload.payment_terms_in_days, sentPayload.po_reference,
    sentPayload.send_new_invoice_emails, sentPayload.invoice_items?.[0]?.sales_tax_rate, sentPayload.invoice_items?.[0]?.price,
  ], [true, "https://api.sandbox.freeagent.com/v2/contacts/77", invoice1.reference, issueDay, core.addDays(issueDay, 30), 30, "PO-FA-1", false, "20", "100.00"]);
  const link = await prisma.freeAgentInvoiceLink.findUniqueOrThrow({ where: { invoiceId: invoice1.id } });
  const staffView = await billing.customerInvoiceForStaff(admin, invoice1.id);
  check("the local invoice records its FreeAgent API and web links", [link.url, link.webUrl, link.status, staffView?.FreeAgentLink?.url, staffView?.FreeAgentLink?.webUrl], ["https://api.sandbox.freeagent.com/v2/invoices/81", "https://cyvrix-test.sandbox.freeagent.com/invoices/81", "Draft", "https://api.sandbox.freeagent.com/v2/invoices/81", "https://cyvrix-test.sandbox.freeagent.com/invoices/81"]);
  const callsBefore = calls.filter((c) => c.url.includes("/v2/invoices")).length;
  const again = await freeagent.syncInvoiceToFreeAgent(admin, invoice1.id);
  check("sending the same invoice again is refused without calling FreeAgent", [again.ok, calls.filter((c) => c.url.includes("/v2/invoices")).length === callsBefore], [false, true]);
}

console.log("\n  Concurrent sync reservation");
{
  const invoice3 = await makeIssuedInvoice("Firewall licence", "Supply firewall licence");
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  let onStart!: () => void;
  const started = new Promise<void>((resolve) => { onStart = resolve; });
  invoiceGate = { promise, onStart };
  const before = calls.filter((c) => c.url.includes("/v2/invoices")).length;
  const first = freeagent.syncInvoiceToFreeAgent(admin, invoice3.id);
  await started;
  const second = await freeagent.syncInvoiceToFreeAgent(admin, invoice3.id);
  check("a concurrent sync is refused while the first holds the reservation", [second.ok, second.ok ? "" : second.reason], [false, "A FreeAgent sync is already in progress for this invoice."]);
  const during = await prisma.freeAgentSyncClaim.findUnique({ where: { invoiceId: invoice3.id } });
  check("the reservation stays held until the external draft is linked", Boolean(during), true);
  release();
  invoiceGate = null;
  const firstResult = await first;
  const after = await prisma.freeAgentSyncClaim.findUnique({ where: { invoiceId: invoice3.id } });
  const firstCalls = calls.filter((c) => c.url.includes("/v2/invoices")).length - before;
  check("the first sync completes once and releases its reservation", [firstResult.ok, firstCalls, after], [true, 1, null]);
}

console.log("\n  Token refresh, contact reuse and disconnect");
{
  await prisma.freeAgentConnection.update({ where: { id: "default" }, data: { expiresAt: new Date(Date.now() - 60_000) } });
  tokenMode = "refresh";
  calls = [];
  const sent = await freeagent.syncInvoiceToFreeAgent(admin, invoice2.id);
  const tokenCall = calls.find((c) => c.url.endsWith("/v2/token_endpoint"));
  const contactPost = calls.find((c) => c.url.includes("/v2/contacts") && c.method === "POST");
  const invoicePost = calls.find((c) => c.url.includes("/v2/invoices") && c.method === "POST");
  check("an expired access token refreshes before syncing", [sent.ok, Boolean(tokenCall), tokenCall?.body.includes("grant_type=refresh_token") ?? false, invoicePost?.auth], [true, true, true, "Bearer access-token-2"]);
  check("an existing contact is reused instead of duplicated", contactPost, undefined);
  const row = await prisma.freeAgentConnection.findUniqueOrThrow({ where: { id: "default" } });
  check("refreshed tokens replace the sealed pair", [openSecret(row.accessTokenSealed, "freeagent-oauth"), openSecret(row.refreshTokenSealed, "freeagent-oauth")], ["access-token-2", "refresh-token-2"]);
  check("the second invoice links to a new FreeAgent draft", (await prisma.freeAgentInvoiceLink.findUniqueOrThrow({ where: { invoiceId: invoice2.id } })).url, "https://api.sandbox.freeagent.com/v2/invoices/83");
  const disconnected = await freeagent.disconnectFreeAgent(admin);
  check("FreeAgent can be disconnected without changing invoices", [disconnected.ok, (await freeagent.freeAgentStatus()).connected, (await prisma.freeAgentInvoiceLink.count({ where: { invoiceId: { in: [invoice1.id, invoice2.id] } } }))], [true, false, 2]);
}

console.log("\n  Server-only tables");
{
  const publicTables = await prisma.$queryRaw<{ t: string }[]>`
    SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname IN ('FreeAgentConnection', 'FreeAgentInvoiceLink', 'FreeAgentSyncClaim')
      AND (NOT c.relrowsecurity OR has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('authenticated', c.oid, 'SELECT'))`;
  check("FreeAgent tables are server-only", publicTables, []);
  const column = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT count(*) AS count FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ServiceCatalogueItem' AND column_name = 'minimumPhotos'`;
  check("services carry a minimum photo count", Number(column[0]?.count ?? 0), 1);
}

globalThis.fetch = originalFetch;
console.log(`\n  ${passed} passed, ${failed} failed\n`);
await prisma.$disconnect();
process.exit(failed ? 1 : 0);
