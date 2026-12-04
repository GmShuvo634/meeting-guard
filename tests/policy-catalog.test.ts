import { describe, expect, it } from "vitest";
import { compilePolicySet } from "@/lib/policy/catalog";

describe("compilePolicySet", () => {
  it("compiles default policy rules when given single policies", () => {
    const rules = compilePolicySet([
      { policyKey: "otp_verification" },
      { policyKey: "strict_device_binding" },
      { policyKey: "tight_time_window" },
    ]);

    expect(rules.otp.required).toBe(true);
    expect(rules.device.bind).toBe("strict");
    expect(rules.window.opensMinutesBefore).toBe(5);
    expect(rules.window.closesMinutesAfterEnd).toBe(10);
  });

  it("applies per-policy config overrides", () => {
    const rules = compilePolicySet([
      { policyKey: "allowed_domains", config: { allowedDomains: ["acme.com", "example.org"] } },
      { policyKey: "single_use_link", config: { maxUses: 3 } },
    ]);

    expect(rules.identity.allowedDomains).toEqual(["acme.com", "example.org"]);
    expect(rules.link.maxUses).toBe(3);
  });
});
