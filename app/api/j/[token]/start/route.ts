import { appRedirect, qs } from "@/lib/gateway/http";
import { startOtp } from "@/lib/gateway/service";
import { forbidden, isSameOriginRequest } from "@/lib/http/guard";
import { getRequestContext } from "@/lib/request-context";

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!isSameOriginRequest(request)) return forbidden();
  const { token } = await params;
  const form = await request.formData();
  const t = String(form.get("t") ?? "");
  const ctx = getRequestContext(request.headers);
  const r = await startOtp(token, t, ctx);
  const base = `/j/${token}`;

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
