import { afterEach, describe, expect, it, vi } from "vitest";
import { TeamsMeetingProvider } from "@/lib/providers/meeting/teams";

const startsAt = new Date("2026-04-01T10:00:00.000Z");
const endsAt = new Date("2026-04-01T11:00:00.000Z");

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("TeamsMeetingProvider", () => {
  it("creates a meeting with UTC times, security settings and external id", async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
      json({ id: "meeting-1", joinWebUrl: "https://teams.microsoft.com/l/meetup-join/x" }, 201),
    );
    vi.stubGlobal("fetch", fetchMock);

    const provider = new TeamsMeetingProvider();
    const result = await provider.createMeeting({
      subject: "Board call",
      startsAt,
      endsAt,
      accessToken: "token-1",
      externalId: "1c2f3b5e-0000-4000-8000-000000000000",
    });

    expect(result).toEqual({ providerMeetingId: "meeting-1", joinUrl: "https://teams.microsoft.com/l/meetup-join/x" });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://graph.microsoft.com/v1.0/me/onlineMeetings/createOrGet");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer token-1");
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({
      subject: "Board call",
      startDateTime: startsAt.toISOString(),
      endDateTime: endsAt.toISOString(),
      externalId: "1c2f3b5e-0000-4000-8000-000000000000",
      allowedPresenters: "organizer",
      lobbyBypassSettings: { scope: "organizer", isDialInBypassEnabled: false },
      isEntryExitAnnounced: false,
    });
  });

  it("updates a meeting with PATCH and always sends both times", async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => json({ id: "meeting-1" }));
    vi.stubGlobal("fetch", fetchMock);

    await new TeamsMeetingProvider().updateMeeting("meeting/1:@thread", { subject: "New title", startsAt, endsAt, accessToken: "token-2" });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://graph.microsoft.com/v1.0/me/onlineMeetings/meeting%2F1%3A%40thread");
    expect(init.method).toBe("PATCH");
    const body = JSON.parse(String(init.body));
    expect(body.startDateTime).toBe(startsAt.toISOString());
    expect(body.endDateTime).toBe(endsAt.toISOString());
    expect(body.subject).toBe("New title");
  });

  it("treats a missing meeting as already deleted", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: { code: "NotFound", message: "gone" } }, 404)));
    await expect(new TeamsMeetingProvider().cancelMeeting("meeting-1", "token")).resolves.toBeUndefined();
  });

  it("retries Graph throttling and then succeeds", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "retry-after": "0" } }))
      .mockResolvedValueOnce(json({ id: "meeting-1", joinWebUrl: "https://teams.microsoft.com/l/meetup-join/x" }, 201));
    vi.stubGlobal("fetch", fetchMock);

    const result = await new TeamsMeetingProvider().createMeeting({ subject: "x", startsAt, endsAt, accessToken: "token" });
    expect(result.providerMeetingId).toBe("meeting-1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("refuses invalid times before calling Graph", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      new TeamsMeetingProvider().createMeeting({ subject: "x", startsAt: endsAt, endsAt: startsAt, accessToken: "token" }),
    ).rejects.toThrow(/after the start/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
