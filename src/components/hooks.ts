"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { ocrClient, type EngineState } from "@/core/ocr/ocr";

const SERVER_ENGINE: EngineState = { status: "idle", loaded: 0, total: 0 };

export function useEngine(): EngineState {
  return useSyncExternalStore(ocrClient.subscribe, ocrClient.getState, () => SERVER_ENGINE);
}

/**
 * Counts requests this page made to any other origin, straight from the browser's resource
 * timing. The CSP blocks such requests, so this should always read 0 — it's shown as proof.
 */
export function useExternalRequestCount(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const isExternal = (e: PerformanceEntry) => {
      try {
        return new URL(e.name).origin !== location.origin && !e.name.startsWith("data:") && !e.name.startsWith("blob:");
      } catch {
        return false;
      }
    };
    const initial = performance.getEntriesByType("resource").filter(isExternal).length;
    let total = initial;
    if (initial) queueMicrotask(() => setCount(initial));
    const observer = new PerformanceObserver((list) => {
      const n = list.getEntries().filter(isExternal).length;
      if (n) {
        total += n;
        setCount(total);
      }
    });
    observer.observe({ type: "resource", buffered: false });
    return () => observer.disconnect();
  }, []);
  return count;
}

export function useMediaQuery(query: string, serverValue = false): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => matchMedia(query).matches,
    () => serverValue,
  );
}

export const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export function useModKey(): string {
  return useSyncExternalStore(
    () => () => {},
    () => (isMac() ? "⌘" : "Ctrl"),
    () => "⌘",
  );
}
