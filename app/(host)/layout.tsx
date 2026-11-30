import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { signOut } from "@/auth";
import { Button } from "@/components/ui/button";
import { requireHost } from "@/lib/host/session";

export default async function HostLayout({ children }: { children: React.ReactNode }) {
  const host = await requireHost();
  return (
    <div className="min-h-screen">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <div className="flex items-center gap-6">
            <Link href="/dashboard" className="flex items-center gap-2 font-semibold">
              <ShieldCheck className="size-5 text-primary" /> Meeting Guard
            </Link>
            <nav className="flex gap-4 text-sm text-muted-foreground">
              <Link href="/dashboard" className="hover:text-foreground">Meetings</Link>
              <Link href="/meetings/new" className="hover:text-foreground">New meeting</Link>
            </nav>
          </div>
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <span className="hidden sm:inline">{host.email}</span>
            <form
              action={async () => {
                "use server";
                await signOut({ redirectTo: "/login" });
              }}
            >
              <Button variant="ghost" size="sm" type="submit">Sign out</Button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
    </div>
  );
}
