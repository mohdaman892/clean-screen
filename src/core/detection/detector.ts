import { verticalOverlap } from "../geometry";
import type { BoundingBox, Finding, OcrLine, RawFinding, Severity } from "../types";
import { detectPaymentDetails } from "./credit-card";
import { detectEmails } from "./email";
import { detectHighEntropy } from "./entropy";
import { detectIdentityNumbers } from "./identity";
import { detectIps } from "./ip";
import { detectJwts } from "./jwt";
import { detectKeywordValues, isMaskedValue, labelSeverity } from "./keywords";
import { detectPhones } from "./phone";
import { detectSecrets, isPrivateKeyEnd } from "./secrets";
import type { TextDetector, TextMatch } from "./types";
import { detectUrls } from "./url";

const TEXT_DETECTORS: TextDetector[] = [
  detectSecrets,
  detectJwts,
  detectEmails,
  detectPhones,
  detectIps,
  detectUrls,
  detectKeywordValues,
  detectPaymentDetails,
  detectIdentityNumbers,
  detectHighEntropy,
];

const SEVERITY_RANK: Record<Severity, number> = { high: 3, medium: 2, low: 1 };
const TOKEN_TYPES = new Set(["api_key", "jwt", "secret", "high_entropy"]);

/** Run every detector over a single string. Exposed for tests and tooling. */
export function detectInText(text: string): TextMatch[] {
  return mergeMatches(TEXT_DETECTORS.flatMap((d) => d(text)));
}

/**
 * Detect sensitive content in OCR output. Per-line text detectors run first, then
 * layout-aware rules that need to look across lines.
 */
export function detectInLines(lines: OcrLine[]): RawFinding[] {
  const perLine = lines.map((l) => detectMapped(l.text));
  addLabelledValues(lines, perLine);
  addPrivateKeyBlocks(lines, perLine);
  addWrappedTokens(lines, perLine);

  const findings: RawFinding[] = [];
  lines.forEach((line, i) => {
    for (const m of mergeMatches(perLine[i])) {
      const span = trimSpan(line.text, m.start, m.end);
      if (!span) continue;
      findings.push({
        type: m.type,
        severity: m.severity,
        confidence: m.confidence,
        text: line.text.slice(span[0], span[1]),
        boundingBox: spanBox(line, span[0], span[1]),
        reason: m.reason,
      });
    }
  });
  return findings;
}

export function withIds(findings: RawFinding[]): Finding[] {
  return findings.map((f, i) => ({ ...f, id: `f${i}` }));
}

/**
 * OCR sometimes inserts spaces inside things that never contain one: after a dot in a hostname
 * ("db. lumen. internal"), before the @ of an address ("priya61 @okhdfcbank"), or after the
 * colon of URL credentials ("postgres://arjun: pass@host"). Detectors run on a copy with those
 * spaces removed; `map[i]` is the original index of char i.
 */
export function collapseOcrSpaces(text: string): { text: string; map: number[] } {
  let out = "";
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === " ") {
      const prev = text[i - 1] ?? "", next = text[i + 1] ?? "";
      const hostGap = prev === "." && /[A-Za-z0-9]/.test(text[i - 2] ?? "") && /[a-z0-9]/.test(next);
      const atGap =
        (next === "@" && /[A-Za-z0-9._-]/.test(prev) && /[A-Za-z0-9]/.test(text[i + 2] ?? "")) ||
        (prev === "@" && /[A-Za-z0-9._-]/.test(text[i - 2] ?? "") && /[A-Za-z0-9]/.test(next));
      const credGap = prev === ":" && /:\/\/[^\s:@/]+$/.test(text.slice(0, i - 1)) && /^[^\s@]+@/.test(text.slice(i + 1));
      if (hostGap || atGap || credGap) continue;
    }
    out += text[i];
    map.push(i);
  }
  return { text: out, map };
}

function detectMapped(text: string): TextMatch[] {
  const c = collapseOcrSpaces(text);
  const found = TEXT_DETECTORS.flatMap((d) => d(c.text));
  const matches = c.text.length === text.length ? found : found.map((m) => ({ ...m, start: c.map[m.start], end: c.map[m.end - 1] + 1 }));
  return matches.map((m) => absorbTokenTail(text, m));
}

