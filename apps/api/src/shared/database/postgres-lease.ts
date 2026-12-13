import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../../generated/prisma/client.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { recordDatabaseFailure } from '../observability/diagnostics.js';

type Lease =
  | { table: 'LoginLease' | 'ReauthenticationKdfLease' }
  | { table: 'BootstrapLease'; kind: 'activation' | 'receipt' }
  | { table: 'RegistrationLease'; kind: 'request' | 'policy' | 'complete' };

const tables = {
  LoginLease: '"LoginLease"',
  ReauthenticationKdfLease: '"ReauthenticationKdfLease"',
  BootstrapLease: '"BootstrapLease"',
  RegistrationLease: '"RegistrationLease"',
} as const;

export async function cleanupExpiredLeases(
  tx: Prisma.TransactionClient,
  name: Lease['table'],
  kind?: Extract<Lease, { kind: string }>['kind'],
) {
  const table = Prisma.raw(tables[name]);
  const scope = kind ? Prisma.sql`AND "kind" = ${kind}` : Prisma.empty;
  return tx.$executeRaw`DELETE FROM ${table} WHERE "id" IN (
    SELECT "id" FROM ${table} WHERE "expiresAt" <= clock_timestamp() ${scope}
    LIMIT 100 FOR UPDATE SKIP LOCKED
  )`;
}

/** Call under the operation's admission lock. A lease and its work credit commit together. */
export async function reservePostgresLease(
  tx: Prisma.TransactionClient,
  client: PrismaClient,
  lease: Lease,
  concurrency: number,
  durationMs: number,
  charge?: () => Promise<boolean>,
) {
  const table = Prisma.raw(tables[lease.table]);
  const scope = 'kind' in lease ? Prisma.sql`WHERE "kind" = ${lease.kind}` : Prisma.empty;
  const [count] = await tx.$queryRaw<{ active: bigint; retained: bigint }[]>`
    SELECT count(*) FILTER (WHERE "expiresAt" > clock_timestamp()) AS active, count(*) AS retained
    FROM ${table} ${scope}
  `;
  const retainedLimit = lease.table === 'ReauthenticationKdfLease' ? 1n : 128n;
  if (count!.active >= BigInt(concurrency)) return 'busy';
  if (count!.retained >= retainedLimit) {
    const removed = await cleanupExpiredLeases(
      tx,
      lease.table,
      'kind' in lease ? lease.kind : undefined,
    );
    if (count!.retained - BigInt(removed) >= retainedLimit) return 'busy';
  }
  if (charge && !(await charge())) return 'rate';
  const id = randomUUID();
  const kindColumn = 'kind' in lease ? Prisma.sql`, "kind"` : Prisma.empty;
  const kindValue = 'kind' in lease ? Prisma.sql`, ${lease.kind}` : Prisma.empty;
  const [created] = await tx.$queryRaw<{ expiresAt: Date }[]>`
    INSERT INTO ${table} ("id", "expiresAt" ${kindColumn})
    VALUES (${id}::uuid, clock_timestamp() + ${durationMs} * interval '1 millisecond' ${kindValue})
    RETURNING "expiresAt"
  `;
  return {
    id,
    expiresAt: created!.expiresAt,
    release: async () => {
      try {
        await client.$executeRaw`DELETE FROM ${table} WHERE "id" = ${id}::uuid`;
      } catch (error) {
        recordDatabaseFailure(error);
      }
    },
  };
}
