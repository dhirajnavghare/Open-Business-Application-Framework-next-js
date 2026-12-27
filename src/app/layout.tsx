import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Toaster } from "sonner";
import { PwaRegister } from "@/components/pwa-register";
import "./globals.css";

export const instant = false;

const appUrl = process.env.APP_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: {
    default: "OBAF — Open Business Application Framework",
    template: "%s | OBAF",
  },
  description:
    "Apache-2.0 quantum-safe, capability-driven modular business application platform.",
  openGraph: {
    type: "website",
    title: "OBAF — Open Business Application Framework",
    description:
      "Quantum-safe, capability-driven modular business platform for GST billing, C&F depots, logistics, units, and client portals.",
    siteName: "OBAF",
  },
  twitter: {
    card: "summary",
    title: "OBAF — Open Business Application Framework",
    description:
      "Apache-2.0 quantum-safe modular business platform (Next.js 16.5, MariaDB/MySQL, NIST FIPS 203/204/205).",
  },
};

export const viewport: Viewport = {
  themeColor: "#0f766e",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Reading headers forces per-request SSR so Next.js attaches matching CSP nonces to every <script> tag.
  await headers();
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased font-sans">
        {children}
        <Toaster position="top-right" richColors closeButton />
        <PwaRegister />
      </body>
    </html>
  );
}
