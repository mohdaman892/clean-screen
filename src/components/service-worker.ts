import { ocrClient } from "@/core/ocr/ocr";

/**
 * Registers the offline service worker (production only) and hands it the list of files this
 * session loaded — they were fetched before the worker took control, so it can't see them.
 */
export function registerServiceWorker(): void {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker
    .register("/sw.js", { scope: "/" })
    .then(() => navigator.serviceWorker.ready)
    .then((reg) => {
      const send = (urls: string[]) => reg.active?.postMessage({ type: "precache", urls });
      send(performance.getEntriesByType("resource").map((e) => e.name));
      ocrClient.init().then(() => send(ocrClient.getState().resources ?? []), () => {});
    })
    .catch(() => {
      // Offline support is an enhancement; the app works without it.
    });
}

/** Picks up an image shared to the installed app (Android share sheet → public/sw.js). */
export async function takeSharedImage(): Promise<{ blob: Blob; name: string } | null> {
  if (!new URLSearchParams(location.search).has("share") || typeof caches === "undefined") return null;
  history.replaceState(null, "", "/");
  const cache = await caches.open("cleanscreen-share");
  const res = await cache.match("/__shared-image");
  if (!res) return null;
  await cache.delete("/__shared-image");
  return { blob: await res.blob(), name: decodeURIComponent(res.headers.get("x-filename") ?? "shared") };
}
