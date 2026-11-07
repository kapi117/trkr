"use client";

// Keeps the live session page loadable without a connection. public/sw.js serves the cached
// page and its hashed chunks when the network fails; this side registers the worker from the
// session screen and fills the caches it reads. Names must match public/sw.js.

const PAGES = "trkr-pages-v1";
const STATIC = "trkr-static-v1";
const ACTIVE = "/__trkr/active-session";
const STATIC_LIMIT = 400;

const supported = () =>
  process.env.NODE_ENV === "production" && typeof window !== "undefined" && "serviceWorker" in navigator && "caches" in window;

/** Register the worker and cache this page plus the chunks it loaded. Best effort, never throws. */
export async function keepPageOffline(path: string) {
  if (!supported()) return;
  try {
    await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
    const pages = await caches.open(PAGES);
    // One workout at a time: older session pages are not needed offline any more
    for (const req of await pages.keys()) {
      const p = new URL(req.url).pathname;
      if (p.startsWith("/train/session/") && p !== path) await pages.delete(req);
    }
    if (!(await pages.match(path))) {
      const res = await fetch(path, { credentials: "include" });
      if (res.ok && !res.redirected) await pages.put(path, res);
    }
    // So opening the app offline (it starts at /) lands back on this workout
    await pages.put(ACTIVE, new Response(JSON.stringify({ path, at: Date.now() }), { headers: { "content-type": "application/json" } }));

    const staticCache = await caches.open(STATIC);
    if ((await staticCache.keys()).length > STATIC_LIMIT) await caches.delete(STATIC);
    const assets = new Set(
      performance
        .getEntriesByType("resource")
        .map((e) => e.name)
        .filter((u) => {
          const url = new URL(u);
          return url.origin === location.origin && url.pathname.startsWith("/_next/static/");
        }),
    );
    const fresh = await caches.open(STATIC);
    await Promise.all(
      [...assets].map(async (u) => {
        if (!(await fresh.match(u))) await fresh.add(u).catch(() => {});
      }),
    );
  } catch {
    // Private mode, storage full, or no worker support in this WebView
  }
}

/** The workout is over: an offline app start no longer jumps to it. */
export async function forgetActiveSession() {
  if (typeof window === "undefined" || !("caches" in window)) return;
  try {
    await (await caches.open(PAGES)).delete(ACTIVE);
  } catch {
    // nothing cached
  }
}
