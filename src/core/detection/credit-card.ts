import { scan, type TextMatch } from "./types";

const CARD = /(?<![\d-])(?:\d[ -]?){12,18}\d(?![\d-])/g;
const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g;
// Major network prefixes (Visa, Mastercard, Amex, Discover, JCB, Diners, RuPay, UnionPay, Maestro).
const ISSUER = /^(?:4|5[1-5]|2[2-7]|3[47]|3[068]|35|6(?:011|5|4[4-9]|0|2)|50|5[6-9])/;

export function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = digits.charCodeAt(digits.length - 1 - i) - 48;
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

export function ibanValid(iban: string): boolean {
  const s = iban.replace(/\s/g, "");
  if (s.length < 15 || s.length > 34) return false;
  const rearranged = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of rearranged) {
    const v = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const d of v) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1;
}

export function detectPaymentDetails(text: string): TextMatch[] {
  const cards = scan(text, CARD, (m) => {
    const digits = m[0].replace(/\D/g, "");
    if (digits.length < 13 || digits.length > 19 || !ISSUER.test(digits) || !luhn(digits)) return null;
    return { type: "credit_card", severity: "high", confidence: 0.95, reason: "Payment card number (checksum valid)" };
  });
  const ibans = scan(text, IBAN, (m) =>
    ibanValid(m[0]) ? { type: "credit_card", severity: "high", confidence: 0.95, reason: "IBAN bank account number" } : null,
  );
  return [...cards, ...ibans];
}
