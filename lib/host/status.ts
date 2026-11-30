export type InviteeStatus = "invited" | "opened" | "verified" | "redirected" | "blocked" | "revoked" | "expired" | "not_sent";

const MAP: Record<string, InviteeStatus> = {
  invite_sent: "invited",
  invite_failed: "not_sent",
  link_resent: "invited",
  link_opened: "opened",
  otp_sent: "opened",
  otp_failed: "opened",
  otp_verified: "verified",
  redirected: "redirected",
  policy_denied: "blocked",
  device_mismatch: "blocked",
  otp_locked: "blocked",
  link_reused: "blocked",
  link_early: "blocked",
  link_revoked: "revoked",
  host_revoked: "revoked",
  link_expired: "expired",
  meeting_cancelled: "revoked",
};

/** Latest status-bearing event wins. Events must be in ascending seq order. */
export function deriveStatus(events: { event: string }[]): InviteeStatus {
  let status: InviteeStatus = "invited";
  for (const e of events) {
    const next = MAP[e.event];
    if (next) status = next;
  }
  return status;
}

export const statusLabel: Record<InviteeStatus, string> = {
  invited: "Invited",
  opened: "Opened",
  verified: "Verified",
  redirected: "Redirected to Teams",
  blocked: "Blocked",
  revoked: "Revoked",
  expired: "Expired",
  not_sent: "Email failed",
};
