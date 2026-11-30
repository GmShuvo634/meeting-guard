import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyMeetingChain } from "@/lib/audit/store";
import { getDb } from "@/lib/db";
import { ownedMeeting } from "@/lib/host/service";
import { currentHostOrNull } from "@/lib/host/session";

export async function GET(request: Request) {
  const host = await currentHostOrNull();
  if (!host) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const meetingId = new URL(request.url).searchParams.get("meetingId") ?? "";
  if (!z.string().uuid().safeParse(meetingId).success) return NextResponse.json({ error: "invalid meetingId" }, { status: 400 });
  const db = getDb();
  if (!(await ownedMeeting(db, host.id, meetingId))) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(await verifyMeetingChain(db, meetingId), { headers: { "Cache-Control": "no-store" } });
}
