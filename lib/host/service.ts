import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { canonicalJson } from "@/lib/audit/chain";
import { appendAudit } from "@/lib/audit/store";
import { getDb, schema, type DbOrTx } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { parseRules } from "@/lib/policy/schema";
import { presetIds, presetRules, type PresetId } from "@/lib/policy/presets";
import { getTenantPolicySet } from "@/lib/policy/service";
import { getMailer } from "@/lib/providers/mail";
import { inviteEmail } from "@/lib/providers/mail/templates";
import type { Mailer } from "@/lib/providers/mail/types";
import { getMeetingProvider } from "@/lib/providers/meeting";
import type { MeetingProvider } from "@/lib/providers/meeting/types";
import { generateLinkToken, hashToken, sha256Hex } from "@/lib/tokens";

export type HostDeps = { mailer?: Mailer; provider?: MeetingProvider };

type Meeting = typeof schema.meetings.$inferSelect;

const MAX_DURATION_MS = 24 * 3600_000;
const TITLE = z.string().trim().min(3, "Give the meeting a title of at least 3 characters").max(120);

const timingShape = { title: TITLE, startsAt: z.coerce.date(), endsAt: z.coerce.date() };

export const createMeetingSchema = z
  .object({
    ...timingShape,
    emails: z.string().min(1, "Add at least one invitee email"),
    preset: z.string().default("listed_guests"),
  })
  .refine((v) => v.endsAt > v.startsAt, { message: "End time must be after start time", path: ["endsAt"] })
  .refine((v) => v.endsAt.getTime() - v.startsAt.getTime() <= MAX_DURATION_MS, {
    message: "Meetings can last up to 24 hours",
    path: ["endsAt"],
  });

/** Partial update: omitted fields keep their current value. */
export const updateMeetingSchema = z
  .object({
    title: TITLE.optional(),
    startsAt: z.coerce.date().optional(),
    endsAt: z.coerce.date().optional(),
  })
  .refine((v) => v.title !== undefined || v.startsAt !== undefined || v.endsAt !== undefined, {
    message: "Nothing to update",
  });

/** Shared timing validation used by the service and by the host actions/API. */
export function meetingWindowError(startsAt: Date, endsAt: Date): string | null {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) return "Enter a valid start and end time";
  if (endsAt.getTime() <= startsAt.getTime()) return "End time must be after start time";
  if (endsAt.getTime() - startsAt.getTime() > MAX_DURATION_MS) return "Meetings can last up to 24 hours";
  if (endsAt.getTime() <= Date.now()) return "The meeting must end in the future";
  return null;
}

export function parseEmails(raw: string): { valid: string[]; invalid: string[] } {
  const parts = raw
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const emailSchema = z.string().email();
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const p of parts) {
    if (!emailSchema.safeParse(p).success) invalid.push(p);
    else if (!valid.includes(p)) valid.push(p);
  }
  return { valid, invalid };
}

export async function getOrCreateHost(email: string, name?: string | null) {
  const db = getDb();
  const e = email.toLowerCase();
  const [row] = await db
    .insert(schema.hosts)
    .values({ email: e, name: name ?? null })
    .onConflictDoUpdate({ target: schema.hosts.email, set: { name: name ?? undefined } })
    .returning();
  return row!;
}

function linkUrl(token: string) {
  return `${getEnv().APP_URL.replace(/\/$/, "")}/j/${token}`;
}

async function inviteVersion(db: DbOrTx, meetingId: string) {
  const [policy] = await db
    .select()
    .from(schema.policies)
    .where(eq(schema.policies.meetingId, meetingId))
    .orderBy(desc(schema.policies.version))
    .limit(1);
  const rules = parseRules(policy?.rules);
  return { rules, version: policy?.version ?? 0 };
}

/**
 * Sends one personal invitation and records the outcome. The provider call deliberately happens
 * outside a database transaction so a slow mail API never pins a connection or a row lock.
 */
