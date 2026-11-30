import { getEnv } from "@/lib/env";
import { MockMeetingProvider } from "./mock";
import { TeamsMeetingProvider } from "./teams";
import type { MeetingProvider } from "./types";

export function getMeetingProvider(): MeetingProvider {
  return getEnv().MEETING_PROVIDER === "teams" ? new TeamsMeetingProvider() : new MockMeetingProvider();
}
