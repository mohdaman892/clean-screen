import type { FindingType, Severity } from "../types";

/** A sensitive substring found in a single line of text: `text.slice(start, end)`. */
export interface TextMatch {
  start: number;
  end: number;
  type: FindingType;
  severity: Severity;
  confidence: number;
  reason: string;
}

export type TextDetector = (text: string) => TextMatch[];

/** Run a global regex over `text`, letting `classify` accept, adjust or reject each match. */
export function scan(
  text: string,
  regex: RegExp,
  classify: (match: RegExpExecArray) => Omit<TextMatch, "start" | "end"> | null | { start: number; end: number; match: Omit<TextMatch, "start" | "end"> },
): TextMatch[] {
  const out: TextMatch[] = [];
  regex.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    if (m[0].length === 0) {
      regex.lastIndex++;
      continue;
    }
    const r = classify(m);
    if (!r) continue;
    if ("match" in r) out.push({ start: r.start, end: r.end, ...r.match });
    else out.push({ start: m.index, end: m.index + m[0].length, ...r });
  }
  return out;
}

/** Strip trailing punctuation that regexes for URLs/tokens tend to swallow. */
export function trimTrailing(text: string, start: number, end: number, chars = ".,;:!?)]}'\"`>"): number {
  while (end > start && chars.includes(text[end - 1])) end--;
  return end;
}
