/**
 * Verifies that lib/document-scan.ts rejects what it claims to reject.
 *
 * Run with: npm run test:scan
 *
 * These are the checks that stand between an anonymous CV upload and a member
 * of staff opening the file, so a regression here is a security regression.
 */
import { inspectDocument, MAX_DOCUMENT_BYTES } from "../lib/document-scan-checks";
import { malwareScannerConfigured, scanDocument, scanServiceResult } from "../lib/document-scan";

type ZipEntry = { name: string; compressed?: number; uncompressed?: number };

const zip = (entries: ZipEntry[]) => {
  // Minimal ZIP with central-directory entries only (enough for the entry reader).
  const chunks = [Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0, 0, 0, 0, 0])];
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8");
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt32LE(e.compressed ?? 100, 20);
    head.writeUInt32LE(e.uncompressed ?? 200, 24);
    head.writeUInt16LE(name.length, 28);
    head.writeUInt16LE(0, 30);
    head.writeUInt16LE(0, 32);
    chunks.push(head, name);
  }
  return Buffer.concat(chunks);
};

const cases = [
  { name: "clean PDF", file: "cv.pdf", buf: Buffer.from("%PDF-1.7\nplain cv content\n%%EOF"), expect: true },
  { name: "PDF with JavaScript", file: "cv.pdf", buf: Buffer.from("%PDF-1.7\n/JavaScript (evil)\n%%EOF"), expect: false },
  { name: "PDF with OpenAction", file: "cv.pdf", buf: Buffer.from("%PDF-1.7\n/OpenAction 1 0 R\n%%EOF"), expect: false },
  { name: "PDF with Launch action", file: "cv.pdf", buf: Buffer.from("%PDF-1.7\n/Launch /F (cmd.exe)\n%%EOF"), expect: false },
  { name: "PDF with embedded file", file: "cv.pdf", buf: Buffer.from("%PDF-1.7\n/EmbeddedFile\n%%EOF"), expect: false },
  { name: "clean docx", file: "cv.docx", buf: zip([{ name: "word/document.xml" }, { name: "[Content_Types].xml" }]), expect: true },
  { name: "docx with macros", file: "cv.docx", buf: zip([{ name: "word/vbaProject.bin" }]), expect: false },
  { name: "docx with path traversal", file: "cv.docx", buf: zip([{ name: "../../etc/passwd" }]), expect: false },
  { name: "docx with embedded object", file: "cv.docx", buf: zip([{ name: "word/embeddings/oleObject1.bin" }]), expect: false },
  { name: "zip bomb ratio", file: "cv.docx", buf: zip([{ name: "word/document.xml", compressed: 100, uncompressed: 90000 }]), expect: false },
  { name: "windows executable", file: "cv.pdf", buf: Buffer.from("MZ\x90\x00this is a PE"), expect: false },
  { name: "linux executable", file: "cv.pdf", buf: Buffer.from("\x7fELF\x02\x01\x01"), expect: false },
  { name: "shell script", file: "cv.txt", buf: Buffer.from("#!/bin/sh\nrm -rf /"), expect: false },
  { name: "legacy .doc", file: "cv.doc", buf: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]), expect: false },
  { name: "plain text CV", file: "cv.txt", buf: Buffer.from("Paul Iyangbe\nExperience: ...\n"), expect: true },
  { name: "text with NUL bytes", file: "cv.txt", buf: Buffer.from("hello\x00\x01binary"), expect: false },
  { name: "unrecognised type", file: "cv.pdf", buf: Buffer.from("GIF89a not a document"), expect: false },
  { name: "empty file", file: "cv.pdf", buf: Buffer.alloc(0), expect: false },
  { name: "oversize file", file: "cv.pdf", buf: Buffer.concat([Buffer.from("%PDF-1.7"), Buffer.alloc(MAX_DOCUMENT_BYTES + 1)]), expect: false },
];

let pass = 0, fail = 0;
for (const c of cases) {
  const r = inspectDocument(c.buf, c.file);
  const v = { accepted: r.reasons.length === 0, kind: r.kind, reasons: r.reasons };
  const ok = v.accepted === c.expect;
  if (ok) pass++; else fail++;
  console.log(
    `${ok ? "  PASS" : "  FAIL"}  ${c.name.padEnd(26)} accepted=${String(v.accepted).padEnd(5)} ` +
    `kind=${String(v.kind ?? "-").padEnd(5)} ${v.reasons[0] ? "| " + v.reasons[0].slice(0, 58) : ""}`
  );
}

