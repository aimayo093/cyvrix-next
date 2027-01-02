# Self-hosted ClamAV scanner (CYVRIX)

This stack runs a dedicated ClamAV daemon and a tiny authenticated HTTP wrapper
on the Contabo worker VPS used by Editoraire (`169.58.243.190`, EU/France). It is
independent of the Editoraire worker stack and its ClamAV container.

## Components

- `clamav`: official `clamav/clamav:1.4` image, signatures refreshed automatically by freshclam. No published ports.
- `scanner`: Node HTTP wrapper (port 3311 on the private Compose network).
  - `GET /health` → `{ "ok": true }` when clamd answers PING.
  - `POST /scan` with `X-API-Key` and `Content-Type: application/octet-stream`, raw file bytes (max 10MB; the app accepts at most 5MB).
  - Streams the bytes to clamd using `INSTREAM`; no file is written to disk by the wrapper and nothing about the file is logged.
  - Returns `200 { "clean": true }` or `200 { "clean": false, "detail": "..." }`.
- `caddy`: TLS termination for the scanner hostname; exposes only `/scan` and `/health`.

## VPS setup

Prerequisites: Docker + Compose plugin, SSH as `deploy`, UFW open for `80/tcp`
and `443/tcp` (Caddy needs port 80 for Let's Encrypt HTTP-01 validation and
port 443 for the API).

```bash
# On the VPS:
sudo mkdir -p /opt/cyvrix-scanner
sudo chown deploy:deploy /opt/cyvrix-scanner
# copy the files in this folder to /opt/cyvrix-scanner
cd /opt/cyvrix-scanner
umask 077
cat > scanner.env <<EOF
SCANNER_HOSTNAME=scanner.example.com
SCANNER_API_KEY=<long-random-token>
EOF
docker compose --env-file scanner.env up -d --build
```

The first start downloads ClamAV signatures, which takes a few minutes. Check:

```bash
docker compose --env-file scanner.env ps
curl -fsS https://<SCANNER_HOSTNAME>/health
curl -fsS -H "X-API-Key: <token>" -H "Content-Type: application/octet-stream" --data-binary @clean.pdf https://<SCANNER_HOSTNAME>/scan
```

Never commit `scanner.env` or print the API key. Rotate it by updating the file
and the Vercel `MALWARE_SCAN_API_KEY`, then recreating the scanner container.

## App configuration (Vercel Production)

- `MALWARE_SCAN_URL=https://<SCANNER_HOSTNAME>/scan`
- `MALWARE_SCAN_API_KEY=<same token, marked Sensitive>`

The app accepts only an HTTPS scanner URL and refuses redirects. Any scanner
failure rejects the upload (fail closed).
