#!/usr/bin/env node
/**
 * End-to-end privacy & offline verification in a real Chrome.
 *
 *   npm run verify                      # builds nothing; starts `next start` on :3100 (run `npm run build` first)
 *   npm run verify -- --url http://localhost:3000 --no-offline   # against a running dev server
 *
 * Checks:
 *   1. Every request the app makes (page, OCR worker, service worker) goes to its own origin.
 *   2. After an image is submitted, no request carries a body (nothing is uploaded).
 *   3. No Content-Security-Policy violations and no console errors.
 *   4. The demo screenshot is scanned and its fake secrets are found.
 *   5. With the server shut down, a reload still works and scans (service worker + cached engine).
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import puppeteer from "puppeteer-core";

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};

const CHROME = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
].find((p) => p && existsSync(p));
if (!CHROME) throw new Error("Chrome not found. Set CHROME_PATH.");

const EXPECTED_DEMO_FINDINGS = 8;
let server = null;
let url = option("url");
const testOffline = !flag("no-offline");

async function startServer(port) {
  server = spawn("npx", ["next", "start", "-p", String(port)], { stdio: ["ignore", "pipe", "pipe"] });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("server did not start")), 30_000);
    server.stdout.on("data", (d) => /Ready|started server|Local:/i.test(String(d)) && (clearTimeout(timer), resolve()));
    server.on("exit", (code) => reject(new Error(`server exited (${code})`)));
  });
}

function stopServer() {
  server?.kill("SIGTERM");
  server = null;
}

const failures = [];
const check = (ok, label) => {
  console.log(`${ok ? "  ✓" : "  ✗"} ${label}`);
  if (!ok) failures.push(label);
};

async function scanDemo(page) {
  await page.waitForFunction(() => document.body.innerText.includes("On-device OCR ready"), { timeout: 60_000 });
  const marker = Date.now();
  const t0 = performance.now();
  await page.locator("button ::-p-text(Try a demo screenshot)").click();
  await page.waitForFunction(() => /sensitive items? found|Nothing sensitive detected/.test(document.body.innerText), { timeout: 60_000 });
  const ms = performance.now() - t0;
  const found = await page.evaluate(() => Number(/(\d+) sensitive items? found/.exec(document.body.innerText)?.[1] ?? 0));
  await page.waitForFunction(() => /Output verified clean|No metadata in output/.test(document.body.innerText), { timeout: 15_000 });
  return { marker, found, ms };
}

(async () => {
  if (!url) {
    await startServer(3100);
    url = "http://localhost:3100";
  }
  const origin = new URL(url).origin;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: !flag("headful"), args: ["--no-first-run"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });

  const requests = [];
  const problems = [];
  // Watch every target (page, dedicated worker, service worker) at the CDP level.
  const watch = async (session, label) => {
    await session.send("Network.enable").catch(() => {});
    session.on("Network.requestWillBeSent", (e) =>
      requests.push({ at: Date.now(), url: e.request.url, method: e.request.method, hasBody: !!e.request.hasPostData, from: label }),
    );
  };
  await watch(await page.createCDPSession(), "page");
  browser.on("targetcreated", async (t) => {
    if (!["service_worker", "worker", "shared_worker"].includes(t.type())) return;
    try {
      await watch(await t.createCDPSession(), t.type());
    } catch {}
  });
  page.on("console", (m) => {
    const text = m.text();
    if (m.type() === "error" || /Content Security Policy|Refused to/i.test(text)) problems.push(text);
  });
  page.on("pageerror", (e) => problems.push(String(e)));

  console.log(`CleanScreen verification — ${url}\n`);
  await page.goto(url, { waitUntil: "networkidle0" });
  const isolated = await page.evaluate(() => self.crossOriginIsolated);
  check(isolated, "Page is cross-origin isolated (multi-threaded OCR available)");

  const online = await scanDemo(page);
  console.log(`    demo scanned in ${Math.round(online.ms)} ms, ${online.found} findings`);
  check(online.found >= EXPECTED_DEMO_FINDINGS, `Demo: found ≥ ${EXPECTED_DEMO_FINDINGS} sensitive items`);

  const foreign = requests.filter((r) => !r.url.startsWith(origin) && !/^(data|blob|chrome-extension):/.test(r.url));
  check(foreign.length === 0, `No requests to other origins (${requests.length} same-origin requests seen)`);
  foreign.forEach((r) => console.log(`      → ${r.method} ${r.url} [${r.from}]`));

  const uploads = requests.filter((r) => r.at >= online.marker && (r.hasBody || r.method !== "GET"));
  check(uploads.length === 0, "No request with a body after the image was submitted");
  uploads.forEach((r) => console.log(`      → ${r.method} ${r.url} [${r.from}]`));

  check(problems.length === 0, "No CSP violations or console errors");
  problems.slice(0, 10).forEach((p) => console.log(`      → ${p.slice(0, 200)}`));

  if (testOffline && server) {
    // Give the service worker a moment to precache, then take the server away entirely.
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null, { timeout: 15_000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 2500));
    stopServer();
    await new Promise((r) => setTimeout(r, 500));
    problems.length = 0;
    try {
      await page.reload({ waitUntil: "load", timeout: 20_000 });
      const offline = await scanDemo(page);
      console.log(`    offline: demo scanned in ${Math.round(offline.ms)} ms, ${offline.found} findings`);
      check(offline.found >= EXPECTED_DEMO_FINDINGS, "Offline (server stopped): app loads and scans");
    } catch (e) {
      check(false, `Offline (server stopped): ${e.message}`);
    }
  }

  await browser.close();
  stopServer();
  console.log(failures.length ? `\n${failures.length} check(s) failed.` : "\nAll checks passed.");
  process.exit(failures.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  stopServer();
  process.exit(1);
});
