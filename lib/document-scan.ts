import "server-only";

import {
  inspectDocument,
  type DocumentKind,
} from "@/lib/document-scan-checks";

export { MAX_DOCUMENT_BYTES, ACCEPTED_EXTENSIONS } from "@/lib/document-scan-checks";
export type { DocumentKind } from "@/lib/document-scan-checks";

export type ScanVerdict = {
  accepted: boolean;
  kind?: DocumentKind;
  sha256: string;
  sizeBytes: number;
  reasons: string[];
  notes: string[];
  /** Whether an external anti-malware engine verified the file. */
  externallyScanned: boolean;
};

/**
 * Verisys Antivirus API result parser (Ionx Solutions). The UK-region endpoint
 * is https://gb1.api.av.ionxsolutions.com/v1/malware/scan/file; EU, US and AP
 * regions use the same path on their own host.
 *
 * Anything other than an explicit clean result is rejected. A malformed or
 * unexpected response is never treated as a pass.
 */
export function verisysResult(body: unknown): { clean: boolean; detail: string } {
  if (!body || typeof body !== "object") {
    return { clean: false, detail: "The scanning service returned an unrecognised result." };
  }
  const result = body as { status?: unknown; signals?: unknown };
  if (result.status === "clean") {
    if (result.signals === undefined || (Array.isArray(result.signals) && result.signals.length === 0)) {
      return { clean: true, detail: "" };
    }
    return { clean: false, detail: "The scanning service returned an unrecognised result." };
  }
  const signals = Array.isArray(result.signals)
    ? result.signals.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "")
    : [];
  if (signals.length > 0) {
    return { clean: false, detail: `The scanning service detected: ${signals.slice(0, 3).join(", ")}.` };
  }
  return { clean: false, detail: "The file was rejected by the scanning service." };
}

const APPROVED_SCANNER_HOST = "gb1.api.av.ionxsolutions.com";
const APPROVED_SCANNER_PATH = "/v1/malware/scan/file";

/** Only the approved UK-region Verisys endpoint is accepted, so uploads do not leave the UK. */
function approvedScannerEndpoint(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.hostname !== APPROVED_SCANNER_HOST ||
      url.pathname !== APPROVED_SCANNER_PATH ||
      url.search ||
      url.hash
    ) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Calls the managed malware-scanning API (Verisys Antivirus API, UK region)
 * with the file as multipart/form-data. Returns `null` when no approved engine
 * is configured, which is reported honestly rather than treated as a clean result.
 */
async function scanWithExternalEngine(
  buffer: Buffer,
  filename: string
): Promise<{ clean: boolean; detail: string } | null> {
  const endpoint = approvedScannerEndpoint(process.env.MALWARE_SCAN_URL);
  const apiKey = process.env.MALWARE_SCAN_API_KEY?.trim();
  if (!endpoint || !apiKey) return null;

  try {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(buffer)], { type: "application/octet-stream" }), filename || "document");
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "X-API-Key": apiKey, Accept: "application/json" },
      body: form,
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      if (response.status === 413) return { clean: false, detail: "The file is too large for the scanning service." };
      if (response.status === 429) return { clean: false, detail: "The scanning service is busy. Try again." };
      return { clean: false, detail: "The scanning service could not verify this file." };
    }

    const result = await response.json().catch(() => null);
    return verisysResult(result);
  } catch {
    // A scanner that cannot be reached must not be treated as a pass.
    return { clean: false, detail: "The scanning service was unavailable." };
  }
}

/** Whether the approved UK virus scanner is set up. Without one, files get structural checks only. */
export const malwareScannerConfigured = () =>
  Boolean(approvedScannerEndpoint(process.env.MALWARE_SCAN_URL) && process.env.MALWARE_SCAN_API_KEY?.trim());

/**
 * Scans a document and returns a verdict. The caller must not persist the file
 * unless `accepted` is true.
 */
export async function scanDocument(input: {
  buffer: Buffer;
  filename: string;
}): Promise<ScanVerdict> {
  const structural = inspectDocument(input.buffer, input.filename);
  const reasons = [...structural.reasons];
  const notes = [...structural.notes];

  // Structural failures, including size and emptiness, are fatal; do not spend
  // an external scan on a file that is already rejected.
  if (reasons.length === 0) {
    const external = await scanWithExternalEngine(input.buffer, input.filename);
    if (external && !external.clean) {
      reasons.push(external.detail || "The file was rejected by the scanning service.");
    }
    if (!external) {
      notes.push("No external anti-malware engine is configured; only structural checks were applied.");
    }
    return {
      accepted: reasons.length === 0,
      kind: structural.kind,
      sha256: structural.sha256,
      sizeBytes: structural.sizeBytes,
      reasons: [...new Set(reasons)],
      notes: [...new Set(notes)],
      externallyScanned: external !== null,
    };
  }

  return {
    accepted: false,
    kind: structural.kind,
    sha256: structural.sha256,
    sizeBytes: structural.sizeBytes,
    reasons,
    notes,
    externallyScanned: false,
  };
}
