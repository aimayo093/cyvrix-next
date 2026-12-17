/**
 * Pure rules for telling account holders that a public legal document changed
 * (DECISIONS §19), so `npm run test:legal-notices` can cover them.
 *
 * No `server-only` (tests import it); it imports `node:crypto`, so a client
 * component importing it fails the build anyway.
 */
import { createHash } from "node:crypto";
import { getDefaultLegalDocument } from "@/lib/legal-content";
import { publicLegalPageDefinitions } from "@/lib/legal-page-definitions";
import {
  resolveDistinctLegalDocuments,
  toPublicLegalDocument,
  type LegalCandidate,
  type PublicLegalDocument,
} from "@/lib/public-legal";

export const LEGAL_NOTICE_SUMMARY_MAX = 600;
/** One email may take this long before it is counted as failed and the next is tried. */
export const LEGAL_NOTICE_SEND_TIMEOUT_MS = 15_000;

export type LegalVersion = { status: string; title: string; body: string | null; reviewNotice?: string | null } | null;

export type LegalPeer = { slug: string; record: LegalVersion };
export type LegalPeers = LegalPeer[];

function recordsFor(slug: string, record: LegalVersion, peers: LegalPeers): Record<string, LegalVersion> {
  const records: Record<string, LegalVersion> = {};
  for (const definition of publicLegalPageDefinitions) {
    records[definition.slug] =
      definition.slug === slug
        ? record
        : (peers.find((peer) => peer.slug === definition.slug)?.record ?? null);
  }
  return records;
}

function resolveDocuments(records: Record<string, LegalVersion>): Map<string, PublicLegalDocument | null> {
  const candidates: LegalCandidate[] = publicLegalPageDefinitions.map((definition) => {
    const template = getDefaultLegalDocument(definition.slug);
    const record = records[definition.slug] ?? null;
    const document =
      record && record.status === "PUBLISHED"
        ? toPublicLegalDocument(
            { title: record.title, body: record.body, reviewNotice: record.reviewNotice },
            template,
          )
        : null;
    return { slug: definition.slug, document, template };
  });
  return resolveDistinctLegalDocuments(candidates);
}

function visibleTextFor(document: PublicLegalDocument | null | undefined): string {
  if (!document) return "";
  const parts = document.sections?.length
    ? document.sections.flatMap((section) => [section.heading, ...section.paragraphs])
    : document.paragraphs;
  // The review notice is shown on the page too, so it counts as wording.
  return [document.title, ...parts, document.reviewNotice ?? ""].join(" ").replace(/\s+/g, " ").trim();
}

/**
 * The wording visitors actually see for a legal route. It mirrors the public
 * pages, including duplicate suppression: a published record that passes
 * toPublicLegalDocument and is not a duplicate of an earlier legal page wins;
 * otherwise the reviewed default for that route is shown. Whitespace and
 * paragraph breaks are ignored, so only a change of words counts (a textarea
 * may send CRLF line endings).
 */
export function visibleLegalText(slug: string, record: LegalVersion, peers: LegalPeers = []): string {
  return visibleTextFor(resolveDocuments(recordsFor(slug, record, peers)).get(slug));
}

export type ChangedLegalPage = {
  slug: string;
  title: string;
  route: string;
  versionHash: string;
};

/**
 * Every public legal route whose wording changes when the saved record moves
 * from `before` to `after`. Usually that is the saved slug, but duplicate
 * suppression means a change to an earlier page can reveal or hide a later
 * page's CMS body, and that later route needs its own notice.
 */
export function changedLegalNoticePages(
  slug: string,
  before: LegalVersion,
  after: LegalVersion,
  peers: LegalPeers = [],
): ChangedLegalPage[] {
  if (!after || after.status !== "PUBLISHED") return [];

  const beforeDocuments = resolveDocuments(recordsFor(slug, before, peers));
  const afterDocuments = resolveDocuments(recordsFor(slug, after, peers));
  const changed: ChangedLegalPage[] = [];

  for (const definition of publicLegalPageDefinitions) {
    const beforeText = visibleTextFor(beforeDocuments.get(definition.slug));
    const afterDocument = afterDocuments.get(definition.slug);
    const afterText = visibleTextFor(afterDocument);
    if (beforeText !== afterText) {
      changed.push({
        slug: definition.slug,
        title: afterDocument?.title ?? definition.title,
        route: definition.route,
        versionHash: legalVersionHash(afterText),
      });
    }
  }
  return changed;
}

/**
 * A notice goes out only when a save makes visitors see different text. A
 * draft, an unpublish, the same wording again, a whitespace-only edit, or a
 * restore that replaces a stub visitors never saw (the public page already
 * showed the reviewed wording) sends nothing.
 */
export function legalChangeNeedsNotice(
  slug: string,
  before: LegalVersion,
  after: LegalVersion,
  peers: LegalPeers = [],
): boolean {
  return changedLegalNoticePages(slug, before, after, peers).some((page) => page.slug === slug);
}

/** Identifies the announced version, so one version is never announced twice. */
export function legalVersionHash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** The optional "what changed" note, one paragraph, bounded. */
export function cleanChangeSummary(value: string | null | undefined): string {
  const text = (value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  return text.length <= LEGAL_NOTICE_SUMMARY_MAX ? text : `${text.slice(0, LEGAL_NOTICE_SUMMARY_MAX - 1)}…`;
}

/** The date the new version applies from: when it was saved, not when the email goes out. */
export function legalNoticeDate(effectiveAt: Date): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" }).format(effectiveAt);
}

export function legalNoticeNotification(input: { title: string; summary: string; url: string }) {
  return {
    title: `We have updated our ${input.title}`,
    body: [input.summary || `Our ${input.title} has changed.`, `Read it at ${input.url}`].join(" "),
  };
}

export function legalNoticeEmail(input: { title: string; summary: string; url: string; name?: string | null; date: string }) {
  const greeting = input.name?.trim() ? `Hello ${input.name.trim()},` : "Hello,";
  return {
    subject: `We have updated our ${input.title}`,
    text: [
      greeting,
      "",
      `We have updated our ${input.title}. The new version applies from ${input.date}.`,
      ...(input.summary ? ["", `What changed: ${input.summary}`] : []),
      "",
      "You can read it in full here:",
      input.url,
      "",
      "You are receiving this because you have a CYVRIX account. It is a service message about the terms that apply to you, not marketing.",
      "",
      "CYVRIX",
    ].join("\n"),
  };
}
