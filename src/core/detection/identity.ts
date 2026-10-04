import { scan, type TextMatch } from "./types";

// Verhoeff checksum tables (used by Aadhaar).
const D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

export function verhoeff(digits: string): boolean {
  let c = 0;
  for (let i = 0; i < digits.length; i++) c = D[c][P[i % 8][Number(digits[digits.length - 1 - i])]];
  return c === 0;
}

const AADHAAR = /(?<![\d-])[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}(?![\d-])/g;
const PAN = /\b[A-Z]{3}[PCHFATBLJG][A-Z]\d{4}[A-Z]\b/g;
const SSN = /(?<![\d-])(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}(?![\d-])/g;
const UPI = /\b[A-Za-z0-9.\-_]{2,64}@(?:ok[a-z]{2,10}|ybl|ibl|axl|apl|paytm|upi|icici|sbi|hdfcbank|kotak|axisbank|yesbank|idfcfirst|barodampay|aubank|fbl|jupiteraxis|waaxis|wahdfcbank|waicici|wasbi|pt(?:hdfc|sbi|axis|yes)|freecharge|airtel|jio|slc)\b(?!\.\w)/gi;

export function detectIdentityNumbers(text: string): TextMatch[] {
  return [
    ...scan(text, AADHAAR, (m) =>
      verhoeff(m[0].replace(/\D/g, "")) ? { type: "id_number", severity: "high", confidence: 0.9, reason: "Aadhaar number (checksum valid)" } : null,
    ),
    ...scan(text, PAN, () => ({ type: "id_number", severity: "high", confidence: 0.85, reason: "PAN card number" })),
    ...scan(text, SSN, () => ({ type: "id_number", severity: "high", confidence: 0.85, reason: "US Social Security number" })),
    ...scan(text, UPI, () => ({ type: "id_number", severity: "high", confidence: 0.85, reason: "UPI payment ID" })),
  ];
}
