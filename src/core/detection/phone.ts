import { scan, type TextMatch } from "./types";

// A run of digits with common separators, optionally starting with "+".
const CANDIDATE = /(?<![\w+.\-/]|\d:)\+?\(?\d[\d\s().-]{6,20}\d(?![\w.\-/:]?\d)/g;

const NANP = /^\+?1?[\s.-]?\(?[2-9]\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{4}$/;
const DATE_OR_TIME = /^\d{1,4}[-./]\d{1,2}[-./]\d{1,4}$|^\d{1,2}:\d{2}/;

export function detectPhones(text: string): TextMatch[] {
  return scan(text, CANDIDATE, (m) => {
    const raw = m[0].trim();
    const digits = raw.replace(/\D/g, "");
    if (DATE_OR_TIME.test(raw) || /^(\d)\1+$/.test(digits)) return null;
    // Dotted groups like 10.0.0.12 or 1.2.3 are IPs / versions, not phone numbers.
    if (/^\d+(\.\d+){2,}$/.test(raw)) return null;

    if (raw.startsWith("+")) {
      if (digits.length < 8 || digits.length > 15) return null;
      return { type: "phone", severity: "high", confidence: 0.9, reason: "International phone number" };
    }
    const separated = /[\s().-]/.test(raw);
    // Indian mobile: 10 digits starting 6–9 (optionally with a leading 0).
    const local = digits.length === 11 && digits.startsWith("0") ? digits.slice(1) : digits;
    if (local.length === 10 && /^[6-9]/.test(local) && (separated || digits.length === 10)) {
      return { type: "phone", severity: "high", confidence: separated ? 0.85 : 0.7, reason: "Phone number" };
    }
    if (separated && NANP.test(raw)) {
      return { type: "phone", severity: "high", confidence: 0.8, reason: "Phone number" };
    }
    return null;
  });
}
