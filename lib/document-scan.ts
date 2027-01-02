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
  /** Whether the self-hosted ClamAV scanner verified the file. */
  externallyScanned: boolean;
};

/**
 * Result parser for the self-hosted ClamAV HTTP wrapper.
 * Anything other than an explicit clean result is rejected. A malformed or
 * unexpected response is never treated as a pass.
 */
export function scanServiceResult(body: unknown): { clean: boolean; detail: string } {
  if (!body || typeof body !== "object") {
    return { clean: false, detail: "The scanning service returned an unrecognised result." };
  }
  const result = body as { clean?: unknown; detail?: unknown };
  if (result.clean === true) {
    if (result.detail === undefined || result.detail === "") return { clean: true, detail: "" };
    return { clean: false, detail: "The scanning service returned an unrecognised result." };
  }
  if (result.clean === false) {
    if (typeof result.detail !== "string" || !result.detail.trim()) {
      return { clean: false, detail: "The file was rejected by the scanning service." };
    }
    return { clean: false, detail: result.detail.trim().slice(0, 250) };
  }
  return { clean: false, detail: "The scanning service returned an unrecognised result." };
}

/** Trusted hosts for the self-hosted ClamAV wrapper (Caddy TLS on the worker VPS). */
const APPROVED_SCANNER_HOSTS = new Set(["169-58-243-190.sslip.io", "scanner.cyvrix.co.uk"]);

/**
 * Only a plain HTTPS /scan endpoint on an approved scanner host is accepted,
 * so documents and the API key are never sent to another host.
 */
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
      !APPROVED_SCANNER_HOSTS.has(url.hostname) ||
      url.pathname !== "/scan" ||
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
 * Calls the self-hosted ClamAV scanner wrapper with the raw file bytes. Returns
 * `null` when no approved scanner endpoint/key is configured, which is reported
 * honestly rather than treated as a clean result.
 */
async function scanWithExternalEngine(
  buffer: Buffer
): Promise<{ clean: boolean; detail: string } | null> {
  const endpoint = approvedScannerEndpoint(process.env.MALWARE_SCAN_URL);
  const apiKey = process.env.MALWARE_SCAN_API_KEY?.trim();
  if (!endpoint || !apiKey) return null;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "X-API-Key": apiKey, "Content-Type": "application/octet-stream", Accept: "application/json" },
      body: new Uint8Array(buffer),
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      if (response.status === 413) return { clean: false, detail: "The file is too large for the scanning service." };
      if (response.status === 429) return { clean: false, detail: "The scanning service is busy. Try again." };
      return { clean: false, detail: "The scanning service could not verify this file." };
    }

    const result = await response.json().catch(() => null);
    return scanServiceResult(result);
  } catch {
    // A scanner that cannot be reached must not be treated as a pass.
    return { clean: false, detail: "The scanning service was unavailable." };
  }
}

/** Whether the self-hosted virus scanner is set up. Without one, files get structural checks only. */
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
    const external = await scanWithExternalEngine(input.buffer);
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
