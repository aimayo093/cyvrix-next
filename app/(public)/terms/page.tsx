import { Scale } from "lucide-react";
import { LegalDocumentPage } from "@/components/public/LegalDocumentPage";
import { getPublicLegalDocument } from "@/lib/public-legal-resolve";

export const metadata = {
  title: "Terms of Service",
  description: "The CYVRIX terms of service and their publication status.",
  alternates: { canonical: "/terms" },
};

export default async function TermsOfServicePage() {
  const document = await getPublicLegalDocument("terms-of-service");

  return (
    <LegalDocumentPage
      title="Terms of Service"
      eyebrow="Terms"
      summary="Information about the published CYVRIX terms of service."
      icon={Scale}
      document={document}
    />
  );
}
