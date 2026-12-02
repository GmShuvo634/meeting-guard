import { randomUUID } from "node:crypto";
import { getEnv } from "@/lib/env";
import type { CreatedMeeting, MeetingProvider } from "./types";

/** Lets the whole product run without a Microsoft tenant. The "join URL" lands on a stand-in lobby page. */
export class MockMeetingProvider implements MeetingProvider {
  readonly name = "mock" as const;
  async createMeeting(): Promise<CreatedMeeting> {
    const id = randomUUID();
    return { providerMeetingId: `mock-${id}`, joinUrl: `${getEnv().APP_URL}/mock-teams/${id}` };
  }
  /** The mock provider has no remote state to change. */
  async updateMeeting(): Promise<void> {}
  async cancelMeeting(): Promise<void> {}
}
