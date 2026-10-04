/**
 * On-device OCR engine: PaddleOCR detection + recognition models on ONNX Runtime Web (WASM).
 * Runs inside a dedicated Worker. Every byte it loads comes from this origin; nothing it
 * computes is sent anywhere.
 */
import * as ort from "onnxruntime-web/wasm";
import { union } from "../geometry";
import type { BoundingBox, CharSpan, OcrLine, OcrResult } from "../types";
import { fetchAsset, fetchJson, pruneAssets } from "./assets";
import { type DetConfig, dbPostprocess, detInputSize, readingOrder, scaleBoxes, splitWideBox, toDetTensor } from "./det";
import type { ModelProfile } from "./models";
import { ORT_VERSION } from "./ort-version.generated";
import { CropReader, flatten, resizedPixels, rowReader } from "./preprocess";
import { REC_HEIGHT, charSpans, ctcDecode, normalizeOcrText, recWidth, toRecTensor } from "./rec";

interface RecConfig {
  dict: string[];
}

export interface EngineInfo {
  profile: string;
  threads: number;
  loadMs: number;
  /** True when every asset came from the local cache (no network at all). */
  cached: boolean;
}

const REC_BATCH = 8;
const MAX_LINE_RATIO = 40;
const MIN_TEXT_HEIGHT = 5;
const MIN_LINE_CONFIDENCE = 0.3;

export class OcrEngine {
  private constructor(
    private det: ort.InferenceSession,
    private rec: ort.InferenceSession,
    private detCfg: DetConfig,
    private recCfg: RecConfig,
    private profile: ModelProfile,
    readonly info: EngineInfo,
  ) {}

  static async create(profile: ModelProfile, opts: { threads?: number; onProgress?: (loaded: number, total: number) => void } = {}): Promise<OcrEngine> {
    const t0 = performance.now();
    const ortBase = `/ort/${ORT_VERSION}/`;
    const urls = {
      wasm: `${ortBase}ort-wasm-simd-threaded.wasm`,
      detModel: `/models/${profile.det}/model.onnx`,
      recModel: `/models/${profile.rec}/model.onnx`,
      detCfg: `/models/${profile.det}/config.json`,
      recCfg: `/models/${profile.rec}/config.json`,
    };

    const progress = new Map<string, [number, number]>();
    const report = (url: string, loaded: number, total: number) => {
      progress.set(url, [loaded, total]);
      let l = 0, t = 0;
      for (const [a, b] of progress.values()) {
        l += a;
        t += b;
      }
      opts.onProgress?.(l, t);
    };

    const [detCfg, recCfg, wasm, detModel, recModel] = await Promise.all([
      fetchJson<DetConfig>(urls.detCfg),
      fetchJson<RecConfig>(urls.recCfg),
      fetchAsset(urls.wasm, report),
      fetchAsset(urls.detModel, report),
      fetchAsset(urls.recModel, report),
    ]);

    const threads = opts.threads ?? defaultThreads();
    ort.env.logLevel = "error";
    ort.env.wasm.wasmPaths = ortBase;
    ort.env.wasm.wasmBinary = wasm.bytes;
    ort.env.wasm.numThreads = threads;

    const sessionOptions: ort.InferenceSession.SessionOptions = { executionProviders: ["wasm"], graphOptimizationLevel: "all" };
    const det = await ort.InferenceSession.create(detModel.bytes, sessionOptions);
    const rec = await ort.InferenceSession.create(recModel.bytes, sessionOptions);

    const engine = new OcrEngine(det, rec, detCfg, recCfg, profile, {
      profile: profile.id,
      threads,
      loadMs: 0,
      cached: wasm.cached && detModel.cached && recModel.cached,
    });
    await engine.warmup();
    engine.info.loadMs = Math.round(performance.now() - t0);
    void pruneAssets(Object.values(urls));
    return engine;
  }

  /** First inference pays for kernel setup and memory arenas — do it before the user waits. */
  private async warmup() {
    await this.det.run({ [this.det.inputNames[0]]: new ort.Tensor("float32", new Float32Array(3 * 64 * 64), [1, 3, 64, 64]) });
    await this.rec.run({ [this.rec.inputNames[0]]: new ort.Tensor("float32", new Float32Array(3 * REC_HEIGHT * 96), [1, 3, REC_HEIGHT, 96]) });
  }

