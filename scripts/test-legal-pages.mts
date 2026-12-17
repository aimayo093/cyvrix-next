/**
 * Public legal page parsing: paragraph separation, section headings, CRLF
 * textarea saves, flattened CMS pastes, and duplicate-record detection.
 * Run: npm run test:legal-pages
 */
import { getDefaultLegalDocument } from "../lib/legal-content";
import {
  legalBodyKey,
  resolveDistinctLegalDocument,
  toPublicLegalDocument,
  type LegalCandidate,
  type PublicLegalDocument,
} from "../lib/public-legal";

let failures = 0;
let total = 0;

function check(name: string, actual: unknown, expected: unknown) {
  total += 1;
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures += 1;
  console.log(`  ${ok ? "pass" : "FAIL"}  ${name}`);
  if (!ok) console.log(`        expected ${JSON.stringify(expected)}\n        actual   ${JSON.stringify(actual)}`);
}

const substantive =
  "This paragraph is long enough to count as substantive legal content for the public page, and it says something real.";
const first = `${substantive} First.`;
const second = `${substantive} Second.`;
const title = "Privacy Policy";

// Textareas submit CRLF on Windows. The page used to leave the whole document
// as one paragraph because /\n{2,}/ does not match "\r\n\r\n".
const lf = toPublicLegalDocument({ title, body: `${first}\n\n${second}` });
const crlf = toPublicLegalDocument({ title, body: `${first}\r\n\r\n${second}` });
const singleLine = toPublicLegalDocument({ title, body: `${first}\n${second}` });
check("LF blank lines split into paragraphs", lf?.paragraphs, [first, second]);
check("CRLF blank lines split into paragraphs", crlf?.paragraphs, [first, second]);
check("single line breaks split into paragraphs", singleLine?.paragraphs, [first, second]);
check("CRLF and LF have the same body key", legalBodyKey(crlf!), legalBodyKey(lf!));

// Section headings on their own lines become sections, not wall-of-text rows.
const sectioned = toPublicLegalDocument({
  title,
  body: `Who we are\n\n${first}\n\nYour rights\n\n${second}`,
});
check("headings become sections", sectioned?.sections?.map((section) => section.heading), ["Who we are", "Your rights"]);
check("section paragraphs are kept", sectioned?.sections?.map((section) => section.paragraphs), [[first], [second]]);
check("sectioned documents leave paragraphs empty", sectioned?.paragraphs, []);

const colonHeading = toPublicLegalDocument({
  title,
  body: `What we keep:\n\n${first}\n\nHow long we keep it\n\n${second}`,
});
check("heading ending in a colon is a heading", colonHeading?.sections?.map((section) => section.heading), [
  "What we keep:",
  "How long we keep it",
]);

// A real paragraph before a heading keeps its place as a paragraph; it must
// not be silently moved beneath the later heading.
const withPreamble = toPublicLegalDocument({
  title,
  body: `${first}\n\nYour rights\n\n${second}`,
});
check("preamble prevents heading parsing", withPreamble?.sections, undefined);
check("preamble paragraphs are preserved", withPreamble?.paragraphs, [first, "Your rights", second]);

const html = toPublicLegalDocument({ title, body: `<p>${first}</p><p>${second}</p>` });
check("HTML paragraph tags split", html?.paragraphs, [first, second]);

// Flattened CMS paste: the reviewed headings let us rebuild the document.
const cookie = getDefaultLegalDocument("cookie-policy")!;
const cookieFlat = cookie
  .sections!.map((section) => [section.heading, ...section.paragraphs].join(" "))
  .join(" ");
const cookieFromFlat = toPublicLegalDocument(
  { title: cookie.title, body: cookieFlat, reviewNotice: cookie.reviewNotice },
  cookie,
);
check("flattened reviewed policy rebuilds headings", cookieFromFlat?.sections?.map((section) => section.heading), [
  ...cookie.sections!.map((section) => section.heading),
]);
check("flattened reviewed policy rebuilds paragraphs", cookieFromFlat?.sections?.[0]?.paragraphs, cookie.sections![0].paragraphs);

