import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { auth, signIn } from "@/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getEnv } from "@/lib/env";

export default async function LoginPage() {
  if ((await auth())?.user) redirect("/dashboard");
  const env = getEnv();
  const hasEntra = Boolean(
    env.AUTH_MICROSOFT_ENTRA_ID_ID && env.AUTH_MICROSOFT_ENTRA_ID_SECRET && env.AUTH_MICROSOFT_ENTRA_ID_ISSUER,
  );

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 px-4">

      <Card>
        <CardHeader>
          <div className="flex items-center justify-center gap-1 text-lg font-semibold">
            <ShieldCheck className="size-6 text-primary" /> Meeting Guard
          </div>
          <CardTitle></CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {hasEntra && (
            <form
              action={async () => {
                "use server";
                await signIn("microsoft-entra-id", { redirectTo: "/dashboard" });
              }}
            >
              <Button type="submit" className="w-full">Sign in with Microsoft</Button>
              <CardDescription className="mt-2">Hosts sign in with a Microsoft work account that has a Teams licence.</CardDescription>

            </form>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
