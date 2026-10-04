/**
 * Canvas helpers for the OCR engine. They run inside the OCR Web Worker, so only
 * OffscreenCanvas is used. CPU-backed contexts (`willReadFrequently`) keep pixel reads fast.
 */
import type { BoundingBox } from "../types";
import { REC_HEIGHT, REC_MAX_WIDTH } from "./rec";

function context2d(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("2D canvas is not available in this browser");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

/** Draw the image onto white — transparent screenshots would otherwise read as black. */
export function flatten(source: ImageBitmap): OffscreenCanvas {
  const canvas = new OffscreenCanvas(source.width, source.height);
  const ctx = context2d(canvas);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0);
  return canvas;
}

export function resizedPixels(source: OffscreenCanvas, width: number, height: number): Uint8ClampedArray {
  if (width === source.width && height === source.height) {
    return context2d(source).getImageData(0, 0, width, height).data;
  }
  const canvas = new OffscreenCanvas(width, height);
  const ctx = context2d(canvas);
  ctx.drawImage(source, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height).data;
}

/** Reads text-line crops scaled to the recognizer's fixed height. */
export class CropReader {
  private ctx: OffscreenCanvasRenderingContext2D;

  constructor(private source: OffscreenCanvas) {
    this.ctx = context2d(new OffscreenCanvas(REC_MAX_WIDTH, REC_HEIGHT));
  }

  read(box: BoundingBox, width: number): Uint8ClampedArray {
    this.ctx.drawImage(this.source, box.x, box.y, box.width, box.height, 0, 0, width, REC_HEIGHT);
    return this.ctx.getImageData(0, 0, width, REC_HEIGHT).data;
  }
}

export function rowReader(source: OffscreenCanvas): (y: number) => Uint8ClampedArray {
  const ctx = context2d(source);
  return (y) => ctx.getImageData(0, y, source.width, 1).data;
}
