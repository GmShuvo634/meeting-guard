"use client";
import { useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function VerifyChainButton({ meetingId }: { meetingId: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const res = await fetch(`/api/audit/verify?meetingId=${meetingId}`, { cache: "no-store" });
          const body = (await res.json()) as { ok?: boolean; checked?: number; firstBrokenSeq?: number; reason?: string; error?: string };
          if (!res.ok) toast.error(body.error ?? "Could not verify");
          else if (body.ok) toast.success(`Chain intact: ${body.checked} events verified`);
          else toast.error(`Chain broken at event #${body.firstBrokenSeq} (${body.reason})`);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Verify chain
    </Button>
  );
}
