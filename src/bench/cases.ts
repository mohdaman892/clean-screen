/**
 * Synthetic screenshots with exact ground truth, for measuring detection + redaction quality.
 * Every secret is randomly generated (seeded) and fake. The renderer records the pixel box of
 * each sensitive span, and of benign spans that must *not* be redacted.
 */
import type { BoundingBox, FindingType } from "@/core/types";

export interface Truth {
  type: FindingType | "chrome";
  text: string;
  box: BoundingBox;
}

export interface BenchCase {
  name: string;
  blob: Blob;
  width: number;
  height: number;
  sensitive: Truth[];
  benign: Truth[];
  chromeBottom?: number;
}

type Span = { text: string; color?: string; type?: FindingType; benign?: boolean };
type Line = Span[];

// --- seeded fake data -------------------------------------------------------------------------

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const HEX = "0123456789abcdef";

function fake(r: () => number) {
  const pick = (alphabet: string, n: number) => Array.from({ length: n }, () => alphabet[Math.floor(r() * alphabet.length)]).join("");
  const word = () => ["acme", "nova", "orbit", "delta", "pixel", "atlas", "ember", "lumen"][Math.floor(r() * 8)];
  const name = () => ["priya", "arjun", "maria", "chen", "olivia", "rahul", "fatima", "lucas"][Math.floor(r() * 8)];
  const b64url = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  const luhnComplete = (prefix: string, len: number) => {
    const digits = prefix + pick("0123456789", len - prefix.length - 1);
    for (let d = 0; d < 10; d++) {
      const s = digits + d;
      let sum = 0;
      for (let i = 0; i < s.length; i++) {
        let v = Number(s[s.length - 1 - i]);
        if (i % 2) v = v * 2 > 9 ? v * 2 - 9 : v * 2;
        sum += v;
      }
      if (sum % 10 === 0) return s;
    }
    return digits + "0";
  };
  return {
    aws: () => "AKIA" + pick(UPPER, 16),
    github: () => "ghp_" + pick(ALNUM, 36),
    openai: () => "sk-proj-" + pick(ALNUM, 32),
    stripe: () => "sk_live_" + pick(ALNUM, 24),
    slack: () => `xoxb-${pick("0123456789", 12)}-${pick("0123456789", 12)}-${pick(ALNUM, 24)}`,
    google: () => "AIza" + pick(ALNUM, 35),
    jwt: () => `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: pick("0123456789", 8), name: name() })}.${pick(ALNUM, 22)}`,
    generic: () => pick(ALNUM, 32),
    password: () => `${word()}-${pick(ALNUM, 6)}!${pick("0123456789", 2)}`,
    email: () => `${name()}.${word()}@${word()}${[".io", ".com", ".dev", ".co.in"][Math.floor(r() * 4)]}`,
    phoneIn: () => `+91 9${pick("0123456789", 4)} ${pick("0123456789", 5)}`,
    phoneUs: () => `+1 (415) ${2 + Math.floor(r() * 7)}${pick("0123456789", 2)}-${pick("0123456789", 4)}`,
    ip: () => `10.${Math.floor(r() * 250)}.${Math.floor(r() * 250)}.${2 + Math.floor(r() * 250)}`,
    ip192: () => `192.168.${Math.floor(r() * 250)}.${2 + Math.floor(r() * 250)}`,
    host: () => `https://${word()}-internal.${word()}.corp/api/v2`,
    card: () => luhnComplete("4", 16).replace(/(\d{4})(?=\d)/g, "$1 "),
    pan: () => pick("ABCDEFGHIJKLMNOPQRSTUVWXYZ", 3) + "P" + pick("ABCDEFGHIJKLMNOPQRSTUVWXYZ", 1) + pick("0123456789", 4) + pick("ABCDEFGHIJKLMNOPQRSTUVWXYZ", 1),
    upi: () => `${name()}${pick("0123456789", 2)}@okhdfcbank`,
    sha: () => pick(HEX, 40),
    dbUrl: () => `postgres://${name()}:${pick(ALNUM, 12)}@db.${word()}.internal:5432/app`,
    word,
    name,
  };
}

// --- renderer ---------------------------------------------------------------------------------

interface Style {
  width: number;
  scale: number;
  bg: string;
  fg: string;
  font: string;
  lineHeight: number;
  x: number;
  y: number;
}

