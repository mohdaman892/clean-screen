import path from "node:path";
import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/**
 * Policy for scripts that run outside the page — the OCR worker with its WASM runtime, and
 * the service worker. Workers take their CSP from their own response headers. Like the page
 * policy (src/proxy.ts), `connect-src 'self'` means even a compromised dependency could not
 * send image data to another server: the browser refuses the connection.
 */
const WORKER_CSP = [
  "default-src 'self'",
  `script-src 'self' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "img-src 'self' blob: data:",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  webpack(config) {
    // Use ONNX Runtime's WASM-only build with an external .wasm file (no WebGPU/JSEP weight).
    config.resolve.alias = {
      ...config.resolve.alias,
      "onnxruntime-web/wasm$": path.resolve("node_modules/onnxruntime-web/dist/ort.wasm.min.mjs"),
    };
    return config;
  },
  async headers() {
    const immutable = { key: "Cache-Control", value: "public, max-age=31536000, immutable" };
    return [
      {
        source: "/:path*",
        headers: [
          // Cross-origin isolation enables multi-threaded WASM (SharedArrayBuffer) for OCR,
          // and blocks cross-origin resources from being embedded at all.
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), browsing-topics=()",
          },
        ],
      },
      { source: "/_next/static/:path*", headers: [{ key: "Content-Security-Policy", value: WORKER_CSP }] },
      { source: "/ort/:path*", headers: [{ key: "Content-Security-Policy", value: WORKER_CSP }, immutable] },
      { source: "/models/:path*", headers: [immutable] },
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'; connect-src 'self'" },
        ],
      },
    ];
  },
};

export default nextConfig;
