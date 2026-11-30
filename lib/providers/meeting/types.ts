export type CreateMeetingInput = {
  subject: string;
  startsAt: Date;
  endsAt: Date;
  /** Microsoft Graph delegated access token of the host. Unused by the mock provider. */
  accessToken?: string;
};

export type CreatedMeeting = { providerMeetingId: string; joinUrl: string };

export interface MeetingProvider {
  readonly name: "mock" | "teams";
  createMeeting(input: CreateMeetingInput): Promise<CreatedMeeting>;
  cancelMeeting(providerMeetingId: string, accessToken?: string): Promise<void>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}
