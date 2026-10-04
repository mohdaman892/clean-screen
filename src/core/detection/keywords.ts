import type { Severity } from "../types";
import { scan, type TextMatch } from "./types";

const STRONG = "pass(?:word|wd|phrase|code)?|pwd|secret|token|api[_\\- ]?key|apikey|access[_\\- ]?key|private[_\\- ]?key|client[_\\- ]?secret|credentials?|bearer|authorization|auth[_\\- ]?token|conn(?:ection)?[_\\- ]?string|dsn";
const WEAK = "auth|session(?:[_\\- ]?id)?|cookie|otp|pin|cvv|cvc|ssn|signature|salt";

/**
 * `KEY = value`, `"key": "value"`, `Key: value`. The key may be part of a larger identifier
 * (DB_PASSWORD, stripeSecretKey, x-api-key). Only the value is reported.
 */
const KEY_VALUE = new RegExp(
  `(?<key>[A-Za-z0-9_.\\-]*?(?:${STRONG}|${WEAK})[A-Za-z0-9_.\\-]*)["']?\\s*(?::=|=>|[:=])\\s*(?<value>"[^"]*"|'[^']*'|(?:Bearer|Basic|Token)\\s+\\S+|\\S+)`,
  "gi",
);
const PROSE = /\b(?:password|passcode|pwd|pin)\s+(?:is|was|=)\s+(?<value>\S+)/gi;
const BEARER = /\b(?:Bearer|Basic)\s+(?<value>[A-Za-z0-9._~+/-]{8,}=*)/g;

// Values that are not secrets: placeholders, masked input, types, env references.
const NOT_A_SECRET = /^(?:[*•●·.xX_-]+|<[^>]*>|\[[^\]]*\]|\{\{.*\}\}|\$\{.*\}|\$[A-Z_]+|process\.env\.\w+|os\.environ.*|env\(.*|null|nil|none|undefined|true|false|string|str|number|int|boolean|bool|any|required|optional|redacted|hidden|changeme|\*+|\(|\{|\[|\d{1,2})[,;]?$/i;

function severityFor(key: string): Severity {
  return new RegExp(`(?:${STRONG})`, "i").test(key) ? "high" : "medium";
}

function valueMatch(text: string, valueStart: number, rawValue: string, key: string, reason: string): TextMatch | null {
  let value = rawValue;
  let start = valueStart;
  // Drop wrapping quotes and trailing separators so only the secret itself is covered.
  if (/^["']/.test(value)) {
    value = value.slice(1);
    start++;
  }
  value = value.replace(/["',;]+$/, "");
  const scheme = /^(?:Bearer|Basic|Token)\s+/i.exec(value);
  if (scheme) {
    value = value.slice(scheme[0].length);
    start += scheme[0].length;
  }
  if (!value || NOT_A_SECRET.test(value)) return null;
  const severity = severityFor(key);
  return { start, end: start + value.length, type: "secret", severity, confidence: severity === "high" ? 0.9 : 0.7, reason };
}

export function detectKeywordValues(text: string): TextMatch[] {
  const out: TextMatch[] = [];
  for (const re of [KEY_VALUE, PROSE]) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const g = m.groups!;
      const key = g.key ?? m[0];
      const valueStart = m.index + m[0].length - g.value.length;
      const match = valueMatch(text, valueStart, g.value, key, `Value of "${key.trim().slice(0, 32)}"`);
      if (match) out.push(match);
    }
  }
  out.push(
    ...scan(text, BEARER, (m) => {
      const start = m.index + m[0].length - m.groups!.value.length;
      return { start, end: m.index + m[0].length, match: { type: "secret", severity: "high", confidence: 0.9, reason: "Authorization credential" } };
    }),
  );
  return out;
}

const LABEL = new RegExp(
  `^(?:[A-Za-z]+[ _-]){0,2}(?:${STRONG}|${WEAK}|account number|routing number|card number|credit card|aadhaar(?: number)?|pan(?: number)?|iban|ssn|social security number|recovery code|backup codes?|seed phrase|mnemonic)\\s*[:*]?$`,
  "i",
);

/** A line that is only a label ("API Key", "Password:") — its value sits in a neighbouring box. */
export function labelSeverity(text: string): Severity | null {
  const t = text.trim();
  if (t.length > 40 || !LABEL.test(t)) return null;
  return new RegExp(`(?:${STRONG})|number|card|aadhaar|iban|ssn|code|seed|mnemonic`, "i").test(t) ? "high" : "medium";
}

export function isMaskedValue(text: string): boolean {
  return /^[\s*•●·.]+$/.test(text) || /^[*•●·]{3,}\s*\S{0,4}$/.test(text.trim());
}
