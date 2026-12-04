import { headers } from "next/headers";
import { Clock, ShieldAlert, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { GatewayJoinFlow } from "@/components/gateway-join-flow";
import { LocalTime } from "@/components/local-time";
import { openLink } from "@/lib/gateway/service";
import type { PublicBlockKind } from "@/lib/policy/evaluate";
import { getRequestContext } from "@/lib/request-context";

type SP = { step?: string; t?: string; e?: string; left?: string; b?: string; wait?: string };

const blockKinds: PublicBlockKind[] = ["not_yet_open", "expired", "used", "invalid", "denied"];

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 px-4 py-10">
      <div className="flex items-center gap-1 text-sm font-medium text-muted-foreground">
        <ShieldCheck className="size-5 text-primary" /> Meeting Guard
      </div>
      {children}
      <p className="text-xs text-muted-foreground">This link is personal to you and works once. Do not forward it.</p>
    </main>
  );
}

function Blocked({ kind, opensAt }: { kind: PublicBlockKind | "unknown"; opensAt?: Date }) {
  const copy: Record<string, { title: string; body: React.ReactNode; icon: React.ReactNode }> = {
    not_yet_open: {
      title: "This meeting is not open yet",
      body: opensAt ? (
        <>You can use this link from <LocalTime iso={opensAt.toISOString()} />.</>
      ) : (
        "Come back closer to the start time."
      ),
      icon: <Clock className="size-5" />,
    },
    expired: { title: "This link has expired", body: "Ask the host to send you a new one.", icon: <Clock className="size-5" /> },
    used: { title: "This link was already used", body: "Each link works once. Ask the host for a new link if you need to rejoin.", icon: <ShieldAlert className="size-5" /> },
    invalid: { title: "This link is no longer valid", body: "Ask the host to send you a new one.", icon: <ShieldAlert className="size-5" /> },
    denied: { title: "We could not give you access", body: "If you think this is a mistake, contact the person who invited you.", icon: <ShieldAlert className="size-5" /> },
    unknown: { title: "This link is not valid", body: "Check that you opened the full link from your invitation email.", icon: <ShieldAlert className="size-5" /> },
  };
  const c = copy[kind] ?? copy.unknown!;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">{c.icon} {c.title}</CardTitle>
        <CardDescription>{c.body}</CardDescription>
      </CardHeader>
    </Card>
  );
}

export default async function GatePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<SP> }) {
  const { token } = await params;
  const sp = await searchParams;

  // Block pages reached by redirect from the API: shown as-is, no second evaluation.
  if (sp.b && (blockKinds as string[]).includes(sp.b)) {
    return <Shell><Blocked kind={sp.b as PublicBlockKind} /></Shell>;
  }

  const ctx = getRequestContext(await headers());
  const result = await openLink(token, ctx, {}, sp.t);

  if (result.status === "not_found" || result.status === "rate_limited") {
    return <Shell><Blocked kind="unknown" /></Shell>;
  }
  if (result.status === "blocked") {
    return <Shell><Blocked kind={result.kind} opensAt={result.opensAt} /></Shell>;
  }

  const error =
    sp.e === "invalid"
      ? `That code is not right. ${sp.left ? `${sp.left} attempt${sp.left === "1" ? "" : "s"} left.` : ""}`
      : sp.e === "expired"
        ? "That code expired or was replaced. Request a new one."
        : sp.e === "send"
          ? "We could not send the email. Try again in a moment."
          : sp.e === "cooldown"
            ? `Please wait ${sp.wait ?? "a few"} seconds before asking for another code.`
            : sp.e === "rate"
              ? "Too many attempts. Wait a few minutes and try again."
              : undefined;

  const codeStep = result.otpRequired && sp.step === "code" && !!sp.t;

  return (
    <Shell>
      <Card>
        <CardHeader>
          <CardTitle>{result.meetingTitle}</CardTitle>
          <CardDescription>
            Hosted by {result.hostName} · <LocalTime iso={result.startsAt.toISOString()} />
          </CardDescription>
        </CardHeader>
        <CardContent>
          <GatewayJoinFlow
            token={token}
            traceId={result.traceId}
            maskedEmail={result.maskedEmail}
            otpRequired={result.otpRequired}
            initialStep={codeStep ? "code" : "start"}
            initialError={
              error
                ? { message: error, variant: sp.e === "send" || sp.e === "rate" ? "warning" : "destructive" }
                : undefined
            }
          />
        </CardContent>
      </Card>
    </Shell>
  );
}
