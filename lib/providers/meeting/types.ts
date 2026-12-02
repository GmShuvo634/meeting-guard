export type CreateMeetingInput = {
  subject: string;
  startsAt: Date;
  endsAt: Date;
  /** Microsoft Graph delegated access token of the host. Unused by the mock provider. */
  accessToken?: string;
  /** Our meeting row id. Sent to Graph as externalId so a meeting can be traced back to this app. */
  externalId?: string;
};

export type UpdateMeetingInput = {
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
  updateMeeting(providerMeetingId: string, input: UpdateMeetingInput): Promise<void>;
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