async function render(name: string, style: Style, lines: Line[], extra?: (ctx: OffscreenCanvasRenderingContext2D) => number): Promise<BenchCase> {
  const height = style.y + lines.length * style.lineHeight + 40;
  const canvas = new OffscreenCanvas(style.width * style.scale, height * style.scale);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(style.scale, style.scale);
  ctx.fillStyle = style.bg;
  ctx.fillRect(0, 0, style.width, height);
  const chromeBottom = extra?.(ctx);
  ctx.font = style.font;
  ctx.textBaseline = "alphabetic";
  const sensitive: Truth[] = [];
  const benign: Truth[] = [];
  const ascent = ctx.measureText("Hg").actualBoundingBoxAscent;
  const descent = ctx.measureText("Hg").actualBoundingBoxDescent;
  lines.forEach((line, i) => {
    let x = style.x;
    const baseline = style.y + i * style.lineHeight;
    for (const span of line) {
      ctx.fillStyle = span.color ?? style.fg;
      ctx.fillText(span.text, x, baseline);
      const w = ctx.measureText(span.text).width;
      const box = { x: x * style.scale, y: (baseline - ascent) * style.scale, width: w * style.scale, height: (ascent + descent) * style.scale };
      if (span.type) sensitive.push({ type: span.type, text: span.text, box });
      if (span.benign) benign.push({ type: "url", text: span.text, box });
      x += w;
    }
  });
  const blob = await canvas.convertToBlob({ type: "image/png" });
  return { name, blob, width: canvas.width, height: canvas.height, sensitive, benign, chromeBottom: chromeBottom ? chromeBottom * style.scale : undefined };
}

const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
const SANS = "ui-sans-serif, -apple-system, 'Segoe UI', Roboto, sans-serif";

const kv = (key: string, value: string, type: FindingType, sep = "="): Line => [{ text: key + sep, color: "#c4b5fd" }, { text: value, color: "#fde68a", type }];
const prose = (text: string): Line => [{ text, benign: true }];

