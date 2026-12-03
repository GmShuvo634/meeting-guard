import { NextResponse } from "next/server";
import { appRedirect, externalRedirect, qs } from "@/lib/gateway/http";
import { verifyOtp } from "@/lib/gateway/service";
import { forbidden, isSameOriginRequest } from "@/lib/http/guard";
import { getRequestContext } from "@/lib/request-context";

async function readVerifyPayload(request: Request): Promise<{ t: string; code: string }> {
  const ct = request.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) {
    const body = (await request.json().catch(() => ({}))) as { t?: unknown; code?: unknown };
    return { t: String(body.t ?? ""), code: String(body.code ?? "") };
  }
  const form = await request.formData();
  return { t: String(form.get("t") ?? ""), code: String(form.get("code") ?? "") };
}

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const wantsJson = request.headers.get("accept")?.includes("application/json") ?? false;
  if (!isSameOriginRequest(request)) {
    return wantsJson
      ? NextResponse.json({ status: "forbidden", error: "Origin check failed. Refresh the page and try again." }, { status: 403 })
      : forbidden();
  }
  const { token } = await params;
  const { t, code } = await readVerifyPayload(request);
  const ctx = getRequestContext(request.headers);
  const r = await verifyOtp(token, t, code, ctx);
  const base = `/j/${token}`;

  if (wantsJson) {
    switch (r.status) {
      case "redirect":
        return NextResponse.json({ status: "redirect", redirectUrl: r.url }, { headers: { "Cache-Control": "no-store" } });
      case "otp_invalid":
        return NextResponse.json(
          {
            status: "otp_invalid",
            attemptsLeft: r.attemptsLeft,
            error: `That code is not right. ${r.attemptsLeft} attempt${r.attemptsLeft === 1 ? "" : "s"} left.`,
          },
          { status: 400, headers: { "Cache-Control": "no-store" } },
        );
      case "otp_expired":
        return NextResponse.json(
          { status: "otp_expired", error: "That code expired or was replaced. Request a new one." },
          { status: 400, headers: { "Cache-Control": "no-store" } },
        );
      case "locked":
        return NextResponse.json(
          { status: "locked", redirectUrl: `${base}?${qs({ b: "denied" })}` },
          { status: 403, headers: { "Cache-Control": "no-store" } },
        );
      case "blocked":
        return NextResponse.json(
          { status: "blocked", redirectUrl: `${base}?${qs({ b: r.kind })}` },
          { status: 403, headers: { "Cache-Control": "no-store" } },
        );
      case "rate_limited":
        return NextResponse.json(
          { status: "rate_limited", error: "Too many attempts. Wait a few minutes and try again." },
          { status: 429, headers: { "Cache-Control": "no-store" } },
        );
      default:
        return NextResponse.json({ status: "error", redirectUrl: base }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }
  }

  switch (r.status) {
    case "redirect":
      // The Teams URL is released only here, after every checkpoint passed, and only as an HTTP redirect.
      return externalRedirect(r.url);
    case "otp_invalid":
      return appRedirect(`${base}?${qs({ step: "code", t, e: "invalid", left: r.attemptsLeft })}`);
    case "otp_expired":
      return appRedirect(`${base}?${qs({ step: "code", t, e: "expired" })}`);
    case "locked":
      return appRedirect(`${base}?${qs({ b: "denied" })}`);
    case "blocked":
      return appRedirect(`${base}?${qs({ b: r.kind })}`);
    case "rate_limited":
      return appRedirect(`${base}?${qs({ step: "code", t, e: "rate" })}`);
    default:
      return appRedirect(base);
  }
}
