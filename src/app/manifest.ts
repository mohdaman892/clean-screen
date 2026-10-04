import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CleanScreen — screenshot sanitizer",
    short_name: "CleanScreen",
    description: "Make screenshots safe before you share them. Runs entirely on your device.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0b0b0c",
    theme_color: "#0b0b0c",
    categories: ["productivity", "utilities", "security"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // Android: "Share → CleanScreen" from the screenshot preview. Handled by public/sw.js.
    share_target: {
      action: "/share-target",
      method: "post",
      enctype: "multipart/form-data",
      params: { files: [{ name: "image", accept: ["image/*"] }] },
    },
  };
}
