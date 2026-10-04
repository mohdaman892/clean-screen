/**
 * Text detection (PaddleOCR DB model) — pre/post-processing as pure functions.
 *
 * Screenshots contain axis-aligned text, so instead of OpenCV's contour + min-area-rect
 * machinery we label connected components of the probability map and expand their
 * bounding rectangles ("unclip"). That keeps the engine dependency-free and fast.
 */
import type { BoundingBox } from "../types";

export interface DetConfig {
  thresh: number;
  boxThresh: number;
  unclipRatio: number;
  mean: number[];
  std: number[];
}

export interface DetSize {
  width: number;
  height: number;
  /** Multiply detection-map coordinates by these to get image coordinates. */
  scaleX: number;
  scaleY: number;
}

const MIN_SIZE = 3;

/** Model input size: downscale so the longest side fits `maxSide`, round to multiples of 32. */
export function detInputSize(width: number, height: number, maxSide: number): DetSize {
  const ratio = Math.min(1, maxSide / Math.max(width, height));
  const w = Math.max(32, Math.round((width * ratio) / 32) * 32);
  const h = Math.max(32, Math.round((height * ratio) / 32) * 32);
  return { width: w, height: h, scaleX: width / w, scaleY: height / h };
}

/** RGBA pixels → normalized CHW float tensor in the BGR channel order the model was trained on. */
export function toDetTensor(rgba: Uint8ClampedArray, width: number, height: number, cfg: DetConfig): Float32Array {
  const n = width * height;
  const out = new Float32Array(3 * n);
  // Paddle decodes BGR, then normalizes channel i with mean[i]/std[i].
  const lut = [0, 1, 2].map((c) => {
    const t = new Float32Array(256);
    for (let v = 0; v < 256; v++) t[v] = (v / 255 - cfg.mean[c]) / cfg.std[c];
    return t;
  });
  const [lb, lg, lr] = lut;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    out[i] = lb[rgba[p + 2]];
    out[n + i] = lg[rgba[p + 1]];
    out[2 * n + i] = lr[rgba[p]];
  }
  return out;
}

/**
 * DB post-processing: threshold the probability map, label 8-connected components,
 * score each by its mean probability and expand it by the unclip distance.
 * Returned boxes are in detection-map coordinates.
 */
export function dbPostprocess(prob: Float32Array, width: number, height: number, cfg: DetConfig): BoundingBox[] {
  const n = width * height;
  const visited = new Uint8Array(n);
  let stack = new Int32Array(4096);
  const boxes: BoundingBox[] = [];

  for (let start = 0; start < n; start++) {
    if (visited[start] || prob[start] <= cfg.thresh) continue;

    let minX = width, maxX = -1, minY = height, maxY = -1;
    let sp = 0;
    stack[sp++] = start;
    visited[start] = 1;
    while (sp > 0) {
      const idx = stack[--sp];
      const y = (idx / width) | 0;
      const x = idx - y * width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const ni = ny * width + nx;
          if (visited[ni] || prob[ni] <= cfg.thresh) continue;
          visited[ni] = 1;
          if (sp >= stack.length) {
            const grown = new Int32Array(stack.length * 2);
            grown.set(stack);
            stack = grown;
          }
          stack[sp++] = ni;
        }
      }
    }

    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    if (Math.min(bw, bh) < MIN_SIZE) continue;

    // Paddle's "fast" box score: mean probability inside the box.
    let sum = 0;
    for (let y = minY; y <= maxY; y++) {
      const row = y * width;
      for (let x = minX; x <= maxX; x++) sum += prob[row + x];
    }
    if (sum / (bw * bh) < cfg.boxThresh) continue;

    // Unclip: offset the shrunk text kernel outward by area * ratio / perimeter.
    const d = (bw * bh * cfg.unclipRatio) / (2 * (bw + bh));
    const box = { x: minX - d, y: minY - d, width: bw + 2 * d, height: bh + 2 * d };
    if (Math.min(box.width, box.height) < MIN_SIZE + 2) continue;
    boxes.push(box);
  }
  return boxes;
}

/** Map detection-map boxes back to image space, clipped to the image. */
export function scaleBoxes(boxes: BoundingBox[], size: DetSize, imageW: number, imageH: number): BoundingBox[] {
  return boxes.map((b) => {
    const x0 = Math.max(0, b.x * size.scaleX);
    const y0 = Math.max(0, b.y * size.scaleY);
    const x1 = Math.min(imageW, (b.x + b.width) * size.scaleX);
    const y1 = Math.min(imageH, (b.y + b.height) * size.scaleY);
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  });
}

/** Sort boxes into reading order: top-to-bottom rows, left-to-right within a row. */
export function readingOrder(boxes: BoundingBox[]): BoundingBox[] {
  const sorted = [...boxes].sort((a, b) => a.y - b.y || a.x - b.x);
  for (let i = 1; i < sorted.length; i++) {
    for (let j = i; j > 0; j--) {
      const a = sorted[j - 1], b = sorted[j];
      const sameRow = Math.abs(a.y + a.height / 2 - (b.y + b.height / 2)) < Math.min(a.height, b.height) / 2;
      if (sameRow && b.x < a.x) [sorted[j - 1], sorted[j]] = [b, a];
      else break;
    }
  }
  return sorted;
}

/**
 * Recognition works best below ~40:1 aspect ratio, so very wide lines (logs, long tokens)
 * are cut into chunks. Cuts are placed at the emptiest column near each chunk boundary so
 * they usually fall between words. `ink(x)` returns the text probability mass of column x.
 */
export function splitWideBox(box: BoundingBox, maxRatio: number, ink: (x: number) => number): Array<{ box: BoundingBox; gapBefore: boolean }> {
  const maxW = box.height * maxRatio;
  if (box.width <= maxW) return [{ box, gapBefore: false }];

  const parts: Array<{ box: BoundingBox; gapBefore: boolean }> = [];
  let x = box.x;
  let gapBefore = false;
  const right = box.x + box.width;
  while (right - x > maxW) {
    const searchFrom = x + maxW * 0.7;
    const searchTo = x + maxW;
    let cut = searchTo;
    let best = Infinity;
    for (let cx = Math.floor(searchFrom); cx <= searchTo; cx++) {
      const v = ink(cx);
      if (v < best) {
        best = v;
        cut = cx;
      }
    }
    parts.push({ box: { x, y: box.y, width: cut - x, height: box.height }, gapBefore });
    gapBefore = best < 0.05;
    x = cut;
  }
  parts.push({ box: { x, y: box.y, width: right - x, height: box.height }, gapBefore });
  return parts;
}
