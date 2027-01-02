import "server-only";
import { prisma } from "@/lib/prisma";

/**
 * Read the fixed privacy-policy CMS record used by the partner registration
 * gate. The slug is a constant, never request input, and the lookup lives here
 * so the public server action does not perform an unscoped record lookup itself.
 */
export function getPublishedPrivacyPolicyForRegistration() {
  return prisma.legalPage.findUnique({
    where: { slug: "privacy-policy" },
    select: { status: true, body: true },
  });
}
