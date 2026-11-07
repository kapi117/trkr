// trkr service worker. Scoped on purpose: it only keeps a live gym session usable offline.
//  - /_next/static/* (hashed, immutable): cache first.
//  - /train/session/<id> pages: network first, cached copy after 4 s or when offline.
//  - Any other page that fails offline while a workout is open: redirect to that workout.
// Everything else (API calls, login, other pages online) goes straight to the network.
// Cache names must match src/lib/offline/shell.ts.

const PAGES = "trkr-pages-v1";
const STATIC = "trkr-static-v1";
const ACTIVE = "/__trkr/active-session";
const SESSION = /^\/train\/session\/[^/]+$/;
const PAGE_TIMEOUT_MS = 4000;
const ACTIVE_MAX_AGE_MS = 12 * 3600 * 1000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(staticAsset(req));
    return;
  }
  if (req.mode !== "navigate") return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/login") || url.pathname === "/trkr.apk") return;

  if (SESSION.test(url.pathname)) event.respondWith(sessionPage(event, url.pathname));
  else event.respondWith(fetch(req).catch(() => toActiveSession()));
});

async function staticAsset(req) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone()).catch(() => {});
  return res;
}

async function sessionPage(event, path) {
  const cache = await caches.open(PAGES);
  const cached = await cache.match(path);
  const network = fetch(event.request).then((res) => {
    // Never store a redirect to /login or an error page as the workout
    if (res.ok && res.type === "basic" && !res.redirected) cache.put(path, res.clone()).catch(() => {});
    return res;
  });
  if (!cached) return network.catch(() => toActiveSession(path));
  event.waitUntil(network.catch(() => {}));
  const slow = new Promise((resolve) => setTimeout(() => resolve(cached), PAGE_TIMEOUT_MS));
  return Promise.race([network.catch(() => cached), slow]);
}

async function toActiveSession(except) {
  try {
    const marker = await (await caches.open(PAGES)).match(ACTIVE);
    const { path, at } = marker ? await marker.json() : {};
    if (path && path !== except && SESSION.test(path) && Date.now() - at < ACTIVE_MAX_AGE_MS) return Response.redirect(path, 302);
  } catch {
    // fall through to the normal offline error
  }
  return Response.error();
}