async function sendInvite(
  db: DbOrTx,
  mailer: Mailer,
  p: { meeting: Meeting; hostName: string; invitee: { id: string; email: string }; token: string },
) {
  const message = {
    ...inviteEmail({
      to: p.invitee.email,
      meetingTitle: p.meeting.title,
      hostName: p.hostName,
      startsAt: p.meeting.startsAt,
      endsAt: p.meeting.endsAt,
      link: linkUrl(p.token),
    }),
    customArgs: { template: "invite", meetingId: p.meeting.id, inviteeId: p.invitee.id },
  };

  let providerMessageId: string | undefined;
  try {
    providerMessageId = (await mailer.send(message)).id;
  } catch (err) {
    const error = (err as Error).message.slice(0, 300);
    logger.error({ err: error }, "host.invite_failed");
    try {
      await db.transaction(async (tx) => {
        await tx.insert(schema.mailOutbox).values({ inviteeId: p.invitee.id, template: "invite", status: "failed", error });
        await appendAudit(tx, {
          meetingId: p.meeting.id,
          inviteeId: p.invitee.id,
          event: "invite_failed",
          outcome: "error",
          payload: { error },
        });
      });
    } catch (dbErr) {
      logger.error({ err: (dbErr as Error).message }, "host.invite_failure_not_recorded");
    }
    return false;
  }

  try {
    await db.transaction(async (tx) => {
      await tx.insert(schema.mailOutbox).values({
        inviteeId: p.invitee.id,
        template: "invite",
        status: "sent",
        providerMessageId,
      });
      await appendAudit(tx, {
        meetingId: p.meeting.id,
        inviteeId: p.invitee.id,
        event: "invite_sent",
        outcome: "ok",
        payload: { mailer: mailer.name },
      });
    });
  } catch (err) {
    // The email is already out; do not report it as failed. Surface the bookkeeping problem instead.
    logger.error({ err: (err as Error).message }, "host.invite_sent_not_recorded");
  }
  return true;
}

/** Sends invitations with bounded concurrency. Mail API latency dominates, so 4 in flight is a safe bulk default. */
async function sendInvites(
  db: DbOrTx,
  mailer: Mailer,
  items: { meeting: Meeting; hostName: string; invitee: { id: string; email: string }; token: string }[],
) {
  let sent = 0;
  let failed = 0;
  const queue = [...items];
  const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
    for (;;) {
      const item = queue.shift();
      if (!item) return;
      if (await sendInvite(db, mailer, item)) sent += 1;
      else failed += 1;
    }
  });
  await Promise.all(workers);
  return { sent, failed };
}

