"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { PlatformPolicyDefinition, PlatformPolicyKey, SelectedPolicy } from "@/lib/policy/catalog";

export type PolicySetFormInitial = {
  id: string;
  name: string;
  description: string;
  selectedPolicies: SelectedPolicy[];
  isDefault: boolean;
};

export function PolicySetForm({
  catalog,
  initial,
}: {
  catalog: PlatformPolicyDefinition[];
  initial?: PolicySetFormInitial;
}) {
  const router = useRouter();
  const isEdit = Boolean(initial);
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [isDefault, setIsDefault] = useState(initial?.isDefault ?? false);
  const [selectedKeys, setSelectedKeys] = useState<Set<PlatformPolicyKey>>(
    () => new Set(initial ? initial.selectedPolicies.map((p) => p.policyKey) : ["otp_verification"]),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function togglePolicy(key: PlatformPolicyKey) {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (selectedKeys.size === 0) {
      setError("Select at least one platform policy.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name,
        description,
        isDefault,
        selectedPolicies: Array.from(selectedKeys).map((policyKey) => ({ policyKey })),
      };
      const url = isEdit ? `/api/policy-sets/${initial!.id}` : "/api/policy-sets";
      const method = isEdit ? "PUT" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to save policy set");
        return;
      }
      router.push("/policies");
      router.refresh();
    } catch {
      setError("Network error while saving policy set");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6 rounded-lg border p-6">
      <div className="grid gap-2">
        <Label htmlFor="ps-name">Policy Set Name</Label>
        <Input
          id="ps-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Board Meeting Strict"
          required
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="ps-desc">Description</Label>
        <Textarea
          id="ps-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Optional description for hosts"
          rows={2}
        />
      </div>
      <div className="space-y-2">
        <Label>Select Platform Policies</Label>
        <div className="grid gap-2 sm:grid-cols-2">
          {catalog.map((p) => {
            const checked = selectedKeys.has(p.key);
            return (
              <label
                key={p.key}
                className={`flex items-start gap-3 rounded-md border p-3 cursor-pointer transition-colors ${
                  checked ? "border-primary bg-primary/5" : "hover:bg-muted/50"
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => togglePolicy(p.key)}
                  className="mt-1"
                />
                <div className="text-sm">
                  <div className="font-medium">{p.label}</div>
                  <div className="text-muted-foreground text-xs">{p.description}</div>
                </div>
              </label>
            );
          })}
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={isDefault}
          onChange={(e) => setIsDefault(e.target.checked)}
        />
        Set as default policy set for new meetings
      </label>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={saving}>
          {saving ? "Saving..." : isEdit ? "Update Policy Set" : "Create Policy Set"}
        </Button>
        <Button type="button" variant="outline" asChild>
          <Link href="/policies">Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
