#!/usr/bin/env node
/**
 * Prepares the static assets the on-device OCR engine needs:
 *
 *   public/ort/<version>/      ONNX Runtime Web (wasm-only build, no WebGPU/JSEP bloat)
 *   public/models/<model>/     model.onnx + config.json (decoded from the official tarballs)
 *
 * Model archives are downloaded once into a local cache and verified against a pinned
 * SHA-256 before use, so a compromised mirror can't silently swap the weights.
 *
 * Usage:
 *   node scripts/setup-assets.mjs          # production model set
 *   node scripts/setup-assets.mjs --all    # every candidate model (for benchmarking)
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load as loadYaml } from "js-yaml";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = path.join(ROOT, "public");
const CACHE = process.env.CLEANSCREEN_MODEL_CACHE ?? path.join(ROOT, "node_modules", ".cache", "cleanscreen");
const MODEL_BASE = "https://paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0";

/** Pinned SHA-256 of each upstream `<name>_onnx_infer.tar`. */
const MODELS = {
  "PP-OCRv6_tiny_det": { sha256: "ff6ab415b0a6e0c488550f2fb5d5046f1719848df220b2dc21b56402a65bc05d", prod: true },
  "PP-OCRv6_tiny_rec": { sha256: "1e13b22717b1edd89d4cde4fda272b6c17d5b505c97c2baea99da1a3a2d54b29", prod: true },
  "en_PP-OCRv5_mobile_rec": { sha256: "4424e851309b291b00aab8191cd4314cefbd2d1b2381ff8994019d262fa95e28", prod: true },
  "PP-OCRv6_small_det": { sha256: "d218f6fbf0f1c23d2161bd6ac7f5eaa6104fa89955c09290497e31008e2618e4" },
  "PP-OCRv6_small_rec": { sha256: "d267ab077a44a0eedb1ea8f8c542d263f211de8e9d7a029bf9fcfff7e5a88fb1" },
};

const ORT_FILES = ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"];

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

async function download(name, { sha256: expected }) {
  const file = path.join(CACHE, `${name}.tar`);
  if (existsSync(file)) {
    const cached = await readFile(file);
    if (sha256(cached) === expected) return cached;
  }
  const url = `${MODEL_BASE}/${name}_onnx_infer.tar`;
  process.stdout.write(`  downloading ${name} … `);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const actual = sha256(buf);
  if (actual !== expected) {
    throw new Error(`${name}: checksum mismatch\n  expected ${expected}\n  actual   ${actual}`);
  }
  await mkdir(CACHE, { recursive: true });
  await writeFile(file, buf);
  console.log(`${(buf.length / 1e6).toFixed(1)} MB ✓`);
  return buf;
}

/** Minimal ustar reader — the archives are flat and uncompressed. */
function untar(buf) {
  const entries = new Map();
  let offset = 0;
  while (offset + 512 <= buf.length) {
    const header = buf.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const name = header.subarray(0, 100).toString("utf8").replace(/\0.*$/s, "");
    const size = parseInt(header.subarray(124, 136).toString("utf8").replace(/\0/g, "").trim() || "0", 8);
    const type = String.fromCharCode(header[156]);
    if (type === "0" || type === "\0") entries.set(path.basename(name), buf.subarray(offset + 512, offset + 512 + size));
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return entries;
}

function modelConfig(name, yml) {
  const post = yml.PostProcess ?? {};
  if (post.name === "DBPostProcess") {
    const norm = yml.PreProcess.transform_ops.find((op) => op.NormalizeImage)?.NormalizeImage;
    return {
      kind: "det",
      name,
      thresh: post.thresh,
      boxThresh: post.box_thresh,
      unclipRatio: post.unclip_ratio,
      mean: norm.mean,
      std: norm.std,
    };
  }
  if (post.name === "CTCLabelDecode") {
    // Class 0 is the CTC blank; the space character is appended after the dictionary.
    return { kind: "rec", name, height: 48, dict: [...post.character_dict.map(String), " "] };
  }
  throw new Error(`${name}: unsupported post-process "${post.name}"`);
}

async function setupModel(name, spec) {
  const outDir = path.join(PUBLIC, "models", name);
  const stamp = path.join(outDir, ".sha256");
  if (existsSync(stamp) && (await readFile(stamp, "utf8")) === spec.sha256) return;

  const entries = untar(await download(name, spec));
  const onnx = entries.get("inference.onnx");
  const yml = entries.get("inference.yml");
  if (!onnx || !yml) throw new Error(`${name}: archive is missing inference.onnx / inference.yml`);

  const config = modelConfig(name, loadYaml(yml.toString("utf8")));
  if (config.name !== loadYaml(yml.toString("utf8")).Global.model_name) {
    throw new Error(`${name}: model_name mismatch`);
  }
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, "model.onnx"), onnx);
  await writeFile(path.join(outDir, "config.json"), JSON.stringify(config));
  await writeFile(stamp, spec.sha256);
  console.log(`  ${name} → public/models/${name}`);
}

async function setupOrt() {
  const pkg = JSON.parse(await readFile(path.join(ROOT, "node_modules/onnxruntime-web/package.json"), "utf8"));
  const outDir = path.join(PUBLIC, "ort", pkg.version);
  await mkdir(outDir, { recursive: true });
  for (const file of ORT_FILES) {
    const src = path.join(ROOT, "node_modules/onnxruntime-web/dist", file);
    const dst = path.join(outDir, file);
    if (existsSync(dst) && sha256(await readFile(dst)) === sha256(await readFile(src))) continue;
    await copyFile(src, dst);
  }
  // Exposed to the app so the worker always loads the runtime matching the bundled JS.
  await writeFile(path.join(ROOT, "src/core/ocr/ort-version.generated.ts"), `export const ORT_VERSION = "${pkg.version}";\n`);
  console.log(`  onnxruntime-web ${pkg.version} → public/ort/${pkg.version}`);
}

const all = process.argv.includes("--all");
console.log("CleanScreen asset setup");
await setupOrt();
for (const [name, spec] of Object.entries(MODELS)) {
  if (all || spec.prod) await setupModel(name, spec);
}
console.log("done.");
