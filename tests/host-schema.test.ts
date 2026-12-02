import { describe, expect, it } from "vitest";
import { createMeetingSchema, meetingWindowError, parseEmails, updateMeetingSchema } from "@/lib/host/service";

const future = Date.now() + 3600_000;

describe("meeting schemas", () => {
  it("accepts a partial time update and coerces ISO strings", () => {
    const endsAt = new Date(future + 1800_000).toISOString();
    const parsed = updateMeetingSchema.safeParse({ endsAt });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.endsAt?.toISOString()).toBe(endsAt);
      expect(parsed.data.startsAt).toBeUndefined();
    }
  });

  it("requires at least one field to update", () => {
    expect(updateMeetingSchema.safeParse({}).success).toBe(false);
  });

  it("rejects an empty datetime string instead of silently using the epoch", () => {
    expect(updateMeetingSchema.safeParse({ startsAt: "" }).success).toBe(false);
  });

  it("validates the create window and title", () => {
    const base = {
      title: "Board call",
      startsAt: new Date(future).toISOString(),
      endsAt: new Date(future + 3600_000).toISOString(),
      emails: "ana@firm.example",
      preset: "listed_guests",
    };
    expect(createMeetingSchema.safeParse(base).success).toBe(true);
    expect(createMeetingSchema.safeParse({ ...base, title: "no" }).success).toBe(false);
    expect(createMeetingSchema.safeParse({ ...base, endsAt: base.startsAt }).success).toBe(false);
    expect(
      createMeetingSchema.safeParse({ ...base, endsAt: new Date(future + 25 * 3600_000).toISOString() }).success,
    ).toBe(false);
  });

  it("rejects a meeting that has already ended", () => {
    const start = new Date(Date.now() - 7200_000);
    const end = new Date(Date.now() - 3600_000);
    expect(meetingWindowError(start, end)).toMatch(/end in the future/);
    expect(meetingWindowError(new Date(future), new Date(future + 3600_000))).toBeNull();
  });

  it("parses, lowercases and de-duplicates invitee emails", () => {
    expect(parseEmails("Ana@Firm.example, bob@firm.example; ana@firm.example")).toEqual({
      valid: ["ana@firm.example", "bob@firm.example"],
      invalid: [],
    });
    expect(parseEmails("not-an-email").invalid).toEqual(["not-an-email"]);
  });
});
