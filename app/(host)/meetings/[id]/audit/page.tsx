import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { ArrowLeft, Download } from "lucide-react";
import { z } from "zod";
import { LocalTime } from "@/components/local-time";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { VerifyChainButton } from "@/components/verify-chain-button";
import { loadChain } from "@/lib/audit/store";
import { getDb, schema } from "@/lib/db";
import { ownedMeeting } from "@/lib/host/service";
import { requireHost } from "@/lib/host/session";

export default async function AuditPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ invitee?: string; event?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const host = await requireHost();
  const db = getDb();
  const meeting = await ownedMeeting(db, host.id, id);
  if (!meeting) notFound();

  const invitees = await db.select().from(schema.invitees).where(eq(schema.invitees.meetingId, id));
  const emailOf = new Map(invitees.map((i) => [i.id, i.email]));
  const all = await loadChain(db, id);
  const events = all.filter((e) => (!sp.invitee || e.inviteeId === sp.invitee) && (!sp.event || e.event === sp.event));
  const names = [...new Set(all.map((e) => e.event))].sort();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href={`/meetings/${id}`} className="mb-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> {meeting.title}
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
          <p className="text-sm text-muted-foreground">Each event is chained to the one before it. Editing any row breaks every hash after it.</p>
        </div>
        <div className="flex gap-2">
          <VerifyChainButton meetingId={id} />
          <a href={`/api/audit/export?meetingId=${id}&format=csv`} className={buttonVariants({ variant: "outline", size: "sm" })}><Download /> CSV</a>
          <a href={`/api/audit/export?meetingId=${id}&format=json`} className={buttonVariants({ variant: "outline", size: "sm" })}><Download /> JSON</a>
        </div>
      </div>

      <form className="flex flex-wrap gap-3" method="get">
        <Select name="invitee" defaultValue={sp.invitee ?? ""} className="w-60">
          <option value="">All invitees</option>
          {invitees.map((i) => <option key={i.id} value={i.id}>{i.email}</option>)}
        </Select>
        <Select name="event" defaultValue={sp.event ?? ""} className="w-52">
          <option value="">All events</option>
          {names.map((n) => <option key={n} value={n}>{n}</option>)}
        </Select>
        <button className={buttonVariants({ variant: "secondary" })} type="submit">Filter</button>
      </form>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>Time</TableHead>
                <TableHead>Event</TableHead>
                <TableHead>Invitee</TableHead>
                <TableHead>Reasons</TableHead>
                <TableHead>Trace</TableHead>
                <TableHead>Hash</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.map((e) => (
                <TableRow key={e.seq}>
                  <TableCell className="tabular-nums">{e.seq}</TableCell>
                  <TableCell className="whitespace-nowrap"><LocalTime iso={e.createdAt.toISOString()} /></TableCell>
                  <TableCell>
                    <span className="mr-2">{e.event}</span>
                    {e.outcome === "denied" && <Badge variant="destructive">denied</Badge>}
                    {e.outcome === "error" && <Badge variant="warning">error</Badge>}
                  </TableCell>
                  <TableCell>{e.inviteeId ? emailOf.get(e.inviteeId) : ""}</TableCell>
                  <TableCell className="text-muted-foreground">{Array.isArray(e.reasons) ? (e.reasons as string[]).join(", ") : ""}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">{e.traceId?.slice(0, 8)}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">{e.hash.slice(0, 10)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
