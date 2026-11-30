import { Badge } from "@/components/ui/badge";
import { statusLabel, type InviteeStatus } from "@/lib/host/status";

const variant: Record<InviteeStatus, "secondary" | "success" | "warning" | "destructive" | "outline"> = {
  invited: "secondary",
  opened: "warning",
  verified: "success",
  redirected: "success",
  blocked: "destructive",
  revoked: "destructive",
  expired: "outline",
  not_sent: "destructive",
};

export function StatusBadge({ status }: { status: InviteeStatus }) {
  return <Badge variant={variant[status]}>{statusLabel[status]}</Badge>;
}