  async recognize(bitmap: ImageBitmap): Promise<{ ocr: OcrResult; readRow: (y: number) => Uint8ClampedArray }> {
    const t0 = performance.now();
    const W = bitmap.width;
    const H = bitmap.height;
    const page = flatten(bitmap);

    // 1. Detection
    const size = detInputSize(W, H, this.profile.detMaxSide);
    const pixels = resizedPixels(page, size.width, size.height);
    const detInput = new ort.Tensor("float32", toDetTensor(pixels, size.width, size.height, this.detCfg), [1, 3, size.height, size.width]);
    const detOut = await this.det.run({ [this.det.inputNames[0]]: detInput });
    const prob = detOut[this.det.outputNames[0]].data as Float32Array;
    const mapBoxes = readingOrder(dbPostprocess(prob, size.width, size.height, this.detCfg));
    const t1 = performance.now();

    // 2. Cut very wide lines into chunks, map to image space.
    const pieces: Array<{ line: number; box: BoundingBox; gapBefore: boolean; width: number }> = [];
    mapBoxes.forEach((b, line) => {
      for (const part of splitWideBox(b, MAX_LINE_RATIO, (x) => columnInk(prob, size.width, size.height, b, x))) {
        const [box] = scaleBoxes([part.box], size, W, H);
        if (box.height >= MIN_TEXT_HEIGHT && box.width >= 2) pieces.push({ line, box, gapBefore: part.gapBefore, width: recWidth(box) });
      }
    });

    // 3. Recognition, in batches of similar width to minimize padding.
    const order = pieces.map((_, i) => i).sort((a, b) => pieces[a].width - pieces[b].width);
    const decoded: Array<{ text: string; confidence: number; chars: CharSpan[] }> = new Array(pieces.length);
    const crops = new CropReader(page);
    for (let i = 0; i < order.length; ) {
      const batch = [order[i]];
      const minW = pieces[order[i]].width;
      while (batch.length < REC_BATCH && i + batch.length < order.length && pieces[order[i + batch.length]].width <= minW * 1.3 + 32) {
        batch.push(order[i + batch.length]);
      }
      i += batch.length;
      const padWidth = pieces[batch[batch.length - 1]].width;
      const tensor = toRecTensor(batch.map((k) => ({ rgba: crops.read(pieces[k].box, pieces[k].width), width: pieces[k].width })), padWidth);
      const out = await this.rec.run({ [this.rec.inputNames[0]]: new ort.Tensor("float32", tensor, [batch.length, 3, REC_HEIGHT, padWidth]) });
      const result = out[this.rec.outputNames[0]];
      const [n, steps, classes] = result.dims as number[];
      ctcDecode(result.data as Float32Array, n, steps, classes, this.recCfg.dict, padWidth).forEach((d, j) => {
        const piece = pieces[batch[j]];
        decoded[batch[j]] = { text: normalizeOcrText(d.text), confidence: d.confidence, chars: charSpans(d.centers, piece.box, piece.width) };
      });
    }
    const t2 = performance.now();

    // 4. Stitch chunks back into lines.
    const lines: OcrLine[] = [];
    let cur: (OcrLine & { weight: number }) | null = null;
    let curLine = -1;
    pieces.forEach((p, k) => {
      const d = decoded[k];
      if (p.line !== curLine || !cur) {
        if (cur) lines.push(cur);
        cur = { text: d.text, box: p.box, confidence: d.confidence, chars: [...d.chars], weight: d.text.length };
        curLine = p.line;
        return;
      }
      if (p.gapBefore && d.text && !cur.text.endsWith(" ") && !d.text.startsWith(" ")) {
        cur.text += " ";
        cur.chars.push({ x0: cur.box.x + cur.box.width, x1: p.box.x });
      }
      const w = cur.weight + d.text.length;
      cur.confidence = w ? (cur.confidence * cur.weight + d.confidence * d.text.length) / w : cur.confidence;
      cur.weight = w;
      cur.text += d.text;
      cur.chars.push(...d.chars);
      cur.box = union([cur.box, p.box]);
    });
    if (cur) lines.push(cur);

    const ocr: OcrResult = {
      width: W,
      height: H,
      lines: lines
        .filter((l) => l.text.trim() && l.confidence >= MIN_LINE_CONFIDENCE)
        .map(({ text, box, confidence, chars }) => ({ text, box, confidence, chars })),
      timings: { detMs: Math.round(t1 - t0), recMs: Math.round(t2 - t1), totalMs: Math.round(performance.now() - t0) },
    };
    return { ocr, readRow: rowReader(page) };
  }
}

function defaultThreads(): number {
  if (!self.crossOriginIsolated) return 1;
  return Math.min(8, Math.max(1, (navigator.hardwareConcurrency ?? 4) - 1));
}

/** Mean text probability of one column of a box in the detection map. */
function columnInk(prob: Float32Array, width: number, height: number, box: BoundingBox, x: number): number {
  const cx = Math.min(width - 1, Math.max(0, Math.round(x)));
  const y0 = Math.max(0, Math.floor(box.y));
  const y1 = Math.min(height, Math.ceil(box.y + box.height));
  let sum = 0;
  for (let y = y0; y < y1; y++) sum += prob[y * width + cx];
  return y1 > y0 ? sum / (y1 - y0) : 0;
}
