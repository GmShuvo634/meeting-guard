"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Eye, MoreHorizontal, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface MeetingRowActionsProps {
  meetingId: string;
  meetingTitle: string;
  status: string;
}

export function MeetingRowActions({ meetingId, meetingTitle, status }: MeetingRowActionsProps) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !loading) setConfirmOpen(false);
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [confirmOpen, loading]);

  async function handleCancelMeeting() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/meetings/${meetingId}`, { method: "DELETE" });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "Failed to cancel meeting.");
        return;
      }
      setConfirmOpen(false);
      router.refresh();
    } catch {
      setError("Network error while cancelling meeting.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button type="button" variant="ghost" size="icon" aria-label={`Actions for ${meetingTitle}`}>
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenu.Trigger>

        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={4}
            className="z-50 min-w-44 rounded-md border bg-card p-1 text-popover-foreground shadow-md"
          >
            <DropdownMenu.Item asChild>
              <Link
                href={`/meetings/${meetingId}`}
                className="flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-sm outline-none focus:bg-gray-400/10 focus:text-accent-foreground/10"
              >
                <Eye className="size-4" />
                View details
              </Link>
            </DropdownMenu.Item>
            {status === "active" && (
              <DropdownMenu.Item
                onSelect={() => {
                  setError(null);
                  setConfirmOpen(true);
                }}
                className="flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-sm text-destructive outline-none focus:bg-destructive/10 focus:text-destructive"
              >
                <Trash2 className="size-4" />
                Cancel meeting
              </DropdownMenu.Item>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      {confirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={`cancel-dialog-title-${meetingId}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => {
            if (!loading) setConfirmOpen(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-lg border bg-background p-6 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id={`cancel-dialog-title-${meetingId}`} className="text-lg font-semibold">
              Cancel meeting
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Are you sure you want to cancel <span className="font-medium text-foreground">{meetingTitle}</span>? Invitees will no longer be able to join through Meeting Guard.
            </p>
            {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={loading} onClick={() => setConfirmOpen(false)}>
                Keep meeting
              </Button>
              <Button type="button" variant="destructive" disabled={loading} onClick={handleCancelMeeting}>
                {loading ? "Cancelling..." : "Cancel meeting"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
