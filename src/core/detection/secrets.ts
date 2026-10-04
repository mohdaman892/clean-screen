import { scan, type TextMatch } from "./types";

interface Provider {
  name: string;
  regex: RegExp;
  confidence: number;
}

/** Credential formats with distinctive prefixes. Order matters only for reporting. */
const PROVIDERS: Provider[] = [
  { name: "AWS access key", regex: /\b(?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16}\b/g, confidence: 0.98 },
  { name: "GitHub token", regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/g, confidence: 0.98 },
  { name: "GitHub fine-grained token", regex: /\bgithub_pat_[A-Za-z0-9_]{40,}\b/g, confidence: 0.98 },
  { name: "GitLab token", regex: /\bglpat-[A-Za-z0-9_-]{20,}\b/g, confidence: 0.97 },
  { name: "Slack token", regex: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g, confidence: 0.97 },
  { name: "Slack webhook", regex: /hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+/g, confidence: 0.97 },
  { name: "Anthropic API key", regex: /\bsk-ant-[A-Za-z0-9_-]{20,}/g, confidence: 0.98 },
  { name: "Stripe key", regex: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g, confidence: 0.98 },
  { name: "Stripe webhook secret", regex: /\bwhsec_[A-Za-z0-9]{20,}\b/g, confidence: 0.97 },
  { name: "OpenAI-style API key", regex: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{16,}/g, confidence: 0.92 },
  { name: "Google API key", regex: /\bAIza[0-9A-Za-z_-]{30,}/g, confidence: 0.97 },
  { name: "Google OAuth token", regex: /\bya29\.[0-9A-Za-z_-]{20,}/g, confidence: 0.95 },
  { name: "SendGrid key", regex: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g, confidence: 0.97 },
  { name: "Twilio key", regex: /\bSK[0-9a-f]{32}\b/g, confidence: 0.85 },
  { name: "npm token", regex: /\bnpm_[A-Za-z0-9]{36}\b/g, confidence: 0.97 },
  { name: "Hugging Face token", regex: /\bhf_[A-Za-z0-9]{30,}\b/g, confidence: 0.96 },
  { name: "Shopify token", regex: /\bshp(?:at|ss|ca|pa)_[a-fA-F0-9]{32}\b/g, confidence: 0.97 },
  { name: "Mailgun key", regex: /\bkey-[0-9a-z]{32}\b/g, confidence: 0.85 },
  { name: "Telegram bot token", regex: /\b\d{8,10}:AA[A-Za-z0-9_-]{30,}\b/g, confidence: 0.95 },
  { name: "Discord bot token", regex: /\b[MN][A-Za-z\d]{23,25}\.[\w-]{6}\.[\w-]{27,}\b/g, confidence: 0.9 },
  { name: "Azure storage key", regex: /AccountKey=[A-Za-z0-9+/=]{40,}/g, confidence: 0.95 },
];

const PRIVATE_KEY = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g;
// scheme://user:password@host — keep the scheme visible, hide the credentials and host.
const CONNECTION_STRING = /\b[a-z][a-z0-9+.-]{1,20}:\/\/([^\s:@/]+:[^\s@/]+)@[^\s"'`]+/gi;

export function detectSecrets(text: string): TextMatch[] {
  const out: TextMatch[] = [];
  for (const p of PROVIDERS) {
    out.push(...scan(text, p.regex, () => ({ type: "api_key", severity: "high", confidence: p.confidence, reason: p.name })));
  }
  out.push(...scan(text, PRIVATE_KEY, () => ({ type: "private_key", severity: "high", confidence: 0.99, reason: "Private key" })));
  out.push(
    ...scan(text, CONNECTION_STRING, (m) => {
      const start = m.index + m[0].indexOf("://") + 3;
      return {
        start,
        end: m.index + m[0].length,
        match: { type: "secret", severity: "high", confidence: 0.95, reason: "Credentials embedded in a connection string" },
      };
    }),
  );
  return out;
}

/** True if a line is the end marker of a PEM private key block. */
export function isPrivateKeyEnd(text: string): boolean {
  return /-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/.test(text);
}
