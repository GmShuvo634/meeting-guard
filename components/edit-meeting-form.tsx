"use client";
import { useEffect, useRef, useActionState } from "react";
import { Loader2 } from "lucide-react";
import { updateMeetingAction, type FormState } from "@/app/(host)/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Format an instant as the browser's local wall-clock value for <input type="datetime-local">. */
function localValue(iso: string) {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function EditMeetingForm(p: { meetingId: string; title: string; startsAtIso: string; endsAtIso: string }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(updateMeetingAction, {});
  const startRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLInputElement>(null);

  // Filled on the client only: the server does not know the host's timezone, and a server-rendered
  // local time would hydrate into a different wall-clock value.
  useEffect(() => {
    if (startRef.current) startRef.current.value = localValue(p.startsAtIso);
    if (endRef.current) endRef.current.value = localValue(p.endsAtIso);
  }, [p.startsAtIso, p.endsAtIso]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Change meeting</CardTitle>
        <CardDescription>
          Updates Teams and every still-valid link. You can optionally email everyone a fresh personal link.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-4"
          action={(fd) => {
            // The browser gives local wall-clock values; send exact UTC instants to the server.
            for (const [local, iso] of [["startsLocal", "startsAtIso"], ["endsLocal", "endsAtIso"]] as const) {
              const v = String(fd.get(local) ?? "");
              const t = v ? new Date(v) : null;
              fd.set(iso, t && !Number.isNaN(t.getTime()) ? t.toISOString() : "");
            }
            formAction(fd);
          }}
        >
          {state.error && <Alert variant="destructive">{state.error}</Alert>}
          <input type="hidden" name="meetingId" value={p.meetingId} />
          <div className="flex flex-col gap-2">
            <Label htmlFor="edit-title">Title</Label>
            <Input id="edit-title" name="title" defaultValue={p.title} required minLength={3} maxLength={120} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="edit-start">Starts</Label>
              <Input id="edit-start" name="startsLocal" type="datetime-local" ref={startRef} required />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="edit-end">Ends</Label>
              <Input id="edit-end" name="endsLocal" type="datetime-local" ref={endRef} required />
            </div>
          </div>
          <input type="hidden" name="startsAtIso" />
          <input type="hidden" name="endsAtIso" />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="reinvite" defaultChecked className="mt-1" />
            <span>
              Email every non-blocked invitee a fresh single-use link with the new time. Existing links are revoked.
            </span>
          </label>
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />} Save changes
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
