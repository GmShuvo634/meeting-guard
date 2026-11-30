import { describe, expect, it } from "vitest";
import { evaluatePolicy, ipInCidr, publicBlockKind, type PolicyInput } from "@/lib/policy/evaluate";
import { presetRules } from "@/lib/policy/presets";
import { parseRules } from "@/lib/policy/schema";

const start = new Date("2026-12-01T10:00:00Z");
const end = new Date("2026-12-01T11:00:00Z");

function input(over: Partial<PolicyInput> = {}): PolicyInput {
  return {
    now: new Date("2026-12-01T10:00:00Z"),
    stage: "open",
    email: "ana@firm.example",
    meeting: { startsAt: start, endsAt: end, status: "active" },
    link: { uses: 0, maxUses: 1, expiresAt: new Date("2026-12-01T11:15:00Z"), revokedAt: null },
    invitee: { blocked: false },
    net: { ip: "203.0.113.9", country: "GB" },
    device: { current: "dev-a", bound: null },
    otp: { verified: false, locked: false },
    ...over,
  };
}

describe("policy engine", () => {
  const rules = parseRules({});

  it("asks for a code when everything else passes", () => {
    expect(evaluatePolicy(rules, input())).toMatchObject({ decision: "challenge", reasons: [] });
  });

  it("allows once the code is verified", () => {
    expect(evaluatePolicy(rules, input({ otp: { verified: true, locked: false } })).decision).toBe("allow");
  });

  it("blocks before the window opens and after it closes", () => {
    expect(evaluatePolicy(rules, input({ now: new Date("2026-12-01T09:49:00Z") })).reasons).toContain("window_not_open");
    expect(evaluatePolicy(rules, input({ now: new Date("2026-12-01T09:50:00Z") })).decision).toBe("challenge");
    expect(evaluatePolicy(rules, input({ now: new Date("2026-12-01T11:16:00Z") })).reasons).toContain("window_closed");
  });

  it("blocks used, revoked, expired links and cancelled meetings", () => {
    expect(evaluatePolicy(rules, input({ link: { uses: 1, maxUses: 1, expiresAt: end, revokedAt: null } })).reasons).toContain("link_used");
    expect(evaluatePolicy(rules, input({ link: { uses: 0, maxUses: 1, expiresAt: end, revokedAt: new Date() } })).reasons[0]).toBe("link_revoked");
    expect(evaluatePolicy(rules, input({ link: { uses: 0, maxUses: 1, expiresAt: new Date("2026-12-01T09:00:00Z"), revokedAt: null } })).reasons).toContain("link_expired");
    expect(evaluatePolicy(rules, input({ meeting: { startsAt: start, endsAt: end, status: "cancelled" } })).reasons).toContain("meeting_cancelled");
  });

  it("reports otp_locked when a locked link is revoked", () => {
    const r = evaluatePolicy(rules, input({ link: { uses: 0, maxUses: 1, expiresAt: end, revokedAt: new Date() }, otp: { verified: false, locked: true } }));
    expect(r.reasons[0]).toBe("otp_locked");
  });

  it("applies identity lists; blocklist beats allowlist", () => {
    const r = parseRules({ identity: { allowedDomains: ["firm.example"], blockedDomains: ["evil.example"] } });
    expect(evaluatePolicy(r, input()).decision).toBe("challenge");
    expect(evaluatePolicy(r, input({ email: "bob@other.example" })).reasons).toContain("email_not_allowed");
    expect(evaluatePolicy(r, input({ email: "x@evil.example" })).reasons).toContain("domain_blocked");
    const both = parseRules({ identity: { allowedDomains: ["evil.example"], blockedDomains: ["evil.example"] } });
    expect(evaluatePolicy(both, input({ email: "x@evil.example" })).decision).toBe("deny");
    expect(evaluatePolicy(parseRules({ identity: { allowedEmails: ["Ana@Firm.example"] } }), input()).decision).toBe("challenge");
  });

  it("blocks invitees flagged as blocked", () => {
    expect(evaluatePolicy(rules, input({ invitee: { blocked: true } })).reasons).toContain("invitee_blocked");
  });

  it("applies network rules and fails closed when an allow-list has no address", () => {
    const deny = parseRules({ network: { denyCidrs: ["203.0.113.0/24"] } });
    expect(evaluatePolicy(deny, input()).reasons).toContain("network_denied");
    const allow = parseRules({ network: { allowCidrs: ["198.51.100.0/24"] } });
    expect(evaluatePolicy(allow, input()).reasons).toContain("network_denied");
    expect(evaluatePolicy(allow, input({ net: { ip: "198.51.100.7", country: null } })).decision).toBe("challenge");
    expect(evaluatePolicy(allow, input({ net: { ip: null, country: null } })).reasons).toContain("network_denied");
    const countries = parseRules({ network: { allowCountries: ["gb"], denyCountries: ["ru"] } });
    expect(evaluatePolicy(countries, input()).decision).toBe("challenge");
    expect(evaluatePolicy(countries, input({ net: { ip: "1.1.1.1", country: "RU" } })).reasons).toContain("country_denied");
    expect(evaluatePolicy(countries, input({ net: { ip: "1.1.1.1", country: null } })).reasons).toContain("country_denied");
  });

  it("device binding: off ignores, soft flags, strict blocks", () => {
    const mismatch = { device: { current: "dev-b", bound: "dev-a" } };
    expect(evaluatePolicy(parseRules({ device: { bind: "off" } }), input(mismatch))).toMatchObject({ decision: "challenge", flags: [] });
    expect(evaluatePolicy(parseRules({ device: { bind: "soft" } }), input(mismatch))).toMatchObject({ decision: "challenge", flags: ["device_mismatch"] });
    expect(evaluatePolicy(parseRules({ device: { bind: "strict" } }), input(mismatch)).reasons).toContain("device_mismatch");
  });

  it("skips the code step when otp is not required", () => {
    expect(evaluatePolicy(parseRules({ otp: { required: false } }), input()).decision).toBe("allow");
  });

  it("reports every failing rule, first one primary", () => {
    const r = evaluatePolicy(rules, input({ now: new Date("2026-12-01T12:00:00Z"), invitee: { blocked: true } }));
    expect(r.reasons.length).toBeGreaterThan(1);
    // Documented order: link state, identity, window, network, device.
    expect(r.reasons[0]).toBe("link_expired");
    expect(r.reasons).toContain("invitee_blocked");
  });

  it("presets parse and tighten as described", () => {
    expect(presetRules("listed_guests").link.maxUses).toBe(1);
    expect(presetRules("strict").device.bind).toBe("strict");
    expect(presetRules("executive").otp.maxAttempts).toBe(2);
  });

  it("maps internal reasons to public pages; policy denials look identical", () => {
    expect(publicBlockKind("window_not_open")).toBe("not_yet_open");
    expect(publicBlockKind("link_used")).toBe("used");
    expect(publicBlockKind("domain_blocked")).toBe("denied");
    expect(publicBlockKind("network_denied")).toBe("denied");
    expect(publicBlockKind("email_not_allowed")).toBe("denied");
  });
});

describe("ipInCidr", () => {
  it("matches IPv4 ranges and exact addresses", () => {
    expect(ipInCidr("10.1.2.3", "10.0.0.0/8")).toBe(true);
    expect(ipInCidr("11.1.2.3", "10.0.0.0/8")).toBe(false);
    expect(ipInCidr("1.2.3.4", "0.0.0.0/0")).toBe(true);
    expect(ipInCidr("1.2.3.4", "1.2.3.4/32")).toBe(true);
    expect(ipInCidr("2001:db8::1", "2001:db8::1")).toBe(true);
  });
  it("never matches garbage", () => {
    expect(ipInCidr("1.2.3.4", "nonsense/8")).toBe(false);
    expect(ipInCidr("1.2.3.999", "1.2.3.0/24")).toBe(false);
    expect(ipInCidr("1.2.3.4", "1.2.3.0/40")).toBe(false);
  });
});
