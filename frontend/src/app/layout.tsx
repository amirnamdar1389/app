import type { Metadata, Viewport } from "next";
import "@fontsource/vazirmatn/400.css";
import "@fontsource/vazirmatn/500.css";
import "@fontsource/vazirmatn/600.css";
import "@fontsource/vazirmatn/700.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "زیرا چت — Zirra Chat",
  description: "پیام‌رسان مدرن، سریع و امن زیرا چت | zirra.ir",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/icons/zirra-logo.svg", type: "image/svg+xml" },
      { url: "/icons/zirra-64.webp", type: "image/webp" },
      { url: "/icons/zirra-64.png", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0284c7",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <body className="antialiased selection:bg-sky-200 selection:text-slate-900">
        {children}
      </body>
    </html>
  );
}
