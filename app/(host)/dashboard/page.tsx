import Link from "next/link";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LocalTime } from "@/components/local-time";
import { MeetingRowActions } from "@/components/meeting-row-actions";
import { getDb, schema } from "@/lib/db";
import { requireHost } from "@/lib/host/session";

export default async function Dashboard() {
  const host = await requireHost();
  const db = getDb();
  const meetings = await db.select().from(schema.meetings).where(eq(schema.meetings.hostId, host.id)).orderBy(desc(schema.meetings.startsAt)).limit(50);
  const ids = meetings.map((m) => m.id);
  const invitees = ids.length
    ? await db
        .select({ meetingId: schema.invitees.meetingId, n: sql<number>`count(*)::int` })
        .from(schema.invitees)
        .where(inArray(schema.invitees.meetingId, ids))
        .groupBy(schema.invitees.meetingId)
    : [];
  const redirected = ids.length
    ? await db
        .select({ meetingId: schema.auditEvents.meetingId, n: sql<number>`count(distinct ${schema.auditEvents.inviteeId})::int` })
        .from(schema.auditEvents)
        .where(and(inArray(schema.auditEvents.meetingId, ids), eq(schema.auditEvents.event, "redirected")))
        .groupBy(schema.auditEvents.meetingId)
    : [];
  const inv = new Map(invitees.map((r) => [r.meetingId, r.n]));
  const red = new Map(redirected.map((r) => [r.meetingId, r.n]));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Meetings</h1>
          <p className="text-sm text-muted-foreground">Each invitee gets one personal link. Nobody reaches Teams without passing the policy.</p>
        </div>
        <Link href="/meetings/new" className={buttonVariants()}>
          <Plus /> New meeting
        </Link>
      </div>
      <Card>
        <CardContent className="p-0">
          {meetings.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">No meetings yet. Create one to send your first verified invitations.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Meeting</TableHead>
                  <TableHead>Starts</TableHead>
                  <TableHead>Invitees</TableHead>
                  <TableHead>Sent to Teams</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-12 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {meetings.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>
                      <Link href={`/meetings/${m.id}`} className="font-medium hover:underline">{m.title}</Link>
                    </TableCell>
                    <TableCell><LocalTime iso={m.startsAt.toISOString()} /></TableCell>
                    <TableCell>{inv.get(m.id) ?? 0}</TableCell>
                    <TableCell>{red.get(m.id) ?? 0}</TableCell>
                    <TableCell>{m.status === "active" ? <Badge variant="success">Active</Badge> : <Badge variant="outline">Cancelled</Badge>}</TableCell>
                    <TableCell className="text-right">
                      <MeetingRowActions meetingId={m.id} meetingTitle={m.title} status={m.status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
