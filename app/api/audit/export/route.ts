import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { loadChain } from "@/lib/audit/store";
import { getDb, schema } from "@/lib/db";
import { ownedMeeting } from "@/lib/host/service";
import { currentHostOrNull } from "@/lib/host/session";

const csvCell = (v: unknown) => {
  const s = typeof v === "string" ? v : JSON.stringify(v ?? "");
  // Neutralise spreadsheet formula injection as well as quoting.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replaceAll('"', '""')}"`;
};

export async function GET(request: Request) {
  const host = await currentHostOrNull();
  if (!host) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const url = new URL(request.url);
  const meetingId = url.searchParams.get("meetingId") ?? "";
  const format = url.searchParams.get("format") === "json" ? "json" : "csv";
  if (!z.string().uuid().safeParse(meetingId).success) return NextResponse.json({ error: "invalid meetingId" }, { status: 400 });
  const db = getDb();
  if (!(await ownedMeeting(db, host.id, meetingId))) return NextResponse.json({ error: "not found" }, { status: 404 });

  const invitees = await db.select().from(schema.invitees).where(eq(schema.invitees.meetingId, meetingId));
  const emailOf = new Map(invitees.map((i) => [i.id, i.email]));
  const rows = (await loadChain(db, meetingId)).map((e) => ({
    seq: e.seq,
    at: e.createdAt.toISOString(),
    event: e.event,
    outcome: e.outcome,
    invitee: e.inviteeId ? (emailOf.get(e.inviteeId) ?? "") : "",
    traceId: e.traceId ?? "",
    reasons: e.reasons,
    payload: e.payload,
    prevHash: e.prevHash,
    hash: e.hash,
  }));

  const headers = {
    "Cache-Control": "no-store",
    "Content-Disposition": `attachment; filename="audit-${meetingId}.${format}"`,
  };
  if (format === "json") {
    return new NextResponse(JSON.stringify({ meetingId, exportedAt: new Date().toISOString(), events: rows }, null, 2), {
      headers: { ...headers, "Content-Type": "application/json" },
    });
  }
  const cols = ["seq", "at", "event", "outcome", "invitee", "traceId", "reasons", "payload", "prevHash", "hash"] as const;
  const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n");
  return new NextResponse(csv, { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8" } });
}
