import type {
  RotationInput,
  SessionCandidates,
  SessionInstallation,
  SessionIssueReceipt,
} from '@bunny-talks/contracts';
import type { Device, Prisma, PrismaClient, Session } from '../../../generated/prisma/client.js';
import { recordDatabaseFailure } from '../../shared/observability/diagnostics.js';
import { AuthenticationError } from '../authentication-error.js';
import { databaseSessionTime, withSessionAccountLock } from './postgres-session-lock.js';
import { matchesHash } from './session-authentication.js';
import {
  accessMs,
  deviceIsUsable,
  futureSkewMs,
  inactivitySeconds,
  pendingLimit,
  pendingMs,
  receiptMs,
  renewEarlyMs,
  sessionWithinInactivity,
  submissionMs,
} from './session-lifecycle.js';
import { generateDeviceId, parseOpaqueToken, SessionError } from './session-token.js';

type IssueInput = SessionInstallation & { candidates: SessionCandidates };
type LogoutInput = RotationInput & { operationId: string };

async function requirePendingCapacity(tx: Prisma.TransactionClient, accountId: string, now: Date) {
  const [row] = await tx.$queryRaw<{ count: number }[]>`
    SELECT count(*)::int AS count FROM (
      SELECT 1 FROM "Device"
      WHERE "accountId" = ${accountId} AND "authorizedAt" IS NULL AND "revokedAt" IS NULL
      AND "pendingUntil" > ${now}
      LIMIT ${pendingLimit}
    ) AS pending
  `;
  if (row!.count >= pendingLimit) throw new AuthenticationError('RATE_LIMITED');
}

export async function cleanupSessionIssuances(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`
    DELETE FROM "SessionIssuance" WHERE "id" IN (
      SELECT "id" FROM "SessionIssuance" WHERE "expiresAt" <= clock_timestamp()
      ORDER BY "expiresAt" LIMIT 100 FOR UPDATE SKIP LOCKED
    )
  `;
}

function candidateDigests(candidates: SessionCandidates) {
  const access = parseOpaqueToken(candidates.access, 's2');
  const refresh = parseOpaqueToken(candidates.refresh, 'f1');
  if (access.id !== refresh.id || candidates.access.slice(-43) === candidates.refresh.slice(-43))
    throw new SessionError('INVALID_INPUT');
  return {
    id: access.id,
    accessHash: access.hash,
    refreshHash: refresh.hash,
    preparedAt: new Date(candidates.preparedAt),
  };
}

function canSubmit(preparedAt: Date, now: Date) {
  const age = now.getTime() - preparedAt.getTime();
  return age >= -futureSkewMs && age < submissionMs;
}

function receipt(session: Session, device: Device): SessionIssueReceipt {
  return {
    operationId: session.accessOperationId!,
    generation: session.generation!,
    session: {
      sessionId: session.id,
      accountId: session.accountId,
      deviceId: session.deviceId,
      deviceState: device.authorizedAt === null ? 'pending' : 'authorized',
      expiresAt: session.expiresAt.toISOString(),
    },
  };
}

function verifyInstallation(device: Device, proof: ReturnType<typeof parseOpaqueToken>) {
  if (device.installationId !== proof.id || !matchesHash(device.installationHash, proof.hash))
    throw new SessionError('INVALID_SESSION');
}

function usableSession(session: Session, device: Device, epoch: bigint, now: Date) {
  return (
    session.authenticationEpoch === epoch &&
    deviceIsUsable(device, now) &&
    sessionWithinInactivity(session, now)
  );
}

async function currentSession(tx: Prisma.TransactionClient, device: Device) {
  return tx.session.findFirst({
    where: { deviceId: device.id, generation: { not: null }, revokedAt: null },
  });
}

