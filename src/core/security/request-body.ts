import { NextResponse, type NextRequest } from "next/server";

export type BodyReadResult<T> =
  | { ok: true; data: T }
  | { ok: false; response: NextResponse };

/**
 * Streams a request body up to `maxBytes` so attackers cannot bypass size limits
 * with missing/forged `Content-Length` headers and OOM the Node.js process.
 */
export async function readBytesWithLimit(
  request: NextRequest,
  maxBytes: number,
): Promise<BodyReadResult<Buffer>> {
  const clHeader = request.headers.get("content-length");
  if (clHeader !== null) {
    const declared = Number(clHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: `Request payload exceeds the ${maxBytes} byte limit.` },
          { status: 413 },
        ),
      };
    }
  }

  if (!request.body) {
    return { ok: true, data: Buffer.alloc(0) };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return {
          ok: false,
          response: NextResponse.json(
            { error: `Request payload exceeds the ${maxBytes} byte limit.` },
            { status: 413 },
          ),
        };
      }
      chunks.push(value);
    }
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Failed to read request body." }, { status: 400 }),
    };
  }

  return { ok: true, data: Buffer.concat(chunks, total) };
}

export async function readJsonBodyWithLimit(
  request: NextRequest,
  maxBytes: number,
): Promise<BodyReadResult<unknown>> {
  const raw = await readBytesWithLimit(request, maxBytes);
  if (!raw.ok) return raw;
  try {
    return { ok: true, data: JSON.parse(raw.data.toString("utf8")) };
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 }),
    };
  }
}
