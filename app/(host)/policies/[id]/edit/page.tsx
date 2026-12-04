import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PolicySetForm } from "@/components/policy-set-form";
import { requireHost } from "@/lib/host/session";
import { PLATFORM_POLICIES, type SelectedPolicy } from "@/lib/policy/catalog";
import { getTenantPolicySet } from "@/lib/policy/service";

export default async function EditPolicySetPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const host = await requireHost();
  const { id } = await params;
  const row = await getTenantPolicySet(host.tenantId, id);
  if (!row) notFound();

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
        <h1 className="text-2xl font-bold tracking-tight">Edit Policy Set</h1>
        <p className="text-sm text-muted-foreground">
          Update the selected platform policies and settings for this policy set.
        </p>
      </div>
      <PolicySetForm
        catalog={PLATFORM_POLICIES}
        initial={{
          id: row.id,
          name: row.name,
          description: row.description,
          selectedPolicies: (row.selectedPolicies as SelectedPolicy[]) ?? [],
          isDefault: row.isDefault,
        }}
      />
    </div>
  );
}
