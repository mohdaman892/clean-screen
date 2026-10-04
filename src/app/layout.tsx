import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "CleanScreen — make screenshots safe to share",
  description:
    "Paste a screenshot. API keys, tokens, emails, phone numbers and IPs are found and redacted on your device. Nothing is uploaded.",
  applicationName: "CleanScreen",
  appleWebApp: { capable: true, title: "CleanScreen", statusBarStyle: "black-translucent" },
  icons: { apple: "/icons/apple-touch-icon.png" },
  referrer: "no-referrer",
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f7f5" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0b0c" },
  ],
  colorScheme: "light dark",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Theme is resolved on the server from a cookie, so there's no flash and no inline script.
  const theme = (await cookies()).get("cs-theme")?.value;
  const themeClass = theme === "dark" || theme === "light" ? theme : "";
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${themeClass} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
