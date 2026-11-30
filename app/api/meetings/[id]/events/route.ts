import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { loadChain } from "@/lib/audit/store";
import { getDb, schema } from "@/lib/db";
import { ownedMeeting } from "@/lib/host/service";
import { currentHostOrNull } from "@/lib/host/session";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const host = await currentHostOrNull();
  if (!host) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "not found" }, { status: 404 });
  const db = getDb();
  if (!(await ownedMeeting(db, host.id, id))) return NextResponse.json({ error: "not found" }, { status: 404 });

  const invitees = await db.select().from(schema.invitees).where(eq(schema.invitees.meetingId, id));
  const emailOf = new Map(invitees.map((i) => [i.id, i.email]));
  const chain = await loadChain(db, id);
  const items = chain
    .slice(-30)
    .reverse()
    .map((e) => ({
      seq: e.seq,
      event: e.event,
      outcome: e.outcome,
      email: e.inviteeId ? (emailOf.get(e.inviteeId) ?? null) : null,
      at: e.createdAt.toISOString(),
      reasons: Array.isArray(e.reasons) ? (e.reasons as string[]) : [],
    }));
  return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store" } });
}
