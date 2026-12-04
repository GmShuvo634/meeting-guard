import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { compilePolicySet, selectedPolicySchema } from "./catalog";
import type { PolicyRules } from "./schema";

export const policySetInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).default(""),
  selectedPolicies: z.array(selectedPolicySchema).min(1, "Select at least one policy"),
  isDefault: z.boolean().default(false),
});

export type PolicySetInput = z.infer<typeof policySetInputSchema>;

export async function listTenantPolicySets(tenantId: string) {
  const db = getDb();
  return db
    .select()
    .from(schema.tenantPolicySets)
    .where(eq(schema.tenantPolicySets.tenantId, tenantId))
    .orderBy(desc(schema.tenantPolicySets.isDefault), schema.tenantPolicySets.name);
}

export async function getTenantPolicySet(tenantId: string, id: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(schema.tenantPolicySets)
    .where(and(eq(schema.tenantPolicySets.id, id), eq(schema.tenantPolicySets.tenantId, tenantId)));
  return row ?? null;
}

export async function createTenantPolicySet(tenantId: string, rawInput: unknown) {
  const input = policySetInputSchema.parse(rawInput);
  const compiledRules: PolicyRules = compilePolicySet(input.selectedPolicies);

  const db = getDb();
  return db.transaction(async (tx) => {
    if (input.isDefault) {
      await tx
        .update(schema.tenantPolicySets)
        .set({ isDefault: false, updatedAt: new Date() })
        .where(eq(schema.tenantPolicySets.tenantId, tenantId));
    }

    const [created] = await tx
      .insert(schema.tenantPolicySets)
      .values({
        tenantId,
        name: input.name,
        description: input.description,
        selectedPolicies: input.selectedPolicies,
        compiledRules,
        isDefault: input.isDefault,
      })
      .returning();

    return created!;
  });
}

export async function updateTenantPolicySet(tenantId: string, id: string, rawInput: unknown) {
  const input = policySetInputSchema.parse(rawInput);
  const compiledRules: PolicyRules = compilePolicySet(input.selectedPolicies);

  const db = getDb();
  return db.transaction(async (tx) => {
    if (input.isDefault) {
      await tx
        .update(schema.tenantPolicySets)
        .set({ isDefault: false, updatedAt: new Date() })
        .where(eq(schema.tenantPolicySets.tenantId, tenantId));
    }

    const [updated] = await tx
      .update(schema.tenantPolicySets)
      .set({
        name: input.name,
        description: input.description,
        selectedPolicies: input.selectedPolicies,
        compiledRules,
        isDefault: input.isDefault,
        updatedAt: new Date(),
      })
      .where(and(eq(schema.tenantPolicySets.id, id), eq(schema.tenantPolicySets.tenantId, tenantId)))
      .returning();

    return updated ?? null;
  });
}

export async function deleteTenantPolicySet(tenantId: string, id: string) {
  const db = getDb();
  const [deleted] = await db
    .delete(schema.tenantPolicySets)
    .where(and(eq(schema.tenantPolicySets.id, id), eq(schema.tenantPolicySets.tenantId, tenantId)))
    .returning();
  return deleted ?? null;
}
