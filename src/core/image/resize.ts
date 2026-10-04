import type { BoundingBox, MaxWidth } from "../types";

export function targetSize(width: number, height: number, maxWidth: MaxWidth): { width: number; height: number } {
  if (maxWidth === "original" || width <= maxWidth) return { width, height };
  return { width: maxWidth, height: Math.max(1, Math.round((height * maxWidth) / width)) };
}

/**
 * Crop `area` out of `source` and scale it to fit `maxWidth`. Large reductions are done in
 * halving steps, which keeps small UI text crisp instead of aliased.
 */
export function cropAndResize(source: OffscreenCanvas, area: BoundingBox, maxWidth: MaxWidth): OffscreenCanvas {
  const target = targetSize(area.width, area.height, maxWidth);
  let src: OffscreenCanvas = source;
  let sx = area.x, sy = area.y, sw = area.width, sh = area.height;
  while (sw / 2 >= target.width * 1.01) {
    const half = new OffscreenCanvas(Math.round(sw / 2), Math.round(sh / 2));
    const hctx = half.getContext("2d")!;
    hctx.imageSmoothingQuality = "high";
    hctx.drawImage(src, sx, sy, sw, sh, 0, 0, half.width, half.height);
    src = half;
    sx = 0;
    sy = 0;
    sw = half.width;
    sh = half.height;
  }
  const out = new OffscreenCanvas(target.width, target.height);
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, target.width, target.height);
  return out;
}
