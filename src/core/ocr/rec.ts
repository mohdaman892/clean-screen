/**
 * Text recognition (PaddleOCR CTC model) — pre/post-processing as pure functions.
 *
 * Besides the text, CTC decoding tells us *which timestep* produced each character.
 * Timesteps map linearly onto the input width, which gives per-character x positions:
 * that is what lets us redact just the secret inside a line instead of the whole line.
 */
import type { BoundingBox, CharSpan } from "../types";

export const REC_HEIGHT = 48;
export const REC_MAX_WIDTH = 3200;

export function recWidth(box: BoundingBox): number {
  const w = Math.ceil((REC_HEIGHT * box.width) / Math.max(1, box.height));
  return Math.min(REC_MAX_WIDTH, Math.max(REC_HEIGHT / 2, w));
}

/**
 * Pack crops (each REC_HEIGHT tall, RGBA) into one [N, 3, H, padWidth] tensor,
 * BGR order, normalized to [-1, 1]. Right padding stays 0, matching Paddle.
 */
export function toRecTensor(crops: Array<{ rgba: Uint8ClampedArray; width: number }>, padWidth: number): Float32Array {
  const plane = REC_HEIGHT * padWidth;
  const out = new Float32Array(crops.length * 3 * plane);
  for (let n = 0; n < crops.length; n++) {
    const { rgba, width } = crops[n];
    const base = n * 3 * plane;
    for (let y = 0; y < REC_HEIGHT; y++) {
      for (let x = 0; x < width; x++) {
        const p = (y * width + x) * 4;
        const o = base + y * padWidth + x;
        out[o] = rgba[p + 2] / 127.5 - 1;
        out[o + plane] = rgba[p + 1] / 127.5 - 1;
        out[o + 2 * plane] = rgba[p] / 127.5 - 1;
      }
    }
  }
  return out;
}

export interface DecodedLine {
  text: string;
  confidence: number;
  /** Center of each character, in tensor x coordinates. */
  centers: number[];
}

/**
 * Greedy CTC decode of [N, T, C] class probabilities. Class 0 is blank, class i is dict[i-1].
 * The model ends in softmax; if it ever doesn't, we normalize the argmax ourselves.
 */
export function ctcDecode(probs: Float32Array, n: number, t: number, c: number, dict: string[], padWidth: number): DecodedLine[] {
  const stride = padWidth / t;
  const lines: DecodedLine[] = [];
  for (let s = 0; s < n; s++) {
    let text = "";
    const centers: number[] = [];
    let confSum = 0;
    let prev = 0;
    let runStart = 0;
    let lastLen = 0;
    let emitted = 0;
    for (let step = 0; step < t; step++) {
      const off = (s * t + step) * c;
      let best = 0;
      let bestV = probs[off];
      for (let k = 1; k < c; k++) {
        const v = probs[off + k];
        if (v > bestV) {
          bestV = v;
          best = k;
        }
      }
      let p = bestV;
      if (p > 1 || p < 0) {
        let z = 0;
        for (let k = 0; k < c; k++) z += Math.exp(probs[off + k] - bestV);
        p = 1 / z;
      }
      if (best !== 0 && best !== prev) {
        const ch = dict[best - 1] ?? "";
        text += ch;
        // One center per UTF-16 unit keeps centers aligned with string indices.
        for (let u = 0; u < ch.length; u++) centers.push((step + 0.5) * stride);
        confSum += p;
        emitted++;
        runStart = step;
        lastLen = ch.length;
      } else if (best !== 0 && best === prev) {
        // Repeated class: the character spans several timesteps — recenter on the run.
        for (let u = 1; u <= lastLen; u++) centers[centers.length - u] = ((runStart + step + 1) / 2) * stride;
      }
      prev = best;
    }
    lines.push({ text, confidence: emitted ? confSum / emitted : 0, centers });
  }
  return lines;
}

const CONFUSABLES: Record<string, string> = { "　": " ", "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "−": "-", "·": ".", "。": ".", "ø": "o", "Ø": "O", "ı": "i", "ł": "l", "‚": "," };

/**
 * The multilingual dictionary contains full-width forms (＝ ＋ ： ＠). Map them, and a few other
 * look-alikes, to ASCII so detectors see `KEY=value` and `+91`. Strictly 1:1, so character
 * positions stay aligned with the string.
 */
export function normalizeOcrText(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (ch.length === 1 && code >= 0xff01 && code <= 0xff5e) out += String.fromCharCode(code - 0xfee0);
    else out += CONFUSABLES[ch] ?? ch;
  }
  return out;
}

/**
 * Convert character centers (tensor space) into per-character pixel extents within `box`.
 * Boundaries sit halfway between neighbouring centers; the ends extend to the box edges.
 */
export function charSpans(centers: number[], box: BoundingBox, resizedWidth: number): CharSpan[] {
  const k = box.width / resizedWidth;
  const xs = centers.map((c) => box.x + Math.min(c, resizedWidth) * k);
  const right = box.x + box.width;
  return xs.map((x, i) => ({
    x0: i === 0 ? box.x : (xs[i - 1] + x) / 2,
    x1: i === xs.length - 1 ? right : (x + xs[i + 1]) / 2,
  }));
}
