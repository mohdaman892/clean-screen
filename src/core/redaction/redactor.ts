import { clampToImage, pad } from "../geometry";
import type { BoundingBox, RedactionStyle, Region } from "../types";

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Extra margin around detected text, proportional to text height. */
export function redactionBox(box: BoundingBox, width: number, height: number): BoundingBox {
  return clampToImage(pad(box, Math.max(2, Math.round(box.height * 0.15))), width, height);
}

/**
 * Burn redactions into the pixels of `ctx` (which must already contain the image at 1:1).
 * Solid fills replace the pixels outright. "Blur" averages each area down to a coarse grid
 * (one cell ≈ one character) and smooths it back up — legible shapes are destroyed, but it is
 * still weaker than a solid fill, and the UI says so.
 */
export function drawRedactions(ctx: Ctx2D, regions: Region[], style: RedactionStyle, width: number, height: number): void {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.filter = "none";
  for (const region of regions) {
    if (!region.enabled) continue;
    const b = redactionBox(region.box, width, height);
    if (b.width === 0 || b.height === 0) continue;
    if (style === "solid") {
      ctx.fillStyle = "#000";
      ctx.fillRect(b.x, b.y, b.width, b.height);
    } else {
      blurArea(ctx, b);
    }
  }
  ctx.restore();
}

function blurArea(ctx: Ctx2D, b: BoundingBox) {
  const cell = Math.max(8, Math.round(Math.min(b.height, 64) * 0.9));
  const gw = Math.max(1, Math.ceil(b.width / cell));
  const gh = Math.max(1, Math.ceil(b.height / cell));
  // Downscale in halving steps so every source pixel contributes to the average.
  let src: OffscreenCanvas = new OffscreenCanvas(b.width, b.height);
  src.getContext("2d")!.drawImage(ctx.canvas, b.x, b.y, b.width, b.height, 0, 0, b.width, b.height);
  while (src.width / 2 >= gw && src.height / 2 >= gh) {
    const next = new OffscreenCanvas(Math.max(gw, Math.floor(src.width / 2)), Math.max(gh, Math.floor(src.height / 2)));
    const nctx = next.getContext("2d")!;
    nctx.imageSmoothingQuality = "high";
    nctx.drawImage(src, 0, 0, next.width, next.height);
    src = next;
  }
  const grid = new OffscreenCanvas(gw, gh);
  const gctx = grid.getContext("2d")!;
  gctx.imageSmoothingQuality = "high";
  gctx.drawImage(src, 0, 0, gw, gh);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(grid, 0, 0, gw, gh, b.x, b.y, b.width, b.height);
}

/** Render the cleaned image at full resolution. */
export function renderClean(source: CanvasImageSource & { width: number; height: number }, regions: Region[], style: RedactionStyle): OffscreenCanvas {
  const canvas = new OffscreenCanvas(source.width, source.height);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(source, 0, 0);
  drawRedactions(ctx, regions, style, canvas.width, canvas.height);
  return canvas;
}
