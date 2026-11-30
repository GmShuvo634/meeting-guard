import { getEnv } from "@/lib/env";
import { sha256Hex } from "@/lib/tokens";

export type RequestContext = {
  ip: string | null;
  userAgent: string | null;
  country: string | null;
  deviceHash: string;
};

export function getRequestContext(h: Headers): RequestContext {
  const env = getEnv();
  let ip: string | null = null;
  if (env.TRUST_PROXY) {
    ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
  }
  const userAgent = h.get("user-agent");
  const country = env.COUNTRY_HEADER ? h.get(env.COUNTRY_HEADER)?.toUpperCase() ?? null : null;
  const deviceHash = sha256Hex(`${userAgent ?? ""}|${h.get("accept-language") ?? ""}`).slice(0, 32);
  return { ip, userAgent, country, deviceHash };
}
