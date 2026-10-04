import { scan, type TextMatch } from "./types";

const OCTET = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
const IPV4 = new RegExp(`(?<![\\d.])${OCTET}(?:\\.${OCTET}){3}(?:/\\d{1,2})?(?::\\d{1,5})?(?!\\.?\\d)`, "g");
const IPV6 = /(?<![\w:.])(?:[A-Fa-f0-9]{1,4}:){2,7}(?::|[A-Fa-f0-9]{1,4})(?:::?[A-Fa-f0-9]{1,4})*(?![\w:])/g;

const NOT_SENSITIVE = new Set(["0.0.0.0", "255.255.255.255", "255.255.255.0", "255.255.0.0", "255.0.0.0", "127.0.0.1", "8.8.8.8", "8.8.4.4", "1.1.1.1", "1.0.0.1"]);

export function isPrivateIpv4(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}

export function detectIps(text: string): TextMatch[] {
  const v4 = scan(text, IPV4, (m) => {
    const ip = m[0].split(/[/:]/)[0];
    if (NOT_SENSITIVE.has(ip)) return null;
    // Version strings like "v1.2.3.4" or "1.0.0.0" are rarely addresses.
    if (/[vV]$/.test(text.slice(0, m.index))) return null;
    return isPrivateIpv4(ip)
      ? { type: "ip", severity: "medium", confidence: 0.9, reason: "Internal IP address" }
      : { type: "ip", severity: "medium", confidence: 0.8, reason: "IP address" };
  });
  const v6 = scan(text, IPV6, (m) => {
    const s = m[0];
    const groups = s.split(":").filter(Boolean).length;
    // Avoid clock times (12:30:45) and similar colon-separated numbers.
    if (!/[a-fA-F]/.test(s) && groups < 5) return null;
    if (!s.includes("::") && groups < 4) return null;
    return { type: "ip", severity: "medium", confidence: 0.75, reason: "IPv6 address" };
  });
  return [...v4, ...v6];
}
