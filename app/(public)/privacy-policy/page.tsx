import { ShieldCheck } from "lucide-react";
import { LegalDocumentPage } from "@/components/public/LegalDocumentPage";
import { getPublicLegalDocument } from "@/lib/public-legal-resolve";

export const metadata = {
  title: "Privacy Policy",
  description: "The CYVRIX privacy policy and its publication status.",
  alternates: { canonical: "/privacy-policy" },
};

export default async function PrivacyPolicyPage() {
  const document = await getPublicLegalDocument("privacy-policy");

  return (
    <LegalDocumentPage
      title="Privacy Policy"
      eyebrow="Privacy"
      summary="Information about the published CYVRIX privacy policy."
      icon={ShieldCheck}
      document={document}
    />
  );
}
