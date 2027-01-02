/**
 * Self-hosted ClamAV HTTP wrapper for CYVRIX document scanning.
 *
 * Contract used by the Next.js app (lib/document-scan.ts):
 *   POST /scan
 *   X-API-Key: <SCANNER_API_KEY>
 *   Content-Type: application/octet-stream
 *   body: raw file bytes
 *
 *   200 { "clean": true }
 *   200 { "clean": false, "detail": "The scanning service detected: <name>." }
 *   400/401/413/415/503 { "clean": false, "detail": "..." }
 *
 * Files are streamed straight to clamd with the INSTREAM command and are not
 * written to disk by this wrapper. Nothing about a file is logged.
 */
import crypto from "node:crypto";
import http from "node:http";
import net from "node:net";

const PORT = Number(process.env.PORT || 3311);
const API_KEY = (process.env.SCANNER_API_KEY || "").trim();
const CLAMD_HOST = (process.env.CLAMD_HOST || "clamav").trim();
const CLAMD_PORT = Number(process.env.CLAMD_PORT || 3310);
const MAX_BYTES = Number(process.env.MAX_BYTES || 10 * 1024 * 1024);
const CLAMD_TIMEOUT_MS = Number(process.env.CLAMD_TIMEOUT_MS || 15_000);

if (!API_KEY) {
  console.error("SCANNER_API_KEY is required");
  process.exit(1);
}
if (!Number.isInteger(PORT) || PORT <= 0 || PORT > 65535) {
  console.error("PORT is invalid");
  process.exit(1);
}
if (!Number.isFinite(MAX_BYTES) || MAX_BYTES <= 0) {
  console.error("MAX_BYTES is invalid");
  process.exit(1);
}

const keyBuffer = Buffer.from(API_KEY, "utf8");

function authorised(req) {
  const provided = req.headers["x-api-key"];
  if (typeof provided !== "string") return false;
  const candidate = Buffer.from(provided, "utf8");
  if (candidate.length !== keyBuffer.length) return false;
  return crypto.timingSafeEqual(candidate, keyBuffer);
}

function clamdRequest(command, body, timeoutMs = CLAMD_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: CLAMD_HOST, port: CLAMD_PORT });
    const chunks = [];
    let finished = false;
    const finish = (error, value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      socket.destroy();
      finish(new Error("ClamAV timed out"));
    }, timeoutMs);
    socket.on("connect", () => {
      socket.write(`z${command}\0`);
      if (body) {
        const CHUNK = 64 * 1024;
        for (let offset = 0; offset < body.length; offset += CHUNK) {
          const part = body.subarray(offset, Math.min(offset + CHUNK, body.length));
          const length = Buffer.alloc(4);
          length.writeUInt32BE(part.length);
          socket.write(length);
          socket.write(part);
        }
        socket.write(Buffer.alloc(4));
      }
    });
    socket.on("data", (chunk) => chunks.push(chunk));
    socket.on("end", () => finish(null, Buffer.concat(chunks).toString("utf8").replace(/\0+$/, "").trim()));
    socket.on("error", (error) => {
      // clamd can answer (e.g. size limit exceeded) and close while we are still writing.
      if (chunks.length) finish(null, Buffer.concat(chunks).toString("utf8").replace(/\0+$/, "").trim());
      else finish(error);
    });
  });
}

function parseClamdReply(reply) {
  const found = /^stream: (.+) FOUND$/m.exec(reply);
  if (found) return { clean: false, detail: `The scanning service detected: ${found[1].slice(0, 200)}.` };
  if (reply === "stream: OK") return { clean: true };
  throw new Error("Unexpected ClamAV reply");
}

function respond(res, status, payload) {
  if (res.headersSent) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://scanner.invalid");

  if (req.method === "GET" && url.pathname === "/health") {
    clamdRequest("PING", undefined, 5_000)
      .then((reply) => {
        if (reply === "PONG") respond(res, 200, { ok: true });
        else respond(res, 503, { ok: false });
      })
      .catch(() => respond(res, 503, { ok: false }));
    return;
  }

  if (req.method !== "POST" || url.pathname !== "/scan") {
    respond(res, 404, { clean: false, detail: "Not found." });
    return;
  }
  if (!authorised(req)) {
    respond(res, 401, { clean: false, detail: "Unauthorized." });
    return;
  }
  const contentType = (req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (contentType !== "application/octet-stream") {
    respond(res, 415, { clean: false, detail: "Unsupported content type." });
    return;
  }
  const contentLength = Number(req.headers["content-length"] || "");
  if (Number.isFinite(contentLength) && contentLength > MAX_BYTES) {
    respond(res, 413, { clean: false, detail: "The file is too large for the scanning service." });
    req.resume();
    return;
  }

  const chunks = [];
  let size = 0;
  let settled = false;
  req.on("data", (chunk) => {
    if (settled) return;
    size += chunk.length;
    if (size > MAX_BYTES) {
      settled = true;
      chunks.length = 0;
      respond(res, 413, { clean: false, detail: "The file is too large for the scanning service." });
      req.resume();
      return;
    }
    chunks.push(chunk);
  });
  req.on("end", () => {
    if (settled) return;
    if (size === 0) {
      respond(res, 400, { clean: false, detail: "No file was supplied." });
      return;
    }
    clamdRequest("INSTREAM", Buffer.concat(chunks))
      .then((reply) => respond(res, 200, parseClamdReply(reply)))
      .catch(() => respond(res, 503, { clean: false, detail: "The scanning service could not verify this file." }));
  });
  req.on("error", () => {
    if (settled) return;
    settled = true;
    respond(res, 400, { clean: false, detail: "The request could not be read." });
  });
});

server.requestTimeout = 30_000;
server.headersTimeout = 15_000;
server.keepAliveTimeout = 5_000;
server.listen(PORT, "0.0.0.0", () => {
  console.log(`clamav scanner listening on ${PORT}`);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
