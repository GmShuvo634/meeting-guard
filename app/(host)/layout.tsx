import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { auth, signOut } from "@/auth";
import { HeaderProfileMenu } from "@/components/header-profile-menu";
import { requireHost } from "@/lib/host/session";

export default async function HostLayout({ children }: { children: React.ReactNode }) {
  const [host, session] = await Promise.all([requireHost(), auth()]);

  async function signOutAction() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }

  return (
    <div className="min-h-screen">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <div className="flex items-center gap-6">
            <Link href="/dashboard" className="flex items-center gap-1 font-semibold">
              <ShieldCheck className="size-5 text-primary" /> Meeting Guard
            </Link>
            {/* <nav className="flex gap-4 text-sm text-muted-foreground">
              <Link href="/dashboard" className="hover:text-foreground">Meetings</Link>
              <Link href="/meetings/new" className="hover:text-foreground">New meeting</Link>
              <Link href="/policies" className="hover:text-foreground">Policies</Link>
            </nav> */}
          </div>
          <HeaderProfileMenu
            email={host.email}
            name={host.name ?? session?.user?.name}
            image={session?.user?.image}
            signOutAction={signOutAction}
          />
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
    </div>
  );
}
