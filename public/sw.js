/*
 * CleanScreen service worker — makes the app work offline and receives shared images.
 *
 * It only ever handles same-origin requests and only caches the app's own code. Images
 * shared to the app are parked in a local cache for the page to pick up, then deleted.
 * Model files are cached by the OCR engine itself (cache "cleanscreen-engine-v1").
 */
const SHELL = "cleanscreen-shell-v1";
const STATIC = "cleanscreen-static-v1";
const SHARE = "cleanscreen-share";
const KEEP = [SHELL, STATIC, SHARE, "cleanscreen-engine-v1"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.add(new Request("/", { cache: "reload" })))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (!KEEP.includes(key)) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

// The page tells us which of its files to keep for offline use (they loaded before we were active).
self.addEventListener("message", (event) => {
  if (event.data?.type !== "precache" || !Array.isArray(event.data.urls)) return;
  const urls = event.data.urls.filter((u) => {
    try {
      const url = new URL(u, self.location.origin);
      return url.origin === self.location.origin && (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/ort/"));
    } catch {
      return false;
    }
  });
  event.waitUntil(
    caches.open(STATIC).then(async (cache) => {
      for (const u of urls) if (!(await cache.match(u))) await cache.add(u).catch(() => {});
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.method === "POST" && url.pathname === "/share-target") {
    event.respondWith(receiveShare(request));
    return;
  }
  if (request.method !== "GET") return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request));
  } else if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/ort/")) {
    event.respondWith(cacheFirst(request)); // content-hashed / versioned paths never change
  } else if (url.pathname.startsWith("/icons/") || url.pathname === "/manifest.webmanifest" || url.pathname === "/icon.svg") {
    event.respondWith(cacheFirst(request));
  }
});

async function networkFirst(request) {
  const cache = await caches.open(SHELL);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put("/", response.clone());
    return response;
  } catch {
    return (await cache.match("/")) ?? Response.error();
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

async function receiveShare(request) {
  try {
    const form = await request.formData();
    const file = form.get("image");
    if (file && typeof file !== "string") {
      const cache = await caches.open(SHARE);
      await cache.put(
        "/__shared-image",
        new Response(file, { headers: { "content-type": file.type || "image/png", "x-filename": encodeURIComponent(file.name || "shared") } }),
      );
    }
  } catch {
    // Fall through to the app; it will show the empty state.
  }
  return Response.redirect("/?share=1", 303);
}
