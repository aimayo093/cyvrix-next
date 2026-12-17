"use client";

import * as React from "react";
import { hintClass, labelClass, secondaryClass } from "./ui";

/** A small finger/mouse signature pad. The PNG is validated again on the server. */
export function SignaturePad({ disabled }: { disabled?: boolean }) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const drawing = React.useRef(false);
  const last = React.useRef<{ x: number; y: number } | null>(null);
  const [signature, setSignature] = React.useState("");

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * canvas.width, y: ((e.clientY - rect.top) / rect.height) * canvas.height };
  };
  const start = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    e.preventDefault();
    const canvas = canvasRef.current!;
    canvas.setPointerCapture?.(e.pointerId);
    drawing.current = true;
    const p = point(e);
    last.current = p;
    const ctx = canvas.getContext("2d")!;
    ctx.strokeStyle = "#ffffff";
    ctx.fillStyle = "#0a1322";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.5, 0, Math.PI * 2);
    ctx.fill();
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || disabled) return;
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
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
      ctx.fillStyle = "#0a1322";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    setSignature("");
  };
  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#0a1322";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }, []);

  return (
    <div className="space-y-2">
      <p className={labelClass}>Customer signature (optional)</p>
      <p id="signature-hint" className={hintClass}>Ask the person who agreed the work to sign with a finger or mouse. Do not ask them to sign if they do not agree. Leave blank if they prefer not to sign.</p>
      <canvas
        ref={canvasRef}
        width={600}
        height={180}
        aria-label="Customer signature pad"
        aria-describedby="signature-hint"
        role="img"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onPointerLeave={end}
        className="h-32 w-full touch-none rounded-xl border border-white/20 bg-[#0a1322]"
      />
      <input type="hidden" name="signaturePng" value={signature} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={clear} disabled={disabled || !signature} className={`${secondaryClass} min-h-10 px-4 py-2 text-sm disabled:opacity-50`}>Clear signature</button>
        <span className="text-sm text-slate-300">{signature ? "Signature captured. It will be saved with this report version." : "No signature captured."}</span>
      </div>
    </div>
  );
}
