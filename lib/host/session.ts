import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getOrCreateHost } from "./service";

/** Resolves the signed-in host row, or sends the visitor to the login page. */
export async function requireHost() {
  const session = await auth();
  const email = session?.user?.email;
  if (!email) redirect("/login");
  return getOrCreateHost(email, session.user?.name);
}

export async function currentHostOrNull() {
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return null;
  return getOrCreateHost(email, session.user?.name);
}
