#!/usr/bin/env node
/**
 * Detection accuracy + speed benchmark on synthetic screenshots with exact ground truth.
 *
 *   NEXT_PUBLIC_CLEANSCREEN_BENCH=1 npm run dev        # (or build + start with the same env)
 *   npm run bench -- --url http://localhost:3000 [--profile v6-tiny] [--seeds 1,2,3] [--threads 8] [--detMaxSide 2560] [--verbose]
 *
 * "Recall" = a sensitive span counts as caught only if ≥95% of its pixels end up covered.
 * "False positives" = benign text (versions, dates, prices, public docs URLs…) that got covered.
 */
import { existsSync } from "node:fs";
import puppeteer from "puppeteer-core";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const url = opt("url", "http://localhost:3000");
const params = new URLSearchParams();
for (const k of ["profile", "seeds", "threads", "detMaxSide"]) if (opt(k)) params.set(k, opt(k));

const CHROME = [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(
  (p) => p && existsSync(p),
);
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
page.on("pageerror", (e) => console.error("page error:", e));
await page.goto(`${url}/bench?${params}`);
await page.waitForFunction(() => window.__bench, { timeout: 600_000, polling: 500 });
const report = await page.evaluate(() => window.__bench);
await browser.close();
if (report.error) {
  console.error(report.error);
  process.exit(1);
}

const byType = new Map();
let fps = 0;
const misses = [];
for (const c of report.cases) {
  for (const i of c.items) {
    const t = byType.get(i.type) ?? { ok: 0, n: 0 };
    t.n++;
    if (i.ok) t.ok++;
    else misses.push(`${c.name}: ${i.type} "${i.text}" (${Math.round(i.coverage * 100)}% covered)`);
    byType.set(i.type, t);
  }
  fps += c.falsePositives.length;
  for (const f of c.falsePositives) misses.push(`${c.name}: FALSE POSITIVE "${f.text}" (${Math.round(f.coverage * 100)}%)`);
  if (c.chrome && (c.chrome.got === null || Math.abs(c.chrome.got - c.chrome.expected) > 6)) {
    misses.push(`${c.name}: browser chrome crop expected ${c.chrome.expected}, got ${c.chrome.got}`);
  }
}

const all = [...byType.values()].reduce((a, t) => ({ ok: a.ok + t.ok, n: a.n + t.n }), { ok: 0, n: 0 });
const times = report.cases.map((c) => c.ocrMs).sort((a, b) => a - b);
console.log(`\nprofile ${report.profile} · ${report.threads} threads · engine load ${report.engineLoadMs} ms`);
console.log(`recall ${all.ok}/${all.n} (${((all.ok / all.n) * 100).toFixed(1)}%) · false positives ${fps}`);
console.log(`scan time p50 ${times[Math.floor(times.length / 2)]} ms · p90 ${times[Math.floor(times.length * 0.9)]} ms · max ${times[times.length - 1]} ms\n`);
for (const [type, t] of [...byType.entries()].sort()) console.log(`  ${type.padEnd(14)} ${t.ok}/${t.n}`);
if (misses.length) {
  console.log("\nmisses:");
  misses.forEach((m) => console.log("  - " + m));
}
if (args.includes("--verbose")) {
  for (const c of report.cases) {
    console.log(`\n# ${c.name} (${c.ocrMs} ms)`);
    c.lines.forEach((l) => console.log(`  ${l.confidence.toFixed(2)}  ${l.text}`));
  }
}
