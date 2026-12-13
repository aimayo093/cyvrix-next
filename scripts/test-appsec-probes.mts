/**
 * Parsing behind the live Security Center probes. Run: npm run test:appsec
 */
import { clientBundlePaths, credentialLogCalls, maskNonCode } from "../lib/appsec-probe-parse";
import { heldBackBy, upgradeTarget } from "../lib/dependency-freshness";
import { countHit, MemoryStore, RateLimitError, type RateLimitStore } from "../lib/rate-limit-core";
import { needsSecondFactor, sessionVersionMatches } from "../lib/session-rules";
import { deviceLabel } from "../lib/device-label";
import { verifySessionToken as verifyAtProxy } from "../lib/auth-edge";
import { createHmac } from "node:crypto";
import { botProtectionUpdate, parseBotProtection } from "../lib/bot-protection-parse";
import { staticAppSecChecks } from "../lib/appsec-checks";
import { buildSecurityTxt, isPublishableMailbox } from "../lib/security-txt";
import { breachCountFromRange, passwordHashParts } from "../lib/breached-passwords-core";
import { auditChainCheck } from "../lib/audit-chain";
import { bypassHeadersFor, firewallBlockedDetail, isFirewallChallenge, scanFetch, scanRequestHeaders, SCAN_BYPASS_HEADER, SCAN_BYPASS_MIN_LENGTH, trustedScanOrigins } from "../lib/firewall-challenge";
import fs from "node:fs";
import path from "node:path";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures += 1;
  console.log(`  ${ok ? "pass" : "FAIL"}  ${name}${ok ? "" : `\n        expected ${JSON.stringify(expected)}\n        actual   ${JSON.stringify(actual)}`}`);
}

// The shape production serves since skew protection was switched on.
const skewProtected = `
<script src="/_next/static/chunks/5d015edf-de95126d3f5ba313.js?dpl=dpl_7qCWrNzqSC4gu1GrJ2Qigacd1Y9k" async=""></script>
<script src="/_next/static/chunks/4bd1b696-1b0b75b16103c4e4.js?dpl=dpl_7qCWrNzqSC4gu1GrJ2Qigacd1Y9k" async=""></script>
<script src="/_next/static/chunks/4806-b9dc04d1bf225fb6.js?dpl=dpl_7qCWrNzqSC4gu1GrJ2Qigacd1Y9k" async=""></script>
<script src="/_next/static/chunks/main-app-376726c46f87c484.js?dpl=dpl_7qCWrNzqSC4gu1GrJ2Qigacd1Y9k" async=""></script>`;

check("skew-protected bundles found, query dropped", clientBundlePaths(skewProtected), [
  "/_next/static/chunks/5d015edf-de95126d3f5ba313.js",
  "/_next/static/chunks/4bd1b696-1b0b75b16103c4e4.js",
  "/_next/static/chunks/4806-b9dc04d1bf225fb6.js",
]);
check("plain bundles still found", clientBundlePaths(`<script src="/_next/static/chunks/main-abc.js" async></script>`), [
  "/_next/static/chunks/main-abc.js",
]);
check("duplicates counted once", clientBundlePaths(`<script src="/_next/static/a.js"></script><script src="/_next/static/a.js?x=1"></script>`), [
  "/_next/static/a.js",
]);
check("third-party scripts ignored", clientBundlePaths(`<script src="https://cdn.example.com/_next/static/x.js"></script>`), []);
check("stylesheets ignored", clientBundlePaths(`<link href="/_next/static/css/a.css?dpl=1">`), []);
check("no scripts → empty", clientBundlePaths("<html></html>"), []);

