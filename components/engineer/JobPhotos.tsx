"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { removePhotoAction } from "@/lib/field-services/job-actions";
import { MAX_PHOTOS, PHOTO_STAGES, photoStageLabel } from "@/lib/field-services/jobs-core";
import { shrinkPhoto } from "./shrink-photo";
import { cardClass, Field, focusClass, inputClass, primaryClass, secondaryClass } from "./ui";

export type ShownPhoto = { id: string; stage: string; note: string | null; width: number; height: number };
type Waiting = { file: File; stage: string; note: string };

type Sent = { ok: true } | { ok: false; error: string; again: boolean };

async function send(jobId: string, { file, stage, note }: Waiting): Promise<Sent> {
  const photo = await shrinkPhoto(file);
  if (!photo) return { ok: false, error: "That file could not be read as a photo. Use a JPEG or PNG.", again: false };
  const body = new FormData();
  body.set("jobId", jobId);
  body.set("stage", stage);
  body.set("note", note);
  body.set("file", photo, "photo.jpg");
  try {
    const response = await fetch("/api/engineer/photos", { method: "POST", body, signal: AbortSignal.timeout(90_000) });
    if (response.ok) return { ok: true };
    const answer = (await response.json().catch(() => null)) as { error?: string } | null;
    return { ok: false, error: answer?.error ?? "The photo could not be sent.", again: response.status >= 500 || response.status === 429 || response.status === 401 };
  } catch {
    return { ok: false, error: "We could not tell whether that was sent. Check your connection, then try again.", again: true };
  }
}

/** Adds photos to a job, and shows the ones that will go with the next report. */
export function JobPhotos({ jobId, photos, onBusy, locked = false }: { jobId: string; photos: ShownPhoto[]; onBusy?: (busy: boolean) => void; /** While the report itself is being sent. */ locked?: boolean }) {
  const router = useRouter();
  const [refreshing, startRefresh] = React.useTransition();
  const [stage, setStage] = React.useState<string>("before");
  const [note, setNote] = React.useState("");
  const [progress, setProgress] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [unsent, setUnsent] = React.useState<Waiting[]>([]);
  const [removing, setRemoving] = React.useState<string | null>(null);
  const picker = React.useRef<HTMLInputElement>(null);
  const busy = progress !== null || removing !== null || locked;
  const room = MAX_PHOTOS - photos.length;

  async function add(list: Waiting[]) {
    const now = list.slice(0, room);
    const left: Waiting[] = [];
    const problems: string[] = list.length > now.length ? [`Only ${MAX_PHOTOS} photos can go with a report, so ${list.length - now.length} ${list.length - now.length === 1 ? "was" : "were"} not added.`] : [];
    setProblem(null);
    setUnsent([]);
    onBusy?.(true);
    let added = 0;
    for (const [i, one] of now.entries()) {
      setProgress(now.length === 1 ? "Sending the photo" : `Sending photo ${i + 1} of ${now.length}`);
      const result = await send(jobId, one);
      if (result.ok) {
        added += 1;
        continue;
      }
      // With several, say which. A phone's own file names are all most people have to go on.
      problems.push(now.length > 1 && !result.again ? `${one.file.name}: ${result.error}` : result.error);
      if (result.again) left.push(one);
    }
    if (added) setNote("");
    setProgress(null);
    setUnsent(left);
    setProblem([...new Set(problems)].join(" ") || null);
    onBusy?.(false);
    startRefresh(() => router.refresh());
  }

  async function remove(id: string) {
    setProblem(null);
    setRemoving(id);
    const result = await removePhotoAction(jobId, id).catch(() => ({ error: "That did not work. Check your connection, then try again." }));
    setRemoving(null);
    setProblem(result.error);
    startRefresh(() => router.refresh());
  }

  return (
    <section className={`${cardClass} space-y-4`} aria-labelledby="photos">
      <div>
        <h2 id="photos" className="text-lg font-bold">Photos</h2>
        <p className="mt-1 text-base leading-relaxed text-slate-300">Show the work before and after. They go with your report. Please keep people, passwords and customer information on screens out of the picture. We remove the location your phone stores in a photo.</p>
      </div>

      {photos.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((p) => (
            <li key={p.id} className="space-y-1">
              <Picture photo={p} />
              <button type="button" onClick={() => remove(p.id)} disabled={busy} className={`min-h-11 rounded text-sm font-bold text-[#7ab8f4] underline-offset-4 hover:underline disabled:opacity-60 ${focusClass}`}>
                {removing === p.id ? "Removing" : <>Remove<span className="sr-only"> {caption(p)}</span></>}
              </button>
            </li>
          ))}
        </ul>
      )}

      {room > 0 ? (
        <div className="space-y-4">
          <Field id="photo-stage" label="What the photo shows">
            <select id="photo-stage" value={stage} onChange={(e) => setStage(e.target.value)} disabled={busy} className={inputClass}>
              {Object.entries(PHOTO_STAGES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </Field>
          <Field id="photo-note" label="Note (optional)" hint="For example which cabinet or port.">
            <input id="photo-note" value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} maxLength={200} className={inputClass} aria-describedby="photo-note-hint" />
          </Field>
          <input
            ref={picker}
            type="file"
            accept="image/*"
            multiple
            hidden
            aria-label="Photos"
            onChange={(e) => {
              const chosen = [...(e.target.files ?? [])].map((file) => ({ file, stage, note }));
              // So choosing the same photo again still counts as a change.
              e.target.value = "";
              if (chosen.length) void add(chosen);
            }}
          />
          <button type="button" onClick={() => picker.current?.click()} disabled={busy} className={`${secondaryClass} disabled:opacity-60`}>{progress ?? "Add photos"}</button>
        </div>
      ) : (
        <p className="text-base text-slate-300">That is the most we can take with one report. Remove one to add another.</p>
      )}

      <p role="status" className="sr-only">{progress ?? (refreshing ? "" : `${photos.length} ${photos.length === 1 ? "photo" : "photos"} added`)}</p>
      {problem && (
        <div role="alert" className="space-y-3 rounded-xl border border-rose-400/25 bg-rose-400/10 p-4 text-base font-semibold leading-relaxed text-rose-200">
          <p>{problem}</p>
          {unsent.length > 0 && <button type="button" onClick={() => add(unsent)} disabled={busy} className={primaryClass}>Try {unsent.length === 1 ? "that photo" : `those ${unsent.length} photos`} again</button>}
        </div>
      )}
    </section>
  );
}

const caption = (p: ShownPhoto) => `${photoStageLabel(p.stage)}${p.note ? `: ${p.note}` : ""}`;

export function Picture({ photo }: { photo: ShownPhoto }) {
  return (
    <figure>
      <a href={`/api/engineer/photos/${photo.id}`} target="_blank" rel="noreferrer" className={`block rounded-xl ${focusClass}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- private, checked on every request, and must not pass through the image cache */}
        <img src={`/api/engineer/photos/${photo.id}`} alt={caption(photo)} width={photo.width} height={photo.height} loading="lazy" className="aspect-square w-full rounded-xl bg-white/5 object-cover" />
      </a>
      <figcaption className="mt-1 break-words text-sm text-slate-300">{caption(photo)}</figcaption>
    </figure>
  );
}
