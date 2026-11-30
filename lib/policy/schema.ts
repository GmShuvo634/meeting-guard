import { z } from "zod";

const list = z.array(z.string().trim().toLowerCase()).default([]);

export const policyRulesSchema = z.object({
  identity: z
    .object({
      allowedEmails: list,
      allowedDomains: list,
      blockedDomains: list,
    })
    .prefault({}),
  window: z
    .object({
      opensMinutesBefore: z.number().int().min(0).max(1440).default(10),
      closesMinutesAfterEnd: z.number().int().min(0).max(1440).default(15),
    })
    .prefault({}),
  otp: z
    .object({
      required: z.boolean().default(true),
      maxAttempts: z.number().int().min(1).max(10).default(5),
      ttlMinutes: z.number().int().min(1).max(60).default(10),
    })
    .prefault({}),
  link: z.object({ maxUses: z.number().int().min(1).max(10).default(1) }).prefault({}),
  network: z
    .object({
      allowCidrs: z.array(z.string()).default([]),
      denyCidrs: z.array(z.string()).default([]),
      allowCountries: z.array(z.string().trim().toUpperCase()).default([]),
      denyCountries: z.array(z.string().trim().toUpperCase()).default([]),
    })
    .prefault({}),
  device: z.object({ bind: z.enum(["off", "soft", "strict"]).default("soft") }).prefault({}),
});

export type PolicyRules = z.infer<typeof policyRulesSchema>;

export function parseRules(input: unknown): PolicyRules {
  return policyRulesSchema.parse(input ?? {});
}