console.log("\n  External malware scanner (self-hosted ClamAV wrapper)");
{
  const cleanPdf = Buffer.from("%PDF-1.7\nplain cv content\n%%EOF");
  const endpoint = "https://scanner.cyvrix.co.uk/scan";
  const realFetch = globalThis.fetch;
  const oldUrl = process.env.MALWARE_SCAN_URL;
  const oldKey = process.env.MALWARE_SCAN_API_KEY;
  const realTimeout = AbortSignal.timeout;
  const setEnv = (url?: string, key?: string) => {
    if (url === undefined) delete process.env.MALWARE_SCAN_URL;
    else process.env.MALWARE_SCAN_URL = url;
    if (key === undefined) delete process.env.MALWARE_SCAN_API_KEY;
    else process.env.MALWARE_SCAN_API_KEY = key;
  };
  const check = (name: string, actual: unknown, expected: unknown) => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if (ok) pass++; else fail++;
    console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
  };
  const calls: { url: unknown; init: RequestInit }[] = [];
  const stub = (handler: (url: unknown, init: RequestInit) => Response | Promise<Response>) => {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const requestInit = init ?? {};
      calls.push({ url: input, init: requestInit });
      return handler(input, requestInit);
    }) as typeof fetch;
  };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  try {
    setEnv(undefined, undefined);
    const unconfigured = await scanDocument({ buffer: cleanPdf, filename: "cv.pdf" });
    check("without scanner, structural checks still accept and say unscanned", [
      malwareScannerConfigured(), unconfigured.accepted, unconfigured.externallyScanned,
      unconfigured.notes.includes("No external anti-malware engine is configured; only structural checks were applied."),
    ], [false, true, false, true]);

    setEnv("   ", "  ");
    check("blank scanner settings count as unconfigured", malwareScannerConfigured(), false);

    setEnv("http://scanner.cyvrix.co.uk/scan", "test-key");
    check("plain HTTP scanner endpoint is ignored", malwareScannerConfigured(), false);
    setEnv("https://scanner.cyvrix.co.uk/not-scan", "test-key");
    check("non-/scan path is ignored", malwareScannerConfigured(), false);
    setEnv("https://scanner.cyvrix.co.uk/scan?x=1", "test-key");
    check("scanner query strings are ignored", malwareScannerConfigured(), false);
    setEnv("https://evil.example/scan", "test-key");
    check("unapproved scanner host is ignored", malwareScannerConfigured(), false);
    setEnv("https://169-58-243-190.sslip.io/scan", "test-key");
    check("deployed sslip scanner host is accepted", malwareScannerConfigured(), true);

    setEnv("https://evil.example/scan", "test-key");
    calls.length = 0;
    stub(() => { throw new Error("unapproved scanner endpoint should not be called"); });
    const unapproved = await scanDocument({ buffer: cleanPdf, filename: "cv.pdf" });
    check("unapproved scanner endpoint is never requested", [
      unapproved.accepted, unapproved.externallyScanned, calls.length,
    ], [true, false, 0]);

    setEnv(endpoint, "test-key");
    calls.length = 0;
    stub(() => json({ clean: true }));
    const clean = await scanDocument({ buffer: cleanPdf, filename: "CV – Zoë (final).pdf" });
    const request = calls[0];
    const headers = new Headers(request.init.headers);
    const sent = request.init.body instanceof Uint8Array ? Buffer.from(request.init.body) : null;
    check("calls ClamAV wrapper with raw bytes, API key and redirects refused", [
      String(request.url), request.init.method, headers.get("X-API-Key"), headers.get("Authorization"),
      headers.get("Content-Type"), request.init.redirect, sent?.equals(cleanPdf) ?? false,
    ], [endpoint, "POST", "test-key", null, "application/octet-stream", "error", true]);
    check("clean result is accepted and externally scanned", [clean.accepted, clean.externallyScanned, clean.reasons], [true, true, []]);

    calls.length = 0;
    stub(() => { throw new Error("external scanner should not be called"); });
    const rejectedPdf = Buffer.from("%PDF-1.7\n/JavaScript (evil)\n%%EOF");
    const structurallyRejected = await scanDocument({ buffer: rejectedPdf, filename: "evil.pdf" });
    check("structurally rejected file is not sent to external scanner", [
      structurallyRejected.accepted, structurallyRejected.externallyScanned,
      structurallyRejected.reasons[0], calls.length,
    ], [false, false, "The PDF contains embedded JavaScript.", 0]);

    stub(() => json({ clean: false, detail: "The scanning service detected: Eicar-Test-Signature." }));
    const threat = await scanDocument({ buffer: cleanPdf, filename: "cv.pdf" });
    check("threat result is rejected with its detail", [threat.accepted, threat.externallyScanned, threat.reasons], [false, true, ["The scanning service detected: Eicar-Test-Signature."]]);

    stub(() => json({ clean: "yes" }));
    const pending = await scanDocument({ buffer: cleanPdf, filename: "cv.pdf" });
    check("unexpected clean value is rejected", [pending.accepted, pending.reasons], [false, ["The scanning service returned an unrecognised result."]]);

    stub(() => new Response("not json", { status: 200 }));
    const malformed = await scanDocument({ buffer: cleanPdf, filename: "cv.pdf" });
    check("malformed scanner response is rejected", [malformed.accepted, malformed.reasons], [false, ["The scanning service returned an unrecognised result."]]);

    stub(() => json({ clean: false }));
    const threatNoDetail = await scanDocument({ buffer: cleanPdf, filename: "cv.pdf" });
    check("threat without a detail is still rejected", [threatNoDetail.accepted, threatNoDetail.reasons], [false, ["The file was rejected by the scanning service."]]);

    stub(() => new Response("error", { status: 413 }));
    const tooLarge = await scanDocument({ buffer: cleanPdf, filename: "cv.pdf" });
    check("scanner size rejection is reported", [tooLarge.accepted, tooLarge.reasons], [false, ["The file is too large for the scanning service."]]);

    stub(() => new Response("busy", { status: 429 }));
    const busy = await scanDocument({ buffer: cleanPdf, filename: "cv.pdf" });
    check("scanner rate limit is reported and rejected", [busy.accepted, busy.reasons], [false, ["The scanning service is busy. Try again."]]);

    stub(() => new Response("error", { status: 500 }));
    const failed = await scanDocument({ buffer: cleanPdf, filename: "cv.pdf" });
    check("scanner HTTP failure is rejected", [failed.accepted, failed.externallyScanned, failed.reasons], [false, true, ["The scanning service could not verify this file."]]);

    stub(() => Promise.reject(new Error("offline")));
    const offline = await scanDocument({ buffer: cleanPdf, filename: "cv.pdf" });
    check("unreachable scanner is rejected", [offline.accepted, offline.reasons], [false, ["The scanning service was unavailable."]]);

    const controller = new AbortController();
    AbortSignal.timeout = (() => controller.signal) as typeof AbortSignal.timeout;
    stub((_url, init) => new Promise<Response>((_resolve, reject) => {
      const signal = init.signal;
      if (!signal) { reject(new Error("no abort signal")); return; }
      signal.addEventListener("abort", () => reject(signal.reason ?? new Error("aborted")), { once: true });
    }));
    const pendingScan = scanDocument({ buffer: cleanPdf, filename: "cv.pdf" });
    controller.abort(new DOMException("The operation timed out.", "TimeoutError"));
    const timedOut = await pendingScan;
    check("scanner timeout/abort is rejected as unavailable", [timedOut.accepted, timedOut.reasons], [false, ["The scanning service was unavailable."]]);

    check("parser refuses anything but an explicit clean result", [
      scanServiceResult({ clean: true }),
      scanServiceResult({ clean: true, detail: "" }),
      scanServiceResult({ clean: true, detail: "unexpected" }),
      scanServiceResult({ clean: false, detail: "Virus found." }),
      scanServiceResult({ clean: false, detail: "   " }),
      scanServiceResult({ status: "clean" }),
      scanServiceResult(null),
    ], [
      { clean: true, detail: "" },
      { clean: true, detail: "" },
      { clean: false, detail: "The scanning service returned an unrecognised result." },
      { clean: false, detail: "Virus found." },
      { clean: false, detail: "The file was rejected by the scanning service." },
      { clean: false, detail: "The scanning service returned an unrecognised result." },
      { clean: false, detail: "The scanning service returned an unrecognised result." },
    ]);
  } finally {
    globalThis.fetch = realFetch;
    AbortSignal.timeout = realTimeout;
    setEnv(oldUrl, oldKey);
  }
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