async function issue(
  tx: Prisma.TransactionClient,
  device: Device,
  current: Session | null,
  epoch: bigint,
  now: Date,
  candidates: ReturnType<typeof candidateDigests>,
  afterPassword: boolean,
) {
  if (!canSubmit(candidates.preparedAt, now)) throw new SessionError('CONFLICT');
  const [used] = await tx.$queryRaw<{ known: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM "Session" WHERE "accessOperationId" = ${candidates.id}::uuid)
      OR EXISTS (SELECT 1 FROM "SessionIssuance" WHERE "id" = ${candidates.id}::uuid) AS known
  `;
  if (used!.known) throw new SessionError('CONFLICT');
  if (
    current &&
    (current.generation === 2147483647 ||
      matchesHash(current.tokenHash, candidates.accessHash) ||
      matchesHash(current.refreshHash, candidates.refreshHash))
  )
    throw new SessionError('CONFLICT');
  if (current?.accessPreparedAt) {
    const replayUntil = new Date(current.accessPreparedAt.getTime() + submissionMs);
    if (replayUntil > now) {
      // The current row is the receipt. Keep the replaced binding only through its submission window.
      await tx.sessionIssuance.createMany({
        data: {
          id: current.accessOperationId!,
          accountId: device.accountId,
          deviceId: device.id,
          sessionId: current.id,
          generation: current.generation!,
          accessHash: current.tokenHash!,
          refreshHash: current.refreshHash!,
          preparedAt: current.accessPreparedAt,
          expiresAt: replayUntil,
        },
        skipDuplicates: true,
      });
    }
  }
  const generation = (current?.generation ?? 0) + 1;
  const fields = {
    accessOperationId: candidates.id,
    accessPreparedAt: candidates.preparedAt,
    tokenHash: Uint8Array.from(candidates.accessHash),
    refreshHash: Uint8Array.from(candidates.refreshHash),
    expiresAt: new Date(now.getTime() + accessMs),
    generation,
  };
  const session = current
    ? await tx.session.update({
        where: { id: current.id },
        data: afterPassword ? { ...fields, lastSeenAt: now } : fields,
      })
    : await tx.session.create({
        data: {
          ...fields,
          id: generateDeviceId(),
          accountId: device.accountId,
          deviceId: device.id,
          authenticationEpoch: epoch,
          createdAt: now,
          lastSeenAt: now,
          idleTimeoutSeconds: inactivitySeconds,
        },
      });
  return receipt(session, device);
}

/** Called only after login credential and lease have been revalidated under the account lock. */
export async function issueAfterPassword(
  tx: Prisma.TransactionClient,
  accountId: string,
  epoch: bigint,
  now: Date,
  input: IssueInput,
) {
  const proof = parseOpaqueToken(input.installation, 'i1');
  const candidates = candidateDigests(input.candidates);
  try {
    let device = await tx.device.findUnique({ where: { installationId: proof.id } });
    if (device) {
      if (device.accountId !== accountId || device.revokedAt !== null)
        throw new SessionError('INVALID_SESSION');
      verifyInstallation(device, proof);
    }
    const expiredPending = device !== null && !deviceIsUsable(device, now);
    if (!device || expiredPending) await requirePendingCapacity(tx, accountId, now);
    if (!device) {
      device = await tx.device.create({
        data: {
          id: generateDeviceId(),
          accountId,
          installationId: proof.id,
          installationHash: Uint8Array.from(proof.hash),
          pendingUntil: new Date(now.getTime() + pendingMs),
        },
      });
    }
    let current = await currentSession(tx, device);
    if (current && (expiredPending || !usableSession(current, device, epoch, now))) {
      // Retain the identity and its restrictive grant/receipt links.
      await tx.session.update({ where: { id: current.id }, data: { revokedAt: now } });
      current = null;
    }
    if (expiredPending) {
      device = await tx.device.update({
        where: { id: device.id },
        data: { pendingUntil: new Date(now.getTime() + pendingMs) },
      });
    }
    return await issue(tx, device, current, epoch, now, candidates, true);
  } finally {
    proof.hash.fill(0);
    candidates.accessHash.fill(0);
    candidates.refreshHash.fill(0);
  }
}

function matchesRefresh(
  session: Session | null,
  input: Omit<RotationInput, 'installation'>,
): session is Session {
  const token = parseOpaqueToken(input.refresh, 'f1');
  try {
    return (
      !!session &&
      session.accessOperationId === token.id &&
      session.generation === input.generation &&
      matchesHash(session.refreshHash, token.hash)
    );
  } finally {
    token.hash.fill(0);
  }
}

export class PostgresSessionIssuance {
  public constructor(private readonly client: PrismaClient) {}

  private async withInstallation<T>(
    input: SessionInstallation,
    work: (tx: Prisma.TransactionClient, device: Device, epoch: bigint, now: Date) => Promise<T>,
    readOnly = false,
    onAbsent?: (now: Date) => T,
  ) {
    const proof = parseOpaqueToken(input.installation, 'i1');
    try {
      const selector = await this.client.device.findUnique({ where: { installationId: proof.id } });
      if (!selector) {
        if (onAbsent) return onAbsent(await databaseSessionTime(this.client));
        throw new SessionError('INVALID_SESSION');
      }
      verifyInstallation(selector, proof);
      return await withSessionAccountLock(
        this.client,
        selector.accountId,
        async (tx, epoch) => {
          const device = await tx.device.findUnique({ where: { id: selector.id } });
          if (!device) throw new SessionError('INVALID_SESSION');
          verifyInstallation(device, proof);
          return work(tx, device, epoch, await databaseSessionTime(tx));
        },
        readOnly,
      );
    } catch (error) {
      if (error instanceof SessionError || error instanceof AuthenticationError) throw error;
      recordDatabaseFailure(error);
      throw new SessionError('UNAVAILABLE');
    } finally {
      proof.hash.fill(0);
    }
  }

  public renew(input: RotationInput & { candidates: SessionCandidates }) {
    return this.withInstallation(input, async (tx, device, epoch, now) => {
      const current = await currentSession(tx, device);
      if (!matchesRefresh(current, input) || !usableSession(current, device, epoch, now))
        throw new SessionError('INVALID_SESSION');
      if (now.getTime() < current.expiresAt.getTime() - renewEarlyMs)
        throw new SessionError('CONFLICT');
      const candidates = candidateDigests(input.candidates);
      try {
        return await issue(tx, device, current, epoch, now, candidates, false);
      } finally {
        candidates.accessHash.fill(0);
        candidates.refreshHash.fill(0);
      }
    });
  }

  public recover(
    input: IssueInput & { previous?: Omit<RotationInput, 'installation'> | undefined },
  ) {
    type Result =
      | { status: 'committed'; receipt: SessionIssueReceipt }
      | { status: 'missing' | 'candidates-expired' | 'superseded' };
    const candidates = candidateDigests(input.candidates);
    const missingOrSuperseded = (now: Date): Result => ({
      status: canSubmit(candidates.preparedAt, now) ? 'missing' : 'superseded',
    });
    return this.withInstallation<Result>(
      input,
      async (tx, device, epoch, now) => {
        const issued = await tx.session.findUnique({ where: { accessOperationId: candidates.id } });
        if (issued) {
          if (
            issued.deviceId !== device.id ||
            issued.accountId !== device.accountId ||
            !matchesHash(issued.tokenHash, candidates.accessHash) ||
            !matchesHash(issued.refreshHash, candidates.refreshHash) ||
            (issued.accessPreparedAt &&
              issued.accessPreparedAt.getTime() !== candidates.preparedAt.getTime())
          )
            throw new SessionError('INVALID_SESSION');
          if (!usableSession(issued, device, epoch, now)) return { status: 'superseded' };
          if (!issued.accessPreparedAt) throw new SessionError('CONFLICT');
          return { status: 'committed', receipt: receipt(issued, device) };
        }
        const replaced = await tx.sessionIssuance.findUnique({ where: { id: candidates.id } });
        if (replaced) {
          if (
            replaced.deviceId !== device.id ||
            replaced.accountId !== device.accountId ||
            replaced.preparedAt.getTime() !== candidates.preparedAt.getTime() ||
            !matchesHash(replaced.accessHash, candidates.accessHash) ||
            !matchesHash(replaced.refreshHash, candidates.refreshHash)
          )
            throw new SessionError('INVALID_SESSION');
          return { status: 'superseded' };
        }
        if (!deviceIsUsable(device, now)) return { status: 'superseded' };
        if (input.previous) {
          const current = await currentSession(tx, device);
          if (
            !matchesRefresh(current, input.previous) ||
            !usableSession(current, device, epoch, now)
          )
            return { status: 'superseded' };
          if (now.getTime() - candidates.preparedAt.getTime() >= submissionMs)
            return { status: 'candidates-expired' };
          if (!canSubmit(candidates.preparedAt, now)) throw new SessionError('CONFLICT');
          return { status: 'missing' };
        }
        return missingOrSuperseded(now);
      },
      true,
      input.previous ? undefined : missingOrSuperseded,
    ).finally(() => {
      candidates.accessHash.fill(0);
      candidates.refreshHash.fill(0);
    });
  }

  public logout(input: LogoutInput) {
    return this.withInstallation(input, async (tx, device, epoch, now) => {
      const current = await currentSession(tx, device);
      if (
        !matchesRefresh(current, input) ||
        current.authenticationEpoch !== epoch ||
        device.revokedAt !== null
      )
        throw new SessionError('INVALID_SESSION');
      await tx.session.update({
        where: { id: current.id },
        data: { revokedAt: now, logoutOperationId: input.operationId },
      });
      await tx.device.update({ where: { id: device.id }, data: { revokedAt: now } });
      return { status: 'committed' as const };
    });
  }

  public recoverLogout(input: LogoutInput) {
    return this.withInstallation(
      input,
      async (tx, device, epoch, now) => {
        const revoked = await tx.session.findUnique({
          where: { logoutOperationId: input.operationId },
        });
        if (
          revoked &&
          revoked.deviceId === device.id &&
          matchesRefresh(revoked, input) &&
          revoked.authenticationEpoch === epoch &&
          revoked.revokedAt !== null &&
          device.revokedAt?.getTime() === revoked.revokedAt.getTime() &&
          now >= revoked.revokedAt &&
          now.getTime() - revoked.revokedAt.getTime() < receiptMs
        )
          return { status: 'committed' as const };
        const current = await currentSession(tx, device);
        if (
          !matchesRefresh(current, input) ||
          current.authenticationEpoch !== epoch ||
          device.revokedAt !== null
        )
          throw new SessionError('INVALID_SESSION');
        return { status: 'missing' as const };
      },
      true,
    );
  }
}
