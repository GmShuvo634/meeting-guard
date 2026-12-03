import { logger } from "@/lib/logger";
import { ProviderError, type CreatedMeeting, type CreateMeetingInput, type MeetingProvider, type UpdateMeetingInput } from "./types";

const GRAPH = "https://graph.microsoft.com/v1.0";
const MAX_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_RETRY_DELAY_MS = 5_000;

type GraphError = { error?: { code?: string; message?: string } };

/** Shared meeting options. Re-applied on update so a reschedule cannot silently loosen the security posture. */
const secureMeetingOptions = {
  lobbyBypassSettings: { scope: "organizer", isDialInBypassEnabled: false },
  allowedPresenters: "organizer",
  allowAttendeeToEnableCamera: false,
  allowAttendeeToEnableMic: true,
  allowMeetingChat: "limited",
  allowRecording: false,
  allowTranscription: false,
  recordAutomatically: false,
  isEntryExitAnnounced: false,
} as const;

function assertTimes(startsAt: Date, endsAt: Date) {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw new ProviderError("Invalid meeting start or end time");
  }
  if (endsAt.getTime() <= startsAt.getTime()) {
    throw new ProviderError("Meeting end time must be after the start time");
  }
  if (endsAt.getTime() - startsAt.getTime() > 24 * 3600_000) {
    throw new ProviderError("Meetings can last up to 24 hours");
  }
}

function retryDelayMs(header: string | null, attempt: number) {
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds)) return Math.min(Math.max(seconds, 0) * 1000, MAX_RETRY_DELAY_MS);
    const at = Date.parse(header);
    if (!Number.isNaN(at)) return Math.min(Math.max(at - Date.now(), 0), MAX_RETRY_DELAY_MS);
  }
  return Math.min(400 * 2 ** attempt, MAX_RETRY_DELAY_MS);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function toProviderError(status: number, body: GraphError): ProviderError {
  const code = body.error?.code;
  const message = body.error?.message ?? `Graph request failed (${status})`;
  if (status === 401) {
    return new ProviderError("Your Microsoft session expired. Sign out and sign in again, then retry.", status, code ?? "unauthorized");
  }
  if (status === 403) {
    return new ProviderError("Microsoft Graph denied this action. Check the host's Teams licence and admin consent.", status, code ?? "forbidden");
  }
  return new ProviderError(message, status, code);
}

/**
 * Graph call with a bounded timeout and retry for throttling/transient failures.
 * Only idempotent verbs are retried for 5xx; a POST is retried only on 429 (Graph did not queue it).
 */
async function graph(path: string, accessToken: string | undefined, init: RequestInit) {
  if (!accessToken) throw new ProviderError("Not signed in with Microsoft", 401, "no_token");
  const method = (init.method ?? "GET").toUpperCase();
  const canRetryTransient = method === "GET" || method === "PATCH" || method === "DELETE";

  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${GRAPH}${path}`, {
        ...init,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
          ...(init.body ? { "Content-Type": "application/json" } : {}),
          ...init.headers,
        },
      });
    } catch (err) {
      // Never retry a POST after a network error/timeout: Graph may already have created the meeting.
      if (attempt < MAX_ATTEMPTS && canRetryTransient) {
        await sleep(retryDelayMs(null, attempt));
        continue;
      }
      logger.warn({ err: (err as Error).message, path }, "graph.network_error");
      throw new ProviderError("Could not reach Microsoft Graph. Try again in a moment.", 502, "network_error");
    }

    if (res.ok) return res;

    const retryable = res.status === 429 || (canRetryTransient && res.status >= 500);
    if (retryable && attempt < MAX_ATTEMPTS) {
      const delay = retryDelayMs(res.headers.get("retry-after"), attempt);
      await res.body?.cancel().catch(() => {});
      logger.warn({ status: res.status, attempt, path }, "graph.retry");
      await sleep(delay);
      continue;
    }

    const body = (await res.json().catch(() => ({}))) as GraphError;
    logger.warn({ status: res.status, code: body.error?.code, path }, "graph.error");
    throw toProviderError(res.status, body);
  }
}

/**
 * Creates the meeting as the signed-in host (delegated OnlineMeetings.ReadWrite).
 * Lobby scope "organizer" means everyone except the organiser waits in the lobby, so a forwarded raw URL
 * still cannot walk straight in. Behaviour for external, guest and federated accounts must be confirmed in test P13.
 */
export class TeamsMeetingProvider implements MeetingProvider {
  readonly name = "teams" as const;

  async createMeeting(input: CreateMeetingInput): Promise<CreatedMeeting> {
    assertTimes(input.startsAt, input.endsAt);
    const path = input.externalId ? "/me/onlineMeetings/createOrGet" : "/me/onlineMeetings";
    const res = await graph(path, input.accessToken, {
      method: "POST",
      body: JSON.stringify({
        subject: input.subject,
        startDateTime: input.startsAt.toISOString(),
        endDateTime: input.endsAt.toISOString(),
        ...(input.externalId ? { externalId: input.externalId } : {}),
        ...secureMeetingOptions,
      }),
    });
    const body = (await res.json()) as { id?: string; joinWebUrl?: string };
    if (!body.id || !body.joinWebUrl) throw new ProviderError("Graph returned no meeting id or join URL");
    return { providerMeetingId: body.id, joinUrl: body.joinWebUrl };
  }

  /** Graph requires both startDateTime and endDateTime whenever either one changes. */
  async updateMeeting(providerMeetingId: string, input: UpdateMeetingInput): Promise<void> {
    assertTimes(input.startsAt, input.endsAt);
    await graph(`/me/onlineMeetings/${encodeURIComponent(providerMeetingId)}`, input.accessToken, {
      method: "PATCH",
      body: JSON.stringify({
        subject: input.subject,
        startDateTime: input.startsAt.toISOString(),
        endDateTime: input.endsAt.toISOString(),
        ...secureMeetingOptions,
      }),
    });
  }

  async cancelMeeting(providerMeetingId: string, accessToken?: string): Promise<void> {
    try {
      await graph(`/me/onlineMeetings/${encodeURIComponent(providerMeetingId)}`, accessToken, { method: "DELETE" });
    } catch (err) {
      // A meeting that is already gone is as good as deleted.
      if (err instanceof ProviderError && err.status === 404) return;
      throw err;
    }
  }
}
