import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { resendAllInvites } from "@/lib/host/service";
import { currentHostOrNull } from "@/lib/host/session";
import { forbidden, isSameOriginRequest } from "@/lib/http/guard";
import { rateLimit } from "@/lib/rate-limit";

/**
 * Secure bulk invitation: revokes the current links and emails every non-blocked invitee
 * a new personal single-use link. Blocked invitees stay blocked.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOriginRequest(request)) return forbidden();
  const host = await currentHostOrNull();
  if (!host) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "not found" }, { status: 404 });

  if (!rateLimit(`invite-all:${host.id}`, 5, 10 * 60_000).ok) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const result = await resendAllInvites(host.id, id);
  if (!result) return NextResponse.json({ error: "not found or not active" }, { status: 404 });

  revalidatePath(`/meetings/${id}`);
  revalidatePath("/dashboard");
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
