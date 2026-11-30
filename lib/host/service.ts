import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { canonicalJson } from "@/lib/audit/chain";
import { appendAudit } from "@/lib/audit/store";
import { getDb, schema, type DbOrTx } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { presetIds, presetRules, type PresetId } from "@/lib/policy/presets";
import { getMailer } from "@/lib/providers/mail";
import { inviteEmail } from "@/lib/providers/mail/templates";
import type { Mailer } from "@/lib/providers/mail/types";
import { getMeetingProvider } from "@/lib/providers/meeting";
import type { MeetingProvider } from "@/lib/providers/meeting/types";
import { generateLinkToken, hashToken, sha256Hex } from "@/lib/tokens";

export type HostDeps = { mailer?: Mailer; provider?: MeetingProvider };

export const createMeetingSchema = z
  .object({
    title: z.string().trim().min(3, "Give the meeting a title of at least 3 characters").max(120),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    emails: z.string().min(1, "Add at least one invitee email"),
    preset: z.enum(presetIds).default("listed_guests"),
  })
  .refine((v) => v.endsAt > v.startsAt, { message: "End time must be after start time", path: ["endsAt"] })
  .refine((v) => v.endsAt.getTime() - v.startsAt.getTime() <= 24 * 3600_000, { message: "Meetings can last up to 24 hours", path: ["endsAt"] });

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

async function sendInvite(
  db: DbOrTx,
  mailer: Mailer,
  p: { meeting: typeof schema.meetings.$inferSelect; hostName: string; invitee: { id: string; email: string }; token: string },
) {
  try {
    const sent = await mailer.send(
      inviteEmail({
        to: p.invitee.email,
        meetingTitle: p.meeting.title,
        hostName: p.hostName,
        startsAt: p.meeting.startsAt,
        endsAt: p.meeting.endsAt,
        link: linkUrl(p.token),
      }),
    );
    await db.insert(schema.mailOutbox).values({ inviteeId: p.invitee.id, template: "invite", status: "sent", providerMessageId: sent.id });
    await appendAudit(db, { meetingId: p.meeting.id, inviteeId: p.invitee.id, event: "invite_sent", outcome: "ok", payload: { mailer: mailer.name } });
    return true;
  } catch (err) {
    const message = (err as Error).message.slice(0, 300);
    logger.error({ err: message }, "host.invite_failed");
    await db.insert(schema.mailOutbox).values({ inviteeId: p.invitee.id, template: "invite", status: "failed", error: message });
    await appendAudit(db, { meetingId: p.meeting.id, inviteeId: p.invitee.id, event: "invite_failed", outcome: "error", payload: { error: message } });
    return false;
  }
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

  const rules = presetRules(input.preset as PresetId);
  const created = await provider.createMeeting({
    subject: input.title,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    accessToken: input.accessToken,
  });

  const expiresAt = new Date(input.endsAt.getTime() + rules.window.closesMinutesAfterEnd * 60_000);
  const issued: { id: string; email: string; token: string }[] = [];

  const meeting = await db.transaction(async (tx) => {
    const [m] = await tx
      .insert(schema.meetings)
      .values({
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
    await appendAudit(tx, { meetingId: m!.id, event: "meeting_created", outcome: "ok", payload: { provider: provider.name, invitees: valid.length, hostId: host.id } });
    await appendAudit(tx, { meetingId: m!.id, event: "policy_saved", outcome: "ok", payload: { version: 1, preset: input.preset } });
    return m!;
  });

  // Mail is sent after the commit so a slow provider never holds database locks.
  let failed = 0;
  for (const inv of issued) {
    const ok = await db.transaction((tx) => sendInvite(tx, mailer, { meeting, hostName: host.name ?? host.email, invitee: inv, token: inv.token }));
    if (!ok) failed += 1;
  }
  return { meeting, sent: issued.length - failed, failed };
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

/** Retires old links and issues a fresh one. Also lifts a block set by revoke. */
export async function resendInvite(hostId: string, inviteeId: string, deps: HostDeps = {}) {
  const db = getDb();
  const mailer = deps.mailer ?? getMailer();
  const prepared = await db.transaction(async (tx) => {
    const row = await ownedInvitee(tx, hostId, inviteeId);
    if (!row || row.meeting.status !== "active") return null;
    const [policy] = await tx
      .select()
      .from(schema.policies)
      .where(eq(schema.policies.meetingId, row.meeting.id))
      .orderBy(desc(schema.policies.version))
      .limit(1);
    const rules = presetRules("listed_guests");
    const stored = (policy?.rules ?? rules) as ReturnType<typeof presetRules>;
    await tx
      .update(schema.joinLinks)
      .set({ revokedAt: new Date(), revokedReason: "resent" })
      .where(and(eq(schema.joinLinks.inviteeId, inviteeId), isNull(schema.joinLinks.revokedAt)));
    await tx.update(schema.invitees).set({ blocked: false }).where(eq(schema.invitees.id, inviteeId));
    const token = generateLinkToken();
    const expiresAt = new Date(row.meeting.endsAt.getTime() + (stored.window?.closesMinutesAfterEnd ?? 15) * 60_000);
    await tx.insert(schema.joinLinks).values({ inviteeId, tokenHash: hashToken(token), expiresAt, maxUses: stored.link?.maxUses ?? 1 });
    await appendAudit(tx, { meetingId: row.meeting.id, inviteeId, event: "link_resent", outcome: "ok", payload: { hostId } });
    const [host] = await tx.select().from(schema.hosts).where(eq(schema.hosts.id, hostId)).limit(1);
    return { meeting: row.meeting, invitee: row.invitee, token, hostName: host?.name ?? host?.email ?? "Your host" };
  });
  if (!prepared) return false;
  return db.transaction((tx) =>
    sendInvite(tx, mailer, { meeting: prepared.meeting, hostName: prepared.hostName, invitee: prepared.invitee, token: prepared.token }),
  );
}

export async function cancelMeeting(hostId: string, meetingId: string, accessToken?: string, deps: HostDeps = {}) {
  const db = getDb();
  const provider = deps.provider ?? getMeetingProvider();
  const m = await ownedMeeting(db, hostId, meetingId);
  if (!m || m.status !== "active") return false;
  try {
    await provider.cancelMeeting(m.providerMeetingId, accessToken);
  } catch (err) {
    // Provider cleanup is best effort: links must still be revoked.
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
    await appendAudit(tx, { meetingId, event: "meeting_cancelled", outcome: "ok", payload: { hostId } });
  });
  return true;
}

export { ownedMeeting };
