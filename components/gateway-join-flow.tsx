"use client";

import { useState } from "react";
import { Mail, ShieldCheck } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";

interface GatewayJoinFlowProps {
  token: string;
  traceId: string;
  maskedEmail: string;
  otpRequired: boolean;
  initialStep: "start" | "code";
  initialError?: { message: string; variant: "warning" | "destructive" };
}

type ApiResponse = {
  status?: string;
  error?: string;
  redirectUrl?: string;
};

export function GatewayJoinFlow({
  token,
  traceId,
  maskedEmail,
  otpRequired,
  initialStep,
  initialError,
}: GatewayJoinFlowProps) {
  const [step, setStep] = useState<"start" | "code">(initialStep);
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<{ message: string; variant: "warning" | "destructive" } | null>(
    initialError ?? null,
  );

  async function requestCode() {
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/j/${token}/start`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ t: traceId }),
      });
      const data = (await res.json().catch(() => ({}))) as ApiResponse;

      if (data.redirectUrl) {
        window.location.assign(data.redirectUrl);
        return;
      }

      if (res.ok && data.status === "sent") {
        setStep("code");
        setCode("");
        return;
      }

      setError({
        message: data.error ?? "We could not send the email. Try again in a moment.",
        variant: data.status === "send_failed" || data.status === "rate_limited" ? "warning" : "destructive",
      });
    } catch {
      setError({ message: "Network error while sending the code. Try again.", variant: "warning" });
    } finally {
      setSending(false);
    }
  }

  async function verifyCode(submittedCode: string) {
    if (otpRequired && submittedCode.length !== 6) return;
    setVerifying(true);
    setError(null);
    try {
      const res = await fetch(`/api/j/${token}/verify`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ t: traceId, code: submittedCode }),
      });
      const data = (await res.json().catch(() => ({}))) as ApiResponse;

      if (data.redirectUrl) {
        window.location.assign(data.redirectUrl);
        return;
      }

      setError({
        message: data.error ?? "Verification failed. Try again.",
        variant: data.status === "rate_limited" ? "warning" : "destructive",
      });
    } catch {
      setError({ message: "Network error while verifying. Try again.", variant: "warning" });
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {error && <Alert variant={error.variant}>{error.message}</Alert>}

      {step === "start" ? (
        <>
          <p className="text-sm text-muted-foreground">
            You were invited as <strong className="text-foreground">{maskedEmail}</strong>.{" "}
            {otpRequired
              ? "We will email a 6-digit code to that address to confirm it is you."
              : "This meeting does not require an email code. The access policy is checked when you continue."}
          </p>
          {otpRequired ? (
            <Button type="button" className="w-full" disabled={sending} onClick={requestCode}>
              <Mail /> {sending ? "Sending code..." : "Email me a code"}
            </Button>
          ) : (
            <Button type="button" className="w-full" disabled={verifying} onClick={() => verifyCode("")}>
              <ShieldCheck /> {verifying ? "Checking..." : "Continue to the meeting"}
            </Button>
          )}
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Enter the code we sent to <strong className="text-foreground">{maskedEmail}</strong>.
          </p>
          <form
            className="flex flex-col items-center gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void verifyCode(code);
            }}
          >
            <InputOTP
              maxLength={6}
              value={code}
              onChange={setCode}
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              aria-label="6-digit code"
              onComplete={(val) => {
                void verifyCode(val);
              }}
            >
              <InputOTPGroup>
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <InputOTPSlot key={i} index={i} />
                ))}
              </InputOTPGroup>
            </InputOTP>
            <Button type="submit" className="w-full" disabled={code.length !== 6 || verifying}>
              {verifying ? "Checking..." : "Verify and join"}
            </Button>
          </form>
          <div className="text-center">
            <Button type="button" variant="link" size="sm" disabled={sending || verifying} onClick={requestCode}>
              {sending ? "Sending..." : "Send a new code"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
