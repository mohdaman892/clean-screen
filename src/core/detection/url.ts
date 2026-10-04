import { isPrivateIpv4 } from "./ip";
import { scan, trimTrailing, type TextMatch } from "./types";

// One slash is tolerated: OCR sometimes drops the second ("https:/host").
const URL_RE = /\b(?:(?:https?|wss?|ftp):\/\/?|www\.)[^\s<>"'`]+/gi;
const INTERNAL_HOST_RE = /\b(?:localhost(?::\d{2,5})?|(?:[a-z0-9-]+\.)+(?:internal|local|corp|lan|intranet|private|localdomain|svc|home\.arpa)(?::\d{2,5})?)(?:\/[^\s<>"'`]*)?/gi;

const SECRET_PARAM = /[?&#;](?:token|access_token|id_token|refresh_token|auth|authorization|key|api_key|apikey|secret|client_secret|password|passwd|pwd|sig|signature|code|session|sessionid|sid|jwt|x-amz-signature|x-amz-credential|x-amz-security-token|awsaccesskeyid)=/i;
const INTERNAL_HINT = /(?:^|[.\-/])(?:internal|intranet|staging|stage|dev|admin|corp|vpn|jenkins|grafana|kibana|k8s|kube|prometheus|vault|private|sandbox|preprod|uat)(?:[.\-/:]|$)/i;
const INTERNAL_TLD = /\.(?:internal|local|corp|lan|intranet|private|localdomain|svc)$/i;
// Long opaque path segments are usually document/share IDs that grant access.
const OPAQUE_ID = /\/[A-Za-z0-9_-]{24,}(?:[/?#]|$)/;

function classify(url: string): Omit<TextMatch, "start" | "end"> {
  const host = url.replace(/^[a-z]+:\/\/?/i, "").split(/[/?#]/)[0].replace(/:\d+$/, "").replace(/^[^@]*@/, "");
  if (SECRET_PARAM.test(url)) return { type: "url", severity: "high", confidence: 0.95, reason: "URL containing a credential parameter" };
  if (/^[a-z]+:\/\/[^\s/@]+:[^\s/@]+@/i.test(url)) return { type: "url", severity: "high", confidence: 0.95, reason: "URL with embedded credentials" };
  const isIp = /^\d+\.\d+\.\d+\.\d+$/.test(host);
  const internal = host === "localhost" || (isIp ? isPrivateIpv4(host) : INTERNAL_HINT.test(host) || INTERNAL_TLD.test(host));
  if (internal) return { type: "url", severity: "medium", confidence: 0.9, reason: "Internal URL" };
  if (isIp) return { type: "url", severity: "medium", confidence: 0.85, reason: "URL pointing at a server IP" };
  if (OPAQUE_ID.test(url)) return { type: "url", severity: "medium", confidence: 0.7, reason: "URL with a private-looking identifier" };
  return { type: "url", severity: "low", confidence: 0.6, reason: "URL" };
}

export function detectUrls(text: string): TextMatch[] {
  const out: TextMatch[] = [];
  const covered: Array<[number, number]> = [];
  for (const re of [URL_RE, INTERNAL_HOST_RE]) {
    out.push(
      ...scan(text, re, (m) => {
        const end = trimTrailing(text, m.index, m.index + m[0].length);
        if (covered.some(([s, e]) => m.index >= s && end <= e)) return null;
        // Skip email domains like "john@corp.local" — the email detector owns those.
        if (re === INTERNAL_HOST_RE && text[m.index - 1] === "@") return null;
        covered.push([m.index, end]);
        return { start: m.index, end, match: classify(text.slice(m.index, end)) };
      }),
    );
  }
  return out;
}
