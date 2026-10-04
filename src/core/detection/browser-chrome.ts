import type { BrowserChrome, OcrLine } from "../types";

const URLISH = /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,12}(?::\d{2,5})?(?:[/?#]\S*)?$|^localhost(?::\d+)?(?:\/\S*)?$/i;
const OMNIBOX_PLACEHOLDER = /search google or type a url|search or enter address|search with google or enter address|search or type a url/i;

/** Reads one row of RGBA pixels. Abstracted so this module stays DOM-free and testable. */
export type RowReader = (y: number) => Uint8ClampedArray;

/**
 * Heuristic: an address-bar-like line (bare URL/domain) near the top of the screenshot.
 * The crop line is refined with pixels: below the omnibox the toolbar background is a flat
 * colour; the first row that stops being that colour is the separator / page content.
 */
export function detectBrowserChrome(lines: OcrLine[], width: number, height: number, readRow?: RowReader): BrowserChrome | null {
  // Browser UI is ~80–200 CSS px tall; on short screenshots that's more than a quarter of the image.
  const band = Math.max(height * 0.25, Math.min(height * 0.5, 400));
  const top = lines.filter((l) => l.box.y + l.box.height < band);
  const urlLine = top.find((l) => {
    const t = l.text.trim();
    return (OMNIBOX_PLACEHOLDER.test(t) || (URLISH.test(t) && !/\s/.test(t))) && l.box.x > width * 0.02 && l.box.width < width * 0.8;
  });
  if (!urlLine) return null;

  const tabsAbove = top.some((l) => l !== urlLine && l.box.y + l.box.height <= urlLine.box.y + 2);
  if (!tabsAbove && urlLine.box.y > height * 0.12) return null;

  const h = urlLine.box.height;
  const urlBottom = Math.ceil(urlLine.box.y + urlLine.box.height);
  let cropTop = Math.min(height - 1, Math.round(urlBottom + h * 0.8));
  if (readRow) {
    const refined = refineWithPixels(readRow, width, urlBottom, Math.min(height - 1, urlBottom + Math.round(h * 6)));
    // Deeper in the image we need the pixel evidence of a toolbar, not just a URL-looking line.
    if (refined === null && urlLine.box.y > height * 0.15) return null;
    cropTop = refined ?? cropTop;
  }

  // Don't offer a crop that would remove most of the image.
  if (cropTop > height * 0.4) return null;
  return { cropTop, reason: `Address bar detected (${urlLine.text.trim().slice(0, 48)})` };
}

function refineWithPixels(readRow: RowReader, width: number, from: number, to: number): number | null {
  const step = Math.max(1, Math.floor(width / 400));
  const stats = (y: number) => {
    const row = readRow(y);
    let r = 0, g = 0, b = 0, n = 0;
    for (let x = 0; x < width; x += step, n++) {
      r += row[x * 4];
      g += row[x * 4 + 1];
      b += row[x * 4 + 2];
    }
    return { r: r / n, g: g / n, b: b / n, row };
  };
  const fraction = (row: Uint8ClampedArray, c: { r: number; g: number; b: number }) => {
    let hit = 0, n = 0;
    for (let x = 0; x < width; x += step, n++) {
      if (Math.abs(row[x * 4] - c.r) + Math.abs(row[x * 4 + 1] - c.g) + Math.abs(row[x * 4 + 2] - c.b) < 24) hit++;
    }
    return hit / n;
  };

  // 1. Find the toolbar background: the first nearly-uniform row below the URL text.
  let toolbar: { r: number; g: number; b: number } | null = null;
  let y = from;
  for (; y <= to; y++) {
    const s = stats(y);
    if (fraction(s.row, s) > 0.97) {
      toolbar = s;
      break;
    }
  }
  if (!toolbar) return null;

  // 2. Walk down until rows stop being mostly toolbar-coloured.
  for (y++; y <= to; y++) {
    const s = stats(y);
    if (fraction(s.row, toolbar) < 0.5) {
      const uniform = fraction(s.row, s) > 0.97;
      return uniform ? y + 1 : y; // skip a 1px separator line
    }
  }
  return null;
}
