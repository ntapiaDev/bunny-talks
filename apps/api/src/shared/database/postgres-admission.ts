import type { Prisma, PrismaClient } from '../../../generated/prisma/client.js';
import { databaseFailure } from '../observability/diagnostics.js';
import { recordAdmission } from '../observability/http-diagnostics.js';

export async function admissionTransaction<T>(
  client: PrismaClient,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  try {
    return await client.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT set_config('lock_timeout', '500ms', true), set_config('statement_timeout', '1000ms', true)`;
        return work(tx);
      },
      { maxWait: 500, timeout: 1500 },
    );
  } catch (error) {
    if (databaseFailure(error) === 'contention') recordAdmission('database_contention');
    throw error;
  }
}

export function cooperativeCleanup(cleanup: () => Promise<void>): () => Promise<void> {
  let nextCleanup = 0;
  return async () => {
    const now = performance.now();
    if (now < nextCleanup) return;
    nextCleanup = now + 1000;
    await cleanup();
  };
}
