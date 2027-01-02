import "server-only";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { HELD_STATUSES, londonMonthStart, offerIsOpen, TAKEN_STATUSES, VISIT_STATUSES } from "./jobs-core";

/**
 * What an engineer may read about jobs. Every field is chosen by name: the
 * customer, the site, the contact and staff notes are only in SITE, so no page
 * can show them by accident.
 */

type Viewer = { id: string; status: string };

const OFFER = {
  id: true, number: true, title: true, description: true, requirements: true, terms: true, town: true, postcodeDistrict: true,
  startsAt: true, durationMinutes: true, Skill: { select: { Skill: { select: { name: true } } } },
} satisfies Prisma.FieldJobSelect;

const SITE = { customerName: true, siteAddress: true, contactName: true, contactPhone: true, instructions: true } satisfies Prisma.FieldJobSelect;

const PHOTO = { id: true, reportId: true, stage: true, note: true, width: true, height: true } satisfies Prisma.FieldJobPhotoSelect;

const EXPENSE = {
  id: true, category: true, amountPence: true, spentOn: true, description: true, noReceipt: true, storagePath: true, status: true, reviewNote: true, createdAt: true,
} satisfies Prisma.FieldJobExpenseSelect;

const LISTED = {
  id: true, number: true, title: true, town: true, postcodeDistrict: true, startsAt: true, durationMinutes: true, status: true, payPence: true, travelPence: true,
} satisfies Prisma.FieldJobSelect;

/** Offers this engineer can answer now, soonest first. None unless they are approved. */
export async function openOffers(me: Viewer, now = new Date()) {
  if (me.status !== "approved") return [];
  return prisma.fieldJobOffer.findMany({
    where: { profileId: me.id, status: "open", expiresAt: { gt: now }, Job: { status: { notIn: ["completed", "cancelled"] } } },
    orderBy: { Job: { startsAt: "asc" } },
    select: { id: true, payPence: true, travelPence: true, expiresAt: true, Job: { select: OFFER } },
  });
}

export const heldJobs = async (me: Viewer) => {
  const rows = await prisma.fieldJob.findMany({
    where: {
      OR: [
        { Assignment: { some: { profileId: me.id, status: { in: [...HELD_STATUSES] } } } },
        { engineerId: me.id, status: { in: [...HELD_STATUSES] }, Assignment: { none: {} } },
      ],
    },
    orderBy: { startsAt: "asc" },
    select: {
      ...LISTED,
      Assignment: { where: { profileId: me.id, status: { in: [...HELD_STATUSES] } }, orderBy: { acceptedAt: "desc" }, take: 1, select: { status: true } },
    },
  });
  return rows.map(({ Assignment, ...job }) => ({ ...job, status: Assignment[0]?.status ?? job.status }));
};

export const pastJobs = async (me: Viewer) => {
  const rows = await prisma.fieldJob.findMany({
    where: {
      OR: [
        { Assignment: { some: { profileId: me.id, status: { in: ["completed", "cancelled"] } } } },
        { engineerId: me.id, status: { in: ["completed", "cancelled"] }, Assignment: { none: {} } },
      ],
    },
    orderBy: { startsAt: "desc" },
    take: 50,
    select: {
      ...LISTED,
      Assignment: { where: { profileId: me.id, status: { in: ["completed", "cancelled"] } }, orderBy: { acceptedAt: "desc" }, take: 1, select: { status: true } },
    },
  });
  return rows.map(({ Assignment, ...job }) => ({ ...job, status: Assignment[0]?.status ?? job.status }));
};

/**
 * Jobs they accepted and no longer have, whether they gave them up or we took
 * them back, so they can still reach their expenses. Not the job's status or
 * pay: those now belong to whoever has it. One offered to them again is listed
 * with their offers.
 */
export const leftJobs = (me: Viewer, now = new Date()) =>
  prisma.fieldJob.findMany({
    where: {
      AND: [
        { Assignment: { none: { profileId: me.id, status: { in: [...HELD_STATUSES, "completed"] } } } },
        { Offer: { some: { profileId: me.id, status: { in: [...TAKEN_STATUSES] } } } },
        { Offer: { none: { profileId: me.id, status: "open", expiresAt: { gt: now } } } },
        { OR: [{ engineerId: null }, { engineerId: { not: me.id } }, { Assignment: { some: { profileId: me.id, status: { in: ["released", "cancelled"] } } } }] },
      ],
    },
    orderBy: { startsAt: "desc" },
    take: 50,
    select: { id: true, number: true, title: true, town: true, postcodeDistrict: true, startsAt: true, durationMinutes: true },
  });

/**
 * One job as this engineer may see it, or null. Someone offered it sees the
 * offer. The engineer who holds it also sees the site, while they are approved
 * and until the job is over. Nobody else learns that it exists.
 */
