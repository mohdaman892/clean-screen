/**
 * The app-level pipeline: image in → findings out → editable redaction regions.
 *
 *   load (decode, read metadata) → OCR worker (detect text, recognize, find secrets)
 *   → regions (user can toggle / add / resize) → export (redact, crop, resize, encode, verify)
 *
 * No step performs a network request with image-derived data.
 */
import { ocrClient } from "./ocr/ocr";
import type { AnalysisResult, Finding, Region } from "./types";

export function regionsFromFindings(findings: Finding[]): Region[] {
  return findings.map((f) => ({ id: f.id, box: f.boundingBox, enabled: f.severity !== "low", finding: f }));
}

export function analyzeImage(bitmap: ImageBitmap, onStage?: (stage: "ocr" | "detect") => void): Promise<AnalysisResult> {
  return ocrClient.analyze(bitmap, onStage);
}
