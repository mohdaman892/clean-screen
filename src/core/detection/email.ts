import { scan, type TextMatch } from "./types";

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,24}/g;

export function detectEmails(text: string): TextMatch[] {
  return scan(text, EMAIL, (m) => {
    // `git@github.com:org/repo` is an SSH remote, not a person's address.
    if (/^git@/i.test(m[0]) && text[m.index + m[0].length] === ":") return null;
    return { type: "email", severity: "high", confidence: 0.95, reason: "Email address" };
  });
}
