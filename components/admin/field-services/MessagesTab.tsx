import Link from "next/link";
import { ThreadWatch } from "@/components/field-services/MessageBox";
import { card, field, label, pill, primaryButton, when } from "@/components/admin/procurement/ui";
import { jobReference } from "@/lib/field-services/jobs-core";
import { staffConversations } from "@/lib/field-services/messages";
import { staffThreadPath } from "@/lib/field-services/messages-core";

/** Conversations with engineers. Opens on the ones waiting for us. */
export async function Messages({ view, q }: { view?: string; q?: string }) {
  const search = (q ?? "").trim().slice(0, 80);
  // Someone searching is looking for any conversation, not only one that waits.
  const shown = view === "all" || (view !== "waiting" && search) ? "all" : "waiting";
  const rows = await staffConversations(shown, search);
  return (
    <section className="space-y-4">
      <ThreadWatch side="list" />
      <p className="max-w-3xl text-sm text-slate-600">
        What engineers have written to us, and our replies. A conversation waits here until someone replies or presses &ldquo;No reply needed&rdquo;; opening it is not enough. To start one, open the engineer, or the job.
      </p>
      <form className="flex flex-wrap items-end gap-3" role="search">
        <input type="hidden" name="tab" value="messages" />
        <div className="space-y-1">
          <label htmlFor="view" className={label}>Show</label>
          <select id="view" name="view" defaultValue={shown} key={shown} className={`${field} min-w-56`}>
            <option value="waiting">Waiting for a reply</option>
            <option value="all">All conversations</option>
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="q" className={label}>Engineer, job or words in a message</label>
          <input id="q" name="q" defaultValue={search} className={`${field} min-w-72`} />
        </div>
        <button type="submit" className={primaryButton}>Show</button>
      </form>
      {rows.length === 0 ? (
        <p className={`${card} text-sm text-slate-600`}>{search ? "No conversations match." : shown === "waiting" ? "Nobody is waiting for a reply." : "No messages yet."}</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
          {rows.map((c) => (
            <li key={c.id} className="p-5 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                {c.Profile ? (
                  <Link href={staffThreadPath(c.Profile.id, c.jobId)} className="font-bold text-[#0f5aab] hover:underline">{c.Profile.User.name ?? c.Profile.User.email}</Link>
                ) : c.jobId ? (
                  <Link href={`/admin/field-services/jobs/${c.jobId}`} className="font-bold text-[#0f5aab] hover:underline">{c.engineerName} (account deleted)</Link>
                ) : (
                  <span className="font-bold text-slate-700">{c.engineerName} (account deleted)</span>
                )}
                <span className="text-slate-600">{c.Job ? `${jobReference(c.Job.number)}, ${c.Job.title}` : "General"}</span>
                {c.urgent && <span className={`${pill} bg-rose-50 text-rose-700`}>Urgent</span>}
                {c._count.Message > 0 && <span className={`${pill} bg-sky-50 text-sky-800`}>{c._count.Message} unread</span>}
              </div>
              {c.Message[0] && <p className="mt-1 line-clamp-2 max-w-3xl break-words text-slate-700">{c.Message[0].fromStaff ? "Us: " : ""}{c.Message[0].body}</p>}
              <p className="mt-1 text-xs text-slate-500">{c.waitingSince ? `Waiting since ${when(c.waitingSince)}` : `Last message ${when(c.lastMessageAt)}`}</p>
            </li>
          ))}
        </ul>
      )}
      {rows.length === 200 && <p className="text-sm text-slate-500">Showing the first 200. Search to find others.</p>}
    </section>
  );
}
