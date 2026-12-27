import { NextResponse } from "next/server";
import { pingDatabase } from "@/db";

/**
 * Minimal public health check for load balancers & container HEALTHCHECK.
 * Never discloses DB patch versions, Node/OpenSSL versions, or raw error details publicly.
 */
export async function GET() {
  try {
    await pingDatabase();
    return NextResponse.json(
      { status: "ok", timestamp: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { status: "error" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
