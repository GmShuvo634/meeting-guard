import { parseRules, type PolicyRules } from "./schema";

export const presetIds = ["listed_guests", "strict", "executive"] as const;
export type PresetId = (typeof presetIds)[number];

export const presetInfo: Record<PresetId, { label: string; description: string }> = {
  listed_guests: {
    label: "Listed guests",
    description: "Invited emails only. Emailed code, single-use link, 10 minutes before start.",
  },
  strict: {
    label: "Strict",
    description: "Tight time window, 3 code attempts, link must be used on the device that asked for the code.",
  },
  executive: {
    label: "Executive",
    description: "Two code attempts, 5-minute code life, device-locked, narrowest time window.",
  },
};

export function presetRules(id: PresetId): PolicyRules {
  switch (id) {
    case "strict":
      return parseRules({
        window: { opensMinutesBefore: 5, closesMinutesAfterEnd: 10 },
        otp: { maxAttempts: 3 },
        device: { bind: "strict" },
      });
    case "executive":
      return parseRules({
        window: { opensMinutesBefore: 5, closesMinutesAfterEnd: 5 },
        otp: { maxAttempts: 2, ttlMinutes: 5 },
        device: { bind: "strict" },
      });
    default:
      return parseRules({});
  }
}
