import type { OutputFormat } from "../types";

export const MIME: Record<OutputFormat, string> = { webp: "image/webp", png: "image/png", jpeg: "image/jpeg" };
export const EXTENSION: Record<OutputFormat, string> = { webp: "webp", png: "png", jpeg: "jpg" };

/**
 * Encode a canvas. Canvas encoders never write EXIF/GPS/XMP, so this is also where metadata
 * is dropped. Returns the format actually produced: some browsers fall back to PNG for WebP.
 */
export async function encode(canvas: OffscreenCanvas, format: OutputFormat, quality: number): Promise<{ blob: Blob; format: OutputFormat }> {
  let source = canvas;
  if (format === "jpeg") {
    // JPEG has no alpha; transparent pixels would turn black.
    source = new OffscreenCanvas(canvas.width, canvas.height);
    const ctx = source.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, source.width, source.height);
    ctx.drawImage(canvas, 0, 0);
  }
  const blob = await source.convertToBlob({ type: MIME[format], quality: format === "png" ? undefined : quality / 100 });
  const actual = (Object.keys(MIME) as OutputFormat[]).find((f) => MIME[f] === blob.type) ?? format;
  return { blob, format: actual };
}
