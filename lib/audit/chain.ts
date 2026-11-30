import { createHash } from "node:crypto";

export const GENESIS_HASH = "0".repeat(64);

export type AuditRecord = {
  seq: number;
  meetingId: string;
  inviteeId: string | null;
  traceId: string | null;
  event: string;
  outcome: string;
  reasons: unknown;
  payload: unknown;
  createdAt: Date;
};

export type StoredAuditRecord = AuditRecord & { prevHash: string; hash: string };

/** Deterministic JSON: sorted keys, undefined dropped. Same value in, same bytes out. */
export function canonicalJson(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

export function computeHash(prevHash: string, record: AuditRecord): string {
  return createHash("sha256")
    .update(prevHash)
    .update(
      canonicalJson({
        seq: record.seq,
        meetingId: record.meetingId,
        inviteeId: record.inviteeId,
        traceId: record.traceId,
        event: record.event,
        outcome: record.outcome,
        reasons: record.reasons,
        payload: record.payload,
        createdAt: record.createdAt.toISOString(),
      }),
    )
    .digest("hex");
}

export type ChainVerification =
  | { ok: true; checked: number; headHash: string }
  | { ok: false; checked: number; firstBrokenSeq: number; reason: "sequence_gap" | "prev_hash_mismatch" | "hash_mismatch" };

/** Recomputes the whole chain. Events must be passed in ascending seq order. */
export function verifyChain(events: StoredAuditRecord[]): ChainVerification {
  let prev = GENESIS_HASH;
  let expectedSeq = 1;
  let checked = 0;
  for (const e of events) {
    if (e.seq !== expectedSeq) return { ok: false, checked, firstBrokenSeq: expectedSeq, reason: "sequence_gap" };
    if (e.prevHash !== prev) return { ok: false, checked, firstBrokenSeq: e.seq, reason: "prev_hash_mismatch" };
    if (computeHash(prev, e) !== e.hash) return { ok: false, checked, firstBrokenSeq: e.seq, reason: "hash_mismatch" };
    prev = e.hash;
    expectedSeq += 1;
    checked += 1;
  }
  return { ok: true, checked, headHash: prev };
}