// Extra wording that is not in the template must not be dropped.
const privacy = getDefaultLegalDocument("privacy-policy")!;
const privacyFlat = privacy
  .sections!.map((section) => [section.heading, ...section.paragraphs].join(" "))
  .join(" ");
const extra = "Business contacts from public tenders and our own research";
const withExtra = privacyFlat.replace("Who we share it with", `${extra} When a public body publishes a tender, it names a contact. Who we share it with`);
const privacyFromFlat = toPublicLegalDocument({ title: privacy.title, body: withExtra }, privacy);
const flatText = privacyFromFlat?.sections?.flatMap((section) => section.paragraphs).join(" ") ?? "";
check("flattened policy keeps its headings", privacyFromFlat?.sections?.length, privacy.sections!.length);
check("flattened policy does not drop extra wording", flatText.includes(extra), true);

// Restoring the reviewed wording uses blank lines; parsing must rebuild the
// same sections that the reviewed default has.
const restoredBody = privacy
  .sections!.map((section) => [section.heading, ...section.paragraphs].join("\n\n"))
  .join("\n\n");
const restored = toPublicLegalDocument(
  { title: privacy.title, body: restoredBody, reviewNotice: privacy.reviewNotice },
  privacy,
);
check("restored body rebuilds the reviewed headings", restored?.sections?.map((section) => section.heading), [
  ...privacy.sections!.map((section) => section.heading),
]);
check("restored body has no giant fallback paragraph", restored?.paragraphs, []);

// Placeholder content must still be rejected.
check("short content is rejected", toPublicLegalDocument({ title, body: "Who we are" }), null);
check("no source is rejected", toPublicLegalDocument(null), null);

// Two public legal routes must not publish the same wording. The live Terms
// record currently duplicates the Privacy Policy body; Terms must fall back
// to the reviewed wording and the resolver must keep Privacy's CMS document.
const terms = getDefaultLegalDocument("terms-of-service")!;
const privacyRecord = toPublicLegalDocument({ title: privacy.title, body: privacyFlat, reviewNotice: privacy.reviewNotice }, privacy)!;
const termsRecord = toPublicLegalDocument(
  { title: "Terms and Conditions", body: privacyFlat, reviewNotice: privacy.reviewNotice },
  terms,
)!;
const cookieRecord = toPublicLegalDocument(
  { title: cookie.title, body: cookieFlat, reviewNotice: cookie.reviewNotice },
  cookie,
)!;
check("duplicate bodies share a key", legalBodyKey(termsRecord), legalBodyKey(privacyRecord));
check("different policies have different keys", legalBodyKey(privacy) === legalBodyKey(terms), false);
check("privacy keeps its own CMS document", resolveDistinctLegalDocument("privacy-policy", [
  { slug: "privacy-policy", document: privacyRecord, template: privacy },
  { slug: "terms-of-service", document: termsRecord, template: terms },
  { slug: "cookie-policy", document: cookieRecord, template: cookie },
] as LegalCandidate[])?.title, "Privacy Policy");
check("duplicate terms falls back to reviewed terms", resolveDistinctLegalDocument("terms-of-service", [
  { slug: "privacy-policy", document: privacyRecord, template: privacy },
  { slug: "terms-of-service", document: termsRecord, template: terms },
  { slug: "cookie-policy", document: cookieRecord, template: cookie },
] as LegalCandidate[])?.sections?.map((section) => section.heading), [
  ...terms.sections!.map((section) => section.heading),
]);
check("unique cookie document is still served", resolveDistinctLegalDocument("cookie-policy", [
  { slug: "privacy-policy", document: privacyRecord, template: privacy },
  { slug: "terms-of-service", document: termsRecord, template: terms },
  { slug: "cookie-policy", document: cookieRecord, template: cookie },
] as LegalCandidate[])?.title, cookie.title);

// Keep the type import used in the test and ensure the document shape is stable.
const shape: PublicLegalDocument = privacy;
check("reviewed documents expose sections", Boolean(shape.sections?.length), true);

if (failures > 0) {
  console.error(`\n  ${failures} of ${total} legal page checks failed.\n`);
  process.exit(1);
}
console.log(`\n  All ${total} legal page checks passed.\n`);