/**
 * OCR occasionally splits a long token with a stray space ("…E28u9Eouwgg lmYa"). If a token
 * match is followed only by a short fragment to the end of the line, that fragment is part of it.
 */
function absorbTokenTail(text: string, m: TextMatch): TextMatch {
  if (!TOKEN_TYPES.has(m.type) || m.severity !== "high" || m.end - m.start < 16) return m;
  const tail = /^ ([A-Za-z0-9+/_-]+)\s*$/.exec(text.slice(m.end));
  if (!tail) return m;
  // Only fragments that look random (digits, inner capitals) — a following word like "Thanks" stays.
  const frag = tail[1];
  const tokenLike = /\d/.test(frag) || /[a-z][A-Z]/.test(frag) || /[A-Z]{2}/.test(frag);
  return tokenLike ? { ...m, end: m.end + 1 + frag.length } : m;
}

/**
 * Resolve overlapping matches. Equal-severity overlaps are unioned (the most confident one names
 * the result). A weaker match never widens a stronger one: a generic "random token" hit must not
 * stretch a precise API-key box over the variable name in front of it.
 */
export function mergeMatches(matches: TextMatch[]): TextMatch[] {
  const ranked = [...matches].sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.confidence - a.confidence);
  const kept: TextMatch[] = [];
  for (const m of ranked) {
    const overlapping = kept.filter((k) => m.start < k.end && k.start < m.end);
    if (overlapping.some((k) => SEVERITY_RANK[k.severity] > SEVERITY_RANK[m.severity])) continue;
    kept.push({ ...m });
  }
  kept.sort((a, b) => a.start - b.start);
  const out: TextMatch[] = [];
  for (const m of kept) {
    const last = out[out.length - 1];
    if (last && m.start < last.end) {
      const winner = m.confidence > last.confidence ? m : last;
      out[out.length - 1] = { ...winner, start: last.start, end: Math.max(last.end, m.end) };
    } else {
      out.push(m);
    }
  }
  return out;
}

function trimSpan(text: string, start: number, end: number): [number, number] | null {
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return end > start ? [start, end] : null;
}

/** Pixel box of `text.slice(start, end)` using the recognizer's character positions. */
export function spanBox(line: OcrLine, start: number, end: number): BoundingBox {
  const { box, chars, text } = line;
  let x0: number, x1: number;
  if (chars.length === text.length && chars.length > 0) {
    x0 = start === 0 ? box.x : chars[start].x0;
    x1 = end >= text.length ? box.x + box.width : chars[end - 1].x1;
  } else {
    // No character geometry: assume uniform advance.
    const k = box.width / Math.max(1, text.length);
    x0 = box.x + start * k;
    x1 = box.x + end * k;
  }
  return { x: x0, y: box.y, width: Math.max(1, x1 - x0), height: box.height };
}

function wholeLine(line: OcrLine, match: Omit<TextMatch, "start" | "end">): TextMatch {
  return { ...match, start: 0, end: line.text.length };
}

/** Text sitting just under `src`, roughly left-aligned with it (the value of a stacked label/value pair). */
function nearestBelow(lines: OcrLine[], src: OcrLine, skip: number): { index: number; dist: number } | null {
  const h = src.box.height;
  const right = src.box.x + src.box.width;
  let best: { index: number; dist: number } | null = null;
  lines.forEach((cand, j) => {
    const t = cand.text.trim();
    if (j === skip || !t || isMaskedValue(t) || t.split(/\s+/).length > 8) return;
    const gapBelow = cand.box.y - (src.box.y + src.box.height);
    const aligned = cand.box.x > src.box.x - h * 2 && cand.box.x < right + h;
    if (!aligned || gapBelow <= -h * 0.3 || gapBelow >= h * 2.2) return;
    const dist = h + gapBelow * 1.5;
    if (!best || dist < best.dist) best = { index: j, dist };
  });
  return best;
}

/** A value needs real content: icon glyphs and stray OCR characters ("€", "e") are not secrets. */
function isPlausibleValue(text: string): boolean {
  return (text.match(/[A-Za-z0-9]/g) ?? []).length >= 3 || /^\d{3,}$/.test(text);
}

