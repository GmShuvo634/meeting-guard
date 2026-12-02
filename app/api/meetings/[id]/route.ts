import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getGraphAccessToken } from "@/auth";
import { getEnv } from "@/lib/env";
import {
  cancelMeeting,
  resendAllInvites,
  updateMeetingSchedule,
  updateMeetingSchema,
} from "@/lib/host/service";
import { currentHostOrNull } from "@/lib/host/session";
import { forbidden, isSameOriginRequest } from "@/lib/http/guard";
import { ProviderError } from "@/lib/providers/meeting/types";

const uuid = z.string().uuid();

/** Never return joinUrl here: it is released only by the gateway redirect after a policy allow. */
function publicMeeting(m: {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  status: string;
  provider: string;
}) {
  return {
    id: m.id,
    title: m.title,
    startsAt: m.startsAt.toISOString(),
    endsAt: m.endsAt.toISOString(),
    status: m.status,
    provider: m.provider,
  };
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOriginRequest(request)) return forbidden();
  const host = await currentHostOrNull();
  if (!host) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await params;
  if (!uuid.safeParse(id).success) return NextResponse.json({ error: "not found" }, { status: 404 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });

  const parsed = updateMeetingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid body", issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) },
      { status: 400 },
    );
  }

  let accessToken: string | undefined;
  if (getEnv().MEETING_PROVIDER === "teams") {
    accessToken = await getGraphAccessToken();
    if (!accessToken) return NextResponse.json({ error: "microsoft_session_expired" }, { status: 401 });
  }

  try {
    const result = await updateMeetingSchedule(host.id, id, parsed.data, accessToken);
    if (!result) return NextResponse.json({ error: "not found" }, { status: 404 });

    let invitations: { sent: number; failed: number; skipped: number } | undefined;
    if (body.reinvite === true && result.changed) {
      const bulk = await resendAllInvites(host.id, id);
      invitations = bulk ?? { sent: 0, failed: 0, skipped: 0 };
    }

    revalidatePath(`/meetings/${id}`);
    revalidatePath("/dashboard");
    return NextResponse.json(
      { meeting: publicMeeting(result.meeting), changed: result.changed, invitations },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    const status = err instanceof ProviderError ? 502 : 400;
    return NextResponse.json({ error: (err as Error).message }, { status });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOriginRequest(request)) return forbidden();
  const host = await currentHostOrNull();
  if (!host) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await params;
  if (!uuid.safeParse(id).success) return NextResponse.json({ error: "not found" }, { status: 404 });

  let accessToken: string | undefined;
  if (getEnv().MEETING_PROVIDER === "teams") {
    accessToken = await getGraphAccessToken();
    if (!accessToken) return NextResponse.json({ error: "microsoft_session_expired" }, { status: 401 });
  }

  const cancelled = await cancelMeeting(host.id, id, accessToken);
  if (!cancelled) return NextResponse.json({ error: "not found or already cancelled" }, { status: 404 });

  revalidatePath(`/meetings/${id}`);
  revalidatePath("/dashboard");
  return NextResponse.json({ cancelled: true }, { headers: { "Cache-Control": "no-store" } });
}
