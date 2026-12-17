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
 * It also shows notifications, if the engineer turned them on. Their words come
 * from lib/field-services/push-core.ts and hold nothing private.
 *
 * Change VERSION when this file or offline.html changes.
 */
const VERSION = "2026-12-17.1";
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

/** Only ever a page of this app, whatever the message says. */
function appPath(path) {
  if (typeof path !== "string" || !URL.canParse(path, self.location.origin)) return "/engineer-app";
  // Resolved first, so "/engineer-app/../admin" is seen for what it is.
  const { origin, pathname } = new URL(path, self.location.origin);
  return origin === self.location.origin && (pathname === "/engineer-app" || pathname.startsWith("/engineer-app/")) ? pathname : "/engineer-app";
}

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data?.json() ?? {};
  } catch {
    // Unreadable. Something must still be shown, or the browser takes the permission away.
  }
  event.waitUntil(
    self.registration.showNotification(String(message.title || "Cyvrix Engineer"), {
      body: String(message.body || "There is something new in the app."),
      icon: ICON,
      data: { path: appPath(message.path) },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(appPath(event.notification.data?.path), self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
      // Never moves a page that is already open elsewhere in the app: a report may be half written there.
      const there = open.find((client) => client.url === url);
      return there ? there.focus() : self.clients.openWindow(url);
    })
  );
});