/** "API Key" in one box, the key in the box to its right or just below it. */
function addLabelledValues(lines: OcrLine[], perLine: TextMatch[][]) {
  lines.forEach((label, i) => {
    const severity = labelSeverity(label.text);
    if (!severity) return;
    const h = label.box.height;
    const labelRight = label.box.x + label.box.width;
    // A value on the same row wins over one below (forms put labels left of inputs).
    let best = -1;
    let bestDist = Infinity;
    lines.forEach((cand, j) => {
      const t = cand.text.trim();
      if (j === i || !t || isMaskedValue(t) || !isPlausibleValue(t) || t.split(/\s+/).length > 8) return;
      const gapRight = cand.box.x - labelRight;
      if (verticalOverlap(label.box, cand.box) > 0.5 && gapRight > -h * 0.5 && gapRight < h * 30 && gapRight < bestDist) {
        best = j;
        bestDist = gapRight;
      }
    });
    // Side-by-side fields ("Password | Note"): a far-away neighbour that has its own text
    // underneath is the header of the next column, not this label's value.
    const below = nearestBelow(lines, label, i);
    if (best >= 0 && below && bestDist > h * 6 && nearestBelow(lines, lines[best], best)) best = -1;
    if (best < 0 && below && isPlausibleValue(lines[below.index].text.trim())) best = below.index;
    // The nearest neighbour is another label (e.g. the next form row): no value to redact.
    if (best >= 0 && labelSeverity(lines[best].text)) best = -1;
    if (best >= 0) {
      perLine[best].push(
        wholeLine(lines[best], {
          type: "secret",
          severity,
          confidence: 0.8,
          reason: `Value labelled "${label.text.trim().replace(/[:*]$/, "")}"`,
        }),
      );
    }
  });
}

/** Lines of base64 between BEGIN/END PRIVATE KEY markers. */
function addPrivateKeyBlocks(lines: OcrLine[], perLine: TextMatch[][]) {
  lines.forEach((line, i) => {
    if (!perLine[i].some((m) => m.type === "private_key")) return;
    const h = line.box.height;
    let bottom = line.box.y + line.box.height;
    const below = lines
      .map((l, j) => ({ l, j }))
      .filter(({ l }) => l.box.y >= bottom - h * 0.3 && Math.abs(l.box.x - line.box.x) < h * 4)
      .sort((a, b) => a.l.box.y - b.l.box.y);
    for (const { l, j } of below.slice(0, 80)) {
      if (l.box.y - bottom > h * 1.5) break;
      perLine[j].push(wholeLine(l, { type: "private_key", severity: "high", confidence: 0.95, reason: "Private key" }));
      bottom = l.box.y + l.box.height;
      if (isPrivateKeyEnd(l.text)) break;
    }
  });
}

/** A long token that wraps onto following lines (terminals, narrow panes). */
function addWrappedTokens(lines: OcrLine[], perLine: TextMatch[][]) {
  // A bare fragment of a token: no `KEY=` assignment, and a mix of letters and digits.
  const CONTINUATION = /^(?=.*\d)(?=.*[A-Za-z])[A-Za-z0-9+/_\-.]{8,}={0,2}$/;
  // OCR may split the fragment with a stray space or two.
  const isContinuation = (t: string) => (t.match(/ /g) ?? []).length <= 2 && CONTINUATION.test(t.replace(/ /g, ""));
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i].text.trimEnd();
    const tail = perLine[i].find((m) => TOKEN_TYPES.has(m.type) && m.severity !== "low" && m.end >= text.length);
    if (!tail) continue;
    let cur = lines[i];
    for (let hop = 0; hop < 10; hop++) {
      const h = cur.box.height;
      const next = lines.findIndex(
        (l) =>
          l !== cur &&
          l.box.y > cur.box.y + h * 0.5 &&
          l.box.y - (cur.box.y + h) < h * 0.8 &&
          Math.abs(l.box.x - lines[i].box.x) < h * 2 &&
          isContinuation(l.text.trim()),
      );
      if (next < 0) break;
      perLine[next].push(wholeLine(lines[next], { ...tail, reason: `${tail.reason} (continued)` }));
      cur = lines[next];
    }
  }
}
