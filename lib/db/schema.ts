import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const hosts = pgTable("hosts", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: text("tenant_id").notNull().default("default"),
  email: text("email").notNull().unique(),
  name: text("name"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const meetings = pgTable("meetings", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: text("tenant_id").notNull().default("default"),
  hostId: uuid("host_id").notNull().references(() => hosts.id),
  title: text("title").notNull(),
  startsAt: ts("starts_at").notNull(),
  endsAt: ts("ends_at").notNull(),
  provider: text("provider").notNull(),
  providerMeetingId: text("provider_meeting_id").notNull(),
  // Server-side only. Never returned to the browser before an allow decision.
  joinUrl: text("join_url").notNull(),
  status: text("status").notNull().default("active"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const policies = pgTable(
  "policies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetingId: uuid("meeting_id").notNull().references(() => meetings.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    rules: jsonb("rules").notNull(),
    snapshotHash: text("snapshot_hash").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [unique().on(t.meetingId, t.version)],
);

export const invitees = pgTable(
  "invitees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetingId: uuid("meeting_id").notNull().references(() => meetings.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    displayName: text("display_name"),
    blocked: boolean("blocked").notNull().default(false),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [unique().on(t.meetingId, t.email)],
);

export const joinLinks = pgTable(
  "join_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    inviteeId: uuid("invitee_id").notNull().references(() => invitees.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: ts("expires_at").notNull(),
    uses: integer("uses").notNull().default(0),
    maxUses: integer("max_uses").notNull().default(1),
    revokedAt: ts("revoked_at"),
    revokedReason: text("revoked_reason"),
    deviceHash: text("device_hash"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("join_links_invitee_idx").on(t.inviteeId)],
);

export const otpChallenges = pgTable(
  "otp_challenges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    linkId: uuid("link_id").notNull().references(() => joinLinks.id, { onDelete: "cascade" }),
    codeHmac: text("code_hmac").notNull(),
    expiresAt: ts("expires_at").notNull(),
    attempts: integer("attempts").notNull().default(0),
    verifiedAt: ts("verified_at"),
    lockedAt: ts("locked_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("otp_link_idx").on(t.linkId)],
);

// One row per link-open. Its id is the trace id used across every audit event of the attempt.
export const joinSessions = pgTable("join_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  linkId: uuid("link_id").notNull().references(() => joinLinks.id, { onDelete: "cascade" }),
  ip: text("ip"),
  userAgent: text("user_agent"),
  country: text("country"),
  deviceHash: text("device_hash"),
  startedAt: ts("started_at").notNull().defaultNow(),
  outcome: text("outcome"),
});

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetingId: uuid("meeting_id").notNull().references(() => meetings.id, { onDelete: "cascade" }),
    inviteeId: uuid("invitee_id"),
    seq: integer("seq").notNull(),
    traceId: uuid("trace_id"),
    event: text("event").notNull(),
    outcome: text("outcome").notNull(),
    reasons: jsonb("reasons").notNull().default([]),
    payload: jsonb("payload").notNull().default({}),
    prevHash: text("prev_hash").notNull(),
    hash: text("hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date", precision: 3 }).notNull(),
  },
  (t) => [unique().on(t.meetingId, t.seq), index("audit_meeting_idx").on(t.meetingId, t.seq)],
);

export const mailOutbox = pgTable("mail_outbox", {
  id: uuid("id").primaryKey().defaultRandom(),
  inviteeId: uuid("invitee_id").references(() => invitees.id, { onDelete: "set null" }),
  template: text("template").notNull(),
  status: text("status").notNull(),
  providerMessageId: text("provider_message_id"),
  error: text("error"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const tenantPolicySets = pgTable(
  "tenant_policy_sets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().default("default"),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    selectedPolicies: jsonb("selected_policies").notNull().default([]),
    compiledRules: jsonb("compiled_rules").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique().on(t.tenantId, t.name),
    index("tenant_policy_sets_tenant_idx").on(t.tenantId),
  ],
);
