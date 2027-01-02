import "server-only";
import * as React from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { homePathFor } from "@/lib/roles";
import { openConfirmedApplication } from "./service";
import { fieldServicesEnabled, privacyNoticeCoversEngineers } from "./switch";

export const SIGN_IN_PATH = "/engineer-app/sign-in";

const load = (userId: string) =>
  prisma.engineerProfile.findUnique({
    where: { userId },
    include: {
      User: { select: { name: true, email: true, emailVerified: true } },
      // Who checked something and how is for staff; that it was checked is shown.
      Skill: { include: { Skill: true }, omit: { verifiedById: true, verifiedHow: true } },
      Document: { orderBy: { createdAt: "desc" }, omit: { reviewedById: true, storagePath: true, scan: true, sha256: true } },
      Certification: { orderBy: { createdAt: "asc" }, omit: { checkedById: true, checkedHow: true } },
      Reference: { orderBy: { createdAt: "asc" }, omit: { checkedById: true, checkedHow: true } },
      AgreementAcceptance: { orderBy: { acceptedAt: "desc" }, select: { agreementId: true, title: true, version: true, acceptedByName: true, acceptedAt: true } },
      // internalNote is left out on purpose: it is written for staff.
      History: {
        orderBy: { createdAt: "desc" },
        take: 20,
        select: { id: true, toStatus: true, reason: true, createdAt: true },
      },
    },
    // Staff's own working notes never reach the engineer's pages.
    omit: { engagementClass: true, engagementClassNote: true, engagementClassById: true, engagementClassAt: true },
  });

/** The signed-in engineer and their record, or a redirect. Every app page and action starts here. */
export const requireEngineer = React.cache(async () => {
  if (!fieldServicesEnabled()) notFound();
  await connection();
  const session = await getSession();
  if (!session) redirect(SIGN_IN_PATH);
  if (session.user.role !== "ENGINEER") redirect(homePathFor(session.user.role));
  let profile = await load(session.user.id);
  if (profile?.status === "email_pending" && profile.User.emailVerified) {
    await openConfirmedApplication(session.user.id);
    profile = await load(session.user.id);
  }
  // An engineer account with no record is a fault, not a sign-in problem:
  // redirecting to sign-in would loop.
  if (!profile) notFound();
  return { user: session.user, profile };
});

export type EngineerRecord = Awaited<ReturnType<typeof requireEngineer>>["profile"];

/** Why registration is closed, or null when it is open. */
export async function recruitmentClosedReason(): Promise<string | null> {
  if (!fieldServicesEnabled()) return "Field services is switched off (FIELD_SERVICES_ENABLED).";
  const policy = await prisma.legalPage.findUnique({ where: { slug: "privacy-policy" }, select: { status: true, body: true } });
  if (!privacyNoticeCoversEngineers(policy)) {
    return "The published privacy policy does not yet cover engineers who register. The wording to add is in docs/field-services/privacy-notice-draft.md.";
  }
  return null;
}

/** The policy text a registration is made under, so the record can name the exact version. */
export async function currentPrivacyText(): Promise<string> {
  const policy = await prisma.legalPage.findUnique({ where: { slug: "privacy-policy" }, select: { body: true } });
  return policy?.body ?? "";
}
