import type { PolicyRules } from "./schema";

export type DenyReason =
  | "meeting_cancelled"
  | "link_revoked"
  | "link_used"
  | "link_expired"
  | "window_not_open"
  | "window_closed"
  | "invitee_blocked"
  | "email_not_allowed"
  | "domain_blocked"
  | "network_denied"
  | "country_denied"
  | "device_mismatch"
  | "otp_locked"
  | "invalid_join_url";

export type Stage = "open" | "otp" | "redirect";

export type PolicyInput = {
  now: Date;
  stage: Stage;
  email: string;
  meeting: { startsAt: Date; endsAt: Date; status: string };
  link: { uses: number; maxUses: number; expiresAt: Date; revokedAt: Date | null };
  invitee: { blocked: boolean };
  net: { ip: string | null; country: string | null };
  device: { current: string | null; bound: string | null };
  otp: { verified: boolean; locked: boolean };
};

export type Decision = {
  decision: "allow" | "challenge" | "deny";
  /** All failing rules; the first one is the primary reason. */
  reasons: DenyReason[];
  /** Non-blocking observations the host should see (for example a soft device mismatch). */
  flags: string[];
};

const MIN = 60_000;

export function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

/** IPv4 CIDR match. Exact-match for single addresses (including IPv6). Invalid entries never match. */
export function ipInCidr(ip: string, cidr: string): boolean {
  if (!cidr.includes("/")) return ip.toLowerCase() === cidr.trim().toLowerCase();
  const [range, bitsRaw] = cidr.split("/");
  const bits = Number(bitsRaw);
  const a = ipv4ToInt(ip);
  const b = ipv4ToInt(range ?? "");
  if (a === null || b === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  if (bits === 0) return true;
  const mask = bits === 32 ? 0xffffffff : (~0 << (32 - bits)) >>> 0;
  return ((a & mask) >>> 0) === ((b & mask) >>> 0);
}

/** Pure, deterministic policy decision. Every denial reason is reported; the first is primary. */
export function evaluatePolicy(rules: PolicyRules, input: PolicyInput): Decision {
  const reasons: DenyReason[] = [];
  const flags: string[] = [];
  const { now, meeting, link, invitee, net, device, otp } = input;
  const t = now.getTime();

  // 1. Link and meeting state
  if (meeting.status !== "active") reasons.push("meeting_cancelled");
  if (link.revokedAt) reasons.push(otp.locked ? "otp_locked" : "link_revoked");
  else if (otp.locked) reasons.push("otp_locked");
  if (link.uses >= link.maxUses) reasons.push("link_used");
  if (link.expiresAt.getTime() < t) reasons.push("link_expired");

  // 2. Identity
  const email = input.email.trim().toLowerCase();
  const domain = email.split("@")[1] ?? "";
  if (invitee.blocked) reasons.push("invitee_blocked");
  if (rules.identity.blockedDomains.includes(domain)) reasons.push("domain_blocked");
  const hasAllow = rules.identity.allowedEmails.length > 0 || rules.identity.allowedDomains.length > 0;
  if (hasAllow && !rules.identity.allowedEmails.includes(email) && !rules.identity.allowedDomains.includes(domain)) {
    reasons.push("email_not_allowed");
  }

  // 3. Time window
  const opensAt = meeting.startsAt.getTime() - rules.window.opensMinutesBefore * MIN;
  const closesAt = meeting.endsAt.getTime() + rules.window.closesMinutesAfterEnd * MIN;
  if (t < opensAt) reasons.push("window_not_open");
  if (t > closesAt) reasons.push("window_closed");

  // 4. Network
  if (net.ip) {
    if (rules.network.denyCidrs.some((c) => ipInCidr(net.ip!, c))) reasons.push("network_denied");
    if (rules.network.allowCidrs.length > 0 && !rules.network.allowCidrs.some((c) => ipInCidr(net.ip!, c))) {
      reasons.push("network_denied");
    }
  } else if (rules.network.allowCidrs.length > 0) {
    reasons.push("network_denied"); // allow-list configured but no address known: fail closed
  }
  if (net.country) {
    if (rules.network.denyCountries.includes(net.country)) reasons.push("country_denied");
    if (rules.network.allowCountries.length > 0 && !rules.network.allowCountries.includes(net.country)) {
      reasons.push("country_denied");
    }
  } else if (rules.network.allowCountries.length > 0) {
    reasons.push("country_denied");
  }

  // 5. Device binding (bound at the moment the code is requested, never at page open,
  //    so email security scanners that fetch the link cannot bind the wrong device).
  if (rules.device.bind !== "off" && device.bound && device.current && device.bound !== device.current) {
    if (rules.device.bind === "strict") reasons.push("device_mismatch");
    else flags.push("device_mismatch");
  }

  const unique = [...new Set(reasons)];
  if (unique.length > 0) return { decision: "deny", reasons: unique, flags };

  const needsOtp = rules.otp.required && !otp.verified;
  return { decision: needsOtp ? "challenge" : "allow", reasons: [], flags };
}

export type PublicBlockKind = "not_yet_open" | "expired" | "used" | "invalid" | "denied";

/** Maps internal reasons to what an invitee may be told. Policy denials all look identical. */
export function publicBlockKind(primary: DenyReason): PublicBlockKind {
  switch (primary) {
    case "window_not_open":
      return "not_yet_open";
    case "window_closed":
    case "link_expired":
      return "expired";
    case "link_used":
      return "used";
    case "link_revoked":
    case "meeting_cancelled":
      return "invalid";
    default:
      return "denied";
  }
}
