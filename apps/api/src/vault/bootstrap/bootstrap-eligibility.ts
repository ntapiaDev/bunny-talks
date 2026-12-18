import { Prisma } from '../../../generated/prisma/client.js';

type Reader = Pick<Prisma.TransactionClient, '$queryRaw'>;

// Reuse the transactional definition of prior publication, including inconsistent history.
const history = (accountId: string) => Prisma.sql`
  EXISTS (SELECT 1 FROM "VaultState" WHERE "accountId" = ${accountId})
    OR EXISTS (SELECT 1 FROM "VaultPublication" WHERE "accountId" = ${accountId})
    OR EXISTS (SELECT 1 FROM "VaultOperation" WHERE "accountId" = ${accountId} AND "status" = 'COMMITTED')
    OR EXISTS (SELECT 1 FROM "Device" WHERE "accountId" = ${accountId} AND "authorizedAt" IS NOT NULL)
`;

export async function readBootstrapHistory(client: Reader, accountId: string) {
  const [row] = await client.$queryRaw<{ committed: boolean; historical: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM "InitialBootstrapOperation" b
      JOIN "VaultOperation" v USING ("accountId", "operationId")
      WHERE b."accountId" = ${accountId} AND v."status" = 'COMMITTED'
    ) AS committed, (${history(accountId)}) AS historical
  `;
  return row!;
}

/** Projection for GET /v1/session only. Activation still proves installation possession under lock. */
export async function canStartFirstDeviceBootstrap(
  client: Reader,
  { accountId, deviceId }: { accountId: string; deviceId: string },
) {
  const [row] = await client.$queryRaw<{ eligible: boolean }[]>`
    SELECT CASE WHEN EXISTS (
      SELECT 1 FROM "EmailRegistration" r
      JOIN "EmailIdentity" e ON e."accountId" = r."accountId"
      JOIN "Device" d ON (d."accountId", d."id") = (r."accountId", r."bootstrapDeviceId")
      WHERE r."accountId" = ${accountId} AND d."id" = ${deviceId}::uuid
        AND r."completedAt" IS NOT NULL AND r."bootstrapSessionId" IS NULL
        AND r."installationId" = d."installationId"
        AND e."verifiedAt" <= clock_timestamp()
        AND d."authorizedAt" IS NULL AND d."revokedAt" IS NULL
        AND d."pendingUntil" > clock_timestamp()
    ) THEN NOT (${history(accountId)}) AND NOT EXISTS (
      SELECT 1 FROM "InitialBootstrapOperation" WHERE "accountId" = ${accountId}
    ) ELSE FALSE END AS eligible
  `;
  return row?.eligible === true;
}
