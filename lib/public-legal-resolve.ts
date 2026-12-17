import "server-only";
import { getDefaultLegalDocument } from "@/lib/legal-content";
import { publicLegalPageDefinitions, type PublicLegalSlug } from "@/lib/legal-page-definitions";
import { getPublicLegalPage } from "@/lib/public-cache";
import {
  resolveDistinctLegalDocument,
  toPublicLegalDocument,
  type LegalCandidate,
  type PublicLegalDocument,
} from "@/lib/public-legal";

/**
 * The document a public legal route should show. A published CMS record wins
 * unless it is missing, too short, or duplicates another legal page; in those
 * cases the reviewed default for that slug is used. Each `getPublicLegalPage`
 * read is cached and tagged, so the three reads share the existing cache.
 */
export async function getPublicLegalDocument(slug: PublicLegalSlug): Promise<PublicLegalDocument | null> {
  const candidates: LegalCandidate[] = await Promise.all(
    publicLegalPageDefinitions.map(async (definition) => {
      const template = getDefaultLegalDocument(definition.slug);
      const record = await getPublicLegalPage(definition.slug);
      return {
        slug: definition.slug,
        template,
        document: record ? toPublicLegalDocument(record, template) : null,
      };
    }),
  );
  return resolveDistinctLegalDocument(slug, candidates);
}
