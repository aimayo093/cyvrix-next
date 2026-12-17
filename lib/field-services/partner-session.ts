import "server-only";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { getSession } from "@/lib/auth";
import { homePathFor } from "@/lib/roles";
import { prisma } from "@/lib/prisma";
import { fieldServicesEnabled } from "./switch";
import type { PartnerActor } from "./partners";

/** The signed-in partner user, their active membership and organisation. */
export async function requirePartnerUser(): Promise<PartnerActor & { user: { id: string; email: string; name: string | null }; organisation: { id: string; name: string; status: string; country: string; whiteLabelBrandName: string | null; whiteLabelReportTemplate: string | null; whiteLabelContactRules: string | null; whiteLabelOnSiteId: string | null; whiteLabelEscalation: string | null; whiteLabelConfidentiality: string | null; registrationNumber: string | null; registeredAddress: string; website: string | null } }> {
  if (!fieldServicesEnabled()) notFound();
  await connection();
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.user.role !== "CLIENT") redirect(homePathFor(session.user.role));
  const membership = await prisma.partnerMembership.findFirst({
    where: { userId: session.user.id, status: "active", Organisation: { status: { not: "closed" } } },
    orderBy: { createdAt: "asc" },
    include: {
      Organisation: {
        select: {
          id: true, name: true, status: true, country: true, registrationNumber: true, registeredAddress: true, website: true,
          whiteLabelBrandName: true, whiteLabelReportTemplate: true, whiteLabelContactRules: true,
          whiteLabelOnSiteId: true, whiteLabelEscalation: true, whiteLabelConfidentiality: true,
        },
      },
    },
  });
  if (!membership) redirect("/portal");
  return {
    userId: session.user.id,
    membershipId: membership.id,
    organisationId: membership.organisationId,
    role: membership.role,
    status: membership.status,
    name: session.user.name?.trim() || session.user.email,
    orgStatus: membership.Organisation.status,
    user: { id: session.user.id, email: session.user.email, name: session.user.name },
    organisation: membership.Organisation,
  };
}

/** Whether this signed-in user belongs to any partner organisation. Used by the client portal redirect. */
export async function isPartnerUser(userId: string): Promise<boolean> {
  const count = await prisma.partnerMembership.count({ where: { userId, status: "active", Organisation: { status: { not: "closed" } } } });
  return count > 0;
}
