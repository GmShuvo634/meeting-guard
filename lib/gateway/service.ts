import { and, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { appendAudit, type AuditEventName } from "@/lib/audit/store";
import { getDb, schema, type DbOrTx, type Tx } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { isSafeJoinUrl } from "@/lib/join-url";
import { logger } from "@/lib/logger";
import { evaluatePolicy, publicBlockKind, type DenyReason, type PolicyInput, type PublicBlockKind, type Stage } from "@/lib/policy/evaluate";
import { parseRules, type PolicyRules } from "@/lib/policy/schema";
import { getMailer } from "@/lib/providers/mail";
import { otpEmail } from "@/lib/providers/mail/templates";
import type { Mailer } from "@/lib/providers/mail/types";
import { rateLimit } from "@/lib/rate-limit";
import type { RequestContext } from "@/lib/request-context";
import { generateOtp, hashToken, hmacOtp, safeEqualHex } from "@/lib/tokens";
import { maskEmail } from "@/lib/utils";

export type Deps = { mailer?: Mailer; now?: () => Date };

const OTP_RESEND_COOLDOWN_SEC = 30;
const uuid = z.string().uuid();

type Loaded = {
  link: typeof schema.joinLinks.$inferSelect;
  invitee: typeof schema.invitees.$inferSelect;
  meeting: typeof schema.meetings.$inferSelect;
  hostName: string;
  rules: PolicyRules;
  policyVersion: number;
};

async function loadByLinkId(db: DbOrTx, linkId: string): Promise<Loaded | null> {
  const [row] = await db
    .select({ link: schema.joinLinks, invitee: schema.invitees, meeting: schema.meetings, host: schema.hosts })
    .from(schema.joinLinks)
    .innerJoin(schema.invitees, eq(schema.invitees.id, schema.joinLinks.inviteeId))
    .innerJoin(schema.meetings, eq(schema.meetings.id, schema.invitees.meetingId))
    .innerJoin(schema.hosts, eq(schema.hosts.id, schema.meetings.hostId))
    .where(eq(schema.joinLinks.id, linkId))
    .limit(1);
  if (!row) return null;
  const [policy] = await db
    .select()
    .from(schema.policies)
    .where(eq(schema.policies.meetingId, row.meeting.id))
    .orderBy(desc(schema.policies.version))
    .limit(1);
  return {
    link: row.link,
    invitee: row.invitee,
    meeting: row.meeting,
    hostName: row.host.name ?? row.host.email,
    rules: parseRules(policy?.rules),
    policyVersion: policy?.version ?? 0,
  };
}

async function findLinkId(db: DbOrTx, token: string): Promise<string | null> {
  const [row] = await db
    .select({ id: schema.joinLinks.id })
    .from(schema.joinLinks)
    .where(eq(schema.joinLinks.tokenHash, hashToken(token)))
    .limit(1);
  return row?.id ?? null;
}

async function otpState(db: DbOrTx, linkId: string) {
  const [agg] = await db
    .select({
      failures: sql<number>`coalesce(sum(${schema.otpChallenges.attempts}), 0)::int`,
      locked: sql<boolean>`coalesce(bool_or(${schema.otpChallenges.lockedAt} is not null), false)`,
    })
    .from(schema.otpChallenges)
    .where(eq(schema.otpChallenges.linkId, linkId));
  return { failures: agg?.failures ?? 0, locked: agg?.locked ?? false };
}

function buildInput(l: Loaded, ctx: RequestContext, stage: Stage, otp: { verified: boolean; locked: boolean }, now: Date): PolicyInput {
  return {
    now,
    stage,
    email: l.invitee.email,
    meeting: { startsAt: l.meeting.startsAt, endsAt: l.meeting.endsAt, status: l.meeting.status },
    link: { uses: l.link.uses, maxUses: l.link.maxUses, expiresAt: l.link.expiresAt, revokedAt: l.link.revokedAt },
    invitee: { blocked: l.invitee.blocked },
    net: { ip: ctx.ip, country: ctx.country },
    device: { current: ctx.deviceHash, bound: l.link.deviceHash },
    otp,
  };
}

function denialEvent(primary: DenyReason): AuditEventName {
  switch (primary) {
    case "window_not_open":
      return "link_early";
    case "window_closed":
    case "link_expired":
      return "link_expired";
    case "link_used":
      return "link_reused";
    case "link_revoked":
      return "link_revoked";
    case "otp_locked":
      return "otp_locked";
    case "device_mismatch":
      return "device_mismatch";
    default:
      return "policy_denied";
  }
}

async function recordDenial(tx: Tx, l: Loaded, traceId: string, reasons: DenyReason[], stage: Stage) {
  const primary = reasons[0]!;
  await appendAudit(tx, {
    meetingId: l.meeting.id,
    inviteeId: l.invitee.id,
    traceId,
    event: denialEvent(primary),
    outcome: "denied",
    reasons,
    payload: { stage, policyVersion: l.policyVersion },
  });
  await tx.update(schema.joinSessions).set({ outcome: "blocked" }).where(eq(schema.joinSessions.id, traceId));
  return { status: "blocked" as const, kind: publicBlockKind(primary), opensAt: undefined as Date | undefined };
}

async function sessionFor(db: DbOrTx, traceId: string, linkId: string) {
  if (!uuid.safeParse(traceId).success) return null;
  const [s] = await db
    .select()
    .from(schema.joinSessions)
    .where(and(eq(schema.joinSessions.id, traceId), eq(schema.joinSessions.linkId, linkId)))
    .limit(1);
  return s ?? null;
}

/* ------------------------------------------------------------------ open */

export type OpenResult =
  | { status: "not_found" }
  | { status: "rate_limited" }
  | { status: "blocked"; kind: PublicBlockKind; meetingTitle: string; opensAt?: Date }
  | {
      status: "ready";
      traceId: string;
      meetingTitle: string;
      hostName: string;
      startsAt: Date;
      endsAt: Date;
      maskedEmail: string;
      otpRequired: boolean;
    };

/** Checkpoint 1. Read-mostly: opening a link never consumes it and never sends email (scanners fetch links). */
export async function openLink(token: string, ctx: RequestContext, deps: Deps = {}, resumeTraceId?: string): Promise<OpenResult> {
  const now = (deps.now ?? (() => new Date()))();
  if (!rateLimit(`open:${ctx.ip ?? "na"}`, 60, 10 * 60_000).ok) return { status: "rate_limited" };
  const db = getDb();
  const linkId = await findLinkId(db, token);
  if (!linkId) {
    logger.warn({ ip: ctx.ip }, "gateway.link_invalid");
    return { status: "not_found" };
  }

  return db.transaction(async (tx) => {
    const l = (await loadByLinkId(tx, linkId))!;
    // Returning from the code step reuses the same attempt, so one attempt keeps one trace id.
    const resumed = resumeTraceId ? await sessionFor(tx, resumeTraceId, linkId) : null;
    let traceId: string;
    if (resumed) {
      traceId = resumed.id;
    } else {
      const [session] = await tx
        .insert(schema.joinSessions)
        .values({ linkId, ip: ctx.ip, userAgent: ctx.userAgent, country: ctx.country, deviceHash: ctx.deviceHash })
        .returning({ id: schema.joinSessions.id });
      traceId = session!.id;
      await appendAudit(tx, {
        meetingId: l.meeting.id,
        inviteeId: l.invitee.id,
        traceId,
        event: "link_opened",
        outcome: "info",
        payload: { ip: ctx.ip, userAgent: ctx.userAgent, country: ctx.country },
      });
    }

    const otp = await otpState(tx, linkId);
    // At the open stage device binding is not enforced: the device is bound when the code is requested.
    const verdict = evaluatePolicy(l.rules, buildInput(l, ctx, "open", { verified: false, locked: otp.locked }, now));
    const reasons = verdict.reasons.filter((r) => r !== "device_mismatch");
    if (reasons.length > 0) {
      const denied = await recordDenial(tx, l, traceId, reasons, "open");
      const opensAt =
        reasons[0] === "window_not_open"
          ? new Date(l.meeting.startsAt.getTime() - l.rules.window.opensMinutesBefore * 60_000)
          : undefined;
      return { status: "blocked" as const, kind: denied.kind, meetingTitle: l.meeting.title, opensAt };
    }
    return {
      status: "ready" as const,
      traceId,
      meetingTitle: l.meeting.title,
      hostName: l.hostName,
      startsAt: l.meeting.startsAt,
      endsAt: l.meeting.endsAt,
      maskedEmail: maskEmail(l.invitee.email),
      otpRequired: l.rules.otp.required,
    };
  });
}

/* ----------------------------------------------------------------- start */

export type StartResult =
  | { status: "not_found" | "bad_session" | "rate_limited" | "send_failed" | "sent" }
  | { status: "cooldown"; retryAfterSec: number }
  | { status: "blocked"; kind: PublicBlockKind };

/** Sends the emailed code. Binds the device to the link on first request. */
export async function startOtp(token: string, traceId: string, ctx: RequestContext, deps: Deps = {}): Promise<StartResult> {
  const now = (deps.now ?? (() => new Date()))();
  const env = getEnv();
  const db = getDb();
  const linkId = await findLinkId(db, token);
  if (!linkId) return { status: "not_found" };
  if (!rateLimit(`start:${ctx.ip ?? "na"}:${linkId}`, 8, 15 * 60_000).ok) return { status: "rate_limited" };

  type Prepared =
    | { kind: "blocked"; result: StartResult }
    | { kind: "send"; code: string; challengeId: string; l: Loaded };

  const prepared: Prepared = await db.transaction(async (tx) => {
    const [locked] = await tx.select().from(schema.joinLinks).where(eq(schema.joinLinks.id, linkId)).for("update");
    if (!locked) return { kind: "blocked", result: { status: "not_found" } } as Prepared;
    if (!(await sessionFor(tx, traceId, linkId))) return { kind: "blocked", result: { status: "bad_session" } } as Prepared;

    // Bind the device the first time the person asks for a code.
    if (!locked.deviceHash) {
      await tx
        .update(schema.joinLinks)
        .set({ deviceHash: ctx.deviceHash })
        .where(and(eq(schema.joinLinks.id, linkId), isNull(schema.joinLinks.deviceHash)));
      await tx.update(schema.joinSessions).set({ deviceHash: ctx.deviceHash }).where(eq(schema.joinSessions.id, traceId));
    }

    const l = (await loadByLinkId(tx, linkId))!;
    const otp = await otpState(tx, linkId);
    const verdict = evaluatePolicy(l.rules, buildInput(l, ctx, "open", { verified: false, locked: otp.locked }, now));
    if (verdict.decision === "deny") {
      const denied = await recordDenial(tx, l, traceId, verdict.reasons, "otp");
      return { kind: "blocked", result: { status: "blocked", kind: denied.kind } } as Prepared;
    }
    if (verdict.flags.includes("device_mismatch")) {
      await appendAudit(tx, { meetingId: l.meeting.id, inviteeId: l.invitee.id, traceId, event: "device_flagged", outcome: "info" });
    }

    const [recent] = await tx
      .select({ createdAt: schema.otpChallenges.createdAt })
      .from(schema.otpChallenges)
      .where(eq(schema.otpChallenges.linkId, linkId))
      .orderBy(desc(schema.otpChallenges.createdAt))
      .limit(1);
    if (recent) {
      const waited = (now.getTime() - recent.createdAt.getTime()) / 1000;
      if (waited < OTP_RESEND_COOLDOWN_SEC) {
        return { kind: "blocked", result: { status: "cooldown", retryAfterSec: Math.ceil(OTP_RESEND_COOLDOWN_SEC - waited) } } as Prepared;
      }
    }

    // Retire earlier unverified codes, then issue a new one.
    await tx
      .update(schema.otpChallenges)
      .set({ expiresAt: now })
      .where(and(eq(schema.otpChallenges.linkId, linkId), isNull(schema.otpChallenges.verifiedAt)));
    const code = generateOtp();
    const [ch] = await tx
      .insert(schema.otpChallenges)
      .values({
        linkId,
        codeHmac: hmacOtp(env.OTP_SECRET, linkId, code),
        expiresAt: new Date(now.getTime() + l.rules.otp.ttlMinutes * 60_000),
      })
      .returning({ id: schema.otpChallenges.id });
    return { kind: "send", code, challengeId: ch!.id, l } as Prepared;
  });

  if (prepared.kind === "blocked") return prepared.result;

  const { l, code, challengeId } = prepared;
  const mailer = deps.mailer ?? getMailer();
  try {
    const msg = {
      ...otpEmail({ to: l.invitee.email, code, meetingTitle: l.meeting.title, ttlMinutes: l.rules.otp.ttlMinutes }),
      customArgs: { template: "otp", meetingId: l.meeting.id, inviteeId: l.invitee.id },
    };
    const sent = await mailer.send(msg);
    await db.transaction(async (tx) => {
      await tx.insert(schema.mailOutbox).values({ inviteeId: l.invitee.id, template: "otp", status: "sent", providerMessageId: sent.id });
      await appendAudit(tx, {
        meetingId: l.meeting.id,
        inviteeId: l.invitee.id,
        traceId,
        event: "otp_sent",
        outcome: "ok",
        payload: { challengeId, mailer: mailer.name },
      });
    });
    return { status: "sent" };
  } catch (err) {
    logger.error({ err: (err as Error).message }, "gateway.otp_mail_failed");
    await db.transaction(async (tx) => {
      await tx.update(schema.otpChallenges).set({ expiresAt: now }).where(eq(schema.otpChallenges.id, challengeId));
      await tx.insert(schema.mailOutbox).values({ inviteeId: l.invitee.id, template: "otp", status: "failed", error: (err as Error).message.slice(0, 300) });
      await appendAudit(tx, { meetingId: l.meeting.id, inviteeId: l.invitee.id, traceId, event: "otp_send_failed", outcome: "error", payload: { challengeId } });
    });
    return { status: "send_failed" };
  }
}

/* ---------------------------------------------------------------- verify */

export type VerifyResult =
  | { status: "not_found" | "bad_session" | "rate_limited" | "otp_expired" | "locked" }
  | { status: "otp_invalid"; attemptsLeft: number }
  | { status: "blocked"; kind: PublicBlockKind }
  | { status: "redirect"; url: string };

/** Checkpoints 2 and 3, then the atomic single-use redirect. The link row is locked for the whole decision. */
export async function verifyOtp(token: string, traceId: string, code: string, ctx: RequestContext, deps: Deps = {}): Promise<VerifyResult> {
  const now = (deps.now ?? (() => new Date()))();
  const env = getEnv();
  const db = getDb();
  const linkId = await findLinkId(db, token);
  if (!linkId) return { status: "not_found" };
  if (!rateLimit(`verify:${ctx.ip ?? "na"}:${linkId}`, 12, 10 * 60_000).ok) return { status: "rate_limited" };

  return db.transaction(async (tx): Promise<VerifyResult> => {
    await tx.select({ id: schema.joinLinks.id }).from(schema.joinLinks).where(eq(schema.joinLinks.id, linkId)).for("update");
    const session = await sessionFor(tx, traceId, linkId);
    if (!session) return { status: "bad_session" };

    let l = (await loadByLinkId(tx, linkId))!;
    const otp = await otpState(tx, linkId);

    // Checkpoint 2a: link and policy state before looking at the code.
    const pre = evaluatePolicy(l.rules, buildInput(l, ctx, "otp", { verified: false, locked: otp.locked }, now));
    if (pre.decision === "deny") {
      const d = await recordDenial(tx, l, traceId, pre.reasons, "otp");
      return { status: "blocked", kind: d.kind };
    }
    if (pre.flags.includes("device_mismatch")) {
      await appendAudit(tx, { meetingId: l.meeting.id, inviteeId: l.invitee.id, traceId, event: "device_flagged", outcome: "info" });
    }

    if (l.rules.otp.required) {
      const [challenge] = await tx
        .select()
        .from(schema.otpChallenges)
        .where(
          and(
            eq(schema.otpChallenges.linkId, linkId),
            isNull(schema.otpChallenges.verifiedAt),
            isNull(schema.otpChallenges.lockedAt),
            gt(schema.otpChallenges.expiresAt, now),
          ),
        )
        .orderBy(desc(schema.otpChallenges.createdAt))
        .limit(1);
      if (!challenge) {
        await appendAudit(tx, { meetingId: l.meeting.id, inviteeId: l.invitee.id, traceId, event: "otp_failed", outcome: "denied", reasons: ["code_expired_or_missing"] });
        return { status: "otp_expired" };
      }

      const clean = code.replace(/\s+/g, "");
      const ok = /^\d{6}$/.test(clean) && safeEqualHex(hmacOtp(env.OTP_SECRET, linkId, clean), challenge.codeHmac);
      if (!ok) {
        const failures = otp.failures + 1;
        const left = l.rules.otp.maxAttempts - failures;
        await tx.update(schema.otpChallenges).set({ attempts: sql`${schema.otpChallenges.attempts} + 1` }).where(eq(schema.otpChallenges.id, challenge.id));
        await appendAudit(tx, {
          meetingId: l.meeting.id,
          inviteeId: l.invitee.id,
          traceId,
          event: "otp_failed",
          outcome: "denied",
          reasons: ["code_incorrect"],
          payload: { attemptsLeft: Math.max(left, 0) },
        });
        if (left <= 0) {
          await tx.update(schema.otpChallenges).set({ lockedAt: now }).where(eq(schema.otpChallenges.id, challenge.id));
          await tx.update(schema.joinLinks).set({ revokedAt: now, revokedReason: "otp_locked" }).where(eq(schema.joinLinks.id, linkId));
          await appendAudit(tx, { meetingId: l.meeting.id, inviteeId: l.invitee.id, traceId, event: "otp_locked", outcome: "denied", reasons: ["otp_locked"] });
          await tx.update(schema.joinSessions).set({ outcome: "blocked" }).where(eq(schema.joinSessions.id, traceId));
          return { status: "locked" };
        }
        return { status: "otp_invalid", attemptsLeft: left };
      }
      await tx.update(schema.otpChallenges).set({ verifiedAt: now }).where(eq(schema.otpChallenges.id, challenge.id));
      await appendAudit(tx, { meetingId: l.meeting.id, inviteeId: l.invitee.id, traceId, event: "otp_verified", outcome: "ok" });
    }

    // Checkpoint 2b: policy with the code verified.
    const post = evaluatePolicy(l.rules, buildInput(l, ctx, "otp", { verified: true, locked: false }, now));
    if (post.decision === "deny") {
      const d = await recordDenial(tx, l, traceId, post.reasons, "otp");
      return { status: "blocked", kind: d.kind };
    }

    // Checkpoint 3: reload everything just before releasing the URL (revocations or policy edits since the page opened).
    l = (await loadByLinkId(tx, linkId))!;
    const final = evaluatePolicy(l.rules, buildInput(l, ctx, "redirect", { verified: true, locked: false }, now));
    if (final.decision !== "allow") {
      const d = await recordDenial(tx, l, traceId, final.reasons.length ? final.reasons : ["link_revoked"], "redirect");
      return { status: "blocked", kind: d.kind };
    }

    // The database is the source of truth for the URL, but never turn a compromised/tampered row into an open redirect.
    if (!isSafeJoinUrl(l.meeting.joinUrl, getEnv().APP_URL)) {
      logger.error({ meetingId: l.meeting.id }, "gateway.unsafe_join_url");
      const d = await recordDenial(tx, l, traceId, ["invalid_join_url"], "redirect");
      return { status: "blocked", kind: d.kind };
    }

    // Atomic single use: exactly one concurrent request can win this update.
    const used = await tx
      .update(schema.joinLinks)
      .set({ uses: sql`${schema.joinLinks.uses} + 1` })
      .where(and(eq(schema.joinLinks.id, linkId), lt(schema.joinLinks.uses, schema.joinLinks.maxUses), isNull(schema.joinLinks.revokedAt)))
      .returning({ id: schema.joinLinks.id });
    if (used.length === 0) {
      const d = await recordDenial(tx, l, traceId, ["link_used"], "redirect");
      return { status: "blocked", kind: d.kind };
    }

    await appendAudit(tx, {
      meetingId: l.meeting.id,
      inviteeId: l.invitee.id,
      traceId,
      event: "redirected",
      outcome: "ok",
      payload: { policyVersion: l.policyVersion, flags: final.flags, ip: ctx.ip, country: ctx.country },
    });
    await tx.update(schema.joinSessions).set({ outcome: "redirected" }).where(eq(schema.joinSessions.id, traceId));
    return { status: "redirect", url: l.meeting.joinUrl };
  });
}
