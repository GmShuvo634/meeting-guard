import { describe, expect, it } from "vitest";
import { canonicalJson, computeHash, GENESIS_HASH, verifyChain, type AuditRecord, type StoredAuditRecord } from "@/lib/audit/chain";
import { generateLinkToken, generateOtp, hashToken, hmacOtp, safeEqualHex } from "@/lib/tokens";

function build(n: number): StoredAuditRecord[] {
  const out: StoredAuditRecord[] = [];
  let prev = GENESIS_HASH;
  for (let i = 1; i <= n; i++) {
    const rec: AuditRecord = {
      seq: i,
      meetingId: "m1",
      inviteeId: null,
      traceId: null,
      event: "link_opened",
      outcome: "info",
      reasons: [],
      payload: { i, b: 2, a: 1 },
      createdAt: new Date(1_700_000_000_000 + i * 1000),
    };
    const hash = computeHash(prev, rec);
    out.push({ ...rec, prevHash: prev, hash });
    prev = hash;
  }
  return out;
}

describe("audit chain", () => {
  it("canonical JSON ignores key order and undefined", () => {
    expect(canonicalJson({ b: 1, a: { d: undefined, c: 2 } })).toBe(canonicalJson({ a: { c: 2 }, b: 1 }));
  });
  it("verifies an intact chain", () => {
    const r = verifyChain(build(5));
    expect(r).toMatchObject({ ok: true, checked: 5 });
  });
  it("accepts an empty chain", () => {
    expect(verifyChain([])).toMatchObject({ ok: true, checked: 0 });
  });
  it("detects an edited payload at the right sequence", () => {
    const chain = build(5);
    chain[2]!.payload = { i: 3, tampered: true };
    expect(verifyChain(chain)).toMatchObject({ ok: false, firstBrokenSeq: 3, reason: "hash_mismatch" });
  });
  it("detects a deleted event", () => {
    const chain = build(5);
    chain.splice(1, 1);
    expect(verifyChain(chain)).toMatchObject({ ok: false, firstBrokenSeq: 2, reason: "sequence_gap" });
  });
  it("detects a rewritten link between events", () => {
    const chain = build(4);
    chain[2]!.prevHash = "f".repeat(64);
    expect(verifyChain(chain)).toMatchObject({ ok: false, firstBrokenSeq: 3, reason: "prev_hash_mismatch" });
  });
});

describe("tokens", () => {
  it("link tokens are long, unique and hash deterministically", () => {
    const a = generateLinkToken();
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(generateLinkToken()).not.toBe(a);
    expect(hashToken(a)).toBe(hashToken(a));
    expect(hashToken(a)).not.toBe(a);
  });
  it("otp is six digits and bound to the link", () => {
    const code = generateOtp();
    expect(code).toMatch(/^\d{6}$/);
    const h = hmacOtp("secret-secret-secret", "link-1", code);
    expect(safeEqualHex(h, hmacOtp("secret-secret-secret", "link-1", code))).toBe(true);
    expect(safeEqualHex(h, hmacOtp("secret-secret-secret", "link-2", code))).toBe(false);
    expect(safeEqualHex(h, "")).toBe(false);
  });
});
