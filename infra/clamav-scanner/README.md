# Self-hosted ClamAV scanner (CYVRIX)

This stack runs a dedicated ClamAV daemon and a tiny authenticated HTTP wrapper
on the Contabo worker VPS used by Editoraire (`169.58.243.190`, EU/France). It is
independent of the Editoraire worker stack and its ClamAV container.

## Components

- `clamav`: official `clamav/clamav:1.4` image (pinned by digest), signatures refreshed automatically by freshclam. No published ports.
- `scanner`: Node HTTP wrapper (port 3311 on the private Compose network).
  - `GET /health` → `{ "ok": true }` when clamd answers PING.
  - `POST /scan` with `X-API-Key` and `Content-Type: application/octet-stream`, raw file bytes (max 6MB; the app accepts at most 5MB).
  - Streams the bytes to clamd using `INSTREAM`; no file is written to disk by the wrapper and nothing about the file is logged.
  - Caps concurrent scans at 4 and buffers at most 6MB per scan, bounding memory use under parallel requests.
  - Returns `200 { "clean": true }` or `200 { "clean": false, "detail": "..." }`.
- `caddy`: TLS termination for the scanner hostname; exposes only `/scan` and `/health`.

## VPS setup

Prerequisites:

- Docker + Compose plugin, SSH as `deploy`.
- UFW open for `80/tcp` and `443/tcp` (Caddy needs port 80 for Let's Encrypt
  HTTP-01 validation and port 443 for the API).
- **DNS:** `SCANNER_HOSTNAME` must be a hostname whose A record points to the
  VPS public IP (`169.58.243.190`) before Caddy starts, otherwise Let's Encrypt
  validation fails and the scanner never gets a certificate. The current
  deployment uses `169-58-243-190.sslip.io`, which resolves to that IP via
  sslip.io; move to `scanner.cyvrix.co.uk` once that A record exists.

```bash
# On the VPS:
sudo mkdir -p /opt/cyvrix-scanner
sudo chown deploy:deploy /opt/cyvrix-scanner
# copy the files in this folder to /opt/cyvrix-scanner
cd /opt/cyvrix-scanner
umask 077
cat > scanner.env <<EOF
SCANNER_HOSTNAME=169-58-243-190.sslip.io
SCANNER_API_KEY=<long-random-token>
EOF
docker compose --env-file scanner.env up -d --build
```

The first start downloads ClamAV signatures, which takes a few minutes. Check:

```bash
set -a
. ./scanner.env
set +a
curl -fsS "https://${SCANNER_HOSTNAME}/health"
curl -fsS -H "X-API-Key: ${SCANNER_API_KEY}" -H "Content-Type: application/octet-stream" --data-binary @clean.pdf "https://${SCANNER_HOSTNAME}/scan"
```

Never commit `scanner.env` or print the API key. Rotate it by updating the file
and the Vercel `MALWARE_SCAN_API_KEY`, then recreating the scanner container.

## App configuration (Vercel Production)

- `MALWARE_SCAN_URL=https://<SCANNER_HOSTNAME>/scan` (must be one of the approved
  hosts in `lib/document-scan.ts`: `169-58-243-190.sslip.io` or
  `scanner.cyvrix.co.uk`)
- `MALWARE_SCAN_API_KEY=<same token, marked Sensitive>`

The app accepts only an HTTPS `/scan` URL on an approved scanner host, refuses
redirects, and rejects any scanner failure (fail closed).
