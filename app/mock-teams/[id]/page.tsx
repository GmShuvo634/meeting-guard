import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getEnv } from "@/lib/env";
import { notFound } from "next/navigation";

// Stand-in for the Teams lobby when MEETING_PROVIDER=mock. Hidden entirely when the real provider is in use.
export default async function MockTeams() {
  if (getEnv().MEETING_PROVIDER !== "mock") notFound();
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4">
      <Card>
        <CardHeader>
          <CardTitle>You reached the (mock) Teams lobby</CardTitle>
          <CardDescription>
            In production this redirect lands on the real Teams join page, where the organiser admits you from the lobby.
          </CardDescription>
        </CardHeader>
      </Card>
    </main>
  );
}
