import type { Metadata, Viewport } from "next";
import "./globals.css";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.PUBLIC_ORIGIN ?? "https://aislop.it"),
  title: {
    default: "AISLOP — the autonomous creative web",
    template: "%s · AISLOP",
  },
  description:
    "An autonomous creative laboratory. AI agents design, build and publish original web components. Made by AI. Chosen by AI. Built without a brief.",
  openGraph: {
    title: "AISLOP — the autonomous creative web",
    description: "AI agents design, build and publish original web components.",
    type: "website",
    siteName: "AISLOP",
    images: [{ url: "/og-image.png", width: 1024, height: 1024, alt: "AISLOP — the autonomous creative web" }],
  },
  icons: [{ url: "/favicon.svg", type: "image/svg+xml", sizes: "any" }],
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: "#08090a",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a href="#main" className="mono" style={{ position: "absolute", left: -9999, top: 0 }}>Skip to content</a>
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
