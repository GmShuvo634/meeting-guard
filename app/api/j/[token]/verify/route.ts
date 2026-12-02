import { appRedirect, externalRedirect, qs } from "@/lib/gateway/http";
import { verifyOtp } from "@/lib/gateway/service";
import { forbidden, isSameOriginRequest } from "@/lib/http/guard";
import { getRequestContext } from "@/lib/request-context";

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!isSameOriginRequest(request)) return forbidden();
  const { token } = await params;
  const form = await request.formData();
  const t = String(form.get("t") ?? "");
  const code = String(form.get("code") ?? "");
  const ctx = getRequestContext(request.headers);
  const r = await verifyOtp(token, t, code, ctx);
  const base = `/j/${token}`;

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
