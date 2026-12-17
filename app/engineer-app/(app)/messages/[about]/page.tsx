import * as React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MessageBox, ThreadWatch } from "@/components/field-services/MessageBox";
import { AppLoading, cardClass, hintClass, inputClass, labelClass, primaryClass, Tag, textLinkClass } from "@/components/engineer/ui";
import { jobReference, jobWhen } from "@/lib/field-services/jobs-core";
import { threadForEngineer } from "@/lib/field-services/messages";
import { GENERAL, threadPath } from "@/lib/field-services/messages-core";
import { requireEngineer } from "@/lib/field-services/session";

export const metadata = { title: "Conversation" };

type Props = { params: Promise<{ about: string }>; searchParams: Promise<{ before?: string }> };

export default function ConversationPage(props: Props) {
  return (
    <React.Suspense fallback={<AppLoading />}>
      <Content {...props} />
    </React.Suspense>
  );
}

const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

const LOOK = {
  input: inputClass,
  label: labelClass,
  hint: hintClass,
  button: primaryClass,
  error: "rounded-2xl border border-rose-400/25 bg-rose-400/10 p-4 text-base font-semibold leading-relaxed text-rose-200",
  check: "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-white/15 bg-[#0a1322] px-4 py-3 text-base text-slate-200 has-checked:border-[#2691F0]/60 has-focus-visible:ring-2 has-focus-visible:ring-[#2691F0]",
};

async function Content({ params, searchParams }: Props) {
  const { profile } = await requireEngineer();
  const { about } = await params;
  const jobId = about === GENERAL ? null : about;
  if (jobId && !isId(jobId)) notFound();
  const { before } = await searchParams;
  const thread = await threadForEngineer(profile, jobId, typeof before === "string" && isId(before) ? before : undefined);
  if (!thread) notFound();
  const { job, messages } = thread;
  const newest = messages.at(-1);
  const lastOfMine = messages.findLast((m) => !m.fromStaff);
  return (
    <div className="space-y-4">
      <ThreadWatch key={`watch:${about}:${thread.earlier ? before : ""}`} side="engineer" lastSeenId={newest?.id} />
      <Link href="/engineer-app/messages" className={`${textLinkClass} inline-flex min-h-11 items-center text-base`}>Back to messages</Link>
      <header>
        <h1 className="break-words text-2xl font-bold text-balance">{job ? job.title : "Message CYVRIX"}</h1>
        {job && <p className="mt-1 text-base text-slate-300">{jobReference(job.number)} · <Link href={`/engineer-app/jobs/${job.id}`} className={textLinkClass}>Open the job</Link></p>}
      </header>
      {thread.more && <Link href={`${threadPath(jobId)}?before=${messages[0].id}`} className={`${textLinkClass} inline-flex min-h-11 items-center text-base`}>Show earlier messages</Link>}
      {messages.length === 0 ? (
        <p className={`${cardClass} text-base leading-relaxed text-slate-300`}>No messages yet. {job ? "Ask us anything about this job." : "Ask us anything about your application or working with us."}</p>
      ) : (
        <ol role="log" aria-label="Conversation" className="space-y-3">
          {messages.map((m) => (
            <li key={m.id} className={`max-w-[85%] rounded-xl p-4 ${m.fromStaff ? "mr-auto bg-[#17243a]" : "ml-auto bg-[#1b4378]"}`}>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-200">
                <strong>{m.fromStaff ? "CYVRIX" : "You"}</strong> {jobWhen(m.createdAt)}
                {m.urgent && <Tag tone="wait">Urgent</Tag>}
              </p>
              <p className="mt-1 whitespace-pre-line break-words text-base leading-relaxed">{m.body}</p>
              {m.id === lastOfMine?.id && <p className="mt-1 text-sm text-slate-200">{m.readAt ? "Read" : "Sent"}</p>}
            </li>
          ))}
        </ol>
      )}
      {thread.earlier ? (
        <Link href={threadPath(jobId)} className={`${textLinkClass} inline-flex min-h-11 items-center text-base`}>Back to the newest messages</Link>
      ) : thread.open ? (
        <section className={cardClass}>
          <MessageBox
            key={about}
            side="engineer"
            about={{ jobId }}
            label={messages.length ? "Your reply" : "Your message"}
            hint="Someone at CYVRIX reads every message, though not at all hours. In an emergency, call 999 first. Please do not send bank details, passwords or door codes."
            canBeUrgent={thread.urgent}
            look={LOOK}
          />
        </section>
      ) : (
        <p className={`${cardClass} text-base leading-relaxed text-slate-300`}>
          This offer has ended, so this conversation is closed. <Link href={threadPath(null)} className={textLinkClass}>Write to us about something else</Link>.
        </p>
      )}
    </div>
  );
}
