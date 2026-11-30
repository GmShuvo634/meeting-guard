import { logger } from "@/lib/logger";
import { ProviderError, type CreatedMeeting, type CreateMeetingInput, type MeetingProvider } from "./types";

const GRAPH = "https://graph.microsoft.com/v1.0";

type GraphError = { error?: { code?: string; message?: string } };

async function graph(path: string, accessToken: string | undefined, init: RequestInit) {
  if (!accessToken) throw new ProviderError("Not signed in with Microsoft", 401, "no_token");
  const res = await fetch(`${GRAPH}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", ...init.headers },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as GraphError;
    logger.warn({ status: res.status, code: body.error?.code, path }, "graph.error");
    throw new ProviderError(body.error?.message ?? `Graph request failed (${res.status})`, res.status, body.error?.code);
  }
  return res;
}

/**
 * Creates the meeting as the signed-in host (delegated OnlineMeetings.ReadWrite).
 * Lobby scope "organizer" means everyone except the organiser waits in the lobby, so a forwarded raw URL
 * still cannot walk straight in. Behaviour for external, guest and federated accounts must be confirmed in test P13.
 */
export class TeamsMeetingProvider implements MeetingProvider {
  readonly name = "teams" as const;

  async createMeeting(input: CreateMeetingInput): Promise<CreatedMeeting> {
    const res = await graph("/me/onlineMeetings", input.accessToken, {
      method: "POST",
      body: JSON.stringify({
        subject: input.subject,
        startDateTime: input.startsAt.toISOString(),
        endDateTime: input.endsAt.toISOString(),
        lobbyBypassSettings: { scope: "organizer", isDialInBypassEnabled: false },
        allowedPresenters: "organizer",
        allowAttendeeToEnableCamera: false,
        allowAttendeeToEnableMic: true,
        recordAutomatically: false,
      }),
    });
    const body = (await res.json()) as { id?: string; joinWebUrl?: string };
    if (!body.id || !body.joinWebUrl) throw new ProviderError("Graph returned no meeting id or join URL");
    return { providerMeetingId: body.id, joinUrl: body.joinWebUrl };
  }

  async cancelMeeting(providerMeetingId: string, accessToken?: string): Promise<void> {
    await graph(`/me/onlineMeetings/${encodeURIComponent(providerMeetingId)}`, accessToken, { method: "DELETE" });
  }
}
