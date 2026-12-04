import { z } from "zod";
import { parseRules, type PolicyRules } from "./schema";

export type PolicyCategory = "identity" | "window" | "otp" | "link" | "network" | "device";

export type PlatformPolicyKey =
  | "otp_verification"
  | "strict_device_binding"
  | "soft_device_binding"
  | "tight_time_window"
  | "single_use_link"
  | "allowed_domains"
  | "blocked_domains"
  | "ip_allowlist"
  | "country_allowlist";

export type PlatformPolicyDefinition = {
  key: PlatformPolicyKey;
  label: string;
  description: string;
  category: PolicyCategory;
  defaultConfig: Record<string, unknown>;
};

export const PLATFORM_POLICIES: PlatformPolicyDefinition[] = [
  {
    key: "otp_verification",
    label: "Email OTP Verification",
    description: "Require invitees to verify a one-time code sent to their email before joining.",
    category: "otp",
    defaultConfig: { required: true, maxAttempts: 5, ttlMinutes: 10 },
  },
  {
    key: "strict_device_binding",
    label: "Strict Device Binding",
    description: "Lock the join link to the exact device that requested the verification code.",
    category: "device",
    defaultConfig: { bind: "strict" },
  },
  {
    key: "soft_device_binding",
    label: "Soft Device Binding",
    description: "Flag device mismatches for the host without blocking the invitee.",
    category: "device",
    defaultConfig: { bind: "soft" },
  },
  {
    key: "tight_time_window",
    label: "Time Window Restriction",
    description: "Control how many minutes before start and after end the join link is active.",
    category: "window",
    defaultConfig: { opensMinutesBefore: 5, closesMinutesAfterEnd: 10 },
  },
  {
    key: "single_use_link",
    label: "Link Usage Limit",
    description: "Limit how many times a join link can be used (default 1).",
    category: "link",
    defaultConfig: { maxUses: 1 },
  },
  {
    key: "allowed_domains",
    label: "Allowed Email Domains",
    description: "Restrict access to invitees whose email belongs to specific domains.",
    category: "identity",
    defaultConfig: { allowedDomains: [] as string[] },
  },
  {
    key: "blocked_domains",
    label: "Blocked Email Domains",
    description: "Deny access to invitees from specific email domains.",
    category: "identity",
    defaultConfig: { blockedDomains: [] as string[] },
  },
  {
    key: "ip_allowlist",
    label: "IP / CIDR Allowlist",
    description: "Only allow joins from specified IPv4 addresses or CIDR ranges.",
    category: "network",
    defaultConfig: { allowCidrs: [] as string[] },
  },
  {
    key: "country_allowlist",
    label: "Country Allowlist",
    description: "Only allow joins from specified 2-letter ISO country codes.",
    category: "network",
    defaultConfig: { allowCountries: [] as string[] },
  },
];

export const selectedPolicySchema = z.object({
  policyKey: z.enum([
    "otp_verification",
    "strict_device_binding",
    "soft_device_binding",
    "tight_time_window",
    "single_use_link",
    "allowed_domains",
    "blocked_domains",
    "ip_allowlist",
    "country_allowlist",
  ]),
  config: z.record(z.string(), z.unknown()).optional(),
});

export type SelectedPolicy = z.infer<typeof selectedPolicySchema>;

/**
 * Compiles an array of selected platform policies (with optional per-policy config overrides)
 * into a single validated PolicyRules object.
 */
export function compilePolicySet(selected: SelectedPolicy[]): PolicyRules {
  const merged: Record<string, Record<string, unknown>> = {
    identity: {},
    window: {},
    otp: {},
    link: {},
    network: {},
    device: {},
  };

  for (const item of selected) {
    const def = PLATFORM_POLICIES.find((p) => p.key === item.policyKey);
    if (!def) continue;
    const cfg = { ...def.defaultConfig, ...(item.config ?? {}) };
    merged[def.category] = { ...merged[def.category], ...cfg };
  }

  return parseRules(merged);
}