export async function createProtectedMeeting(
  host: typeof schema.hosts.$inferSelect,
  input: z.infer<typeof createMeetingSchema> & { accessToken?: string },
  deps: HostDeps = {},
) {
  const db = getDb();
  const provider = deps.provider ?? getMeetingProvider();
  const mailer = deps.mailer ?? getMailer();
  const { valid } = parseEmails(input.emails);
  if (valid.length === 0) throw new Error("No valid invitee emails");
  if (valid.length > 100) throw new Error("A meeting can have up to 100 invitees");
  const timingError = meetingWindowError(input.startsAt, input.endsAt);
  if (timingError) throw new Error(timingError);

  let rules;
  if (input.preset.startsWith("set:")) {
    const policySetId = input.preset.slice(4);
    const policySet = await getTenantPolicySet(host.tenantId, policySetId);
    if (!policySet) throw new Error("Selected policy set not found");
    rules = parseRules(policySet.compiledRules);
  } else if ((presetIds as readonly string[]).includes(input.preset)) {
    rules = presetRules(input.preset as PresetId);
  } else {
    throw new Error("Invalid access policy selection");
  }
  // The id is created first so the Graph meeting carries an externalId pointing back to this row.
  const meetingId = randomUUID();
  const created = await provider.createMeeting({
    subject: input.title,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    accessToken: input.accessToken,
    externalId: meetingId,
  });

  const expiresAt = new Date(input.endsAt.getTime() + rules.window.closesMinutesAfterEnd * 60_000);
  const issued: { id: string; email: string; token: string }[] = [];

  let meeting: Meeting;
  try {
    meeting = await db.transaction(async (tx) => {
      const [m] = await tx
        .insert(schema.meetings)
        .values({
          id: meetingId,
          hostId: host.id,
          tenantId: host.tenantId,
          title: input.title,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          provider: provider.name,
          providerMeetingId: created.providerMeetingId,
          joinUrl: created.joinUrl,
        })
        .returning();
      await tx.insert(schema.policies).values({ meetingId: m!.id, version: 1, rules, snapshotHash: sha256Hex(canonicalJson(rules)) });
      for (const email of valid) {
        const [inv] = await tx.insert(schema.invitees).values({ meetingId: m!.id, email }).returning();
        const token = generateLinkToken();
        await tx.insert(schema.joinLinks).values({ inviteeId: inv!.id, tokenHash: hashToken(token), expiresAt, maxUses: rules.link.maxUses });
        issued.push({ id: inv!.id, email, token });
      }
      await appendAudit(tx, {
        meetingId: m!.id,
        event: "meeting_created",
        outcome: "ok",
        payload: { provider: provider.name, invitees: valid.length, hostId: host.id },
      });
      await appendAudit(tx, { meetingId: m!.id, event: "policy_saved", outcome: "ok", payload: { version: 1, preset: input.preset } });
      return m!;
    });
  } catch (err) {
    // The database is the source of truth. If it could not record the meeting, do not leave an orphan in Teams.
    await provider.cancelMeeting(created.providerMeetingId, input.accessToken).catch((cleanupErr) => {
      logger.error({ err: (cleanupErr as Error).message }, "host.orphan_meeting_cleanup_failed");
    });
    throw err;
  }

  // Mail is sent after the commit so a slow provider never holds database locks.
  const { sent, failed } = await sendInvites(
    db,
    mailer,
    issued.map((inv) => ({ meeting, hostName: host.name ?? host.email, invitee: inv, token: inv.token })),
  );
  return { meeting, sent, failed };
}

async function ownedMeeting(db: DbOrTx, hostId: string, meetingId: string) {
  const [m] = await db
    .select()
    .from(schema.meetings)
    .where(and(eq(schema.meetings.id, meetingId), eq(schema.meetings.hostId, hostId)))
    .limit(1);
  return m ?? null;
}

async function ownedInvitee(db: DbOrTx, hostId: string, inviteeId: string) {
  const [row] = await db
    .select({ invitee: schema.invitees, meeting: schema.meetings })
    .from(schema.invitees)
    .innerJoin(schema.meetings, eq(schema.meetings.id, schema.invitees.meetingId))
    .where(and(eq(schema.invitees.id, inviteeId), eq(schema.meetings.hostId, hostId)))
    .limit(1);
  return row ?? null;
}

/**
 * Reschedules (and/or retitles) the meeting.
 * Graph is updated first: the database must never advertise a time that Teams does not have.
 * Every still-valid link is moved to the new closing window, including links that were issued earlier.
 */