// Dependency freshness, as the Security Center reports it.
check("newer major is flagged", upgradeTarget("framer-motion", "^12.43.0", "14.12.0", 24), "14.12.0");
check("same version is current", upgradeTarget("next", "^16.4.6", "16.4.6", 24), null);
check("pre-release is not a target", upgradeTarget("prisma", "^7.10.1", "8.0.0-rc.33", 24), null);
check("@types/node on runtime major is current", upgradeTarget("@types/node", "^24.19.2", "26.6.6", 24), null);
check("@types/node off runtime major is flagged", upgradeTarget("@types/node", "^20.19.43", "26.6.6", 24), "24.x (the Node.js runtime)");
check("a declared pre-release is older than its release", upgradeTarget("prisma", "^8.0.0-rc.33", "8.0.0", 24), "8.0.0");
check("a range that already names the release is current", upgradeTarget("prisma", "^8.0.0-rc.33 || ^8.0.0", "8.0.0", 24), null);
check("@types/node target is held by a peer ceiling", heldBackBy("24.x (the Node.js runtime)", [{ by: "x", range: "<23", maxMajor: 22 }]).length, 1);
check("unpinned range is skipped", upgradeTarget("@types/react", "^19", "19.3.0", 24), null);

// Device names in the Security Center.
check("Chrome on Windows", deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36"), "Chrome on Windows");
check("Edge is not mistaken for Chrome", deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0"), "Edge on Windows");
check("Safari on iPhone", deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1"), "Safari on iPhone");
check("Chrome on Android", deviceLabel("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36"), "Chrome on Android");
check("Firefox on Mac", deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 15.1; rv:140.0) Gecko/20100101 Firefox/140.0"), "Firefox on Mac");
check("Edge on Android", deviceLabel("Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36 EdgA/142.0.0.0"), "Edge on Android");
check("Edge on iPhone", deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 EdgiOS/142.0 Mobile/15E148 Safari/605.1.15"), "Edge on iPhone");
check("a script is named as one", deviceLabel("curl/8.9.1"), "Script on unknown system");
check("no user agent", deviceLabel(null), "Unknown device");

// The proxy's cookie check. A cookie the server refuses must read as signed
// out at the proxy too, or /login and /admin redirect to each other forever.
{
  process.env.AUTH_SECRET = "test-secret-for-proxy-check-0000000000000000";
  const mint = (payload: object) => {
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    return `${body}.${createHmac("sha256", process.env.AUTH_SECRET!).update(body).digest("base64url")}`;
  };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const legacy = mint({ sub: "u1", email: "a@b.c", role: "SUPER_ADMIN", exp, sv: 0 });
  const current = mint({ sub: "u1", email: "a@b.c", role: "SUPER_ADMIN", exp, sv: 0, sid: "abcdefghijklmnopqrstuvwx" });
  check("proxy refuses a cookie with no device row (the loop)", await verifyAtProxy(legacy), null);
  check("proxy accepts a cookie naming a device row", (await verifyAtProxy(current))?.sid, "abcdefghijklmnopqrstuvwx");
  check("proxy refuses a tampered cookie", await verifyAtProxy(current.slice(0, -2) + "xx"), null);
}

// Bot protection, as the firewall reports it.
check("challenge active reads as on", parseBotProtection(200, { managedRules: { bot_protection: { active: true, action: "challenge", updatedAt: "2026-11-10T12:00:00Z" } } }), { state: "on", mode: "challenge", updatedAt: "2026-11-10T12:00:00Z" });
check("inactive reads as off", parseBotProtection(200, { managedRules: { bot_protection: { active: false } } }), { state: "off", mode: null, updatedAt: null });
check("log-only is not protection", parseBotProtection(200, { managedRules: { bot_protection: { active: true, action: "log" } } }).state, "off");
check("a 404 is not shown as off (could be a wrong id)", parseBotProtection(404, null).state, "no_firewall_config");
check("a malformed managedRules is unavailable", parseBotProtection(200, { managedRules: "x" }).state, "unavailable");
check("a config without the ruleset reads as off", parseBotProtection(200, { managedRules: {} }).state, "off");
check("unreadable JSON is not shown as off", parseBotProtection(200, "unreadable").state, "unavailable");
check("active in an unknown mode is not shown as on", parseBotProtection(200, { managedRules: { bot_protection: { active: true, action: "mystery" } } }).state, "unavailable");
check("a bad timestamp is dropped, not rendered", parseBotProtection(200, { managedRules: { bot_protection: { active: true, action: "challenge", updatedAt: "not a date" } } }), { state: "on", mode: "challenge", updatedAt: null });
check("refused token is not shown as off", parseBotProtection(403, null).state, "unavailable");
check("server error is not shown as off", parseBotProtection(500, { error: "x" }).state, "unavailable");
check("turn-on body", botProtectionUpdate(true), { action: "managedRules.update", id: "bot_protection", value: { active: true, action: "challenge" } });
check("turn-off body", botProtectionUpdate(false).value.active, false);

// Features the site does not have are "not applicable": not a pass, not a
// blind spot, never a warning, and out of the score.
{
  const checks = staticAppSecChecks();
  const reset = checks.find((check) => check.id === "appsec_password_reset");
  const webhooks = checks.find((check) => check.id === "appsec_webhooks");
  // A self-service reset exists since §18: it is assessed, and its tokens expire and are single use.
  check("password reset is assessed and passes", [reset?.notApplicable ?? false, reset?.status, /expiry: present.*Single use: present/.test(reset?.detail ?? "")], [false, "pass", true]);
  check("webhooks are not applicable", [webhooks?.notApplicable, webhooks?.assessed], [true, false]);
  check("no unanswered static check is left as a warning", checks.filter((c) => c.assessed === false && !c.notApplicable && c.status === "warn").map((c) => c.id), []);
}

// Held-back majors.
const eslintHolds = [
  { by: "eslint-plugin-react", range: "^3 || ^9.7", maxMajor: 9 },
  { by: "typescript-eslint", range: "^8.57.0 || ^9.0.0 || ^10.0.0", maxMajor: 10 },
];
check("ESLint 10 is held by the plugin capped at 9", heldBackBy("10.14.0", eslintHolds).map((h) => h.by), ["eslint-plugin-react"]);
check("a target every peer admits is not held", heldBackBy("9.40.0", eslintHolds), []);
check("no recorded peers: not held", heldBackBy("14.12.0", undefined), []);

// Rate limiting.
async function attempts(store: RateLimitStore, fallback: RateLimitStore, n: number, limit: number) {
  let allowed = 0;
  for (let i = 0; i < n; i++) {
    try {
      await countHit(store, fallback, "k", { limit, windowMs: 60_000 }, 1_000_000);
      allowed += 1;
    } catch (error) {
      if (!(error instanceof RateLimitError)) throw error;
    }
  }
  return allowed;
}
const broken: RateLimitStore = { hit: async () => { throw new Error("db down"); }, reset: async () => {} };
check("limit of 5 allows exactly 5", await attempts(new MemoryStore(), new MemoryStore(), 8, 5), 5);
check("store down falls back to counting, not allowing", await attempts(broken, new MemoryStore(), 8, 5), 5);
{
  const store = new MemoryStore();
  await attempts(store, store, 5, 5);
  let retry = 0;
  try { await countHit(store, store, "k", { limit: 5, windowMs: 60_000 }, 1_000_000 + 20_000); } catch (e) { retry = (e as RateLimitError).retryAfterSeconds; }
  check("retry-after counts down the window", retry, 40);
  const after = await countHit(store, store, "k", { limit: 5, windowMs: 60_000 }, 1_000_000 + 61_000);
  check("a new window starts after the old one ends", after.remaining, 4);
}

// Session rules.
check("old token without a version still works at 0", sessionVersionMatches(undefined, 0), true);
check("token is refused once the version moves on", sessionVersionMatches(0, 1), false);
check("token at the current version works", sessionVersionMatches(3, 3), true);
check("super admin without 2FA must set it up", needsSecondFactor("SUPER_ADMIN", null), true);
check("admin without 2FA must set it up", needsSecondFactor("ADMIN", null), true);
check("enrolled admin is through", needsSecondFactor("ADMIN", new Date()), false);
check("client is not required to", needsSecondFactor("CLIENT", null), false);

// Every rate-limit call must be awaited: an un-awaited one never throws, so
// the limit silently stops applying.
{
  const root = path.resolve(import.meta.dirname, "..");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
    }
  };
  walk(path.join(root, "app"));
  walk(path.join(root, "lib"));
  const unawaited: string[] = [];
  for (const file of files) {
    if (/rate-limit(-core)?\.ts$/.test(file)) continue;
    fs.readFileSync(file, "utf8").split(/\r?\n/).forEach((line, i) => {
      const calls = /\b(enforceRateLimit|resetRateLimit|enforcePublicSubmissionRateLimit)\(/.test(line);
      const isImport = /^\s*import\b|\}\s*from\s*["']/.test(line);
      if (calls && !isImport && !/\bawait\s/.test(line)) {
        unawaited.push(`${path.relative(root, file)}:${i + 1}`);
      }
    });
  }
  check("every rate-limit call is awaited", unawaited, []);
}

// security.txt (RFC 9116)
{
  const now = new Date("2026-11-11T09:30:15.123Z");
  const txt = buildSecurityTxt({ contacts: ["  ", "support@cyvrix.co.uk", "not an email", "support@cyvrix.co.uk", "dpo@cyvrix.co.uk"], siteUrl: "https://cyvrix.co.uk", now });
  check("security.txt lists valid contacts once, best first", txt?.split("\n").filter((l) => l.startsWith("Contact:")), [
    "Contact: mailto:support@cyvrix.co.uk",
    "Contact: mailto:dpo@cyvrix.co.uk",
  ]);
  check("security.txt expires 180 days out, whole seconds", txt?.match(/^Expires: (.*)$/m)?.[1], "2027-05-10T09:30:15Z");
  check("security.txt names its canonical URL", /^Canonical: https:\/\/cyvrix\.co\.uk\/\.well-known\/security\.txt$/m.test(txt ?? ""), true);
  check("security.txt with no usable contact is not served", buildSecurityTxt({ contacts: ["", null, "nope"], siteUrl: "https://cyvrix.co.uk", now }), null);
  for (const bad of ["a?subject=x@cyvrix.co.uk", "a@cyvrix.co.uk?cc=x@evil.test", "a#b@cyvrix.co.uk", "a%40b@cyvrix.co.uk", "a&b@cyvrix.co.uk", ".a@cyvrix.co.uk", "a..b@cyvrix.co.uk", "a@b@cyvrix.co.uk", "a@-cyvrix.co.uk", "a@cyvrix", "a@cyvrix.c0"]) {
    check(`mailbox refused: ${bad}`, isPublishableMailbox(bad), false);
  }
  for (const good of ["support@cyvrix.co.uk", "security+reports@cyvrix.co.uk", "first.last@sub.cyvrix.co.uk"]) {
    check(`mailbox accepted: ${good}`, isPublishableMailbox(good), true);
  }
}

// Leaked-password check: only the prefix leaves the server; padding is ignored.
{
  const { prefix, suffix } = passwordHashParts("password");
  check("SHA-1 split into 5-char prefix and suffix", [prefix, suffix], ["5BAA6", "1E4C9B93F3F0682250B6CF8331B7EE68FD8"]);
  const body = "0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n1E4C9B93F3F0682250B6CF8331B7EE68FD8:10434004\r\nABCDEF0123456789ABCDEF0123456789ABC:0";
  check("breached suffix is counted", breachCountFromRange(body, suffix), 10434004);
  check("suffix match ignores case", breachCountFromRange(body, suffix.toLowerCase()), 10434004);
  check("padding line (count 0) is not a breach", breachCountFromRange(body, "ABCDEF0123456789ABCDEF0123456789ABC"), 0);
  check("absent suffix is clear", breachCountFromRange(body, "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF"), 0);
}

// Credential-in-log detection looks at code, not message text.
{
  check("a word inside a log message is not a credential", credentialLogCalls(`console.warn("[breached-passwords] lookup failed", error.name);`), []);
  check("template text is ignored too", credentialLogCalls("console.warn(`[breached-passwords] returned ${response.status}`);"), []);
  check("a credential variable is caught", credentialLogCalls(`console.log("login", password);`).length, 1);
  check("a credential inside a template expression is caught", credentialLogCalls("console.error(`token was ${session.accessToken}`);").length, 1);
  check("a credential property is caught", credentialLogCalls(`console.info(user.passwordHash)`).length, 1);
  check("a call inside a line comment is not a call", credentialLogCalls(`// console.log(password)\nconst x = 1;`), []);
  check("a call inside a block comment is not a call", credentialLogCalls(`/* console.log(token) */`), []);
  check("a call inside a string is not a call", credentialLogCalls(`const help = "never console.log(password)";`), []);
  check("an escaped quote does not hide a real call", credentialLogCalls(`const s = "say \\"hi\\""; console.log(apiKey);`).length, 1);
  check("a nested template expression is still code", credentialLogCalls("console.log(`a ${`b ${user.secretValue}`}`);").length, 1);
  check("masking keeps length and line breaks", maskNonCode(`a // c\n"x\\"y" \`t\${z}\``), `a     \n"    " \` \${z}\``);
}

// Audit-log hash chain, as the Security Center reports it.
{
  check("intact chain passes", auditChainCheck({ checked: BigInt(457), firstBadSeq: null, problem: null, headSeq: BigInt(457), headHash: "ab".repeat(32) }).status, "pass");
  const broken = auditChainCheck({ checked: BigInt(120), firstBadSeq: BigInt(121), problem: "this row was changed after it was written", headSeq: null, headHash: null });
  check("broken chain fails and names the entry", [broken.status, broken.detail.includes("entry 121")], ["fail", true]);
  const empty = auditChainCheck({ checked: BigInt(0), firstBadSeq: null, problem: null, headSeq: null, headHash: null });
  check("empty log passes without a fingerprint", [empty.status, empty.detail.includes("fingerprint")], ["pass", false]);
  check("no answer is not assessed", auditChainCheck(null).assessed, false);
}

// Vercel's firewall challenge: never read as the site's own answer.
{
  const h = (o: Record<string, string>) => new Headers(o);
  // The exact shape production returned to the scan on 13 November 2026.
  check("challenge seen as firewall", isFirewallChallenge(429, h({ server: "Vercel", "x-vercel-mitigated": "challenge", "x-vercel-challenge-token": "2.x" })), true);
  check("deny seen as firewall", isFirewallChallenge(403, h({ "x-vercel-mitigated": "deny" })), true);
  check("429 with challenge token, no mitigated header", isFirewallChallenge(429, h({ "x-vercel-challenge-token": "2.x" })), true);
  check("the site's own 429 is not the firewall", isFirewallChallenge(429, h({ "retry-after": "60" })), false);
  check("a normal 200 is not the firewall", isFirewallChallenge(200, h({ "content-security-policy": "default-src 'self'" })), false);
  check("a 404 is not the firewall", isFirewallChallenge(404, h({})), false);

  const key = "a".repeat(SCAN_BYPASS_MIN_LENGTH);
  check("bypass header sent when the key is set", scanRequestHeaders({ SECURITY_SCAN_BYPASS_KEY: key }), { [SCAN_BYPASS_HEADER]: key });
  check("no header without a key", scanRequestHeaders({}), {});
  check("a short key is not sent", scanRequestHeaders({ SECURITY_SCAN_BYPASS_KEY: "short" }), {});
  check("whitespace around the key is trimmed", scanRequestHeaders({ SECURITY_SCAN_BYPASS_KEY: ` ${key}\n` }), { [SCAN_BYPASS_HEADER]: key });
  check("blocked detail says not assessed", firewallBlockedDetail("x", false).startsWith("Not assessed."), true);
  check("blocked detail points at the rule once the key is set", firewallBlockedDetail("x", true).includes("firewall rule"), true);
  check("blocked detail names the Bypass action", firewallBlockedDetail("x", true).includes("Bypass action"), true);
  check("blocked detail names the rule order", firewallBlockedDetail("x", true).includes("above every rate-limit rule"), true);
  check("blocked detail names the trusted site when no header was sent", firewallBlockedDetail("x", false).includes("NEXT_PUBLIC_SITE_URL"), true);
  check("blocked detail reports the real status", firewallBlockedDetail("x", false, 403).includes("HTTP 403"), true);
  check("blocked detail does not invent a status", /HTTP d/.test(firewallBlockedDetail("x", false)), false);

  // The key goes only to this deployment's own configured origin.
  const env = { SECURITY_SCAN_BYPASS_KEY: key, NEXT_PUBLIC_SITE_URL: "https://cyvrix.co.uk/" };
  check("trusted origins are the site and its www twin", [...trustedScanOrigins(env)].sort(), ["https://cyvrix.co.uk", "https://www.cyvrix.co.uk"]);
  check("key sent to the site", bypassHeadersFor("https://cyvrix.co.uk/api/health", env), { [SCAN_BYPASS_HEADER]: key });
  check("key sent to the www twin", bypassHeadersFor("https://www.cyvrix.co.uk/", env), { [SCAN_BYPASS_HEADER]: key });
  check("a configured port is kept", trustedScanOrigins({ NEXT_PUBLIC_SITE_URL: "https://cyvrix.co.uk:8443" }).has("https://cyvrix.co.uk:8443"), true);
  check("the default port needs no port", trustedScanOrigins({ NEXT_PUBLIC_SITE_URL: "https://cyvrix.co.uk:443/" }).has("https://cyvrix.co.uk"), true);
  check("key NOT sent to an admin-entered other site", bypassHeadersFor("https://attacker.example/", env), {});
  check("key NOT sent to a lookalike host", bypassHeadersFor("https://cyvrix.co.uk.attacker.example/", env), {});
  check("key NOT sent over plain http", bypassHeadersFor("http://cyvrix.co.uk/", env), {});
  check("key NOT sent when no site URL is configured", bypassHeadersFor("https://cyvrix.co.uk/", { SECURITY_SCAN_BYPASS_KEY: key }), {});
  check("Vercel production URL is trusted too", trustedScanOrigins({ VERCEL_PROJECT_PRODUCTION_URL: "cyvrix.co.uk" }).has("https://cyvrix.co.uk"), true);

  // A redirect to another host never carries the key.
  const seen: { url: string; key: string | null }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    seen.push({ url, key: new Headers(init?.headers).get(SCAN_BYPASS_HEADER) });
    if (url === "https://cyvrix.co.uk/start") return new Response(null, { status: 302, headers: { location: "https://elsewhere.example/landing" } });
    if (url === "https://cyvrix.co.uk/home") return new Response(null, { status: 301, headers: { location: "/home/" } });
    return new Response("ok", { status: 200 });
  }) as typeof fetch;
  try {
    await scanFetch("https://cyvrix.co.uk/start", { follow: true }, env);
    check("key sent on the first, same-site hop", seen[0]?.key, key);
    check("key dropped on the cross-site redirect", [seen[1]?.url, seen[1]?.key], ["https://elsewhere.example/landing", null]);
    seen.length = 0;
    await scanFetch("https://cyvrix.co.uk/home", { follow: true }, env);
    check("a same-site redirect keeps the key", seen.map((s) => s.key), [key, key]);
    seen.length = 0;
    const first = await scanFetch("https://cyvrix.co.uk/start", { follow: false }, env);
    check("follow: false returns the redirect itself", [first.status, seen.length], [302, 1]);
  } finally {
    globalThis.fetch = realFetch;
  }
}

if (failures) {
  console.error(`\n  ${failures} appsec probe check(s) failed.`);
  process.exit(1);
}
console.log("\n  All appsec probe checks passed.");
