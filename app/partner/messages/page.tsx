import * as React from "react";
import { connection } from "next/server";
import { sendPartnerMessageAction } from "@/lib/field-services/partner-actions";
import { canMessagePartner } from "@/lib/field-services/partners-core";
import { requirePartnerUser } from "@/lib/field-services/partner-session";
import { cardClass, hintClass, inputClass, Notice, PageHeading, secondaryButton } from "@/components/partner/ui";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Messages" };

const dateTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", dateStyle: "medium", timeStyle: "short" });
const area = `${inputClass} min-h-24`;

export default function PartnerMessagesPage({ searchParams }: { searchParams: Promise<{ status?: string; message?: string }> }) {
  return (
    <React.Suspense fallback={<div className="text-sm text-slate-500">Loading...</div>}>
      <Content searchParams={searchParams} />
    </React.Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<{ status?: string; message?: string }> }) {
  await connection();
  const actor = await requirePartnerUser();
  const sp = await searchParams;
  const messages = await prisma.partnerMessage.findMany({ where: { organisationId: actor.organisationId, workOrderId: null }, orderBy: { createdAt: "asc" }, take: 200 });
  await prisma.partnerMessage.updateMany({ where: { organisationId: actor.organisationId, workOrderId: null, fromPartner: false, readAt: null }, data: { readAt: new Date() } });
  const active = actor.orgStatus === "active" && canMessagePartner(actor.role);
  return (
    <div className="space-y-5">
      <PageHeading title="Messages" intro="General messages between your organisation and CYVRIX. Messages about one work order stay on that work order." />
      <Notice status={sp.status} message={sp.message} />
      <section className={`${cardClass} space-y-3`} aria-labelledby="thread">
        <h2 id="thread" className="sr-only">General conversation</h2>
        {messages.length === 0 ? <p className="text-sm text-slate-600">No messages yet.</p> : (
          <ul className="space-y-2 text-sm">
            {messages.map((m) => (
              <li key={m.id} className={`rounded-xl p-3 ${m.fromPartner ? "bg-sky-50 ml-8" : "bg-slate-100 mr-8"}`}>
                <p className="text-xs font-bold text-slate-500">{m.fromPartner ? m.authorName : `CYVRIX · ${m.authorName}`} · {dateTime.format(m.createdAt)}</p>
                <p className="mt-1 whitespace-pre-line leading-relaxed text-slate-800">{m.body}</p>
              </li>
            ))}
          </ul>
        )}
        {active ? (
          <form action={sendPartnerMessageAction} className="space-y-2">
            <label htmlFor="message" className="block text-sm font-bold text-[#041635]">Send a message</label>
            <textarea id="message" name="body" required maxLength={4000} rows={3} className={area} />
            <button type="submit" className={secondaryButton}>Send message</button>
          </form>
        ) : <p className={hintClass}>Read-only reporting users cannot send messages.</p>}
      </section>
    </div>
  );
}
