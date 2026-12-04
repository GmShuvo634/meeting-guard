import Link from "next/link";
import { Plus } from "lucide-react";
import { PolicySetsManager } from "@/components/policy-sets-manager";
import { Button } from "@/components/ui/button";
import { requireHost } from "@/lib/host/session";
import { type SelectedPolicy } from "@/lib/policy/catalog";
import { listTenantPolicySets } from "@/lib/policy/service";

export default async function PoliciesPage() {
  const host = await requireHost();
  const rows = await listTenantPolicySets(host.tenantId);

  const initialSets = rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    selectedPolicies: (r.selectedPolicies as SelectedPolicy[]) ?? [],
    isDefault: r.isDefault,
  }));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Access Policy Sets</h1>
          <p className="text-sm text-muted-foreground">
            Group platform policies into reusable policy sets for your meetings.
          </p>
        </div>
        <Button asChild>
          <Link href="/policies/new">
            <Plus className="size-4" />
            Create Policy Set
          </Link>
        </Button>
      </div>
      <PolicySetsManager initialSets={initialSets} />
    </div>
  );
}
