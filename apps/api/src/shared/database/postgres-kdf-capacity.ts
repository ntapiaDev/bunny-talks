import type { Prisma } from '../../../generated/prisma/client.js';

/** Call before the per-operation budget and lease, with a physical slot already held. */
export async function hasKdfCapacity(
  tx: Prisma.TransactionClient,
  kind: 'ordinary' | 'reauthentication' = 'ordinary',
): Promise<boolean> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(44044, 1)::text`;
  const [slots] = await tx.$queryRaw<{ available: boolean }[]>`
    SELECT (
      (SELECT count(*) FROM "LoginLease" WHERE "expiresAt" > clock_timestamp()) +
      (SELECT count(*) FROM "RegistrationLease" WHERE "kind" = 'complete' AND "expiresAt" > clock_timestamp()) +
      (SELECT count(*) FROM "BootstrapLease" WHERE "kind" = 'activation' AND "expiresAt" > clock_timestamp()) +
      CASE WHEN ${kind === 'reauthentication'}
        THEN (SELECT count(*) FROM "ReauthenticationKdfLease" WHERE "expiresAt" > clock_timestamp())
        ELSE 0
      END
    ) < ${kind === 'reauthentication' ? 4 : 3} AS available
  `;
  return slots!.available;
}
