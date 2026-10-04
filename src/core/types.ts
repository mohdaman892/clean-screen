// Core types for the CleanScreen engine. Nothing in src/core depends on React or the DOM
// beyond standard Web APIs, so the engine can be ported (e.g. to Rust/WASM) piece by piece.

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Horizontal extent of one recognized character, in image pixels. */
export interface CharSpan {
  x0: number;
  x1: number;
}

/** One line of recognized text. `chars[i]` locates `text[i]`. */
export interface OcrLine {
  text: string;
  box: BoundingBox;
  confidence: number;
  chars: CharSpan[];
}

export interface OcrResult {
  width: number;
  height: number;
  lines: OcrLine[];
  timings: { detMs: number; recMs: number; totalMs: number };
}

export type FindingType =
  | "email"
  | "phone"
  | "api_key"
  | "jwt"
  | "private_key"
  | "ip"
  | "url"
  | "secret"
  | "credit_card"
  | "id_number"
  | "high_entropy"
  | "qr_code"
  | "manual";

/**
 * high   — almost certainly sensitive (provider-format keys, checksummed card numbers, …)
 * medium — likely sensitive in context (internal hosts, labelled values, entropy hits)
 * low    — worth showing, not redacted by default (public URLs, commit hashes)
 */
export type Severity = "high" | "medium" | "low";

export interface Finding {
  id: string;
  type: FindingType;
  severity: Severity;
  confidence: number;
  /** The matched text. Kept in memory only, never persisted or transmitted. */
  text: string;
  boundingBox: BoundingBox;
  reason: string;
}

export type RawFinding = Omit<Finding, "id">;

/** An area that will be covered in the exported image. */
export interface Region {
  id: string;
  box: BoundingBox;
  enabled: boolean;
  finding: Finding | null;
}

export interface BrowserChrome {
  /** Pixel row where page content starts; everything above is browser UI. */
  cropTop: number;
  reason: string;
}

export interface AnalysisResult {
  ocr: OcrResult;
  findings: Finding[];
  browserChrome: BrowserChrome | null;
  timings: { ocrMs: number; detectMs: number; totalMs: number };
}

export type RedactionStyle = "solid" | "blur";
export type OutputFormat = "webp" | "png" | "jpeg";
export type MaxWidth = "original" | 1920 | 1280;

export interface OutputSettings {
  format: OutputFormat;
  quality: number;
  maxWidth: MaxWidth;
}
