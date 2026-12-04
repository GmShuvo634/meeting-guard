import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { ExternalLink, FileText, RotateCcw, Ban, Send } from "lucide-react";
import { z } from "zod";
import { cancelMeetingAction, resendAction, resendAllAction, revokeAction } from "@/app/(host)/actions";
import { ActivityFeed } from "@/components/activity-feed";
import { EditMeetingForm } from "@/components/edit-meeting-form";
import { LocalTime } from "@/components/local-time";
import { StatusBadge } from "@/components/status-badge";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { verifyChain } from "@/lib/audit/chain";
import { loadChain } from "@/lib/audit/store";
import { getDb, schema } from "@/lib/db";
import { ownedMeeting } from "@/lib/host/service";
import { requireHost } from "@/lib/host/session";
import { deriveStatus } from "@/lib/host/status";
import { parseRules } from "@/lib/policy/schema";

export default async function MeetingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ updated?: string; sent?: string; failed?: string; skipped?: string; resent?: string; limited?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const host = await requireHost();
  const db = getDb();
  const meeting = await ownedMeeting(db, host.id, id);
  if (!meeting) notFound();

  const invitees = await db.select().from(schema.invitees).where(eq(schema.invitees.meetingId, id)).orderBy(schema.invitees.email);
  const chain = await loadChain(db, id);
  const verification = verifyChain(chain);
  const [policy] = await db.select().from(schema.policies).where(eq(schema.policies.meetingId, id)).orderBy(desc(schema.policies.version)).limit(1);
  const rules = parseRules(policy?.rules);

  const byInvitee = new Map<string, { event: string }[]>();
  for (const e of chain) if (e.inviteeId) byInvitee.set(e.inviteeId, [...(byInvitee.get(e.inviteeId) ?? []), e]);
  const emailOf = new Map(invitees.map((i) => [i.id, i.email]));
  const feed = [...chain]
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
  const cancelled = meeting.status !== "active";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{meeting.title}</h1>
          <div className="text-sm text-muted-foreground mt-1">
            <LocalTime iso={meeting.startsAt.toISOString()} /> to <LocalTime iso={meeting.endsAt.toISOString()} /> · {meeting.provider === "teams" ? "Microsoft Teams" : "Mock Teams (development)"}
            {cancelled && <Badge variant="outline" className="ml-2">Cancelled</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!cancelled && (
            <a href={meeting.joinUrl} target="_blank" rel="noreferrer noopener" className={buttonVariants({ variant: "outline" })}>
              <ExternalLink /> Join as host
            </a>
          )}
          <Link href={`/meetings/${id}/audit`} className={buttonVariants({ variant: "outline" })}>
            <FileText /> Audit log
          </Link>
          {!cancelled && (
            <form action={resendAllAction}>
              <input type="hidden" name="meetingId" value={id} />
              <Button type="submit" variant="outline"><Send /> Resend all links</Button>
            </form>
          )}
          {!cancelled && (
            <form action={cancelMeetingAction}>
              <input type="hidden" name="meetingId" value={id} />
              <Button type="submit" variant="destructive">Cancel meeting</Button>
            </form>
          )}
        </div>
      </div>

      {sp.limited === "1" && (
        <Alert variant="warning">
          Too many bulk invitations were sent recently. Wait a few minutes and try again. The meeting change (if any) was saved.
        </Alert>
      )}
      {sp.updated && (
        <Alert variant={Number(sp.failed ?? 0) > 0 ? "warning" : "success"}>
          Meeting updated.
          {Number(sp.sent ?? 0) > 0 ? ` Fresh single-use links were emailed to ${sp.sent} invitee(s).` : ""}
          {Number(sp.failed ?? 0) > 0 ? ` ${sp.failed} email(s) failed; use Resend for those invitees.` : ""}
        </Alert>
      )}
      {sp.resent !== undefined && (
        <Alert variant={Number(sp.failed ?? 0) > 0 ? "warning" : "success"}>
          Fresh links sent to {sp.resent} invitee(s).
          {Number(sp.failed ?? 0) > 0 ? ` ${sp.failed} failed.` : ""}
          {Number(sp.skipped ?? 0) > 0 ? ` ${sp.skipped} blocked invitee(s) were skipped.` : ""}
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Invitees</CardTitle>
            <CardDescription>
              Redirected to Teams means the person passed the policy and was sent to the meeting. Admit them from the Teams lobby.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Email</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invitees.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="font-medium">{i.email}</TableCell>
                    <TableCell>
                      <StatusBadge status={cancelled ? "revoked" : i.blocked ? "revoked" : deriveStatus(byInvitee.get(i.id) ?? [])} />
                    </TableCell>
                    <TableCell className="text-right">
                      {!cancelled && (
                        <div className="flex justify-end gap-2">
                          <form action={resendAction}>
                            <input type="hidden" name="inviteeId" value={i.id} />
                            <input type="hidden" name="meetingId" value={id} />
                            <Button type="submit" variant="ghost" size="sm"><RotateCcw /> Resend</Button>
                          </form>
                          <form action={revokeAction}>
                            <input type="hidden" name="inviteeId" value={i.id} />
                            <input type="hidden" name="meetingId" value={id} />
                            <Button type="submit" variant="ghost" size="sm" disabled={i.blocked}><Ban /> Revoke</Button>
                          </form>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          {!cancelled && (
            <EditMeetingForm
              meetingId={id}
              title={meeting.title}
              startsAtIso={meeting.startsAt.toISOString()}
              endsAtIso={meeting.endsAt.toISOString()}
            />
          )}
          <Card>
            <CardHeader>
              <CardTitle>Access policy</CardTitle>
              <CardDescription>Version {policy?.version ?? 1}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              <Row k="Link opens" v={`${rules.window.opensMinutesBefore} min before start`} />
              <Row k="Link closes" v={`${rules.window.closesMinutesAfterEnd} min after end`} />
              <Row k="Email code" v={rules.otp.required ? `${rules.otp.maxAttempts} attempts, ${rules.otp.ttlMinutes} min` : "Off"} />
              <Row k="Link uses" v={String(rules.link.maxUses)} />
              <Row k="Device lock" v={rules.device.bind} />
              <Row k="Audit chain" v={verification.ok ? `Intact (${verification.checked} events)` : `Broken at #${verification.firstBrokenSeq}`} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Live activity</CardTitle>
            </CardHeader>
            <CardContent>
              <ActivityFeed meetingId={id} initial={feed.slice(0, 5)} limit={5} />
              <div className="mt-3 flex justify-end">
                <Link href={`/meetings/${id}/audit`} className="text-xs font-medium text-primary hover:underline">
                  See more
                </Link>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted-foreground">{k}</span>
      <span className="text-right font-medium">{v}</span>
    </div>
  );
}
