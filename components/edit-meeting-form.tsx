"use client";
import { useActionState, useState } from "react";
import { Loader2 } from "lucide-react";
import { updateMeetingAction, type FormState } from "@/app/(host)/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function EditMeetingForm(p: { meetingId: string; title: string; startsAtIso: string; endsAtIso: string }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(updateMeetingAction, {});
  const [startsAt, setStartsAt] = useState<Date>(() => new Date(p.startsAtIso));
  const [endsAt, setEndsAt] = useState<Date>(() => new Date(p.endsAtIso));

  function handleStartChange(nextStart: Date) {
    setStartsAt(nextStart);
    if (endsAt.getTime() <= nextStart.getTime()) {
      setEndsAt(new Date(nextStart.getTime() + 3600_000));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Change meeting</CardTitle>
        <CardDescription>
          Updates Teams and every still-valid link. You can optionally email everyone a fresh personal link.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="flex flex-col gap-4" action={formAction}>
          {state.error && <Alert variant="destructive">{state.error}</Alert>}
          <input type="hidden" name="meetingId" value={p.meetingId} />
          <div className="flex flex-col gap-2">
            <Label htmlFor="edit-title">Title</Label>
            <Input id="edit-title" name="title" defaultValue={p.title} required minLength={3} maxLength={120} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="edit-start">Starts</Label>
              <DateTimePicker id="edit-start" name="startsAtIso" value={startsAt} onChange={handleStartChange} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="edit-end">Ends</Label>
              <DateTimePicker id="edit-end" name="endsAtIso" value={endsAt} onChange={setEndsAt} />
            </div>
          </div>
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
