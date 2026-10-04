#!/usr/bin/env node
/**
 * Records the landing-page demo video by driving the real app through its features on the
 * built-in demo screenshot (fake secrets only). Re-run it whenever the UI changes.
 *
 *   npm run dev                                   # or build + start
 *   npm run record-demo -- --url http://localhost:3000
 *
 * Writes public/demo/cleanscreen-demo.mp4 and a poster image. Needs ffmpeg on PATH.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const url = opt("url", "http://localhost:3000");
const outDir = "public/demo";
const W = 1100, H = 680; // ≥1024 keeps the desktop layout; small enough that UI text stays legible when the video is shown at ~760px

const CHROME = [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(
  (p) => p && existsSync(p),
);
if (!CHROME) throw new Error("Chrome not found. Set CHROME_PATH.");

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-first-run", "--hide-scrollbars"] });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 2 });
await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
page.on("pageerror", (e) => console.error("page error:", e));

// A visible cursor and a caption bar. Recording-only: nothing here ships in the app.
await page.evaluateOnNewDocument(() => {
  addEventListener("DOMContentLoaded", () => {
    const style = document.createElement("style");
    style.textContent = `
      [data-demo-video], nextjs-portal { display: none !important; }
      #rec-cursor { position: fixed; z-index: 2147483647; left: 0; top: 0; width: 22px; height: 22px; pointer-events: none;
        transform: translate(-3px, -2px); transition: transform .08s; filter: drop-shadow(0 1px 2px rgba(0,0,0,.5)); }
      #rec-cursor.down { transform: translate(-3px, -2px) scale(.85); }
      #rec-caption { position: fixed; z-index: 2147483646; left: calc((100% - 360px) / 2); /* centred over the image, clear of the sidebar */ top: 150px; transform: translate(-50%, -8px); opacity: 0;
        transition: opacity .25s, transform .25s; pointer-events: none; padding: 9px 16px; border-radius: 999px;
        background: rgba(12,12,16,.88); color: #fff; font: 600 15px/1.2 ui-sans-serif, -apple-system, "Segoe UI", sans-serif;
        box-shadow: 0 6px 24px rgba(0,0,0,.35); white-space: nowrap; }
      #rec-caption.on { opacity: 1; transform: translate(-50%, 0); }`;
    document.head.append(style);
    const cursor = document.createElement("div");
    cursor.id = "rec-cursor";
    cursor.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 2l15 11.5-6.6.9 3.9 7.4-2.9 1.5-3.9-7.5L4 20.5z" fill="#fff" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
    const caption = document.createElement("div");
    caption.id = "rec-caption";
    document.body.append(cursor, caption);
    addEventListener("pointermove", (e) => {
      cursor.style.left = `${e.clientX}px`;
      cursor.style.top = `${e.clientY}px`;
    }, true);
    addEventListener("pointerdown", () => cursor.classList.add("down"), true);
    addEventListener("pointerup", () => cursor.classList.remove("down"), true);
  });
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let mouse = { x: W / 2, y: H / 2 };
async function moveTo(x, y, ms = 600) {
  const steps = Math.max(8, Math.round(ms / 16));
  const from = mouse;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2; // ease in-out
    await page.mouse.move(from.x + (x - from.x) * e, from.y + (y - from.y) * e);
    await wait(ms / steps);
  }
  mouse = { x, y };
}
async function click(x, y) {
  await moveTo(x, y);
  await wait(150);
  await page.mouse.down();
  await wait(90);
  await page.mouse.up();
}
async function dragTo(x0, y0, x1, y1, ms = 800) {
  await moveTo(x0, y0);
  await wait(150);
  await page.mouse.down();
  await moveTo(x1, y1, ms);
  await page.mouse.up();
}
async function caption(text, holdMs = 0) {
  await page.evaluate((t) => {
    const c = document.getElementById("rec-caption");
    c.classList.toggle("on", !!t);
    if (t) c.textContent = t;
  }, text);
  if (holdMs) await wait(holdMs);
}
async function center(selector) {
  const el = await page.waitForSelector(selector, { visible: true });
  // The sidebar scrolls: bring the target into view first, as a user would.
  if (await el.evaluate((e) => { const r = e.getBoundingClientRect(); return r.top < 60 || r.bottom > innerHeight - 70; })) {
    await el.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "smooth" }));
    await wait(700);
  }
  const b = await el.boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
