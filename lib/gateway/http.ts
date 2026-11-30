import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";

/** Redirects within the app by building the URL from APP_URL, never from request headers (open-redirect safe). */
export function appRedirect(path: string) {
  const res = NextResponse.redirect(new URL(path, getEnv().APP_URL), 303);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}

export function externalRedirect(url: string) {
  const res = NextResponse.redirect(url, 303);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}

export function qs(params: Record<string, string | number | undefined>) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") u.set(k, String(v));
  return u.toString();
}
