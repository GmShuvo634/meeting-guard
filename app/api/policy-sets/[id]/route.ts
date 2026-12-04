import { NextResponse } from "next/server";
import { requireHost } from "@/lib/host/session";
import { deleteTenantPolicySet, updateTenantPolicySet } from "@/lib/policy/service";

export async function PUT(req: Request, context: { params: Promise<{ id: string }> }) {
  const host = await requireHost();
  const { id } = await context.params;
  try {
    const body = await req.json();
    const updated = await updateTenantPolicySet(host.tenantId, id, body);
    if (!updated) return NextResponse.json({ error: "Policy set not found" }, { status: 404 });
    return NextResponse.json({ policySet: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid policy set";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(_req: Request, context: { params: Promise<{ id: string }> }) {
  const host = await requireHost();
  const { id } = await context.params;
  const deleted = await deleteTenantPolicySet(host.tenantId, id);
  if (!deleted) return NextResponse.json({ error: "Policy set not found" }, { status: 404 });
  return NextResponse.json({ deleted: true });
}
