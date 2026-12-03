import { NextResponse } from "next/server";
import { appRedirect, qs } from "@/lib/gateway/http";
import { startOtp } from "@/lib/gateway/service";
import { forbidden, isSameOriginRequest } from "@/lib/http/guard";
import { getRequestContext } from "@/lib/request-context";

async function readTraceId(request: Request): Promise<string> {
  const ct = request.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) {
    const body = (await request.json().catch(() => ({}))) as { t?: unknown };
    return String(body.t ?? "");
  }
  const form = await request.formData();
  return String(form.get("t") ?? "");
}

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const wantsJson = request.headers.get("accept")?.includes("application/json") ?? false;
  if (!isSameOriginRequest(request)) {
    return wantsJson
      ? NextResponse.json({ status: "forbidden", error: "Origin check failed. Refresh the page and try again." }, { status: 403 })
      : forbidden();
  }
  const { token } = await params;
  const t = await readTraceId(request);
  const ctx = getRequestContext(request.headers);
  const r = await startOtp(token, t, ctx);
  const base = `/j/${token}`;

  if (wantsJson) {
    switch (r.status) {
      case "sent":
        return NextResponse.json({ status: "sent" }, { headers: { "Cache-Control": "no-store" } });
      case "cooldown":
        return NextResponse.json(
          { status: "cooldown", retryAfterSec: r.retryAfterSec, error: `Please wait ${r.retryAfterSec} seconds before asking for another code.` },
          { status: 429, headers: { "Cache-Control": "no-store" } },
        );
      case "send_failed":
        return NextResponse.json(
          { status: "send_failed", error: "We could not send the email. Try again in a moment." },
          { status: 502, headers: { "Cache-Control": "no-store" } },
        );
      case "rate_limited":
        return NextResponse.json(
          { status: "rate_limited", error: "Too many attempts. Wait a few minutes and try again." },
          { status: 429, headers: { "Cache-Control": "no-store" } },
        );
      case "blocked":
        return NextResponse.json(
          { status: "blocked", redirectUrl: `${base}?${qs({ b: r.kind })}` },
          { status: 403, headers: { "Cache-Control": "no-store" } },
        );
      default:
        return NextResponse.json({ status: "error", redirectUrl: base }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }
  }

  switch (r.status) {
    case "sent":
      return appRedirect(`${base}?${qs({ step: "code", t })}`);
    case "cooldown":
      return appRedirect(`${base}?${qs({ step: "code", t, e: "cooldown", wait: r.retryAfterSec })}`);
    case "send_failed":
      return appRedirect(`${base}?${qs({ t, e: "send" })}`);
    case "rate_limited":
      return appRedirect(`${base}?${qs({ t, e: "rate" })}`);
    case "blocked":
      return appRedirect(`${base}?${qs({ b: r.kind })}`);
    default:
      return appRedirect(base);
  }
}
