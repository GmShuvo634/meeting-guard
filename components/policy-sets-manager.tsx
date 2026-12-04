"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import type { SelectedPolicy } from "@/lib/policy/catalog";

type PolicySetRow = {
  id: string;
  name: string;
  description: string;
  selectedPolicies: SelectedPolicy[];
  isDefault: boolean;
};

export function PolicySetsManager({ initialSets }: { initialSets: PolicySetRow[] }) {
  const router = useRouter();
  const [sets, setSets] = useState<PolicySetRow[]>(initialSets);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function handleDelete(id: string) {
    setDeletingId(id);
    try {
      const res = await fetch(`/api/policy-sets/${id}`, { method: "DELETE" });
      if (res.ok) {
        setSets((prev) => prev.filter((s) => s.id !== id));
        router.refresh();
      }
    } finally {
      setDeletingId(null);
    }
  }

  if (sets.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-8 text-center">
        <p className="text-sm text-muted-foreground mb-4">
          No custom policy sets yet. Create one to group platform policies for your meetings.
        </p>
        <Button asChild>
          <Link href="/policies/new">Create Policy Set</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      {sets.map((s) => (
        <div key={s.id} className="flex items-center justify-between rounded-lg border p-4">
          <div>
            <div className="font-medium flex items-center gap-2">
              {s.name}
              {s.isDefault && (
                <span className="rounded bg-primary/10 px-2 py-0.5 text-xs text-primary">
                  Default
                </span>
              )}
            </div>
            {s.description && (
              <p className="text-sm text-muted-foreground">{s.description}</p>
            )}
            <p className="text-xs text-muted-foreground mt-1">
              {s.selectedPolicies.length} polic{s.selectedPolicies.length === 1 ? "y" : "ies"}:{" "}
              {s.selectedPolicies.map((p) => p.policyKey).join(", ")}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href={`/policies/${s.id}/edit`}>Edit</Link>
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={deletingId === s.id}
              onClick={() => handleDelete(s.id)}
            >
              {deletingId === s.id ? "Deleting..." : "Delete"}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
