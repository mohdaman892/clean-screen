import { scan, type TextMatch } from "./types";

const TOKEN = /[A-Za-z0-9+/_\-.~]{20,}={0,2}/g;

export function shannonEntropy(s: string): number {
  const counts = new Map<string, number>();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let h = 0;
  for (const n of counts.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

/**
 * Catch-all for secrets without a known prefix: long tokens that look random.
 * Tuned to stay quiet on identifiers, paths, slugs and prose.
 */
export function detectHighEntropy(text: string): TextMatch[] {
  return scan(text, TOKEN, (m) => {
    const token = m[0].replace(/[.\-_~]+$/, "");
    if (token.length < 20) return null;
    if ((token.match(/\//g) ?? []).length > 1) return null; // file paths
    if (/^[a-z-]+$/.test(token) || /^[a-z]+(?:\.[a-z0-9]+)+$/i.test(token)) return null; // slugs, domains, dotted names
    if (/^\d+$/.test(token)) return null;

    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) {
      return { type: "high_entropy", severity: "low", confidence: 0.5, reason: "Identifier (UUID)" };
    }
    // Mostly-hex (OCR often glues the next word onto a commit hash): treat as a hash.
    const hexRun = /^[0-9a-f]+/i.exec(token)?.[0].length ?? 0;
    if (hexRun >= 32 && hexRun >= token.length * 0.75) {
      return { type: "high_entropy", severity: "low", confidence: 0.5, reason: "Hex string (hash or key)" };
    }
    if (/^[0-9a-f]+$/i.test(token)) {
      return token.length >= 32
        ? { type: "high_entropy", severity: "low", confidence: 0.5, reason: "Hex string (hash or key)" }
        : null;
    }

    const lower = /[a-z]/.test(token), upper = /[A-Z]/.test(token), digit = /\d/.test(token);
    const classes = Number(lower) + Number(upper) + Number(digit);
    const h = shannonEntropy(token);
    if (!digit || classes < 2) return null;
    if ((classes === 3 && h >= 3.6) || (token.length >= 32 && h >= 4.0)) {
      return { end: m.index + token.length, start: m.index, match: { type: "high_entropy", severity: "medium", confidence: Math.min(0.85, 0.45 + (h - 3.5) * 0.4), reason: "Random-looking token (possible secret)" } };
    }
    return null;
  });
}
