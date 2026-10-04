#!/usr/bin/env node
/** Renders the app icon SVG to the PNG sizes PWAs and iOS need (uses the local Chrome). */
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import puppeteer from "puppeteer-core";

const CHROME = [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"].find((p) => p && existsSync(p));

// Rounded dark tile, two grey "text" lines and one green redaction bar.
const icon = (pad) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${pad ? 0 : 112}" fill="#0b0b0c"/>
  <g transform="translate(${pad ? 76 : 0} ${pad ? 76 : 0}) scale(${pad ? 0.703 : 1})">
    <rect x="112" y="150" width="288" height="40" rx="20" fill="#3a3a40"/>
    <rect x="112" y="236" width="288" height="72" rx="18" fill="#3ecf8e"/>
    <rect x="112" y="354" width="176" height="40" rx="20" fill="#3a3a40"/>
  </g>
</svg>`;

await mkdir("public/icons", { recursive: true });
await writeFile("src/app/icon.svg", icon(false).trim() + "\n");
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
for (const [file, size, maskable] of [
  ["icon-192.png", 192, false],
  ["icon-512.png", 512, false],
  ["icon-maskable-512.png", 512, true],
  ["apple-touch-icon.png", 180, true],
]) {
  await page.setViewport({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${icon(maskable)}`);
  await writeFile(`public/icons/${file}`, await page.screenshot({ omitBackground: true }));
}
await browser.close();
console.log("icons written to public/icons and src/app/icon.svg");
