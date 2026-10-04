import type { BoundingBox } from "./types";

export function union(boxes: BoundingBox[]): BoundingBox {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boxes) {
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.width);
    y1 = Math.max(y1, b.y + b.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

export function intersectionArea(a: BoundingBox, b: BoundingBox): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Overlap as a fraction of the smaller box (1 = one contains the other). */
export function overlapRatio(a: BoundingBox, b: BoundingBox): number {
  const min = Math.min(a.width * a.height, b.width * b.height);
  return min > 0 ? intersectionArea(a, b) / min : 0;
}

export function verticalOverlap(a: BoundingBox, b: BoundingBox): number {
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return h > 0 ? h / Math.min(a.height, b.height) : 0;
}

export function pad(box: BoundingBox, px: number): BoundingBox {
  return { x: box.x - px, y: box.y - px, width: box.width + px * 2, height: box.height + px * 2 };
}

/** Clamp to the image and snap outward to whole pixels so no partial pixel survives. */
export function clampToImage(box: BoundingBox, width: number, height: number): BoundingBox {
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(width, Math.ceil(box.x + box.width));
  const y1 = Math.min(height, Math.ceil(box.y + box.height));
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

export function normalizeRect(x0: number, y0: number, x1: number, y1: number): BoundingBox {
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) };
}
