"use client";
import { useActionState, useState } from "react";
import { Loader2 } from "lucide-react";
import { createMeetingAction, type FormState } from "@/app/(host)/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type Preset = { id: string; label: string; description: string };
type TenantPolicySetOption = { id: string; name: string; description: string; isDefault: boolean };

function defaultStart() {
  const start = new Date(Date.now() + 3600_000);
  start.setMinutes(0, 0, 0);
  return start;
}

export function NewMeetingForm({
  presets,
  policySets = [],
}: {
  presets: Preset[];
  policySets?: TenantPolicySetOption[];
}) {
  const defaultSet = policySets.find((s) => s.isDefault);
  const defaultPolicyValue = defaultSet ? `set:${defaultSet.id}` : "listed_guests";
  const [state, formAction, pending] = useActionState<FormState, FormData>(createMeetingAction, {});
  const [startsAt, setStartsAt] = useState<Date>(() => defaultStart());
  const [endsAt, setEndsAt] = useState<Date>(() => new Date(defaultStart().getTime() + 3600_000));

  function handleStartChange(nextStart: Date) {
    setStartsAt(nextStart);
    if (!endsAt || endsAt.getTime() <= nextStart.getTime()) {
      setEndsAt(new Date(nextStart.getTime() + 3600_000));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>New protected meeting</CardTitle>
        <CardDescription>Creates the Teams meeting, then emails each invitee their own single-use link.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="flex flex-col gap-5" action={formAction}>
          {state.error && <Alert variant="destructive">{state.error}</Alert>}
          <div className="flex flex-col gap-2">
            <Label htmlFor="title">Title</Label>
            <Input id="title" name="title" placeholder="Board call: Q4 review" required minLength={3} maxLength={120} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="startsAt">Starts</Label>
              <DateTimePicker id="startsAt" name="startsAtIso" value={startsAt} onChange={handleStartChange} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="endsAt">Ends</Label>
              <DateTimePicker id="endsAt" name="endsAtIso" value={endsAt} onChange={setEndsAt} />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="emails">Invitee emails</Label>
            <Textarea id="emails" name="emails" placeholder={"ana@firm.example\nbob@client.example"} required />
            <p className="text-xs text-muted-foreground">One per line, or separated by commas. Up to 100.</p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="preset">Access policy</Label>
            <Select id="preset" name="preset" defaultValue={defaultPolicyValue}>
              {policySets.length > 0 && (
                <optgroup label="Your Tenant Policy Sets">
                  {policySets.map((s) => (
                    <option key={s.id} value={`set:${s.id}`}>
                      {s.name}{s.description ? `: ${s.description}` : ""}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Platform Presets">
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}: {p.description}</option>
                ))}
              </optgroup>
            </Select>
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />} Create meeting and send invitations
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
