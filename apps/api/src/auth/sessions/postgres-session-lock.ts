import type { Prisma, PrismaClient } from '../../../generated/prisma/client.js';
import { recordDatabaseFailure } from '../../shared/observability/diagnostics.js';
import { AuthenticationError } from '../authentication-error.js';
import { SessionError } from './session-token.js';

export async function withSessionAccountLock<T>(
  client: PrismaClient,
  accountId: string,
  work: (tx: Prisma.TransactionClient, epoch: bigint) => Promise<T>,
  readOnly = false,
): Promise<T> {
  try {
    return await client.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT set_config('lock_timeout', '1000ms', true), set_config('statement_timeout', '3000ms', true)`;
        const [account] = await tx.$queryRaw<{ authenticationEpoch: bigint }[]>`
          SELECT "authenticationEpoch" FROM "Account" WHERE "id" = ${accountId} FOR UPDATE
        `;
        if (!account) throw new SessionError('INVALID_SESSION');
        return work(tx, account.authenticationEpoch);
      },
      { isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 5000 },
    );
  } catch (error) {
    if (error instanceof SessionError || error instanceof AuthenticationError) throw error;
    recordDatabaseFailure(error);
    throw new SessionError(readOnly ? 'UNAVAILABLE' : 'OUTCOME_UNKNOWN');
  }
}

export async function databaseSessionTime(tx: Pick<Prisma.TransactionClient, '$queryRaw'>) {
  const [row] = await tx.$queryRaw<{ now: Date }[]>`
    SELECT date_trunc('milliseconds', clock_timestamp()) AS now
  `;
  if (!row) throw new SessionError('UNAVAILABLE');
  return row.now;
}
