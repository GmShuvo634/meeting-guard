"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getGraphAccessToken } from "@/auth";
import { getEnv } from "@/lib/env";
import {
  cancelMeeting,
  createMeetingSchema,
  createProtectedMeeting,
  parseEmails,
  resendAllInvites,
  resendInvite,
  revokeInvitee,
  updateMeetingSchedule,
  updateMeetingSchema,
} from "@/lib/host/service";
import { requireHost } from "@/lib/host/session";
import { rateLimit } from "@/lib/rate-limit";

export type FormState = { error?: string };

/** Bulk mail can be expensive and is a spam vector, so the host is limited across all meetings. */
const BULK_LIMIT = { max: 5, windowMs: 10 * 60_000 } as const;
const canSendBulk = (hostId: string) => rateLimit(`invite-all:${hostId}`, BULK_LIMIT.max, BULK_LIMIT.windowMs).ok;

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
  if (parsed.data.startsAt.getTime() < Date.now() - 60_000) return { error: "The meeting must start in the future" };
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

/** Secure bulk invitation: fresh personal single-use link for every non-blocked invitee. */
export async function resendAllAction(fd: FormData) {
  const host = await requireHost();
  const meetingId = String(fd.get("meetingId") ?? "");
  if (!canSendBulk(host.id)) redirect(`/meetings/${meetingId}?limited=1`);
  const result = await resendAllInvites(host.id, meetingId);
  revalidatePath(`/meetings/${meetingId}`);
  revalidatePath("/dashboard");
  redirect(
    `/meetings/${meetingId}?resent=${result?.sent ?? 0}&failed=${result?.failed ?? 0}&skipped=${result?.skipped ?? 0}`,
  );
}

export async function updateMeetingAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const host = await requireHost();
  const meetingId = String(fd.get("meetingId") ?? "");
  const parsed = updateMeetingSchema.safeParse({
    title: fd.get("title") ?? undefined,
    startsAt: fd.get("startsAtIso") ?? undefined,
    endsAt: fd.get("endsAtIso") ?? undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form and try again" };

  let accessToken: string | undefined;
  if (getEnv().MEETING_PROVIDER === "teams") {
    accessToken = await getGraphAccessToken();
    if (!accessToken) return { error: "Your Microsoft session expired. Sign out and sign in again, then retry." };
  }

  let sent = 0;
  let failed = 0;
  let limited = false;
  try {
    const updated = await updateMeetingSchedule(host.id, meetingId, parsed.data, accessToken);
    if (!updated) return { error: "That meeting no longer exists" };
    if (fd.get("reinvite") === "on" && updated.changed) {
      if (canSendBulk(host.id)) {
        const invites = await resendAllInvites(host.id, meetingId);
        sent = invites?.sent ?? 0;
        failed = invites?.failed ?? 0;
      } else {
        limited = true;
      }
    }
  } catch (err) {
    return { error: (err as Error).message || "Could not update the meeting" };
  }

  revalidatePath(`/meetings/${meetingId}`);
  revalidatePath("/dashboard");
  redirect(`/meetings/${meetingId}?updated=1&sent=${sent}&failed=${failed}&limited=${limited ? 1 : 0}`);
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
