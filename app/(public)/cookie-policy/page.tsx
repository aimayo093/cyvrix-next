import { Cookie } from "lucide-react";
import { LegalDocumentPage } from "@/components/public/LegalDocumentPage";
import { getPublicLegalDocument } from "@/lib/public-legal-resolve";

export const metadata = {
  title: "Cookie Policy",
  description: "The CYVRIX cookie policy and its publication status.",
  alternates: { canonical: "/cookie-policy" },
};

export default async function CookiePolicyPage() {
  const document = await getPublicLegalDocument("cookie-policy");

  return (
    <LegalDocumentPage
      title="Cookie Policy"
      eyebrow="Cookies"
      summary="Information about the published CYVRIX cookie policy."
      icon={Cookie}
      document={document}
    />
  );
}
