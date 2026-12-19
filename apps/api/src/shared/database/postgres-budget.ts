import type { PrismaClient } from '../../../generated/prisma/client.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { recordAdmission } from '../observability/http-diagnostics.js';
import { admissionTransaction } from './postgres-admission.js';

const tables = {
  RegistrationBudget: ['"RegistrationBudget"', 1],
  LoginBudget: ['"LoginBudget"', 2],
  BootstrapBudget: ['"BootstrapBudget"', 3],
  ReceiptBudget: ['"ReceiptBudget"', 4],
  SessionBudget: ['"SessionBudget"', 5],
  SessionRecoveryBudget: ['"SessionRecoveryBudget"', 6],
  ProfileAvailabilityBudget: ['"ProfileAvailabilityBudget"', 7],
} as const;
type BudgetTable = keyof typeof tables;
type Counter = { key: string; windowMs: number; limit: number };
const needsAllocation = new Error('Budget key missing');

export async function lockBudgetAllocations(tx: Prisma.TransactionClient, name: BudgetTable) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(44045, ${tables[name][1]})::text`;
}

/** Call under the table's allocation lock. Existing keys keep their own allowance. */
export async function takePostgresScopedBudget(
  tx: Prisma.TransactionClient,
  name: BudgetTable,
  allocationKey: string,
  key: string,
  windowMs: number,
  limit: number,
  allocating = true,
): Promise<boolean> {
  const table = Prisma.raw(tables[name][0]);
  const [existing] = await tx.$queryRaw<{ present: boolean; charged: boolean }[]>`
    WITH existing AS MATERIALIZED (
      SELECT "key" FROM ${table} WHERE "key" = ${key} FOR UPDATE
    ), event AS MATERIALIZED (
      SELECT "key", clock_timestamp() AS moment FROM existing
    ), charged AS (
      UPDATE ${table} AS budget SET
        "hits" = CASE WHEN budget."expiresAt" <= moment THEN 1 ELSE budget."hits" + 1 END,
        "startedAt" = CASE WHEN budget."expiresAt" <= moment THEN moment ELSE budget."startedAt" END,
        "expiresAt" = CASE WHEN budget."expiresAt" <= moment THEN moment + ${windowMs} * interval '1 millisecond' ELSE budget."expiresAt" END
      FROM event WHERE budget."key" = event."key"
        AND (budget."expiresAt" <= moment OR budget."hits" < ${limit})
      RETURNING 1
    )
    SELECT EXISTS (SELECT 1 FROM existing) AS present, EXISTS (SELECT 1 FROM charged) AS charged
  `;
  if (existing!.present) return existing!.charged;
  if (!allocating) throw needsAllocation;
  const [retained] = await tx.$queryRaw<{ full: boolean }[]>`
    SELECT count(*) >= 8192 AS "full" FROM (SELECT 1 FROM ${table} LIMIT 8192) AS retained
  `;
  if (retained!.full || !(await takePostgresBudget(tx, name, allocationKey, 60000, 600))) {
    recordAdmission('allocation_refused');
    return false;
  }
  recordAdmission('allocation');
  return takePostgresBudget(tx, name, key, windowMs, limit);
}

/** Existing keys use row locks only. A missing key rolls back before the allocation lock. */
export async function admitPostgresBudgets(
  client: PrismaClient,
  table: BudgetTable,
  allocationKey: string,
  local: readonly Counter[],
  work?: Counter,
) {
  const attempt = (allocating: boolean) =>
    admissionTransaction(client, async (tx) => {
      if (allocating) await lockBudgetAllocations(tx, table);
      for (const { key, windowMs, limit } of local) {
        if (
          !(await takePostgresScopedBudget(
            tx,
            table,
            allocationKey,
            key,
            windowMs,
            limit,
            allocating,
          ))
        )
          return 'local_refused';
      }
      if (work && !(await takePostgresBudget(tx, table, work.key, work.windowMs, work.limit)))
        return 'work_refused';
      return 'admitted';
    });
  try {
    return await attempt(false);
  } catch (error) {
    if (error !== needsAllocation) throw error;
    return attempt(true);
  }
}

export async function cleanupExpiredBudgets(tx: Prisma.TransactionClient, name: BudgetTable) {
  const table = Prisma.raw(tables[name][0]);
  await tx.$executeRaw`DELETE FROM ${table} WHERE "key" IN (
    SELECT "key" FROM ${table} WHERE "expiresAt" < clock_timestamp() - interval '1 hour'
    LIMIT 100 FOR UPDATE SKIP LOCKED
  )`;
}

/** Fixed table allowlist; keys are already domain-separated HMACs. */
export async function takePostgresBudget(
  tx: Prisma.TransactionClient,
  tableName: BudgetTable,
  key: string,
  windowMs: number,
  limit: number,
): Promise<boolean> {
  const table = Prisma.raw(tables[tableName][0]);
  const rows = await tx.$queryRaw<{ key: string }[]>(Prisma.sql`
    INSERT INTO ${table} ("key", "startedAt", "expiresAt", "hits")
    SELECT ${key}, moment, moment + ${windowMs} * interval '1 millisecond', 1
    FROM (SELECT clock_timestamp() AS moment) AS reservation
    ON CONFLICT ("key") DO UPDATE SET
      "hits" = CASE WHEN ${table}."expiresAt" <= EXCLUDED."startedAt" THEN 1 ELSE ${table}."hits" + 1 END,
      "startedAt" = CASE WHEN ${table}."expiresAt" <= EXCLUDED."startedAt" THEN EXCLUDED."startedAt" ELSE ${table}."startedAt" END,
      "expiresAt" = CASE WHEN ${table}."expiresAt" <= EXCLUDED."startedAt" THEN EXCLUDED."expiresAt" ELSE ${table}."expiresAt" END
    WHERE ${table}."expiresAt" <= EXCLUDED."startedAt" OR ${table}."hits" < ${limit}
    RETURNING "key"`);
  return rows.length === 1;
}
