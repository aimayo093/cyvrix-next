import * as React from "react";
import Link from "next/link";
import { ThreadWatch } from "@/components/field-services/MessageBox";
import { AppLoading, cardClass, focusClass, secondaryClass, Tag } from "@/components/engineer/ui";
import { jobReference, jobWhen } from "@/lib/field-services/jobs-core";
import { myConversations } from "@/lib/field-services/messages";
import { threadPath } from "@/lib/field-services/messages-core";
import { requireEngineer } from "@/lib/field-services/session";

export const metadata = { title: "Messages" };

export default function MessagesPage() {
  return (
    <React.Suspense fallback={<AppLoading />}>
      <Content />
    </React.Suspense>
  );
}

async function Content() {
  const { profile } = await requireEngineer();
  const all = await myConversations(profile);
  const general = all.find((c) => c.jobId === null);
  const aboutJobs = all.filter((c) => c.jobId !== null);
  return (
    <div className="space-y-4">
      <ThreadWatch side="list" />
      <h1 className="text-2xl font-bold">Messages</h1>
      <section className={cardClass} aria-labelledby="general">
        <h2 id="general" className="text-lg font-bold">General</h2>
        <ul className="mt-1">
          <Row path={threadPath(null)} title="CYVRIX" last={general?.Message[0]} at={general?.lastMessageAt} unread={general?._count.Message ?? 0} empty="Ask us anything that is not about one job." />
        </ul>
      </section>
      <section className={cardClass} aria-labelledby="about-jobs">
        <h2 id="about-jobs" className="text-lg font-bold">About your jobs</h2>
        {aboutJobs.length === 0 ? (
          <p className="mt-1 text-base leading-relaxed text-slate-300">To ask about a job, open it and press <strong>Message us about this job</strong>.</p>
        ) : (
          <ul className="mt-1 divide-y divide-white/10">
            {aboutJobs.map((c) => c.Job && <Row key={c.id} path={threadPath(c.jobId)} title={c.Job.title} reference={jobReference(c.Job.number)} last={c.Message[0]} at={c.lastMessageAt} unread={c._count.Message} />)}
          </ul>
        )}
      </section>
      <section className={`${cardClass} space-y-3`}>
        <h2 className="text-lg font-bold">Answers to common questions</h2>
        <p className="text-base leading-relaxed text-slate-300">Pay, passwords, changing your details and installing the app.</p>
        <Link href="/engineer-app/support" className={secondaryClass}>Open support</Link>
      </section>
    </div>
  );
}

type RowProps = { path: string; title: string; reference?: string; last?: { body: string; fromStaff: boolean }; at?: Date; unread: number; empty?: string };

function Row({ path, title, reference, last, at, unread, empty }: RowProps) {
  return (
    <li>
      <Link href={path} className={`block rounded-xl py-3 ${focusClass}`}>
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0 break-words text-base font-bold">{title}</span>
          {unread > 0 && <Tag tone="wait">{unread} new</Tag>}
        </span>
        <span className={`mt-1 line-clamp-2 break-words text-base leading-relaxed ${unread ? "text-white" : "text-slate-300"}`}>{last ? `${last.fromStaff ? "" : "You: "}${last.body}` : empty}</span>
        {(reference || at) && <span className="mt-1 block text-sm text-slate-300">{[reference, at && last && jobWhen(at)].filter(Boolean).join(" · ")}</span>}
      </Link>
    </li>
  );
}
