/**
 * Checks whether an error thrown by mysql2/Drizzle is a unique constraint violation (errno 1062).
 */
export function isDuplicateKeyError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { errno?: number; code?: string; cause?: { errno?: number; code?: string } };
  const errno = e.errno ?? e.cause?.errno;
  const code = e.code ?? e.cause?.code;
  return errno === 1062 || code === "ER_DUP_ENTRY";
}
