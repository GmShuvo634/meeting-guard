import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { runMigrations } from "@/lib/db/migrate";
import { getOrCreateHost } from "@/lib/host/service";
import type { MailMessage, Mailer } from "@/lib/providers/mail/types";
import { resetRateLimits } from "@/lib/rate-limit";
import type { RequestContext } from "@/lib/request-context";

export class CaptureMailer implements Mailer {
  readonly name = "capture";
  sent: MailMessage[] = [];
  fail = false;
  async send(m: MailMessage) {
    if (this.fail) throw new Error("provider down");
    this.sent.push(m);
    return { id: `cap-${this.sent.length}` };
  }
  linkFor(email: string) {
    const m = [...this.sent].reverse().find((x) => x.to === email && x.subject.startsWith("Your link"));
    const match = m?.text.match(/\/j\/([A-Za-z0-9_-]+)/);
    if (!match) throw new Error(`no invite link for ${email}`);
    return match[1]!;
  }
  codeFor(email: string) {
    const m = [...this.sent].reverse().find((x) => x.to === email && x.subject.startsWith("Your code"));
    const match = m?.text.match(/is (\d{6})/);
    if (!match) throw new Error(`no code for ${email}`);
    return match[1]!;
  }
}

export const ctxA: RequestContext = { ip: "203.0.113.10", userAgent: "UA-A", country: "GB", deviceHash: "device-a" };
export const ctxB: RequestContext = { ip: "198.51.100.20", userAgent: "UA-B", country: "GB", deviceHash: "device-b" };

export async function resetDb() {
  await runMigrations();
  const db = getDb();
  await db.execute(sql`truncate table audit_events, mail_outbox, join_sessions, otp_challenges, join_links, invitees, policies, meetings, hosts restart identity cascade`);
  resetRateLimits();
}

export async function makeHost() {
  return getOrCreateHost("host@firm.example", "Helen Host");
}

export function soon(minutesFromNow = 5, lengthMinutes = 60) {
  const startsAt = new Date(Date.now() + minutesFromNow * 60_000);
  return { startsAt, endsAt: new Date(startsAt.getTime() + lengthMinutes * 60_000) };
}
