# CleanScreen

Make screenshots safe before you share them. Paste a screenshot; API keys, tokens, passwords,
emails, phone numbers, IPs, internal URLs, card and ID numbers and QR codes are found and burned
out of the pixels — **on your device**. There is no backend for images: nothing is uploaded, and
the browser itself enforces that.

## Quick start

```bash
npm install
npm run dev          # http://localhost:3000 (downloads + verifies OCR models on first run)
```

Production:

```bash
npm run build && npm start
npm run verify       # real-Chrome privacy + offline checks against the production build
```

Requirements: Node 20+, network access during setup/build (models are fetched from PaddlePaddle's
official model host and checked against pinned SHA-256 hashes), Google Chrome for `verify`/`bench`.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` / `build` | Runs `setup` first, then Next.js (webpack). |
| `npm run setup` | Copies ONNX Runtime's WASM build to `public/ort/<version>/`, downloads + verifies models into `public/models/`. `-- --all` fetches every candidate model for benchmarking. |
| `npm test` | Unit tests (detectors, layout rules, metadata parser). |
| `npm run verify` | Starts `next start`, drives Chrome: asserts zero cross-origin requests (page, OCR worker, service worker), no request bodies after an image is submitted, zero CSP violations, finds the demo's secrets, then **kills the server** and checks the app still loads and scans offline. |
| `npm run bench` | Accuracy + speed on seeded synthetic screenshots with exact ground truth. Needs a server started with `NEXT_PUBLIC_CLEANSCREEN_BENCH=1`. |
| `node scripts/gen-icons.mjs` | Re-renders the PWA icons. |

## How it works

```text
paste / drop / share ─▶ load (decode, read metadata) ─▶ OCR worker ───────────────────────────────▶ editor ─▶ export
                                                        │ text detection (DB, PP-OCRv6 tiny)          toggle,   redact → crop → resize
                                                        │ recognition (CTC) + per-char x positions    draw,     → encode → verify no
                                                        │ detectors + layout rules, QR codes          resize,   metadata in output
                                                        └ browser-chrome finder                       crop
```

* **OCR engine** (`src/core/ocr/`): PaddleOCR PP-OCRv6 *tiny* models on ONNX Runtime Web (WASM,
  SIMD, multi-threaded thanks to cross-origin isolation), in a dedicated Web Worker. Pre/post-
  processing is our own TypeScript — no OpenCV — which cut the download from ~33 MB to ~18 MB
  raw (~8 MB compressed) and lets CTC timesteps give **per-character positions**, so only the
  secret is redacted, not the whole line (`API_KEY=` stays readable).
* **Detection** (`src/core/detection/`): pure functions, no ML. 20+ provider key formats, JWTs,
  PEM keys, connection strings, `key=value` / JSON / prose patterns, form label → value pairing,
  wrapped tokens, emails, phones (international, Indian, NANP), IPv4/6, internal URLs, Luhn-checked
  cards, IBAN (mod-97), Aadhaar (Verhoeff), PAN, SSN, UPI IDs, high-entropy tokens, QR codes
  (browser `BarcodeDetector`). OCR artefacts (full-width characters, stray spaces) are repaired
  before matching. Findings have a severity; low ones (public URLs, hashes) are shown but not
  redacted by default.
* **Redaction** (`src/core/redaction/`): solid fill by default (pixels replaced). "Blur" is a
  coarse mosaic, labelled as weaker.
* **Export** (`src/core/image/`): re-encoding through canvas drops EXIF/GPS/XMP; the output bytes
  are then parsed again to *prove* they contain no metadata.
* **Offline / PWA** (`public/sw.js`, `src/app/manifest.ts`): the app shell and engine are cached
  after the first visit; Android "Share → CleanScreen" works when installed.

`src/core` has no React dependency, so pieces can be replaced with a Rust/WASM core later.

## Security model

* **No image path to a server.** The only server code is a proxy that sets headers.
* **`connect-src 'self'`** on the page (per-request nonce CSP in `src/proxy.ts`) and on workers
  (`next.config.ts`): even a compromised dependency can't open a connection elsewhere — the
  browser blocks it. Also `frame-src 'none'`, `form-action 'self'`, `base-uri 'none'`, strict-dynamic scripts.
* COOP/COEP/CORP same-origin, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, restrictive `Permissions-Policy`.
* Model weights are pinned by SHA-256 at setup.
* No analytics, no telemetry, no remote logging. The privacy popover shows a live count of
  cross-origin requests read from the browser's own resource timing (it should always be 0).
* Detected values are never written to storage; the UI shows them masked.

## Benchmarks

Synthetic suite (10 screenshot styles × seeds: terminal `.env`, JSON in a light editor, chat,
dashboard forms, 11px logs at 1×, browser with chrome, consumer IDs, low contrast, 2400px log
line, wrapped tokens). An item counts only if ≥95% of its pixels end up covered.

| Model profile | Recall (held-out seeds 7–12) | False positives | Scan p50 / p90 | Download |
| --- | --- | --- | --- | --- |
| **v6-tiny** (default) | 100% (480/480 on seeds 1–12) | 0 | **~150 ms / ~280 ms** | ~6 MB models |
| v6-tiny-en | 100% | 0 | 424 / 625 ms | ~10 MB |
| v6-small | 100% | 0 | 587 / 1024 ms | ~31 MB |

Measured on an Apple M5, Chrome, 8 WASM threads. Synthetic results are an upper bound — see
limitations.

## Known limitations

* **Synthetic benchmark only.** Real screenshots (anti-aliased UI fonts, icons, busy backgrounds,
  dark-mode IDE themes) will score lower. Next step: a labelled set of real screenshots
  (`bench/images/`, git-ignored).
* Names, faces, addresses and free-form personal text aren't detected (needs NER / face models).
* Rotated or vertical text, handwriting and very low-resolution text (< ~9px) are unreliable.
* Browser-chrome detection is a heuristic (address-bar line + toolbar colour band) — offered, never auto-applied.
* QR detection needs `BarcodeDetector` (Chromium, Safari); Firefox skips it.
* HEIC input works only where the browser decodes it (Safari).
* Needs a server that sends headers (`next start`, Vercel, …); a plain static export would lose
  the CSP/COOP/COEP guarantees.
