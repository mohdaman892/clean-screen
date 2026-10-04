import { scan, type TextMatch } from "./types";

const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{3,}(?:\.[A-Za-z0-9_-]*)?/g;

function decodesToJsonHeader(segment: string): boolean {
  try {
    const b64 = segment.replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)));
    return typeof json === "object" && json !== null && ("alg" in json || "typ" in json);
  } catch {
    return false;
  }
}

export function detectJwts(text: string): TextMatch[] {
  return scan(text, JWT, (m) => {
    const valid = decodesToJsonHeader(m[0].split(".")[0]);
    return {
      type: "jwt",
      severity: "high",
      confidence: valid ? 0.98 : 0.85,
      reason: valid ? "JSON Web Token" : "Token resembling a JWT",
    };
  });
}
