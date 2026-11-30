"use client";
import { useRef, useState } from "react";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Button } from "@/components/ui/button";

export function OtpForm({ token, traceId }: { token: string; traceId: string }) {
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form ref={formRef} method="post" action={`/api/j/${token}/verify`} className="flex flex-col items-center gap-4" onSubmit={() => setSubmitting(true)}>
      <input type="hidden" name="t" value={traceId} />
      <input type="hidden" name="code" value={code} />
      <InputOTP
        maxLength={6}
        value={code}
        onChange={setCode}
        autoFocus
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        aria-label="6-digit code"
        onComplete={() => formRef.current?.requestSubmit()}
      >
        <InputOTPGroup>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <InputOTPSlot key={i} index={i} />
          ))}
        </InputOTPGroup>
      </InputOTP>
      <Button type="submit" className="w-full" disabled={code.length !== 6 || submitting}>
        {submitting ? "Checking..." : "Verify and join"}
      </Button>
    </form>
  );
}
