import { timingSafeEqual } from 'node:crypto';
import type { PrismaClient, Session } from '../../../generated/prisma/client.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { deviceIsUsable, sessionIsActive } from './session-lifecycle.js';
import type { ParsedSessionToken } from './session-token.js';
import { SessionError } from './session-token.js';

export function matchesHash(stored: Uint8Array | null, supplied: Uint8Array): boolean {
  return stored?.length === supplied.length && timingSafeEqual(stored, supplied);
}

type SessionReader = Pick<PrismaClient, '$queryRaw'>;
interface SessionLookup extends Pick<
  Session,
  | 'id'
  | 'accountId'
  | 'deviceId'
  | 'createdAt'
  | 'expiresAt'
  | 'lastSeenAt'
  | 'idleTimeoutMs'
  | 'idleTimeoutSeconds'
  | 'revokedAt'
  | 'tokenHash'
  | 'authenticationEpoch'
  | 'generation'
> {
  deviceAuthorizedAt: Date | null;
  deviceRevokedAt: Date | null;
  devicePendingUntil: Date | null;
  currentEpoch: bigint;
  credentialRevision: bigint | null;
  databaseTime: Date;
}

/** One SQL snapshot for proof, device state, epoch, revision and database time. */
export async function lookupAuthenticatedSession(
  client: SessionReader,
  token: ParsedSessionToken,
  clock?: Date,
) {
  const where =
    token.version === 's2'
      ? Prisma.sql`s."accessOperationId" = ${token.id}::uuid`
      : Prisma.sql`s."id" = ${token.id}::uuid AND s."generation" IS NULL`;
  const [row] = await client.$queryRaw<SessionLookup[]>`
    SELECT s."id", s."accountId", s."deviceId", s."createdAt", s."expiresAt", s."lastSeenAt",
      s."idleTimeoutMs", s."idleTimeoutSeconds", s."revokedAt", s."tokenHash", s."authenticationEpoch",
      s."generation", d."authorizedAt" AS "deviceAuthorizedAt", d."revokedAt" AS "deviceRevokedAt",
      d."pendingUntil" AS "devicePendingUntil", a."authenticationEpoch" AS "currentEpoch",
      c."revision" AS "credentialRevision", date_trunc('milliseconds', clock_timestamp()) AS "databaseTime"
    FROM "Session" s
    JOIN "Device" d ON (d."accountId", d."id") = (s."accountId", s."deviceId")
    JOIN "Account" a ON a."id" = s."accountId"
    LEFT JOIN "PasswordCredential" c ON c."accountId" = a."id"
    WHERE ${where}
  `;
  if (!row) throw new SessionError('INVALID_SESSION');
  const now = clock ?? row.databaseTime;
  const device = {
    authorizedAt: row.deviceAuthorizedAt,
    revokedAt: row.deviceRevokedAt,
    pendingUntil: row.devicePendingUntil,
  };
  if (
    row.authenticationEpoch !== row.currentEpoch ||
    !matchesHash(row.tokenHash, token.hash) ||
    !sessionIsActive(row, now) ||
    !deviceIsUsable(device, now)
  ) {
    throw new SessionError('INVALID_SESSION');
  }
  return { ...row, device, now };
}

/** The caller must hold the account lock; this helper never starts a transaction. */
export async function requireSessionInTransaction(
  tx: Prisma.TransactionClient,
  accountId: string,
  token: ParsedSessionToken,
  now?: Date,
) {
  const row = await lookupAuthenticatedSession(tx, token, now);
  if (row.accountId !== accountId) throw new SessionError('INVALID_SESSION');
  return row;
}
