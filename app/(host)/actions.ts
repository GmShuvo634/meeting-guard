"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getGraphAccessToken } from "@/auth";
import { getEnv } from "@/lib/env";
import { cancelMeeting, createMeetingSchema, createProtectedMeeting, parseEmails, resendInvite, revokeInvitee } from "@/lib/host/service";
import { requireHost } from "@/lib/host/session";

export type FormState = { error?: string };

export async function createMeetingAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const host = await requireHost();
  const parsed = createMeetingSchema.safeParse({
    title: fd.get("title"),
    startsAt: fd.get("startsAtIso"),
    endsAt: fd.get("endsAtIso"),
    emails: fd.get("emails"),
    preset: fd.get("preset") ?? "listed_guests",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form and try again" };
  if (parsed.data.endsAt.getTime() < Date.now()) return { error: "The meeting must end in the future" };
  const { invalid, valid } = parseEmails(parsed.data.emails);
  if (invalid.length) return { error: `These do not look like email addresses: ${invalid.slice(0, 3).join(", ")}` };
  if (valid.length > 100) return { error: "A meeting can have up to 100 invitees" };

  let accessToken: string | undefined;
  if (getEnv().MEETING_PROVIDER === "teams") {
    accessToken = await getGraphAccessToken();
    if (!accessToken) return { error: "Your Microsoft session expired. Sign out and sign in again, then retry." };
  }

  let meetingId: string;
  try {
    const result = await createProtectedMeeting(host, { ...parsed.data, accessToken });
    meetingId = result.meeting.id;
  } catch (err) {
    return { error: (err as Error).message || "Could not create the meeting" };
  }
  redirect(`/meetings/${meetingId}`);
}

export async function resendAction(fd: FormData) {
  const host = await requireHost();
  const inviteeId = String(fd.get("inviteeId") ?? "");
  const meetingId = String(fd.get("meetingId") ?? "");
  await resendInvite(host.id, inviteeId);
  revalidatePath(`/meetings/${meetingId}`);
}

export async function revokeAction(fd: FormData) {
  const host = await requireHost();
  await revokeInvitee(host.id, String(fd.get("inviteeId") ?? ""));
  revalidatePath(`/meetings/${String(fd.get("meetingId") ?? "")}`);
}

export async function cancelMeetingAction(fd: FormData) {
  const host = await requireHost();
  const meetingId = String(fd.get("meetingId") ?? "");
  const token = getEnv().MEETING_PROVIDER === "teams" ? await getGraphAccessToken() : undefined;
  await cancelMeeting(host.id, meetingId, token);
  revalidatePath(`/meetings/${meetingId}`);
  revalidatePath("/dashboard");
}
