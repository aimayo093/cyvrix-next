import * as React from "react";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { connection } from "next/server";
import { MessageBox, NoReplyNeeded, ThreadWatch } from "@/components/field-services/MessageBox";
import { card, field, label, pill, primaryButton, secondaryButton, when } from "@/components/admin/procurement/ui";
import { PrivateRouteFallback } from "@/components/shared/PrivateRouteFallback";
import { requireAdmin } from "@/lib/auth";
import { STATUS_LABEL, type EngineerStatus } from "@/lib/field-services/core";
import { jobReference } from "@/lib/field-services/jobs-core";
import { threadForStaff } from "@/lib/field-services/messages";
import { staffThreadPath } from "@/lib/field-services/messages-core";
import { fieldServicesEnabled } from "@/lib/field-services/switch";
import { canReviewEngineers } from "@/lib/roles";

export const metadata = { title: "Conversation with an engineer" };

type Props = { params: Promise<{ profileId: string }>; searchParams: Promise<{ job?: string; before?: string }> };

export default function StaffConversationPage(props: Props) {
  return (
    <React.Suspense fallback={<PrivateRouteFallback />}>
      <Content {...props} />
    </React.Suspense>
  );
}

const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);
const link = "font-bold text-[#0f5aab] hover:underline";
const ERROR = "rounded-xl bg-rose-50 p-3 text-sm font-semibold text-rose-800";
const LOOK = { input: field, label, hint: "text-sm leading-relaxed text-slate-600", button: primaryButton, error: ERROR };

async function Content({ params, searchParams }: Props) {
  await connection();
  const user = await requireAdmin();
  if (!canReviewEngineers(user.role)) forbidden();
  const { profileId } = await params;
  const { job: jobId = null, before } = await searchParams;
  if (!isId(profileId) || (jobId !== null && (typeof jobId !== "string" || !isId(jobId)))) notFound();
  const thread = await threadForStaff(profileId, jobId, typeof before === "string" && isId(before) ? before : undefined);
  if (!thread) notFound();
  const { profile, job, conversation, messages, others } = thread;
  const name = profile.User.name ?? profile.User.email;
  const newest = messages.at(-1);
  const holds = job?.engineerId === profile.id;
  const here = staffThreadPath(profileId, jobId);

  return (
    <div className="space-y-6">
      <ThreadWatch key={`watch:${here}:${thread.earlier ? before : ""}`} side="staff" lastSeenId={newest?.id} />
      <Link href="/admin/field-services?tab=messages" className={`text-sm ${link}`}>← Messages</Link>
      <header>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-outfit text-2xl font-black text-[#041635]">{name}</h1>
          <span className={`${pill} bg-slate-100 text-slate-700`}>{STATUS_LABEL[profile.status as EngineerStatus] ?? profile.status}</span>
          {conversation?.urgent && <span className={`${pill} bg-rose-50 text-rose-700`}>Urgent</span>}
        </div>
        <p className="mt-1 text-sm text-slate-600">
          {job ? <>About <Link href={`/admin/field-services/jobs/${job.id}`} className={link}>{jobReference(job.number)}, {job.title}</Link></> : "General conversation, not about one job"} · <Link href={`/admin/field-services/${profile.id}`} className={link}>Engineer&apos;s record</Link>
        </p>
      </header>
      {!fieldServicesEnabled() && (
        <p role="status" className="max-w-3xl rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold leading-relaxed text-amber-900">
          Field services is switched off, so engineers cannot open the app. A message you send now waits there, and its email goes out once it is switched on.
        </p>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_20rem]">
        <section className={`${card} space-y-4`} aria-label="Conversation">
          {thread.more && <Link href={`${here}${jobId ? "&" : "?"}before=${messages[0].id}`} className={`text-sm ${link}`}>Show earlier messages</Link>}
          {messages.length === 0 ? (
            <p className="text-sm text-slate-600">No messages yet.</p>
          ) : (
            <ol role="log" aria-label={`Messages with ${name}`} className="space-y-3">
              {messages.map((m) => (
                <li key={m.id} className={`max-w-[85%] rounded-2xl p-4 text-sm ${m.fromStaff ? "ml-auto bg-sky-50" : "mr-auto bg-slate-100"}`}>
                  <p className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <strong className="text-[#041635]">{m.author ?? name}</strong> {when(m.createdAt)}
                    {m.urgent && <span className={`${pill} bg-rose-50 text-rose-700`}>Urgent</span>}
                    {m.fromStaff && <span>{m.readAt ? `Read ${when(m.readAt)}` : "Not read yet"}</span>}
                  </p>
                  <p className="mt-1 whitespace-pre-line break-words leading-relaxed text-slate-800">{m.body}</p>
                </li>
              ))}
            </ol>
          )}
          {!thread.earlier && conversation?.waitingSince && newest && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <p className="text-sm text-slate-600">Waiting for a reply since {when(conversation.waitingSince)}.</p>
              <NoReplyNeeded key={conversation.id} conversationId={conversation.id} lastSeenId={newest.id} className={secondaryButton} errorClass={ERROR} />
            </div>
          )}
          <div className="border-t border-slate-100 pt-4">
            {thread.earlier ? (
              <Link href={here} className={`text-sm ${link}`}>Back to the newest messages</Link>
            ) : thread.closed ? (
              <p className="text-sm leading-relaxed text-slate-600">
                {thread.closed}
                {job && profile.User.active && <> <Link href={staffThreadPath(profileId, null)} className={link}>General conversation</Link></>}
              </p>
            ) : (
              <MessageBox
                key={here}
                side="staff"
                about={{ profileId, jobId }}
                label={`Message to ${name}`}
                hint={`They see it as from CYVRIX, without your name, and are emailed that there is a message. It cannot be changed or deleted afterwards.${job && !holds ? " They do not have this job, so do not say who the customer is or where the site is." : ""}`}
                look={LOOK}
              />
            )}
          </div>
        </section>
        <aside className={`${card} space-y-3 text-sm`}>
          <h2 className="font-outfit text-lg font-black text-[#041635]">Other conversations</h2>
          <ul className="space-y-2">
            {jobId && !others.some((o) => o.jobId === null) && <li><Link href={staffThreadPath(profileId, null)} className={link}>General</Link></li>}
            {others.map((o) => (
              <li key={o.id}>
                <Link href={staffThreadPath(profileId, o.jobId)} className={link}>{o.Job ? `${jobReference(o.Job.number)}, ${o.Job.title}` : "General"}</Link>
                {o.waitingSince && <span className="text-slate-600"> (waiting for a reply)</span>}
              </li>
            ))}
          </ul>
          {!jobId && others.length === 0 && <p className="text-slate-600">None about a job yet.</p>}
        </aside>
      </div>
    </div>
  );
}
