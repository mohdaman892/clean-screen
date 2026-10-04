import { describe, expect, it } from "vitest";
import type { OcrLine } from "../types";
import { detectBrowserChrome } from "./browser-chrome";
import { ibanValid, luhn } from "./credit-card";
import { detectInLines, detectInText, spanBox } from "./detector";
import { verhoeff } from "./identity";

/** The sensitive substrings found in `text`, with their types. */
function found(text: string) {
  return detectInText(text)
    .filter((m) => m.severity !== "low")
    .map((m) => [m.type, text.slice(m.start, m.end)]);
}

function line(text: string, x: number, y: number, h = 20): OcrLine {
  const w = text.length * h * 0.6;
  return {
    text,
    confidence: 0.99,
    box: { x, y, width: w, height: h },
    chars: [...text].map((_, i) => ({ x0: x + i * h * 0.6, x1: x + (i + 1) * h * 0.6 })),
  };
}

describe("secrets", () => {
  it.each([
    ["AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE", "AKIAIOSFODNN7EXAMPLE"],
    ["token: ghp_aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789", "ghp_aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789"],
    ["OPENAI_API_KEY=sk-proj-Ab3dEf6hIj9kLm2nOp5qRs8tUv", "sk-proj-Ab3dEf6hIj9kLm2nOp5qRs8tUv"],
    ["key sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv", "sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv"],
    ["STRIPE=sk_live_51HxYzAbCdEfGhIjKl", "sk_live_51HxYzAbCdEfGhIjKl"],
    ["xoxb-123456789012-abcdefghijkl", "xoxb-123456789012-abcdefghijkl"],
    ["maps key AIzaSyA1b2C3d4E5f6G7h8I9j0KlMnOpQrStUvW", "AIzaSyA1b2C3d4E5f6G7h8I9j0KlMnOpQrStUvW"],
  ])("%s", (text, secret) => {
    expect(found(text).map(([, s]) => s)).toContain(secret);
  });

  it("hides only the credentials of a connection string", () => {
    expect(found("DATABASE_URL=postgres://admin:hunter2@db.internal:5432/app")).toEqual([
      ["secret", "admin:hunter2@db.internal:5432/app"],
    ]);
  });

  it("flags PEM private key headers", () => {
    expect(found("-----BEGIN RSA PRIVATE KEY-----")[0][0]).toBe("private_key");
  });
});

describe("keyword values", () => {
  it.each([
    ["Password: my-secret-password", "my-secret-password"],
    ["DB_PASSWORD=hunter2", "hunter2"],
    ['"client_secret": "a8f5f167f44f4964e6c998dee827110c",', "a8f5f167f44f4964e6c998dee827110c"],
    ["Authorization: Bearer abc.def.ghi-123", "abc.def.ghi-123"],
    ["my password is Tr0ub4dor&3", "Tr0ub4dor&3"],
  ])("%s", (text, secret) => {
    expect(found(text).map(([, s]) => s)).toContain(secret);
  });

  it.each([
    "password: string;",
    "Password: ********",
    "token = process.env.API_TOKEN",
    "API_KEY=${API_KEY}",
    "Forgot password?",
  ])("ignores %s", (text) => {
    expect(found(text).filter(([t]) => t === "secret")).toEqual([]);
  });
});

describe("jwt", () => {
  it("detects the demo token", () => {
    expect(found("Bearer eyJhbGciOiJIUzI1NiJ9.test.payload")).toEqual([["jwt", "eyJhbGciOiJIUzI1NiJ9.test.payload"]]);
  });
});

describe("contact details", () => {
  it.each([
    ["User: john@example.com", "john@example.com"],
    ["Phone: +91 98765 43210", "+91 98765 43210"],
    ["call 9876543210 now", "9876543210"],
    ["+1 555 123 4567", "+1 555 123 4567"],
    ["(415) 555-2671", "(415) 555-2671"],
  ])("%s", (text, value) => {
    expect(found(text).map(([, s]) => s)).toContain(value);
  });

  it.each(["v1.2.3", "2024-10-04", "12:30:45", "Total: 1,234,567.89", "build 20241004123", "Order #1696411234"])(
    "no phone in %s",
    (text) => {
      expect(found(text).filter(([t]) => t === "phone")).toEqual([]);
    },
  );

  it("does not treat SSH remotes as email", () => {
    expect(found("git@github.com:acme/app.git").filter(([t]) => t === "email")).toEqual([]);
  });
});

