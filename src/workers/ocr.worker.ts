/// <reference lib="webworker" />
/**
 * The OCR + detection worker. Receives an ImageBitmap, returns findings.
 * This file has no network code: the only fetches in the worker are the engine's own
 * same-origin model/runtime downloads (see core/ocr/assets.ts), done once at init.
 */
import { detectBrowserChrome } from "@/core/detection/browser-chrome";
import { detectCodes } from "@/core/detection/codes";
import { detectInLines, withIds } from "@/core/detection/detector";
import { OcrEngine } from "@/core/ocr/engine";
import type { WorkerRequest, WorkerResponse } from "@/core/ocr/protocol";

declare const self: DedicatedWorkerGlobalScope;

let engine: Promise<OcrEngine> | null = null;
let queue: Promise<unknown> = Promise.resolve();

const post = (msg: WorkerResponse) => self.postMessage(msg);
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  if (msg.type === "init") {
    engine ??= OcrEngine.create(msg.profile, {
      threads: msg.threads,
      onProgress: (loaded, total) => post({ type: "progress", loaded, total }),
    });
    engine.then(
      // Report the files this worker loaded so the service worker can keep them for offline use.
      (eng) => post({ type: "ready", info: eng.info, resources: [self.location.href, ...performance.getEntriesByType("resource").map((r) => r.name)] }),
      (err) => {
        engine = null;
        post({ type: "error", message: message(err) });
      },
    );
    return;
  }

  if (msg.type === "analyze") {
    // One image at a time: the WASM sessions are not re-entrant.
    queue = queue.then(() => analyze(msg.id, msg.bitmap));
  }
};

async function analyze(id: number, bitmap: ImageBitmap) {
  try {
    if (!engine) throw new Error("OCR engine not initialized");
    const eng = await engine;
    const t0 = performance.now();
    post({ type: "stage", id, stage: "ocr" });
    const [{ ocr, readRow }, codes] = await Promise.all([eng.recognize(bitmap), detectCodes(bitmap)]);
    const t1 = performance.now();
    post({ type: "stage", id, stage: "detect" });
    const findings = withIds([...detectInLines(ocr.lines), ...codes]);
    const browserChrome = detectBrowserChrome(ocr.lines, ocr.width, ocr.height, readRow);
    const t2 = performance.now();
    post({
      type: "result",
      id,
      result: {
        ocr,
        findings,
        browserChrome,
        timings: { ocrMs: Math.round(t1 - t0), detectMs: Math.round(t2 - t1), totalMs: Math.round(t2 - t0) },
      },
    });
  } catch (err) {
    post({ type: "error", id, message: message(err) });
  } finally {
    bitmap.close();
  }
}
