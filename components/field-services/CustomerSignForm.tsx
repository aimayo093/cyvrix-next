"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { submitReportSignatureAction, type CustomerSignState } from "@/lib/field-services/signing-actions";

const START: CustomerSignState = { error: null, ok: false };

/** Public signing surface: name, confirmation and a drawn signature, validated again on the server. */
export function CustomerSignForm({ token }: { token: string }) {
  const router = useRouter();
  const [state, action, pending] = React.useActionState(submitReportSignatureAction, START);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const drawing = React.useRef(false);
  const last = React.useRef<{ x: number; y: number } | null>(null);
  const [signature, setSignature] = React.useState("");
  const [signerName, setSignerName] = React.useState("");

  React.useEffect(() => {
    if (state.ok) router.refresh();
  }, [state.ok, router]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * canvas.width, y: ((e.clientY - rect.top) / rect.height) * canvas.height };
  };
  const start = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pending) return;
    e.preventDefault();
    const canvas = canvasRef.current!;
    canvas.setPointerCapture?.(e.pointerId);
    drawing.current = true;
    const p = point(e);
    last.current = p;
    const ctx = canvas.getContext("2d")!;
    ctx.strokeStyle = "#0f172a";
    ctx.fillStyle = "#0f172a";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.5, 0, Math.PI * 2);
    ctx.fill();
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || pending) return;
    const ctx = canvasRef.current!.getContext("2d")!;
    const p = point(e);
    if (last.current) {
      ctx.beginPath();
      ctx.moveTo(last.current.x, last.current.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    last.current = p;
  };
  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    setSignature(canvasRef.current!.toDataURL("image/png"));
  };
  const clear = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    setSignature("");
  };
  const drawTyped = () => {
    const name = signerName.replace(/[\u0000-\u001f\u007f<>]+/g, " ").replace(/\s+/g, " ").trim();
    const canvas = canvasRef.current;
    if (!canvas || name.length < 2) return;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#0f172a";
    ctx.font = "italic 56px Georgia, serif";
    ctx.textBaseline = "middle";
    const maxWidth = canvas.width - 40;
    ctx.fillText(name.slice(0, 120), 20, canvas.height / 2, maxWidth);
    setSignature(canvas.toDataURL("image/png"));
  };
  React.useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!ctx || !canvas) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }, []);
  const changeName = (value: string) => {
    setSignerName(value);
    if (signature) clear();
  };

  return (
    <form action={action} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="signaturePng" value={signature} />
      <div>
        <h2 className="font-outfit text-xl font-black text-[#041635]">Sign this report</h2>
        <p className="mt-1 text-sm leading-relaxed text-slate-600">By signing you confirm you have read this report version. Your name, signature and the time are stored with the report; the report text stays unchanged.</p>
      </div>
      <div>
        <label htmlFor="signerName" className="block text-sm font-bold text-slate-800">Full name</label>
        <input id="signerName" name="signerName" required minLength={2} maxLength={120} autoComplete="name" disabled={pending} value={signerName} onChange={(e) => changeName(e.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 text-base text-slate-900" />
      </div>
      <div>
        <p className="text-sm font-bold text-slate-800">Signature</p>
        <p id="sign-hint" className="mt-1 text-xs leading-relaxed text-slate-600">Sign with a finger, stylus or mouse. If you cannot draw a signature, use the button below to turn your typed name into a signature image. Do not sign if you do not agree with the report.</p>
        <canvas
          ref={canvasRef}
          width={600}
          height={180}
          aria-label="Customer signature pad"
          aria-describedby="sign-hint"
          role="img"
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onPointerLeave={end}
          className="mt-2 h-36 w-full touch-none rounded-xl border border-slate-300 bg-white"
        />
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <button type="button" onClick={clear} disabled={pending || !signature} className="min-h-10 rounded-lg border border-slate-300 px-4 text-sm font-bold text-slate-700 disabled:opacity-50">Clear signature</button>
          <button type="button" onClick={drawTyped} disabled={pending || signerName.trim().length < 2} className="min-h-10 rounded-lg border border-slate-300 px-4 text-sm font-bold text-slate-700 disabled:opacity-50">Use my typed name as signature</button>
          <span className="text-sm text-slate-600">{signature ? "Signature captured." : "No signature drawn yet."}</span>
        </div>
      </div>
      <label className="flex items-start gap-3 text-sm leading-relaxed text-slate-700">
        <input type="checkbox" name="agree" required disabled={pending} className="mt-1 h-5 w-5 shrink-0 accent-[#1678CC]" />
        I have read this report and I agree to sign it. I understand this is a drawn signature recorded by CYVRIX, not a verified digital certificate.
      </label>
      {state.error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm font-semibold text-rose-800">{state.error}</p>}
      {state.ok && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">Thank you. Your signature has been recorded.</p>}
      <button type="submit" disabled={pending} className="min-h-12 w-full rounded-xl bg-[#041635] px-5 text-base font-bold text-white disabled:opacity-50">
        {pending ? "Recording signature..." : "Sign report"}
      </button>
    </form>
  );
}
