"use client";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";

type Item = { seq: number; event: string; outcome: string; email: string | null; at: string; reasons: string[] };

const label = (e: string) => e.replaceAll("_", " ");

export function ActivityFeed({ meetingId, initial, limit }: { meetingId: string; initial: Item[]; limit?: number }) {
  const [items, setItems] = useState<Item[]>(limit ? initial.slice(0, limit) : initial);

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch(`/api/meetings/${meetingId}/events`, { cache: "no-store" });
        if (res.ok && !stop) {
          const next = ((await res.json()) as { items: Item[] }).items;
          setItems(limit ? next.slice(0, limit) : next);
        }
      } catch {
        /* keep the last good list */
      }
    };
    const id = setInterval(tick, 5000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [meetingId, limit]);

  if (items.length === 0) return <p className="text-sm text-muted-foreground">No activity yet.</p>;
  return (
    <ul className="flex flex-col divide-y">
      {items.map((i) => (
        <li key={i.seq} className="flex items-center justify-between gap-3 py-2 text-sm">
          <div className="min-w-0">
            <span className="font-medium capitalize">{label(i.event)}</span>
            {i.email && <span className="text-muted-foreground"> · {i.email}</span>}
            {i.reasons.length > 0 && <span className="text-muted-foreground"> · {i.reasons.map(label).join(", ")}</span>}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {i.outcome === "denied" && <Badge variant="destructive">denied</Badge>}
            {i.outcome === "error" && <Badge variant="warning">error</Badge>}
            <time className="text-xs text-muted-foreground tabular-nums" dateTime={i.at} suppressHydrationWarning>
              {new Date(i.at).toLocaleTimeString()}
            </time>
          </div>
        </li>
      ))}
    </ul>
  );
}
