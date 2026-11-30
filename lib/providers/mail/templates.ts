import { formatDateTime } from "@/lib/utils";
import type { MailMessage } from "./types";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function inviteEmail(p: {
  to: string;
  meetingTitle: string;
  hostName: string;
  startsAt: Date;
  endsAt: Date;
  link: string;
}): MailMessage {
  const when = `${formatDateTime(p.startsAt)} to ${formatDateTime(p.endsAt)}`;
  const text = `${p.hostName} invited you to "${p.meetingTitle}".\n\nWhen: ${when}\n\nThis link is personal to you and works once. You will confirm your email with a code, then go to the meeting:\n${p.link}\n\nDo not forward this email. If you did not expect it, ignore it.`;
  const html = `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;color:#15201d">
<p><strong>${esc(p.hostName)}</strong> invited you to <strong>${esc(p.meetingTitle)}</strong>.</p>
<p>When: ${esc(when)}</p>
<p>This link is personal to you and works once. You will confirm your email with a code, then go to the meeting.</p>
<p><a href="${esc(p.link)}" style="display:inline-block;background:#0f6b57;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Open your meeting link</a></p>
<p style="color:#66736e;font-size:13px">Do not forward this email. If you did not expect it, ignore it.</p></div>`;
  return { to: p.to, subject: `Your link for ${p.meetingTitle}`, text, html };
}

export function otpEmail(p: { to: string; code: string; meetingTitle: string; ttlMinutes: number }): MailMessage {
  const text = `Your code for "${p.meetingTitle}" is ${p.code}.\n\nIt expires in ${p.ttlMinutes} minutes. If you did not request it, ignore this email.`;
  const html = `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;color:#15201d">
<p>Your code for <strong>${esc(p.meetingTitle)}</strong>:</p>
<p style="font-size:32px;letter-spacing:6px;font-weight:600;margin:12px 0">${esc(p.code)}</p>
<p style="color:#66736e;font-size:13px">It expires in ${p.ttlMinutes} minutes. If you did not request it, ignore this email.</p></div>`;
  return { to: p.to, subject: `Your code: ${p.code}`, text, html };
}
