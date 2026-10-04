import { clampToImage } from "../geometry";
import { renderClean } from "../redaction/redactor";
import type { BoundingBox, OutputFormat, OutputSettings, RedactionStyle, Region } from "../types";
import { EXTENSION, encode } from "./compress";
import { inspectMetadata, type MetadataReport } from "./metadata";
import { cropAndResize } from "./resize";

export interface ExportResult {
  blob: Blob;
  format: OutputFormat;
  width: number;
  height: number;
  /** Metadata found in the *output* bytes — should always be empty. */
  metadata: MetadataReport;
}

export interface ExportJob {
  source: ImageBitmap;
  regions: Region[];
  style: RedactionStyle;
  crop: BoundingBox | null;
  settings: OutputSettings;
}

/** Redact → crop → resize → encode → verify. Everything happens in memory on this device. */
export async function exportImage(job: ExportJob, formatOverride?: OutputFormat): Promise<ExportResult> {
  const clean = renderClean(job.source, job.regions, job.style);
  const area = job.crop ? clampToImage(job.crop, clean.width, clean.height) : { x: 0, y: 0, width: clean.width, height: clean.height };
  const out = cropAndResize(clean, area, job.settings.maxWidth);
  const { blob, format } = await encode(out, formatOverride ?? job.settings.format, job.settings.quality);
  const metadata = inspectMetadata(new Uint8Array(await blob.arrayBuffer()));
  return { blob, format, width: out.width, height: out.height, metadata };
}

export function exportFilename(originalName: string, format: OutputFormat): string {
  const base = originalName.replace(/\.[a-z0-9]+$/i, "").replace(/[^\w\-. ]+/g, "").trim() || "screenshot";
  return `${base}-clean.${EXTENSION[format]}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Copy to the clipboard as PNG (the only image type browsers accept there). Passing a
 * promise to ClipboardItem keeps the user gesture valid while the PNG is still encoding.
 */
export async function copyImage(png: Promise<Blob>): Promise<void> {
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}