/** Screen point for a position in the demo screenshot, given as a fraction of its size. */
async function onImage(fx, fy) {
  const b = await (await page.$("[data-overlay]")).boundingBox();
  return { x: b.x + b.width * fx, y: b.y + b.height * fy };
}
async function regionCenter(label) {
  return page.evaluate((label) => {
    const el = [...document.querySelectorAll("[data-overlay] > [title]")].find((e) => e.title.toLowerCase().startsWith(label));
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, label);
}

console.log(`Recording ${url} …`);
await page.goto(url, { waitUntil: "networkidle0" });
await page.waitForFunction(() => document.body.innerText.includes("On-device OCR ready"), { timeout: 120_000 });
// Start with the cursor already near the demo button.
const start = await center("button ::-p-text(Try a demo screenshot)");
mouse = { x: start.x - 140, y: start.y - 90 };
await page.mouse.move(mouse.x, mouse.y);

const tmp = mkdtempSync(join(tmpdir(), "cleanscreen-demo-"));
const raw = join(tmp, "raw.webm");
const recorder = await page.screencast({ path: raw, quality: 4, fps: 30 });
await wait(600);

// 1. Landing → scan. Kept short: the video plays on the landing page, under this same headline.
const demoBtn = await center("button ::-p-text(Try a demo screenshot)");
await click(demoBtn.x, demoBtn.y);
await caption("On-device OCR finds keys, tokens, emails, IPs and passwords");
await page.waitForFunction(() => /sensitive items? found/.test(document.body.innerText), { timeout: 60_000 });
await caption("Blacked out automatically — in about a second");
await wait(2200);

// 2. The scan opens on the result; editing lives in the Edit tab.
await caption("Switch to Edit to review every box");
const editTab = await center('[role="tab"] ::-p-text(Edit)');
await click(editTab.x, editTab.y);
await page.waitForSelector("[data-overlay]");
await wait(900);

// Toggle a finding off and on again.
const phone = (await regionCenter("phone")) ?? (await regionCenter("email"));
if (phone) {
  await caption("Click any box to keep that item visible");
  await click(phone.x, phone.y);
  await wait(1200);
  await click(phone.x, phone.y);
  await wait(900);
}

// 3. Manual redaction: the window title reveals a project path no detector flags.
await caption("Missed something? Drag over it to cover it yourself");
const a = await onImage(0.355, 0.022), b = await onImage(0.6, 0.064);
await dragTo(a.x, a.y, b.x, b.y, 900);
await wait(700);
// …and stretch it with the corner handle.
await caption("Resize, move or delete any box — with undo");
const c = await onImage(0.645, 0.064);
await dragTo(b.x, b.y, c.x, c.y, 600);
await wait(1100);

// 4. Before/after, then the redaction style (visible on the cleaned side).
await caption("Compare before and after");
const tab = await center('[role="tab"] ::-p-text(Before/after)');
await click(tab.x, tab.y);
await wait(500);
const slider = await (await page.waitForSelector('[role="slider"]')).boundingBox();
const midY = slider.y + slider.height * 0.5;
await dragTo(slider.x + slider.width * 0.5, midY, slider.x + slider.width * 0.88, midY, 900);
await wait(300);
await page.mouse.down();
await moveTo(slider.x + slider.width * 0.12, midY, 1400);
await page.mouse.up();
await wait(400);

await caption("Solid boxes or blur");
const blur = await center('[role="radiogroup"] button ::-p-text(Blur)');
await click(blur.x, blur.y);
await wait(1600);
const solid = await center('[role="radiogroup"] button ::-p-text(Solid)');
await click(solid.x, solid.y);
await wait(900);

// 5. Export.
await caption("Metadata stripped · copy or download the clean image");
const copyBtn = await center("aside button ::-p-text(Copy)");
await click(copyBtn.x, copyBtn.y);
await wait(2600);
await caption("");
await wait(500);

await recorder.stop();
await browser.close();

// Encode: H.264 MP4 (plays everywhere, and smaller than VP9 for this kind of flat UI footage) plus a poster frame.
mkdirSync(outDir, { recursive: true });
const ff = (...a) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...a], { stdio: "inherit" });
const scale = "scale=1320:-2:flags=lanczos,fps=30";
ff("-i", raw, "-vf", scale, "-c:v", "libx264", "-preset", "slow", "-crf", "26", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", `${outDir}/cleanscreen-demo.mp4`);
ff("-ss", "7", "-i", `${outDir}/cleanscreen-demo.mp4`, "-frames:v", "1", "-q:v", "4", `${outDir}/cleanscreen-demo-poster.jpg`);
rmSync(tmp, { recursive: true, force: true });
console.log(execFileSync("ls", ["-lh", outDir]).toString());