export async function updateMeetingSchedule(
  hostId: string,
  meetingId: string,
  input: z.infer<typeof updateMeetingSchema>,
  accessToken?: string,
  deps: HostDeps = {},
) {
  const db = getDb();
  const provider = deps.provider ?? getMeetingProvider();
  const m = await ownedMeeting(db, hostId, meetingId);
  if (!m) return null;
  if (m.status !== "active") throw new Error("Only active meetings can be changed");

  const title = input.title ?? m.title;
  const startsAt = input.startsAt ?? m.startsAt;
  const endsAt = input.endsAt ?? m.endsAt;
  const timingError = meetingWindowError(startsAt, endsAt);
  if (timingError) throw new Error(timingError);

  const changed =
    title !== m.title || startsAt.getTime() !== m.startsAt.getTime() || endsAt.getTime() !== m.endsAt.getTime();
  if (!changed) return { meeting: m, changed: false };

  await provider.updateMeeting(m.providerMeetingId, { subject: title, startsAt, endsAt, accessToken });

  try {
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.meetings)
        .set({ title, startsAt, endsAt })
        .where(and(eq(schema.meetings.id, meetingId), eq(schema.meetings.hostId, hostId), eq(schema.meetings.status, "active")))
        .returning();
      if (!row) throw new Error("The meeting is no longer active");

      const { rules } = await inviteVersion(tx, meetingId);
      const expiresAt = new Date(endsAt.getTime() + rules.window.closesMinutesAfterEnd * 60_000);
      const invitees = await tx.select({ id: schema.invitees.id }).from(schema.invitees).where(eq(schema.invitees.meetingId, meetingId));
      if (invitees.length) {
        await tx
          .update(schema.joinLinks)
          .set({ expiresAt })
          .where(and(inArray(schema.joinLinks.inviteeId, invitees.map((i) => i.id)), isNull(schema.joinLinks.revokedAt)));
      }

      await appendAudit(tx, {
        meetingId,
        event: "meeting_updated",
        outcome: "ok",
        payload: {
          hostId,
          before: { title: m.title, startsAt: m.startsAt.toISOString(), endsAt: m.endsAt.toISOString() },
          after: { title: row.title, startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString() },
        },
      });
      return row;
    });
    return { meeting: updated, changed: true };
  } catch (err) {
    // Best effort: roll Teams back to the database's version if the local write failed.
    await provider
      .updateMeeting(m.providerMeetingId, { subject: m.title, startsAt: m.startsAt, endsAt: m.endsAt, accessToken })
      .catch((rollbackErr) => logger.error({ err: (rollbackErr as Error).message }, "host.meeting_update_rollback_failed"));
    throw err;
  }
}

/** Revokes every active link of the person and blocks them until the host resends. */
export async function revokeInvitee(hostId: string, inviteeId: string) {
  const db = getDb();
  return db.transaction(async (tx) => {
    const row = await ownedInvitee(tx, hostId, inviteeId);
    if (!row) return false;
    await tx.update(schema.invitees).set({ blocked: true }).where(eq(schema.invitees.id, inviteeId));
    await tx
      .update(schema.joinLinks)
      .set({ revokedAt: new Date(), revokedReason: "host_revoked" })
      .where(and(eq(schema.joinLinks.inviteeId, inviteeId), isNull(schema.joinLinks.revokedAt)));
    await appendAudit(tx, { meetingId: row.meeting.id, inviteeId, event: "host_revoked", outcome: "ok", payload: { hostId } });
    return true;
  });
}

type Issued = { id: string; email: string; token: string };

/** Retires old links and issues a fresh one. Also lifts a block set by revoke. */
export async function resendInvite(hostId: string, inviteeId: string, deps: HostDeps = {}) {
  const db = getDb();
  const mailer = deps.mailer ?? getMailer();
  const prepared = await db.transaction(async (tx) => {
    const row = await ownedInvitee(tx, hostId, inviteeId);
    if (!row || row.meeting.status !== "active") return null;
    const { rules } = await inviteVersion(tx, row.meeting.id);
    await tx
      .update(schema.joinLinks)
      .set({ revokedAt: new Date(), revokedReason: "resent" })
      .where(and(eq(schema.joinLinks.inviteeId, inviteeId), isNull(schema.joinLinks.revokedAt)));
    await tx.update(schema.invitees).set({ blocked: false }).where(eq(schema.invitees.id, inviteeId));
    const token = generateLinkToken();
    const expiresAt = new Date(row.meeting.endsAt.getTime() + rules.window.closesMinutesAfterEnd * 60_000);
    await tx.insert(schema.joinLinks).values({ inviteeId, tokenHash: hashToken(token), expiresAt, maxUses: rules.link.maxUses });
    await appendAudit(tx, { meetingId: row.meeting.id, inviteeId, event: "link_resent", outcome: "ok", payload: { hostId } });
    const [host] = await tx.select().from(schema.hosts).where(eq(schema.hosts.id, hostId)).limit(1);
    return { meeting: row.meeting, invitee: row.invitee, token, hostName: host?.name ?? host?.email ?? "Your host" };
  });
  if (!prepared) return false;
  return sendInvite(db, mailer, prepared);
}

