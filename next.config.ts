import type { NextConfig } from "next";

const isStandalone = process.env.NEXT_OUTPUT_MODE === "standalone";

const nextConfig: NextConfig = {
  output: isStandalone ? "standalone" : undefined,
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  reactStrictMode: true,
  serverExternalPackages: [
    "mysql2",
    "@react-pdf/renderer",
    "qrcode",
    "pino",
  ],
  images: {
    unoptimized: true,
  },
  async headers() {
    const baseHeaders = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
      {
        key: "Permissions-Policy",
        value: "camera=(self), microphone=(), geolocation=(self), payment=()",
      },
    ];
    return [
      {
        source: "/sw.js",
        headers: [
          ...baseHeaders,
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        ],
      },
      {
        source: "/manifest.webmanifest",
        headers: baseHeaders,
      },
    ];
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "8mb",
    },
    // Hostinger's build sandbox blocks loopback TCP sockets required by Turbopack's
    // default childProcesses runtime, and Node 24.13.1+ falls back unless forced.
    turbopackPluginRuntimeStrategy:
      process.env.TURBOPACK_RUNTIME_STRATEGY === "childProcesses"
        ? "childProcesses"
        : "forceWorkerThreads",
  },
};

export default nextConfig;
