/*
 * Service worker for Cyvrix Engineer. Scope: /engineer-app only, so it never
 * touches the public site, the client portal or the admin.
 *
 * It stores exactly two files, both the same for everyone: the offline page and
 * the icon it shows. It answers requests to open an app page, and for that icon,
 * and only uses the stored files when the network fails. Every page, form and API
 * response goes straight to the network and is never stored, because they hold
 * personal details (docs/field-services/01-assessment.md). Nothing is ever
 * reported as sent or saved by this file.
 *
 * Change VERSION when this file or offline.html changes.
 */
const VERSION = "2026-12-16.2";
const CACHE = `cyvrix-engineer-${VERSION}`;
const OFFLINE = "/engineer-app/offline.html";
const ICON = "/engineer-app/icon-192.png";

self.addEventListener("install", (event) => {
  // A new version waits until the engineer chooses to update.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([OFFLINE, ICON].map((url) => new Request(url, { cache: "reload", credentials: "omit" })))));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("cyvrix-engineer-") && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const { pathname } = new URL(request.url);
  // The scope also matches a path that merely starts the same, such as /engineer-apples.
  if (pathname !== "/engineer-app" && !pathname.startsWith("/engineer-app/")) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => (await caches.match(OFFLINE)) ?? Response.error()));
    return;
  }
  // The offline page's icon, when there is no connection to fetch it with.
  if (pathname === ICON) {
    event.respondWith(fetch(request).catch(async () => (await caches.match(ICON)) ?? Response.error()));
  }
});
