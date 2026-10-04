import { inspectMetadata, type MetadataReport } from "./metadata";

export interface LoadedImage {
  bitmap: ImageBitmap;
  name: string;
  bytes: number;
  metadata: MetadataReport;
}

/** Above this the browser's canvas limits (and memory) become a problem; scale down first. */
const MAX_PIXELS = 40_000_000;

export async function loadImage(blob: Blob, name = "screenshot"): Promise<LoadedImage> {
  if (blob.type && !blob.type.startsWith("image/")) throw new Error("That file isn't an image.");
  const buffer = await blob.arrayBuffer();
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    throw new Error(
      /heic|heif/i.test(blob.type) ? "This browser can't open HEIC images. Export as PNG or JPEG first." : "This image format isn't supported by your browser.",
    );
  }
  if (bitmap.width * bitmap.height > MAX_PIXELS) {
    const k = Math.sqrt(MAX_PIXELS / (bitmap.width * bitmap.height));
    const scaled = await createImageBitmap(bitmap, { resizeWidth: Math.floor(bitmap.width * k), resizeHeight: Math.floor(bitmap.height * k), resizeQuality: "high" });
    bitmap.close();
    bitmap = scaled;
  }
  return { bitmap, name, bytes: blob.size, metadata: inspectMetadata(new Uint8Array(buffer)) };
}
