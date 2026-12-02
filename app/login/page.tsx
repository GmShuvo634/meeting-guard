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
      <div className="flex items-center gap-2 text-lg font-semibold">
        <ShieldCheck className="size-6 text-primary" /> Meeting Guard
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Sign in</CardTitle>
          <CardDescription>Hosts sign in with a Microsoft work account that has a Teams licence.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {hasEntra && (
            <form
              action={async () => {
                "use server";
                await signIn("microsoft-entra-id", { redirectTo: "/dashboard" });
              }}
            >
              <Button type="submit" className="w-full">Continue with Microsoft</Button>
            </form>
          )}
          {env.AUTH_DEV_LOGIN && (
            <form
              className="flex flex-col gap-3 border-t pt-4"
              action={async (fd: FormData) => {
                "use server";
                await signIn("dev", { email: String(fd.get("email") ?? ""), redirectTo: "/dashboard" });
              }}
            >
              <Label htmlFor="email">Dev login (mock mode only)</Label>
              <Input id="email" name="email" type="email" placeholder="host@example.com" required />
              <Button type="submit" variant="outline">Sign in for development</Button>
            </form>
          )}
          {!hasEntra && !env.AUTH_DEV_LOGIN && (
            <p className="text-sm text-muted-foreground">
              No sign-in method is configured. Set the Microsoft Entra variables, or AUTH_DEV_LOGIN=true for local development.
            </p>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
