export type LegalSection = {
  heading: string;
  paragraphs: string[];
};

export type PublicLegalDocument = {
  title: string;
  paragraphs: string[];
  /** Structured sections, used by the reviewed defaults and parsed CMS bodies. */
  sections?: LegalSection[];
  /** Human-readable date the wording was last reviewed. */
  lastReviewed?: string;
  reviewNotice: string | null;
};

type LegalSource = {
  title: string;
  body?: unknown;
  reviewNotice?: unknown;
};

const MAX_PARAGRAPHS = 80;
const MAX_SECTIONS = 40;
const HEADING_MAX_LENGTH = 90;
const HEADING_MAX_WORDS = 12;

function readText(value: unknown): string {
  if (typeof value !== "string") return "";

  return value
    // Textareas submit CRLF on Windows. Normalise before splitting on blank
    // lines, otherwise "\r\n\r\n" never matches /\n{2,}/ and the whole
    // document collapses into one paragraph.
    .replace(/\r\n?/g, "\n")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote)>/gi, "\n\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(nbsp|#160);/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[\t ]+\n/g, "\n")
    .replace(/\n[\t ]+/g, "\n")
    .replace(/[\t ]{2,}/g, " ")
    .trim();
}

function collapse(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function endsSentence(block: string): boolean {
  const trimmed = block.replace(/[\s"'”’)\]]+$/, "");
  return /[.!?;]$/.test(trimmed);
}

function looksLikeHeading(block: string, next: string | undefined): boolean {
  if (!next) return false;
  if (block.length > HEADING_MAX_LENGTH) return false;
  if (block.split(/\s+/).length > HEADING_MAX_WORDS) return false;
  if (endsSentence(block)) return false;
  if (!/[A-Za-z]/.test(block)) return false;
  if (!/^[A-Z0-9"'“‘(]/.test(block)) return false;
  return true;
}

function templateHeadings(template?: PublicLegalDocument | null): Set<string> {
  return new Set(
    (template?.sections ?? [])
      .map((section) => collapse(section.heading).toLowerCase())
      .filter(Boolean),
  );
}

/**
 * Join hard-wrapped continuation lines. A line that is not a known section
 * heading continues the previous sentence when the previous line did not end
 * with sentence punctuation, regardless of whether the next word is upper or
 * lowercase (proper nouns and acronyms are common in legal text).
 */
function joinWrappedLines(lines: string[], headings: Set<string>): string[] {
  const blocks: string[] = [];
  for (const line of lines) {
    const previous = blocks[blocks.length - 1];
    const lineIsHeading = headings.has(line.toLowerCase());
    const previousIsHeading = previous ? headings.has(previous.toLowerCase()) : false;
    if (previous && !lineIsHeading && !previousIsHeading && !endsSentence(previous)) {
      blocks[blocks.length - 1] = `${previous} ${line}`;
    } else {
      blocks.push(line);
    }
  }
  return blocks;
}

function readBlocks(value: unknown, template?: PublicLegalDocument | null): string[] {
  const text = readText(value);
  if (!text) return [];

  if (/\n{2,}/.test(text)) {
    return text.split(/\n{2,}/).map(collapse).filter(Boolean);
  }
  if (/\n/.test(text)) {
    return joinWrappedLines(
      text.split(/\n+/).map(collapse).filter(Boolean),
      templateHeadings(template),
    );
  }
  return [collapse(text)];
}

function sectionsFromBlocks(blocks: string[]): { paragraphs: string[]; sections?: LegalSection[] } {
  if (blocks.length === 0) return { paragraphs: [] };

  const sections: LegalSection[] = [];
  const lead: string[] = [];
  let current: LegalSection | null = null;

  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index];
    if (looksLikeHeading(block, blocks[index + 1])) {
      if (sections.length >= MAX_SECTIONS) {
        current?.paragraphs.push(block);
        continue;
      }
      current = { heading: block, paragraphs: [] };
      sections.push(current);
    } else if (current) {
      current.paragraphs.push(block);
    } else {
      lead.push(block);
    }
  }

  // Preamble text before the first heading stays as ordinary paragraphs; a
  // section list would otherwise move it under a heading it does not belong to.
  if (lead.length > 0 || sections.length === 0) {
    return { paragraphs: blocks.slice(0, MAX_PARAGRAPHS) };
  }

  // A section with no paragraph (for example two consecutive heading-like
  // blocks) must not silently lose its heading. Fall back to ordinary
  // paragraphs so every block remains visible.
  if (sections.some((section) => section.paragraphs.length === 0)) {
    return { paragraphs: blocks.slice(0, MAX_PARAGRAPHS) };
  }

  return {
    paragraphs: [],
    sections: sections.map((section) => ({
      heading: section.heading,
      paragraphs: section.paragraphs.slice(0, MAX_PARAGRAPHS),
    })),
  };
}

function flattenDocument(document: PublicLegalDocument): string {
  const parts = document.sections?.length
    ? document.sections.flatMap((section) => [section.heading, ...section.paragraphs])
    : document.paragraphs;
  return collapse(parts.join(" ")).toLowerCase();
}

function paragraphsFromTemplateSection(body: string, templateParagraphs: string[]): string[] {
  const parts: string[] = [];
  let cursor = 0;
  for (const paragraph of templateParagraphs) {
    const needle = collapse(paragraph);
    if (!needle) continue;
    const index = body.indexOf(needle, cursor);
    if (index === -1) continue;
    if (index > cursor) {
      const extra = collapse(body.slice(cursor, index));
      if (extra) parts.push(extra);
    }
    parts.push(needle);
    cursor = index + needle.length;
  }
  const tail = collapse(body.slice(cursor));
  if (tail) parts.push(tail);
  return parts.length > 0 ? parts : [collapse(body)];
}

/**
 * CMS bodies are sometimes pasted without line breaks. When a reviewed
 * template is available, match its headings (in order) and paragraphs to
 * rebuild sections instead of showing one wall of text.
 */
function parseFlatWithTemplate(
  text: string,
  template: PublicLegalDocument | null | undefined,
): { paragraphs: string[]; sections?: LegalSection[] } | null {
  if (!template?.sections?.length) return null;
  const flat = collapse(text);
  if (!flat) return null;

  if (flat.toLowerCase() === flattenDocument(template)) {
    return {
      paragraphs: [],
      sections: template.sections.map((section) => ({
        heading: section.heading,
        paragraphs: section.paragraphs.slice(0, MAX_PARAGRAPHS),
      })),
    };
  }

  const lower = flat.toLowerCase();
  const positions: Array<{ sectionIndex: number; heading: string; start: number; end: number }> = [];
  let cursor = 0;
  for (let index = 0; index < template.sections.length; index += 1) {
    const heading = collapse(template.sections[index].heading);
    if (!heading) continue;
    const needle = heading.toLowerCase();
    let searchFrom = cursor;
    let found = -1;
    while (searchFrom < lower.length) {
      const candidate = lower.indexOf(needle, searchFrom);
      if (candidate === -1) break;
      // A heading must start a sentence/section; an in-text mention of the
      // heading phrase must not become the section boundary.
      const before = flat.slice(0, candidate);
      const atBoundary = candidate === 0 || /[.!?]\s+$/.test(before);
      if (atBoundary) {
        found = candidate;
        break;
      }
      searchFrom = candidate + 1;
    }
    if (found === -1) continue;
    positions.push({
      sectionIndex: index,
      heading: template.sections[index].heading,
      start: found,
      end: found + heading.length,
    });
    cursor = found + heading.length;
  }
  if (positions.length < 2) return null;

  const preamble = collapse(flat.slice(0, positions[0].start));
  // A flat body with text before its first heading cannot represent that text
  // as its own block in the section model; leave it on the ordinary paragraph
  // path instead of attributing the preamble to the first heading.
  if (preamble) return null;

  const sections: LegalSection[] = positions.map((position, index) => {
    const next = positions[index + 1];
    const body = collapse(flat.slice(position.end, next ? next.start : flat.length));
    const templateParagraphs = template.sections?.[position.sectionIndex]?.paragraphs ?? [];
    return {
      heading: position.heading,
      paragraphs: paragraphsFromTemplateSection(body, templateParagraphs),
    };
  });

  if (sections.some((section) => section.paragraphs.length === 0)) return null;
  if (sections.length < 2) return null;
  return { paragraphs: [], sections };
}

/** Canonical body text used to spot a record saved under the wrong legal page. */
export function legalBodyKey(document: PublicLegalDocument): string {
  return flattenDocument(document);
}

export function toPublicLegalDocument(
  source: LegalSource | null,
  template?: PublicLegalDocument | null,
): PublicLegalDocument | null {
  if (!source) return null;

  const title = readText(source.title);
  const blocks = readBlocks(source.body, template);
  let parsed = sectionsFromBlocks(blocks);
  if (blocks.length === 1 && template) {
    parsed = parseFlatWithTemplate(blocks[0], template) ?? parsed;
  }

  const allParagraphs = parsed.sections?.length
    ? parsed.sections.flatMap((section) => section.paragraphs)
    : parsed.paragraphs;
  const contentLength = allParagraphs.reduce((total, paragraph) => total + paragraph.length, 0);
  const hasSubstantiveParagraph = allParagraphs.some((paragraph) => paragraph.length >= 80);

  // A title list or CMS placeholder must not be represented as an approved legal policy.
  if (!title || contentLength < 240 || !hasSubstantiveParagraph) return null;

  return {
    title,
    paragraphs: parsed.sections?.length ? [] : parsed.paragraphs,
    ...(parsed.sections?.length ? { sections: parsed.sections } : {}),
    reviewNotice: readText(source.reviewNotice) || null,
  };
}

export type LegalCandidate = {
  slug: string;
  document: PublicLegalDocument | null;
  template: PublicLegalDocument | null;
};

/** Index of an earlier candidate with the same body key, if any. */
export function duplicateIndexForKey(keys: string[], index: number): number | null {
  const key = keys[index];
  if (!key) return null;
  for (let earlier = 0; earlier < index; earlier += 1) {
    if (keys[earlier] === key) return earlier;
  }
  return null;
}

/**
 * Resolve every legal route together, so duplicate detection sees the
 * effective document of each page (its CMS body or its reviewed template).
 */
export function resolveDistinctLegalDocuments(
  candidates: LegalCandidate[],
): Map<string, PublicLegalDocument | null> {
  const effective = candidates.map((candidate) => candidate.document ?? candidate.template);
  const keys = effective.map((document) => (document ? legalBodyKey(document) : ""));
  const resolved = new Map<string, PublicLegalDocument | null>();
  candidates.forEach((candidate, index) => {
    const duplicateOf = duplicateIndexForKey(keys, index);
    resolved.set(candidate.slug, duplicateOf !== null ? candidate.template : effective[index]);
  });
  return resolved;
}

/**
 * Two public legal pages must never publish the same wording. If a record is a
 * duplicate of an earlier slug's effective document, that route falls back to
 * its reviewed wording and the admin flags the record for repair.
 */
export function resolveDistinctLegalDocument(slug: string, candidates: LegalCandidate[]): PublicLegalDocument | null {
  return resolveDistinctLegalDocuments(candidates).get(slug) ?? null;
}
