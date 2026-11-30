"use client";
import { useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};

/** Renders an instant in the viewer's own time zone; shows UTC on the server and until hydrated. */
export function LocalTime({ iso }: { iso: string }) {
  const text = useSyncExternalStore(
    noopSubscribe,
    () => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }),
    () => null,
  );
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {text ?? `${iso.slice(0, 16).replace("T", " ")} UTC`}
    </time>
  );
}
