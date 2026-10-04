import { loadImage } from "@/core/image/load";
import { ocrClient } from "@/core/ocr/ocr";
import type { ModelProfile } from "@/core/ocr/models";
import { regionsFromFindings } from "@/core/pipeline";
import { redactionBox } from "@/core/redaction/redactor";
import type { BoundingBox, OcrLine } from "@/core/types";
import { buildCases, type Truth } from "./cases";

export interface CaseReport {
  name: string;
  ocrMs: number;
  totalMs: number;
  items: Array<{ type: string; text: string; coverage: number; ok: boolean }>;
  falsePositives: Array<{ text: string; coverage: number }>;
  chrome?: { expected: number; got: number | null };
  lines: Array<Pick<OcrLine, "text" | "confidence">>;
}

export interface BenchReport {
  profile: string;
  threads: number;
  engineLoadMs: number;
  cases: CaseReport[];
}

/** Fraction of `truth` covered by the union of `boxes`, via a coarse raster. */
function coverage(truth: BoundingBox, boxes: BoundingBox[]): number {
  const step = Math.max(1, Math.min(truth.width, truth.height) / 12);
  let hit = 0, total = 0;
  for (let y = truth.y + step / 2; y < truth.y + truth.height; y += step) {
    for (let x = truth.x + step / 2; x < truth.x + truth.width; x += step) {
      total++;
      if (boxes.some((b) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height)) hit++;
    }
  }
  return total ? hit / total : 0;
}

export async function runBench(profile: ModelProfile, seeds: number[], threads?: number): Promise<BenchReport> {
  const info = await ocrClient.init(profile, threads);
  const cases: CaseReport[] = [];
  for (const seed of seeds) {
    for (const c of await buildCases(seed)) {
      const image = await loadImage(c.blob, c.name);
      const t0 = performance.now();
      const result = await ocrClient.analyze(image.bitmap);
      const totalMs = performance.now() - t0;
      const boxes = regionsFromFindings(result.findings)
        .filter((r) => r.enabled)
        .map((r) => redactionBox(r.box, c.width, c.height));
      const items = c.sensitive.map((t: Truth) => {
        const cov = coverage(t.box, boxes);
        return { type: t.type, text: t.text, coverage: cov, ok: cov >= 0.95 };
      });
      const falsePositives = c.benign.map((t) => ({ text: t.text, coverage: coverage(t.box, boxes) })).filter((f) => f.coverage > 0.2);
      cases.push({
        name: `${c.name}#${seed}`,
        ocrMs: result.timings.ocrMs,
        totalMs,
        items,
        falsePositives,
        chrome: c.chromeBottom ? { expected: c.chromeBottom, got: result.browserChrome?.cropTop ?? null } : undefined,
        lines: result.ocr.lines.map((l) => ({ text: l.text, confidence: Math.round(l.confidence * 100) / 100 })),
      });
      image.bitmap.close();
    }
  }
  return { profile: profile.id, threads: info.threads, engineLoadMs: info.loadMs, cases };
}
