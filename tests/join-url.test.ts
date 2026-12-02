import { describe, expect, it } from "vitest";
import { isSafeJoinUrl } from "@/lib/join-url";

const app = "https://guard.example.com";

describe("isSafeJoinUrl", () => {
  it("allows Microsoft Teams join hosts", () => {
    expect(isSafeJoinUrl("https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0", app)).toBe(true);
    expect(isSafeJoinUrl("https://teams.microsoft.us/l/meetup-join/x", app)).toBe(true);
    expect(isSafeJoinUrl("https://teams.live.com/meet/123", app)).toBe(true);
    expect(isSafeJoinUrl("https://teams.cloud.microsoft/meet/123", app)).toBe(true);
  });

  it("allows the mock provider's own origin only", () => {
    expect(isSafeJoinUrl("http://localhost:3000/mock-teams/abc", "http://localhost:3000")).toBe(true);
    expect(isSafeJoinUrl("https://evil.example.com/mock-teams/abc", "http://localhost:3000")).toBe(false);
  });

  it("rejects unknown hosts, credentials, non-HTTP schemes and junk", () => {
    expect(isSafeJoinUrl("https://evil.example.com/l/meetup-join", app)).toBe(false);
    expect(isSafeJoinUrl("https://user:pass@teams.microsoft.com/l/x", app)).toBe(false);
    expect(isSafeJoinUrl("javascript:alert(1)", app)).toBe(false);
    expect(isSafeJoinUrl("https://teams.microsoft.com.evil.example/l/x", app)).toBe(false);
    expect(isSafeJoinUrl("not a url", app)).toBe(false);
  });

  it("rejects plain HTTP Teams URLs in production", () => {
    expect(isSafeJoinUrl("http://teams.microsoft.com/l/x", app)).toBe(false);
  });
});