describe("network", () => {
  it("flags internal IPs and URLs", () => {
    expect(found("IP: 192.168.1.42")).toEqual([["ip", "192.168.1.42"]]);
    expect(found("Internal server: https://internal-api.example.com")).toEqual([["url", "https://internal-api.example.com"]]);
    expect(found("see https://api.acme.com/v1?token=abc123")[0][0]).toBe("url");
  });

  it("keeps public URLs low severity and ignores versions", () => {
    expect(found("Docs: https://nextjs.org/docs")).toEqual([]);
    expect(found("node v20.11.1.0")).toEqual([]);
    expect(found("netmask 255.255.255.0")).toEqual([]);
  });
});

describe("financial & identity", () => {
  it("validates checksums", () => {
    expect(luhn("4242424242424242")).toBe(true);
    expect(luhn("4242424242424241")).toBe(false);
    expect(ibanValid("GB82 WEST 1234 5698 7654 32")).toBe(true);
    expect(verhoeff("234123412346")).toBe(true);
  });

  it.each([
    ["Card: 4242 4242 4242 4242", "credit_card"],
    ["IBAN GB82 WEST 1234 5698 7654 32", "credit_card"],
    ["Aadhaar: 2341 2341 2346", "id_number"],
    ["PAN ABCPE1234F", "id_number"],
    ["SSN 123-45-6789", "id_number"],
    ["Pay to aman@okhdfcbank", "id_number"],
  ])("%s", (text, type) => {
    expect(found(text).map(([t]) => t)).toContain(type);
  });

  it("ignores invalid numbers", () => {
    expect(found("Card: 4242 4242 4242 4241").filter(([t]) => t === "credit_card")).toEqual([]);
    expect(found("ID 2341 2341 2345").filter(([t]) => t === "id_number")).toEqual([]);
  });
});

describe("entropy", () => {
  it("flags random tokens but not identifiers", () => {
    expect(found("X-Session: q8Zr2LmP0vXa9TbK4nWc7Yd1")).toHaveLength(1);
    expect(found("ReactDOMServerRenderingStream")).toEqual([]);
    expect(found("node_modules/next/dist/server/lib/router.js")).toEqual([]);
    expect(found("commit 9fceb02d0ae598e95dc970b74767f19372d61af8")).toEqual([]);
  });
});

