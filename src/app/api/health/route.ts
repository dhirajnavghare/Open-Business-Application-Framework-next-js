import { NextResponse } from "next/server";
import { pingDatabase } from "@/db";

/**
 * Minimal public health check for load balancers & container HEALTHCHECK.
 * Never discloses DB patch versions, Node/OpenSSL versions, or raw error details publicly.
 */
let lastHealthyAt = 0;
const HEALTH_CACHE_MS = 3_000;

export async function GET() {
  try {
    const now = Date.now();
    if (now - lastHealthyAt > HEALTH_CACHE_MS) {
      await pingDatabase();
      lastHealthyAt = now;
    }
    return NextResponse.json(
      { status: "ok", timestamp: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    lastHealthyAt = 0;
    return NextResponse.json(
      { status: "error" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
