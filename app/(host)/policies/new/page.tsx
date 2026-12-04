import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PolicySetForm } from "@/components/policy-set-form";
import { requireHost } from "@/lib/host/session";
import { PLATFORM_POLICIES } from "@/lib/policy/catalog";

export default async function NewPolicySetPage() {
  await requireHost();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link
          href="/policies"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-2"
        >
          <ArrowLeft className="size-4" />
          Back to Policy Sets
        </Link>
        <h1 className="text-2xl font-bold tracking-tight">Create Policy Set</h1>
        <p className="text-sm text-muted-foreground">
          Group platform policies into a reusable policy set for your meetings.
        </p>
      </div>
      <PolicySetForm catalog={PLATFORM_POLICIES} />
    </div>
  );
}