export async function buildCases(seed: number): Promise<BenchCase[]> {
  const f = fake(rng(seed));
  const cases: Promise<BenchCase>[] = [];

  cases.push(
    render("terminal-env", { width: 900, scale: 2, bg: "#16161a", fg: "#e4e4e7", font: `14px ${MONO}`, lineHeight: 24, x: 24, y: 40 }, [
      [{ text: "$ cat .env.production", benign: true }],
      kv("AWS_ACCESS_KEY_ID", f.aws(), "api_key"),
      kv("GITHUB_TOKEN", f.github(), "api_key"),
      kv("OPENAI_API_KEY", f.openai(), "api_key"),
      kv("STRIPE_SECRET_KEY", f.stripe(), "api_key"),
      kv("SLACK_BOT_TOKEN", f.slack(), "api_key"),
      kv("GOOGLE_MAPS_KEY", f.google(), "api_key"),
      kv("SESSION_SECRET", f.generic(), "secret"),
      kv("DATABASE_URL=postgres://", f.dbUrl().replace("postgres://", ""), "secret", ""),
      kv("ADMIN_PASSWORD", f.password(), "secret"),
      [{ text: "NODE_ENV=production", benign: true }],
      [{ text: "PORT=8080", benign: true }],
    ]),
  );

  cases.push(
    render("light-editor-json", { width: 1040, scale: 2, bg: "#ffffff", fg: "#24292f", font: `13px ${MONO}`, lineHeight: 21, x: 24, y: 36 }, [
      [{ text: "{" }],
      [{ text: '  "name": "billing-service",', benign: true }],
      [{ text: '  "version": "2.14.3",', benign: true }],
      [{ text: '  "apiKey": "', color: "#0550ae" }, { text: f.generic(), type: "secret", color: "#0a3069" }, { text: '",' }],
      [{ text: '  "password": "', color: "#0550ae" }, { text: f.password(), type: "secret", color: "#0a3069" }, { text: '",' }],
      [{ text: '  "owner": "', color: "#0550ae" }, { text: f.email(), type: "email", color: "#0a3069" }, { text: '",' }],
      [{ text: '  "host": "', color: "#0550ae" }, { text: f.ip(), type: "ip", color: "#0a3069" }, { text: '",' }],
      [{ text: '  "token": "', color: "#0550ae" }, { text: f.jwt(), type: "jwt", color: "#0a3069" }, { text: '"' }],
      [{ text: "}" }],
    ]),
  );

  cases.push(
    render("chat-sans", { width: 820, scale: 2, bg: "#ffffff", fg: "#1d1c1d", font: `15px ${SANS}`, lineHeight: 30, x: 28, y: 44 }, [
      [{ text: `${f.name()}: hey, can you call me at `, benign: false }, { text: f.phoneUs(), type: "phone" }],
      [{ text: "or on my India number ", benign: false }, { text: f.phoneIn(), type: "phone" }],
      [{ text: "my work email is " }, { text: f.email(), type: "email" }],
      [{ text: "here's the token for staging " }, { text: f.github(), type: "api_key" }],
      [{ text: "the box is at " }, { text: f.ip192(), type: "ip" }, { text: " if you need it" }],
      prose("The build finished in 3.2s and v2.4.1 shipped on 2024-10-04."),
      prose("Standup moved to 12:30, total spend was $1,249.99 this month."),
      prose("See the docs at https://nextjs.org/docs for details."),
    ]),
  );

  cases.push(
    render(
      "form-dashboard",
      { width: 900, scale: 1, bg: "#f6f8fa", fg: "#1f2328", font: `14px ${SANS}`, lineHeight: 44, x: 40, y: 60 },
      [
        [{ text: "API Key" }, { text: "                              " }, { text: f.generic().slice(0, 24), type: "secret" }],
        [{ text: "Password" }, { text: "                            " }, { text: f.password(), type: "secret" }],
        [{ text: "Webhook URL" }, { text: "                       " }, { text: f.host(), type: "url" }],
        [{ text: "Contact" }, { text: "                              " }, { text: f.email(), type: "email" }],
        [{ text: "Region", benign: true }, { text: "                               " }, { text: "us-east-1", benign: true }],
      ],
    ),
  );

  cases.push(
    render("small-dense-logs", { width: 1100, scale: 1, bg: "#0d1117", fg: "#c9d1d9", font: `11px ${MONO}`, lineHeight: 16, x: 12, y: 24 }, [
      [{ text: "12:01:07 INFO  request from " }, { text: f.ip(), type: "ip" }, { text: " GET /api/users 200 12ms" }],
      [{ text: "12:01:08 INFO  login ok user=" }, { text: f.email(), type: "email" }],
      [{ text: "12:01:09 DEBUG Authorization: Bearer " }, { text: f.jwt(), type: "jwt" }],
      [{ text: "12:01:09 INFO  commit " }, { text: f.sha(), benign: true }, { text: " deployed" }],
      [{ text: "12:01:10 WARN  retrying upstream " }, { text: f.ip192(), type: "ip" }, { text: ":5432" }],
      [{ text: "12:01:11 INFO  worker pool size=16 queue=0", benign: true }],
    ]),
  );

  cases.push(
    render(
      "browser-chrome",
      { width: 1280, scale: 2, bg: "#ffffff", fg: "#1f2328", font: `15px ${SANS}`, lineHeight: 32, x: 40, y: 150 },
      [
        [{ text: "Repository secrets", benign: true }],
        [{ text: "DEPLOY_TOKEN  " }, { text: f.github(), type: "api_key" }],
        [{ text: "Updated by " }, { text: f.email(), type: "email" }],
        prose("Secrets are encrypted and only exposed to selected workflows."),
        prose("Environment secrets are available in jobs that reference the environment."),
        prose("Organization secrets can be shared with multiple repositories."),
      ],
      (ctx) => {
        ctx.fillStyle = "#dfe1e5";
        ctx.fillRect(0, 0, 1280, 40);
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.roundRect(80, 8, 240, 32, [8, 8, 0, 0]);
        ctx.fill();
        ctx.fillStyle = "#3c4043";
        ctx.font = `12px ${SANS}`;
        ctx.fillText("Settings · acme/api", 100, 29);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 40, 1280, 46);
        ctx.fillStyle = "#f1f3f4";
        ctx.beginPath();
        ctx.roundRect(110, 47, 900, 32, 16);
        ctx.fill();
        ctx.fillStyle = "#202124";
        ctx.font = `14px ${SANS}`;
        ctx.fillText("github.com/acme/api/settings/secrets/actions", 140, 68);
        ctx.fillStyle = "#dadce0";
        ctx.fillRect(0, 86, 1280, 1);
        return 87;
      },
    ),
  );

  cases.push(
    render("consumer-ids", { width: 760, scale: 2, bg: "#fffdf8", fg: "#2d2a26", font: `16px ${SANS}`, lineHeight: 34, x: 32, y: 48 }, [
      [{ text: "Card: " }, { text: f.card(), type: "credit_card" }],
      [{ text: "PAN: " }, { text: f.pan(), type: "id_number" }],
      [{ text: "UPI: " }, { text: f.upi(), type: "id_number" }],
      [{ text: "Mobile: " }, { text: f.phoneIn(), type: "phone" }],
      [{ text: "IBAN: " }, { text: "GB82 WEST 1234 5698 7654 32", type: "credit_card" }],
      prose("Order #48213 · Delivered on 12 Sep 2025"),
    ]),
  );

  cases.push(
    render("low-contrast", { width: 900, scale: 2, bg: "#2b2b30", fg: "#77777f", font: `13px ${MONO}`, lineHeight: 22, x: 24, y: 36 }, [
      kv("export AWS_ACCESS_KEY_ID", f.aws(), "api_key"),
      kv("export DB_PASSWORD", f.password(), "secret"),
      [{ text: "# contact " }, { text: f.email(), type: "email" }],
    ]),
  );

  const longToken = f.openai();
  cases.push(
    render("wide-line", { width: 2400, scale: 1, bg: "#ffffff", fg: "#111111", font: `13px ${MONO}`, lineHeight: 22, x: 10, y: 30 }, [
      [
        { text: "2025-09-12T10:22:41.118Z level=info msg=\"outbound request\" service=payments region=ap-south-1 latency_ms=118 retries=0 status=200 " },
        { text: "api_key=" },
        { text: longToken, type: "api_key" },
      ],
    ]),
  );

  const wrapped = f.github() + f.generic();
  cases.push(
    render("wrapped-token", { width: 520, scale: 2, bg: "#101014", fg: "#e4e4e7", font: `14px ${MONO}`, lineHeight: 22, x: 16, y: 32 }, [
      [{ text: "token=" }, { text: wrapped.slice(0, 40), type: "api_key" }],
      [{ text: wrapped.slice(40), type: "api_key" }],
    ]),
  );

  return Promise.all(cases);
}
