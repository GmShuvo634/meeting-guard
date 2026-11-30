import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { loadChain, verifyMeetingChain } from "@/lib/audit/store";
import { closeDb, getDb, schema } from "@/lib/db";
import { openLink, startOtp, verifyOtp } from "@/lib/gateway/service";
import { cancelMeeting, createProtectedMeeting, resendInvite, revokeInvitee } from "@/lib/host/service";
import { ctxA, ctxB, CaptureMailer, makeHost, resetDb, soon } from "./helpers";

const hasDb = !!process.env.DATABASE_URL;
const ana = "ana@firm.example";

describe.skipIf(!hasDb)("gateway against Postgres", () => {
  const mailer = new CaptureMailer();
  const deps = { mailer };

  beforeEach(async () => {
    await resetDb();
    mailer.sent = [];
    mailer.fail = false;
  });
  afterAll(async () => {
    await closeDb();
  });

  async function setup(preset: "listed_guests" | "strict" | "executive" = "listed_guests", emails = ana, window = soon()) {
    const host = await makeHost();
    const res = await createProtectedMeeting(host, { title: "Board call", ...window, emails, preset }, { mailer });
    return { host, meeting: res.meeting, token: mailer.linkFor(ana) };
  }

  async function events(meetingId: string) {
    return (await loadChain(getDb(), meetingId)).map((e) => e.event);
  }

  it("P1 happy path: invite, open, code, redirect, full evidence trail", async () => {
    const { meeting, token } = await setup();
    const opened = await openLink(token, ctxA, deps);
    expect(opened.status).toBe("ready");
    if (opened.status !== "ready") return;
    expect(JSON.stringify(opened)).not.toContain(meeting.joinUrl); // URL never reaches the page

    expect((await startOtp(token, opened.traceId, ctxA, deps)).status).toBe("sent");
    const result = await verifyOtp(token, opened.traceId, mailer.codeFor(ana), ctxA, deps);
    expect(result).toEqual({ status: "redirect", url: meeting.joinUrl });

    expect(await events(meeting.id)).toEqual([
      "meeting_created", "policy_saved", "invite_sent", "link_opened", "otp_sent", "otp_verified", "redirected",
    ]);
    const traced = (await loadChain(getDb(), meeting.id)).filter((e) => e.traceId === opened.traceId);
    expect(traced.map((e) => e.event)).toEqual(["link_opened", "otp_sent", "otp_verified", "redirected"]);
    expect(await verifyMeetingChain(getDb(), meeting.id)).toMatchObject({ ok: true, checked: 7 });
  });

  it("P2 five wrong codes lock the link", async () => {
    const { meeting, token } = await setup();
    const o = await openLink(token, ctxA, deps);
    if (o.status !== "ready") throw new Error("not ready");
    await startOtp(token, o.traceId, ctxA, deps);
    for (let left = 4; left >= 1; left--) {
      expect(await verifyOtp(token, o.traceId, "000000", ctxA, deps)).toEqual({ status: "otp_invalid", attemptsLeft: left });
    }
    expect(await verifyOtp(token, o.traceId, "000000", ctxA, deps)).toEqual({ status: "locked" });
    // even the right code no longer works
    expect((await verifyOtp(token, o.traceId, mailer.codeFor(ana), ctxA, deps)).status).toBe("blocked");
    expect((await openLink(token, ctxA, deps)).status).toBe("blocked");
    expect(await events(meeting.id)).toContain("otp_locked");
  });

  it("P4 a used link cannot be reused", async () => {
    const { token } = await setup();
    const o = await openLink(token, ctxA, deps);
    if (o.status !== "ready") throw new Error("not ready");
    await startOtp(token, o.traceId, ctxA, deps);
    await verifyOtp(token, o.traceId, mailer.codeFor(ana), ctxA, deps);
    expect(await openLink(token, ctxA, deps)).toMatchObject({ status: "blocked", kind: "used" });
  });

  it("P5/P6 outside the time window", async () => {
    const { token } = await setup("listed_guests", ana, soon(120, 60));
    expect(await openLink(token, ctxA, deps)).toMatchObject({ status: "blocked", kind: "not_yet_open" });
    const late = { now: () => new Date(Date.now() + 5 * 3600_000) };
    expect(await openLink(token, ctxA, { ...deps, ...late })).toMatchObject({ status: "blocked", kind: "expired" });
  });

  it("P7 revoked link is blocked, resend issues a working one", async () => {
    const { host, meeting, token } = await setup();
    const [inv] = await getDb().select().from(schema.invitees).where(eq(schema.invitees.meetingId, meeting.id));
    await revokeInvitee(host.id, inv!.id);
    expect((await openLink(token, ctxA, deps)).status).toBe("blocked");
    expect(await resendInvite(host.id, inv!.id, { mailer })).toBe(true);
    const fresh = mailer.linkFor(ana);
    expect(fresh).not.toBe(token);
    expect((await openLink(fresh, ctxA, deps)).status).toBe("ready");
    expect((await openLink(token, ctxA, deps)).status).toBe("blocked"); // old link stays dead
  });

  it("P8 unknown tokens look the same and are not logged to the chain", async () => {
    const { meeting } = await setup();
    expect(await openLink("not-a-real-token", ctxA, deps)).toEqual({ status: "not_found" });
    expect(await events(meeting.id)).not.toContain("link_opened");
  });

  it("P10 strict device binding: code requested on A, verified on B", async () => {
    const { token } = await setup("strict");
    const o = await openLink(token, ctxA, deps);
    if (o.status !== "ready") throw new Error("not ready");
    await startOtp(token, o.traceId, ctxA, deps);
    expect(await verifyOtp(token, o.traceId, mailer.codeFor(ana), ctxB, deps)).toMatchObject({ status: "blocked" });
  });

  it("P10b soft device binding allows and flags", async () => {
    const { meeting, token } = await setup("listed_guests");
    const o = await openLink(token, ctxA, deps);
    if (o.status !== "ready") throw new Error("not ready");
    await startOtp(token, o.traceId, ctxA, deps);
    expect((await verifyOtp(token, o.traceId, mailer.codeFor(ana), ctxB, deps)).status).toBe("redirect");
    expect(await events(meeting.id)).toContain("device_flagged");
  });

  it("P11 a stranger holding the forwarded link cannot pass: the code goes to the invitee mailbox", async () => {
    const { token } = await setup();
    const o = await openLink(token, ctxB, deps); // stranger's device
    if (o.status !== "ready") throw new Error("not ready");
    await startOtp(token, o.traceId, ctxB, deps);
    expect(mailer.sent.at(-1)?.to).toBe(ana);
    expect((await verifyOtp(token, o.traceId, "123456", ctxB, deps)).status).toBe("otp_invalid");
  });

  it("P12 editing an audit row is detected", async () => {
    const { meeting, token } = await setup();
    await openLink(token, ctxA, deps);
    await getDb().execute(sql`update audit_events set payload = '{"tampered":true}'::jsonb where meeting_id = ${meeting.id} and seq = 3`);
    expect(await verifyMeetingChain(getDb(), meeting.id)).toMatchObject({ ok: false, firstBrokenSeq: 3, reason: "hash_mismatch" });
  });

  it("P14 two simultaneous verifies: exactly one wins", async () => {
    const { token } = await setup();
    const o = await openLink(token, ctxA, deps);
    if (o.status !== "ready") throw new Error("not ready");
    await startOtp(token, o.traceId, ctxA, deps);
    const code = mailer.codeFor(ana);
    const results = await Promise.all([verifyOtp(token, o.traceId, code, ctxA, deps), verifyOtp(token, o.traceId, code, ctxA, deps)]);
    expect(results.filter((r) => r.status === "redirect")).toHaveLength(1);
    expect(results.filter((r) => r.status === "blocked")).toHaveLength(1);
  });

  it("P15 mail failure is logged and the person can retry", async () => {
    const { meeting, token } = await setup();
    const o = await openLink(token, ctxA, deps);
    if (o.status !== "ready") throw new Error("not ready");
    mailer.fail = true;
    expect((await startOtp(token, o.traceId, ctxA, deps)).status).toBe("send_failed");
    expect(await events(meeting.id)).toContain("otp_send_failed");
  });

  it("resend cooldown stops code flooding", async () => {
    const { token } = await setup();
    const o = await openLink(token, ctxA, deps);
    if (o.status !== "ready") throw new Error("not ready");
    expect((await startOtp(token, o.traceId, ctxA, deps)).status).toBe("sent");
    expect((await startOtp(token, o.traceId, ctxA, deps)).status).toBe("cooldown");
  });

  it("a trace id from another link is rejected", async () => {
    const host = await makeHost();
    const w = soon();
    await createProtectedMeeting(host, { title: "Two", ...w, emails: "ana@firm.example bob@firm.example", preset: "listed_guests" }, { mailer });
    const tA = mailer.linkFor("ana@firm.example");
    const tB = mailer.linkFor("bob@firm.example");
    const oA = await openLink(tA, ctxA, deps);
    if (oA.status !== "ready") throw new Error("not ready");
    expect((await startOtp(tB, oA.traceId, ctxA, deps)).status).toBe("bad_session");
  });

  it("cancelled meetings revoke every link", async () => {
    const { host, meeting, token } = await setup();
    expect(await cancelMeeting(host.id, meeting.id, undefined, {})).toBe(true);
    expect((await openLink(token, ctxA, deps)).status).toBe("blocked");
    expect(await events(meeting.id)).toContain("meeting_cancelled");
  });

  it("a blocked domain added after the invite is enforced", async () => {
    const { meeting, token } = await setup();
    await getDb().insert(schema.policies).values({
      meetingId: meeting.id,
      version: 2,
      rules: { identity: { blockedDomains: ["firm.example"] } },
      snapshotHash: "x",
    });
    expect(await openLink(token, ctxA, deps)).toMatchObject({ status: "blocked", kind: "denied" });
  });
});