export async function jobForEngineer(me: Viewer, jobId: string, now = new Date()) {
  const found = await prisma.fieldJob.findUnique({
    where: { id: jobId },
    select: {
      ...OFFER,
      status: true,
      engineerId: true,
      Offer: { where: { profileId: me.id }, orderBy: { createdAt: "desc" }, select: { status: true, payPence: true, travelPence: true, expiresAt: true } },
      Assignment: { where: { profileId: me.id }, orderBy: { acceptedAt: "desc" }, select: { id: true, status: true, offerId: true, engineerName: true } },
    },
  });
  if (!found?.Offer[0]) return null;
  const { engineerId, status, Offer: offers, Assignment: assignments, ...job } = found;
  const [offer] = offers;
  const myAssignment = assignments.find((a) => a.status !== "released");
  // Also after they were taken off it, or it ended: they may have spent money on it.
  const hadIt = offers.some((o) => TAKEN_STATUSES.includes(o.status));
  const ownExpenses = async () => {
    const claims = hadIt ? await prisma.fieldJobExpense.findMany({ where: { jobId, profileId: me.id }, orderBy: { createdAt: "desc" }, select: EXPENSE }) : [];
    return { open: hadIt && me.status === "approved", claims: claims.map(({ storagePath, ...c }) => ({ ...c, receipt: storagePath !== null && c.status !== "withdrawn" })) };
  };
  const legacyMine = !assignments.length && engineerId === me.id;
  if (!myAssignment && !legacyMine) {
    // What became of a job they did not take is not theirs to know, so its status stays here.
    // Why we took them off it, which the email leaves to this page.
    const [off, expenses] = await Promise.all([
      offer.status === "released" ? prisma.fieldJobEvent.findFirst({ where: { jobId, profileId: me.id, kind: "released" }, orderBy: { createdAt: "desc" }, select: { note: true, actorKind: true } }) : null,
      ownExpenses(),
    ]);
    return { view: "offer" as const, why: off?.actorKind === "staff" ? off.note : null, job, offer, expenses, open: me.status === "approved" && offerIsOpen(offer, now) && !["completed", "cancelled"].includes(status) };
  }
  const myStatus = myAssignment?.status ?? status;
  const held = HELD_STATUSES.includes(myStatus);
  const working = held && me.status === "approved";
  const [site, photos, events, reports, expenses] = await Promise.all([
    working ? prisma.fieldJob.findUnique({ where: { id: jobId }, select: SITE }) : null,
    // Pictures of the customer's site, so on the same terms as its address. Afterwards a report says how many there were.
    working ? prisma.fieldJobPhoto.findMany({ where: { jobId, profileId: me.id, removedAt: null }, orderBy: { createdAt: "asc" }, select: PHOTO }) : [],
    prisma.fieldJobEvent.findMany({
      where: { jobId, profileId: me.id },
      orderBy: { createdAt: "asc" },
      select: { id: true, kind: true, toStatus: true, note: true, actorKind: true, createdAt: true },
    }),
    prisma.fieldJobReport.findMany({
      where: { jobId, profileId: me.id },
      orderBy: { version: "desc" },
      omit: { reviewedById: true, profileId: true },
      include: {
        _count: { select: { Photo: { where: { removedAt: null } } } },
        SigningLink: { orderBy: { createdAt: "desc" }, take: 1, select: { signedAt: true, signerName: true, expiresAt: true, revokedAt: true, createdAt: true } },
      },
    }),
    ownExpenses(),
  ]);
  return { view: "mine" as const, job: { ...job, status: myStatus }, offer, held, site, photos, events, reports, expenses };
}

/** The figures on the app's home page, counted from the records. Money back for costs is not earnings, so the month leaves it out. */
export async function workSummary(me: Viewer, now = new Date()) {
  const [month, completed, upcoming] = await Promise.all([
    prisma.fieldJobEarning.aggregate({ where: { profileId: me.id, kind: { not: "expense" }, createdAt: { gte: londonMonthStart(now) } }, _sum: { payPence: true, travelPence: true } }),
    prisma.fieldJob.count({
      where: {
        OR: [
          { Assignment: { some: { profileId: me.id, status: "completed" } } },
          { engineerId: me.id, status: "completed", Assignment: { none: {} } },
        ],
      },
    }),
    prisma.fieldJob.count({
      where: {
        OR: [
          { Assignment: { some: { profileId: me.id, status: { in: [...VISIT_STATUSES] } } } },
          { engineerId: me.id, status: { in: [...VISIT_STATUSES] }, Assignment: { none: {} } },
        ],
      },
    }),
  ]);
  return { monthPence: (month._sum.payPence ?? 0) + (month._sum.travelPence ?? 0), completed, upcoming };
}

export const myEarnings = (me: Viewer) =>
  prisma.fieldJobEarning.findMany({
    where: { profileId: me.id },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true, kind: true, payPence: true, travelPence: true, status: true, paidOn: true, paidReference: true, createdAt: true,
      Job: { select: { number: true, title: true } },
      Expense: { select: { category: true } },
      InvoiceLine: { where: { live: true }, select: { Invoice: { select: { id: true, number: true } } } },
    },
  });

/** Totals over every record, not only the ones listed. */
export async function earningTotals(me: Viewer) {
  const rows = await prisma.fieldJobEarning.groupBy({ by: ["status"], where: { profileId: me.id }, _sum: { payPence: true, travelPence: true } });
  const of = (status: string) => {
    const sum = rows.find((r) => r.status === status)?._sum;
    return (sum?.payPence ?? 0) + (sum?.travelPence ?? 0);
  };
  return { owedPence: of("owed"), paidPence: of("paid") };
}
