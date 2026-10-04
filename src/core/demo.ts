/**
 * A synthetic "terminal" screenshot for the demo button. Every credential in it is fake.
 * It is rendered to a PNG blob and goes through exactly the same pipeline as an upload.
 */

const LINES: Array<[string, string] | [string]> = [
  ["# Production API — demo data. Every credential below is fake."],
  [""],
  ["API_KEY=", "sk-test-example-not-real"],
  ["AWS_ACCESS_KEY_ID=", "AKIAIOSFODNN7EXAMPLE"],
  [""],
  ["User: ", "john@example.com"],
  ["Phone: ", "+91 98765 43210"],
  [""],
  ["Internal server: ", "https://internal-api.example.com"],
  ["IP: ", "192.168.1.42"],
  [""],
  ["Authorization: ", "Bearer eyJhbGciOiJIUzI1NiJ9.test.payload"],
  ["Password: ", "my-secret-password"],
];

export async function generateDemoScreenshot(): Promise<Blob> {
  const scale = 2;
  const W = 1180, H = 560;
  const canvas = new OffscreenCanvas(W * scale, H * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);

  // Window
  ctx.fillStyle = "#16161a";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#222228";
  ctx.fillRect(0, 0, W, 38);
  ctx.fillStyle = "#2c2c33";
  ctx.fillRect(0, 38, W, 1);
  (["#ff5f57", "#febc2e", "#28c840"] as const).forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(20 + i * 20, 19, 6, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.font = "500 13px ui-sans-serif, -apple-system, 'Segoe UI', sans-serif";
  ctx.fillStyle = "#9b9ba5";
  ctx.textAlign = "center";
  ctx.fillText("zsh — ~/acme/api — cat .env.production", W / 2, 24);
  ctx.textAlign = "left";

  // "Demo" pill
  ctx.fillStyle = "#3b2a10";
  ctx.beginPath();
  ctx.roundRect(W - 168, 52, 148, 24, 12);
  ctx.fill();
  ctx.fillStyle = "#f5b04a";
  ctx.font = "600 11px ui-sans-serif, -apple-system, 'Segoe UI', sans-serif";
  ctx.fillText("DEMO · FAKE SECRETS", W - 152, 68);

  // Terminal content
  const mono = "15px ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
  ctx.font = mono;
  let y = 80;
  ctx.fillStyle = "#6ee7a8";
  ctx.fillText("➜", 28, y);
  ctx.fillStyle = "#7dd3fc";
  ctx.fillText("api", 50, y);
  ctx.fillStyle = "#e4e4e7";
  ctx.fillText("cat .env.production", 88, y);
  y += 36;
  for (const [key, value] of LINES) {
    if (key.startsWith("#")) {
      ctx.fillStyle = "#71717a";
      ctx.fillText(key, 28, y);
    } else if (key) {
      ctx.fillStyle = "#c4b5fd";
      ctx.fillText(key, 28, y);
      ctx.fillStyle = "#fde68a";
      ctx.fillText(value ?? "", 28 + ctx.measureText(key).width, y);
    }
    y += key ? 28 : 12;
  }
  ctx.fillStyle = "#6ee7a8";
  ctx.fillText("➜", 28, y + 10);
  ctx.fillStyle = "#e4e4e7";
  ctx.fillRect(50, y - 3, 9, 17);

  return canvas.convertToBlob({ type: "image/png" });
}