/**
 * Secure bulk invitation: issues a new personal single-use link to every non-blocked invitee
 * and emails it. Blocked (revoked) invitees are skipped so a bulk resend cannot undo revocations.
 */
export async function resendAllInvites(hostId: string, meetingId: string, deps: HostDeps = {}) {
  const db = getDb();
  const mailer = deps.mailer ?? getMailer();

  const prepared = await db.transaction(async (tx) => {
    const meeting = await ownedMeeting(tx, hostId, meetingId);
    if (!meeting || meeting.status !== "active") return null;
    const { rules } = await inviteVersion(tx, meetingId);
    const invitees = await tx
      .select()
      .from(schema.invitees)
      .where(and(eq(schema.invitees.meetingId, meetingId), eq(schema.invitees.blocked, false)));
    const allInvitees = await tx
      .select({ blocked: schema.invitees.blocked })
      .from(schema.invitees)
      .where(eq(schema.invitees.meetingId, meetingId));
    const skipped = allInvitees.filter((i) => i.blocked).length;
    const [host] = await tx.select().from(schema.hosts).where(eq(schema.hosts.id, hostId)).limit(1);
    const hostName = host?.name ?? host?.email ?? "Your host";
    if (invitees.length === 0) return { meeting, hostName, issued: [] as Issued[], skipped };

    const ids = invitees.map((i) => i.id);
    await tx
      .update(schema.joinLinks)
      .set({ revokedAt: new Date(), revokedReason: "resent_all" })
      .where(and(inArray(schema.joinLinks.inviteeId, ids), isNull(schema.joinLinks.revokedAt)));

    const expiresAt = new Date(meeting.endsAt.getTime() + rules.window.closesMinutesAfterEnd * 60_000);
    const issued: Issued[] = [];
    for (const inv of invitees) {
      const token = generateLinkToken();
      await tx.insert(schema.joinLinks).values({
        inviteeId: inv.id,
        tokenHash: hashToken(token),
        expiresAt,
        maxUses: rules.link.maxUses,
      });
      await appendAudit(tx, {
        meetingId,
        inviteeId: inv.id,
        event: "link_resent",
        outcome: "ok",
        payload: { hostId, bulk: true },
      });
      issued.push({ id: inv.id, email: inv.email, token });
    }
    return { meeting, hostName, issued };
  });

  if (!prepared) return null;
  const { sent, failed } = await sendInvites(
    db,
    mailer,
    prepared.issued.map((inv) => ({ meeting: prepared.meeting, hostName: prepared.hostName, invitee: inv, token: inv.token })),
  );
  return { sent, failed, skipped: prepared.skipped ?? 0 };
}

export async function cancelMeeting(hostId: string, meetingId: string, accessToken?: string, deps: HostDeps = {}) {
  const db = getDb();
  const provider = deps.provider ?? getMeetingProvider();
  const m = await ownedMeeting(db, hostId, meetingId);
  if (!m || m.status !== "active") return false;

  let providerCleanup: "ok" | "failed" = "ok";
  try {
    await provider.cancelMeeting(m.providerMeetingId, accessToken);
  } catch (err) {
    // Provider cleanup is best effort: links must still be revoked and the meeting must still be cancelled.
    providerCleanup = "failed";
    logger.warn({ err: (err as Error).message }, "host.provider_cancel_failed");
  }

  await db.transaction(async (tx) => {
    await tx.update(schema.meetings).set({ status: "cancelled" }).where(eq(schema.meetings.id, meetingId));
    const ids = (await tx.select({ id: schema.invitees.id }).from(schema.invitees).where(eq(schema.invitees.meetingId, meetingId))).map((r) => r.id);
    if (ids.length) {
      await tx
        .update(schema.joinLinks)
        .set({ revokedAt: new Date(), revokedReason: "meeting_cancelled" })
        .where(and(inArray(schema.joinLinks.inviteeId, ids), isNull(schema.joinLinks.revokedAt)));
    }
    await appendAudit(tx, {
      meetingId,
      event: "meeting_cancelled",
      outcome: "ok",
      payload: { hostId, provider: provider.name, providerCleanup },
    });
  });
  return true;
}

export { ownedMeeting };
