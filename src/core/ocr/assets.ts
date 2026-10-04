/**
 * Loads the engine's static assets (models, WASM runtime) from this origin only, and keeps
 * them in Cache Storage so later visits — and offline use — skip the network entirely.
 * URLs are versioned (model name / runtime version in the path), so entries never go stale.
 */

const CACHE_NAME = "cleanscreen-engine-v1";

export type ByteProgress = (url: string, loaded: number, total: number) => void;

async function openCache(): Promise<Cache | null> {
  try {
    return typeof caches === "undefined" ? null : await caches.open(CACHE_NAME);
  } catch {
    return null; // e.g. private browsing modes without Cache Storage
  }
}

export async function fetchAsset(url: string, onProgress?: ByteProgress): Promise<{ bytes: Uint8Array; cached: boolean }> {
  const cache = await openCache();
  const hit = await cache?.match(url);
  if (hit) {
    const bytes = new Uint8Array(await hit.arrayBuffer());
    onProgress?.(url, bytes.length, bytes.length);
    return { bytes, cached: true };
  }

  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok || !res.body) throw new Error(`Could not load ${url} (HTTP ${res.status})`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress?.(url, loaded, Math.max(total, loaded));
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.length;
  }
  try {
    await cache?.put(url, new Response(bytes, { headers: { "content-type": res.headers.get("content-type") ?? "application/octet-stream" } }));
  } catch {
    // Quota exceeded: still usable, just not cached.
  }
  return { bytes, cached: false };
}

export async function fetchJson<T>(url: string): Promise<T> {
  const { bytes } = await fetchAsset(url);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

/** Drop cached assets that the current build no longer uses (old model/runtime versions). */
export async function pruneAssets(keep: string[]): Promise<void> {
  const cache = await openCache();
  if (!cache) return;
  const wanted = new Set(keep.map((u) => new URL(u, self.location.href).href));
  for (const req of await cache.keys()) {
    if (!wanted.has(req.url)) await cache.delete(req);
  }
}
