/**
 * Cheap CSRF guard for the few non-Server-Action endpoints. Server Actions already have their own
 * origin check; route handlers do not. Non-browser clients may omit both headers and are allowed.
 */
export function isSameOriginRequest(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;

  const origin = request.headers.get("origin");
  if (!origin) return true;

  try {
    const actual = new URL(origin).origin;
    const expected = new URL(process.env.APP_URL ?? "http://localhost:3000").origin;
    if (actual === expected) return true;
    // Development convenience only: localhost and 127.0.0.1 are the same machine.
    // Never widen this in production; a Host-header/DNS-rebinding trick must not pass.
    if (process.env.NODE_ENV !== "production" && isLoopback(actual) && isLoopback(expected)) return true;
    return false;
  } catch {
    return false;
  }
}

function isLoopback(origin: string) {
  try {
    const host = new URL(origin).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  } catch {
    return false;
  }
}

export function forbidden() {
  return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });
}
