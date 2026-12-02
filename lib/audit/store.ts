import { asc, desc, eq, sql } from "drizzle-orm";
import { schema, type DbOrTx } from "@/lib/db";
import { computeHash, GENESIS_HASH, verifyChain, type ChainVerification, type StoredAuditRecord } from "./chain";

export const auditEventNames = [
  "meeting_created",
  "meeting_updated",
  "policy_saved",
  "invite_sent",
  "invite_failed",
  "link_opened",
  "link_invalid",
  "link_early",
  "link_expired",
  "link_reused",
  "link_revoked",
  "otp_sent",
  "otp_send_failed",
  "otp_failed",
  "otp_locked",
  "otp_verified",
  "policy_evaluated",
  "policy_denied",
  "device_flagged",
  "device_mismatch",
  "redirected",
  "host_revoked",
  "link_resent",
  "meeting_cancelled",
] as const;
export type AuditEventName = (typeof auditEventNames)[number];

export type AppendInput = {
  meetingId: string;
  inviteeId?: string | null;
  traceId?: string | null;
  event: AuditEventName;
  outcome: "ok" | "denied" | "info" | "error";
  reasons?: string[];
  payload?: Record<string, unknown>;
};

/**
 * Appends one event to the meeting's hash chain.
 * Must run inside a transaction: the meeting row lock serialises writers so two events can never claim the same seq.
 */
export async function appendAudit(tx: DbOrTx, input: AppendInput) {
  await tx.execute(sql`select id from meetings where id = ${input.meetingId} for update`);
  const [last] = await tx
    .select({ seq: schema.auditEvents.seq, hash: schema.auditEvents.hash })
    .from(schema.auditEvents)
    .where(eq(schema.auditEvents.meetingId, input.meetingId))
    .orderBy(desc(schema.auditEvents.seq))
    .limit(1);

  const seq = (last?.seq ?? 0) + 1;
  const prevHash = last?.hash ?? GENESIS_HASH;
  const createdAt = new Date(); // millisecond precision matches the column
  const record = {
    seq,
    meetingId: input.meetingId,
    inviteeId: input.inviteeId ?? null,
    traceId: input.traceId ?? null,
    event: input.event,
    outcome: input.outcome,
    reasons: input.reasons ?? [],
    payload: input.payload ?? {},
    createdAt,
  };
  const hash = computeHash(prevHash, record);
  await tx.insert(schema.auditEvents).values({ ...record, prevHash, hash });
  return { seq, hash };
}

export async function loadChain(db: DbOrTx, meetingId: string): Promise<StoredAuditRecord[]> {
  const rows = await db
    .select()
    .from(schema.auditEvents)
    .where(eq(schema.auditEvents.meetingId, meetingId))
    .orderBy(asc(schema.auditEvents.seq));
  return rows.map((r) => ({
    seq: r.seq,
    meetingId: r.meetingId,
    inviteeId: r.inviteeId,
    traceId: r.traceId,
    event: r.event,
    outcome: r.outcome,
    reasons: r.reasons,
    payload: r.payload,
    createdAt: r.createdAt,
    prevHash: r.prevHash,
    hash: r.hash,
  }));
}

export async function verifyMeetingChain(db: DbOrTx, meetingId: string): Promise<ChainVerification> {
  return verifyChain(await loadChain(db, meetingId));
}
