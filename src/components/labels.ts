import type { FindingType, Region } from "@/core/types";

export const TYPE_LABEL: Record<FindingType, { one: string; many: string }> = {
  api_key: { one: "API key", many: "API keys" },
  jwt: { one: "JWT", many: "JWTs" },
  private_key: { one: "private key", many: "private key lines" },
  email: { one: "email", many: "emails" },
  phone: { one: "phone number", many: "phone numbers" },
  ip: { one: "IP address", many: "IP addresses" },
  url: { one: "URL", many: "URLs" },
  secret: { one: "secret", many: "secrets" },
  credit_card: { one: "payment detail", many: "payment details" },
  id_number: { one: "ID number", many: "ID numbers" },
  high_entropy: { one: "token", many: "tokens" },
  qr_code: { one: "QR code", many: "QR codes" },
  manual: { one: "manual area", many: "manual areas" },
};

export function regionType(r: Region): FindingType {
  return r.finding?.type ?? "manual";
}

export function regionLabel(r: Region): string {
  const t = TYPE_LABEL[regionType(r)].one;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Show enough of a value to recognize it, never the whole secret. */
export function maskValue(text: string): string {
  const t = text.trim();
  if (t.length <= 4) return "•".repeat(t.length);
  if (t.length <= 10) return t.slice(0, 2) + "•".repeat(Math.min(8, t.length - 2));
  return `${t.slice(0, 4)}${"•".repeat(6)}${t.slice(-3)}`;
}

export function summarize(regions: Region[]): string {
  const counts = new Map<FindingType, number>();
  for (const r of regions) if (r.enabled && r.finding) counts.set(r.finding.type, (counts.get(r.finding.type) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([type, n]) => `${n} ${n === 1 ? TYPE_LABEL[type].one : TYPE_LABEL[type].many}`)
    .join(" · ");
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