describe("layout rules", () => {
  it("redacts only the secret part of a line", () => {
    const l = line("API_KEY=sk-test-example-not-real", 100, 50);
    const [f] = detectInLines([l]);
    expect(f.text).toBe("sk-test-example-not-real");
    expect(f.boundingBox.x).toBeCloseTo(100 + 8 * 12);
    expect(spanBox(l, 0, l.text.length).width).toBeCloseTo(l.box.width);
  });

  it("pairs a label with the value to its right", () => {
    const findings = detectInLines([line("API Key", 20, 100), line("q8Zr2LmP0vXa", 300, 102)]);
    expect(findings.map((f) => f.text)).toEqual(["q8Zr2LmP0vXa"]);
  });

  it("pairs a label with the value below it", () => {
    const findings = detectInLines([line("Password", 20, 100), line("correct horse", 22, 126)]);
    expect(findings.map((f) => f.text)).toEqual(["correct horse"]);
  });

  it("covers every line of a PEM block", () => {
    const lines = [
      line("-----BEGIN PRIVATE KEY-----", 10, 10),
      line("MIIEvQIBADANBgkqhkiG9w0BAQEFAASC", 10, 34),
      line("BKcwggSjAgEAAoIBAQC7VJTUt9Us8cKj", 10, 58),
      line("-----END PRIVATE KEY-----", 10, 82),
      line("unrelated text", 10, 160),
    ];
    expect(detectInLines(lines).filter((f) => f.type === "private_key")).toHaveLength(4);
  });

  it("repairs OCR artifacts: spaces in hostnames and inside tokens", () => {
    expect(detectInLines([line("login ok user=chen.atlas@delta. com", 0, 0)]).map((f) => f.text)).toEqual(["chen.atlas@delta. com"]);
    expect(detectInLines([line("token=ghp_gL3tQumSyohAwdbTkmndNE28u9Eouwgg lmYa", 0, 0)]).map((f) => f.text)).toEqual([
      "ghp_gL3tQumSyohAwdbTkmndNE28u9Eouwgg lmYa",
    ]);
    expect(found("Mobile:+91 96237 72072")).toEqual([["phone", "+91 96237 72072"]]);
    expect(detectInLines([line("UPI: priya61 @okhdfcbank", 0, 0)]).map((f) => f.text)).toEqual(["priya61 @okhdfcbank"]);
    expect(detectInLines([line("DATABASE_URL=postgres://arjun: 7MwskAa5Avei@db.delta.internal:5432/app", 0, 0)]).map((f) => f.text)).toEqual([
      "arjun: 7MwskAa5Avei@db.delta.internal:5432/app",
    ]);
    expect(found("https:/lumen-internal.delta.corp/api/v2")).toEqual([["url", "https:/lumen-internal.delta.corp/api/v2"]]);
    expect(detectInLines([line("Updated by lucas.nova@ atlas.co.in", 0, 0)]).map((f) => f.text)).toEqual(["lucas.nova@ atlas.co.in"]);
    expect(detectInLines([line("SLACK_B0T_T0KEN=xoxb-711693937602-646273053189-uAa0j rmAeeKyDF9lrz48DKkY", 0, 0)]).map((f) => f.text)).toEqual([
      "xoxb-711693937602-646273053189-uAa0j rmAeeKyDF9lrz48DKkY",
    ]);
    expect(detectInLines([line("use ghp_PuUckJhQHtIYUGMqnxRWSb1f1KIWh1Ds3xOP Thanks", 0, 0)]).map((f) => f.text)).toEqual([
      "ghp_PuUckJhQHtIYUGMqnxRWSb1f1KIWh1Ds3xOP",
    ]);
  });

  it("prefers a same-row value over the next label below", () => {
    const findings = detectInLines([line("Password", 20, 100), line("ember-Jg2hbe!93", 400, 100), line("Webhook URL", 20, 144)]);
    expect(findings.map((f) => f.text)).toEqual(["ember-Jg2hbe!93"]);
  });

  it("pairs a label with the value below it, not the header of the next column", () => {
    // Google Password Manager: "Password" over its input, "Note" (with its own text below) to the right.
    const lines = [
      line("Username", 631, 199, 16), line("Sites", 955, 198, 17),
      line("chen.dev42", 650, 233, 16), line("Password", 631, 276, 14),
      line("Note", 954, 275, 17), line("orbit-Kq7!lumen", 649, 307, 18),
      line("No note added", 966, 310, 18),
    ];
    expect(detectInLines(lines).map((f) => f.text)).toEqual(["orbit-Kq7!lumen"]);
  });

  it("ignores icon glyphs under a navigation label", () => {
    expect(detectInLines([line("Passwords", 58, 106, 20), line("€", 59, 147, 20)])).toEqual([]);
  });

  it("does not treat the next KEY=value line as a wrapped token", () => {
    const lines = [line("ADMIN_PASSWORD=lumen-JWZBe8!21", 10, 10), line("NODE_ENV=production", 10, 33)];
    expect(detectInLines(lines).map((f) => f.text)).toEqual(["lumen-JWZBe8!21"]);
  });

  it("follows tokens that wrap onto the next line", () => {
    const lines = [line("token=ghp_aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789", 10, 10), line("Xk29fLq0Zr8vB3", 10, 33)];
    expect(detectInLines(lines).map((f) => f.text)).toContain("Xk29fLq0Zr8vB3");
  });
});

describe("browser chrome", () => {
  it("finds an address bar under the tab strip", () => {
    const lines = [line("GitHub - acme/app", 80, 8, 14), line("github.com/acme/app/settings", 160, 44, 16), line("Settings", 40, 140)];
    const chrome = detectBrowserChrome(lines, 1440, 900);
    expect(chrome?.cropTop).toBeGreaterThan(60);
    expect(chrome?.cropTop).toBeLessThan(140);
  });

  it("ignores URLs in page content", () => {
    expect(detectBrowserChrome([line("https://example.com", 200, 500)], 1440, 900)).toBeNull();
  });
});
