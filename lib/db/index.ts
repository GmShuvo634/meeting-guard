import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { getEnv } from "@/lib/env";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { __mgDb?: ReturnType<typeof create> };

function create() {
  const client = postgres(getEnv().DATABASE_URL, { max: 10, onnotice: () => {} });
  return { client, db: drizzle(client, { schema }) };
}

export function getDb() {
  if (!globalForDb.__mgDb) globalForDb.__mgDb = create();
  return globalForDb.__mgDb.db;
}

export async function closeDb() {
  if (globalForDb.__mgDb) {
    await globalForDb.__mgDb.client.end();
    globalForDb.__mgDb = undefined;
  }
}

export type Db = ReturnType<typeof getDb>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbOrTx = Db | Tx;
export { schema };
