import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Engine files copied in by scripts/setup-assets.mjs (git-ignored, third-party, minified).
    "public/ort/**",
    "public/tesseract/**",
    "public/paddleocr/**",
    "public/models/**",
  ]),
]);

export default eslintConfig;
