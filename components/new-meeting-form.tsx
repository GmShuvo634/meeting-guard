"use client";
import { useActionState, useEffect, useRef } from "react";
import { Loader2 } from "lucide-react";
import { createMeetingAction, type FormState } from "@/app/(host)/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type Preset = { id: string; label: string; description: string };

function localValue(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function NewMeetingForm({ presets }: { presets: Preset[] }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(createMeetingAction, {});
  const startRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const start = new Date(Date.now() + 3600_000);
    start.setMinutes(0, 0, 0);
    if (startRef.current && !startRef.current.value) startRef.current.value = localValue(start);
    if (endRef.current && !endRef.current.value) endRef.current.value = localValue(new Date(start.getTime() + 3600_000));
  }, []);

  return (
    <Card>
      <CardHeader>
        <CardTitle>New protected meeting</CardTitle>
        <CardDescription>Creates the Teams meeting, then emails each invitee their own single-use link.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-5"
          action={(fd) => {
            // Convert the browser's local time to an exact UTC instant before it reaches the server.
            for (const [local, iso] of [["startsLocal", "startsAtIso"], ["endsLocal", "endsAtIso"]] as const) {
              const v = String(fd.get(local) ?? "");
              const t = v ? new Date(v) : null;
              fd.set(iso, t && !Number.isNaN(t.getTime()) ? t.toISOString() : "");
            }
            formAction(fd);
          }}
        >
          {state.error && <Alert variant="destructive">{state.error}</Alert>}
          <div className="flex flex-col gap-2">
            <Label htmlFor="title">Title</Label>
            <Input id="title" name="title" placeholder="Board call: Q4 review" required minLength={3} maxLength={120} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="startsLocal">Starts</Label>
              <Input id="startsLocal" name="startsLocal" type="datetime-local" ref={startRef} required />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="endsLocal">Ends</Label>
              <Input id="endsLocal" name="endsLocal" type="datetime-local" ref={endRef} required />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="emails">Invitee emails</Label>
            <Textarea id="emails" name="emails" placeholder={"ana@firm.example\nbob@client.example"} required />
            <p className="text-xs text-muted-foreground">One per line, or separated by commas. Up to 100.</p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="preset">Access policy</Label>
            <Select id="preset" name="preset" defaultValue="listed_guests">
              {presets.map((p) => (
                <option key={p.id} value={p.id}>{p.label}: {p.description}</option>
              ))}
            </Select>
          </div>
          <input type="hidden" name="startsAtIso" />
          <input type="hidden" name="endsAtIso" />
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
