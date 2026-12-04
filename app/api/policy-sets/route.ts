import { NextResponse } from "next/server";
import { requireHost } from "@/lib/host/session";
import { createTenantPolicySet, listTenantPolicySets } from "@/lib/policy/service";

export async function GET() {
  const host = await requireHost();
  const sets = await listTenantPolicySets(host.tenantId);
  return NextResponse.json({ policySets: sets });
}

export async function POST(req: Request) {
  const host = await requireHost();
  try {
    const body = await req.json();
    const created = await createTenantPolicySet(host.tenantId, body);
    return NextResponse.json({ policySet: created }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid policy set";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
