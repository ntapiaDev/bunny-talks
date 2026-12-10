import { timingSafeEqual } from 'node:crypto';
import type { VaultOperationResult } from '@bunny-talks/contracts';
import type { VaultBootstrapInput, VaultBootstrapReceiptInput } from '@bunny-talks/validation';
import type { Prisma, PrismaClient } from '../../../generated/prisma/client.js';
import { AuthenticationError } from '../../auth/authentication-error.js';
import { readCredentialDescriptor, sameCredentialDescriptor } from '../../auth/credential-v1.js';
import { PasswordVerifierError, verifyCredentialSecret } from '../../auth/password-verifier.js';
import { databaseSessionTime } from '../../auth/sessions/postgres-session-lock.js';
import { PostgresSessionRepository } from '../../auth/sessions/postgres-session-repository.js';
import { requireSessionInTransaction } from '../../auth/sessions/session-authentication.js';
import { deviceIsUsable, sessionIsActive } from '../../auth/sessions/session-lifecycle.js';
import {
  parseOpaqueToken,
  parseSessionToken,
  SessionError,
} from '../../auth/sessions/session-token.js';
import type { PostgresVaultRepository } from '../postgres-vault-repository.js';
import { VaultRepositoryError } from '../vault-repository-error.js';
import { InitialBootstrapError } from './initial-bootstrap-error.js';
import type { PostgresBootstrapLimits } from './postgres-bootstrap-limits.js';

type InitialMutation = ReturnType<PostgresVaultRepository['prepareInitialPublication']>;

/** Internal first-device activation only; no HTTP or cryptographic possession proof. */
export class PostgresInitialDeviceBootstrap {
  public constructor(
    private readonly client: PrismaClient,
    private readonly vault: PostgresVaultRepository,
    private readonly clock?: () => Date,
    private readonly limits?: PostgresBootstrapLimits,
  ) {}

  private now(): Date {
    const now = new Date((this.clock ?? (() => new Date()))().getTime());
    if (!Number.isFinite(now.getTime())) throw new InitialBootstrapError('OUTCOME_UNKNOWN');
    return now;
  }

  private async locked<T>(account: string, work: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.client.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT set_config('lock_timeout', '1000ms', true), set_config('statement_timeout', '3000ms', true)`;
        const rows = await tx.$queryRaw<
          { id: string }[]
        >`SELECT "id" FROM "Account" WHERE "id" = ${account} FOR UPDATE`;
        if (rows.length !== 1) throw new InitialBootstrapError('INVALID_AUTHENTICATION');
        return work(tx);
      },
      { isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 5000 },
    );
  }

  private async sanitized<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (
        error instanceof InitialBootstrapError ||
        error instanceof AuthenticationError ||
        error instanceof PasswordVerifierError ||
        error instanceof SessionError ||
        error instanceof VaultRepositoryError
      )
        throw error;
      // A driver/commit failure never proves rollback. Recover the exact receipt first.
      throw new InitialBootstrapError('OUTCOME_UNKNOWN');
    }
  }

  private async requireVerifiedAccount(tx: Prisma.TransactionClient, accountId: string, now: Date) {
    const identity = await tx.emailIdentity.findUnique({ where: { accountId } });
    if (!identity || identity.verifiedAt > now)
      throw new InitialBootstrapError('INVALID_AUTHENTICATION');
  }

  /** Argon2id runs outside the activation transaction; no caller-supplied authentication flags. */
  public async activate(sessionToken: unknown, input: VaultBootstrapInput) {
    return this.sanitized(async () => {
      const session = await new PostgresSessionRepository(this.client, this.clock).read(
        sessionToken,
      );
      const accountId = session.accountId;
      if (accountId !== input.request.account || session.id !== input.originSessionId)
        throw new InitialBootstrapError('INVALID_AUTHENTICATION');
      const operation = this.vault.prepareInitialPublication(input.request, input.candidateDigest, {
        deviceId: session.deviceId,
        sessionId: input.originSessionId,
      });
      const installation = parseOpaqueToken(input.installation, 'i1');
      try {
        await this.requireAuthority(
          this.client,
          accountId,
          session.deviceId,
          input.originSessionId,
          installation,
        );
      } finally {
        installation.hash.fill(0);
      }
      const before = await this.client.passwordCredential.findUnique({ where: { accountId } });
      const startedAt = this.now();
      const limits = this.limits;
      const reservation: { lease?: Awaited<ReturnType<PostgresBootstrapLimits['acquire']>> } = {};
      try {
        if (
          !before ||
          !sameCredentialDescriptor(readCredentialDescriptor(before), input.descriptor) ||
          operation.candidate.passwordSalt !== input.descriptor.salt ||
          !(await verifyCredentialSecret(
            input.credentialSecret,
            before.verifier,
            limits
              ? async () => {
                  reservation.lease = await limits.acquire('activation');
                  return reservation.lease.expiresAt;
                }
              : undefined,
          ))
        )
          throw new InitialBootstrapError('INVALID_AUTHENTICATION');
        const token = parseSessionToken(sessionToken);
        try {
          return await this.locked(accountId, async (tx) => {
            const current = await requireSessionInTransaction(tx, accountId, token, this.clock?.());
            const now = current.now;
            await this.requireVerifiedAccount(tx, accountId, now);
            const credential = await tx.passwordCredential.findUnique({ where: { accountId } });
            if (
              current.deviceId !== session.deviceId ||
              current.id !== input.originSessionId ||
              !credential ||
              !sameCredentialDescriptor(readCredentialDescriptor(credential), input.descriptor) ||
              credential.verifier !== before.verifier ||
              credential.revision !== before.revision
            )
              throw new InitialBootstrapError('INVALID_AUTHENTICATION');

            const installation = parseOpaqueToken(input.installation, 'i1');
            try {
              await this.requireAuthority(
                tx,
                accountId,
                current.deviceId,
                current.id,
                installation,
              );
            } finally {
              installation.hash.fill(0);
            }
            const previous = await this.readReceipt(tx, operation, current.deviceId, current.id);
            const requireFreshProof = () => {
              const age = this.now().getTime() - startedAt.getTime();
              if (age < 0 || age >= 300_000)
                throw new InitialBootstrapError('INVALID_AUTHENTICATION');
            };
            requireFreshProof();
            if (previous.status !== 'unknown') return previous;
            if (reservation.lease) {
              const rows = await tx.$queryRaw<{ id: string }[]>`
              SELECT "id" FROM "BootstrapLease"
              WHERE "id" = ${reservation.lease.id}::uuid AND "kind" = 'activation' AND "expiresAt" > clock_timestamp()
              FOR UPDATE
            `;
              if (rows.length === 0) throw new AuthenticationError('BUSY');
            }
            await this.requireNeverInitialized(tx, accountId);
            if (current.device.authorizedAt !== null)
              throw new InitialBootstrapError('NOT_ELIGIBLE');
            const result = await this.vault.executeInTransaction(tx, operation);
            const commitTime = this.clock?.() ?? (await databaseSessionTime(tx));
            requireFreshProof();
            if (
              !sessionIsActive(current, commitTime) ||
              !deviceIsUsable(current.device, commitTime)
            )
              throw new InitialBootstrapError('INVALID_AUTHENTICATION');
            if (result.status === 'committed') {
              if (now > current.lastSeenAt) {
                await tx.session.update({ where: { id: current.id }, data: { lastSeenAt: now } });
              }
              await tx.device.update({
                where: { id: current.deviceId },
                data: { authorizedAt: now },
              });
            }
            await tx.initialBootstrapOperation.create({
              data: {
                accountId,
                operationId: operation.identity.operationId,
                deviceId: current.deviceId,
                originSessionId: current.id,
              },
            });
            return result;
          });
        } finally {
          token.hash.fill(0);
        }
      } finally {
        await reservation.lease?.release();
      }
    });
  }

  /** Read-only recovery: current session, original device, exact request; no password or creation. */
  public async recoverReceipt(
    sessionToken: unknown,
    input: VaultBootstrapReceiptInput,
  ): Promise<VaultOperationResult> {
    return this.sanitized(async () => {
      const token = parseSessionToken(sessionToken);
      try {
        return await this.locked(input.request.account, async (tx) => {
          const session = await requireSessionInTransaction(
            tx,
            input.request.account,
            token,
            this.clock?.(),
          );
          await this.requireVerifiedAccount(tx, session.accountId, session.now);
          const installation = parseOpaqueToken(input.installation, 'i1');
          try {
            await this.requireAuthority(
              tx,
              session.accountId,
              session.deviceId,
              input.originSessionId,
              installation,
            );
            const operation = this.vault.prepareInitialPublication(
              input.request,
              input.candidateDigest,
              {
                deviceId: session.deviceId,
                sessionId: input.originSessionId,
              },
            );
            return this.readReceipt(tx, operation, session.deviceId, input.originSessionId);
          } finally {
            installation.hash.fill(0);
          }
        });
      } finally {
        token.hash.fill(0);
      }
    });
  }

  private async readReceipt(
    tx: Prisma.TransactionClient,
    input: InitialMutation,
    deviceId: string,
    originSessionId: string,
  ): Promise<VaultOperationResult> {
    const where = {
      accountId_operationId: {
        accountId: input.identity.account,
        operationId: input.identity.operationId,
      },
    };
    const binding = await tx.initialBootstrapOperation.findUnique({ where });
    if (!binding) {
      if (await tx.vaultOperation.findUnique({ where }))
        throw new InitialBootstrapError('HISTORICAL_STATE');
      return { transportVersion: 1, status: 'unknown' };
    }
    if (binding.deviceId !== deviceId || binding.originSessionId !== originSessionId)
      throw new InitialBootstrapError('REPLAY_FORBIDDEN');
    // This path cannot apply a mutation, even if storage were to lose a receipt.
    return this.vault.executeInTransaction(tx, input, true);
  }

  private async requireAuthority(
    tx: Prisma.TransactionClient,
    accountId: string,
    deviceId: string,
    originSessionId: string,
    installation: ReturnType<typeof parseOpaqueToken>,
  ) {
    const [device] = await tx.$queryRaw<{ installationHash: Uint8Array }[]>`
      SELECT d."installationHash"
      FROM "EmailRegistration" r
      JOIN "Device" d ON (d."accountId", d."id") = (r."accountId", r."bootstrapDeviceId")
      JOIN "Session" s ON (s."accountId", s."deviceId") = (d."accountId", d."id")
      JOIN "Account" a ON a."id" = r."accountId" AND a."authenticationEpoch" = s."authenticationEpoch"
      WHERE r."accountId" = ${accountId}
        AND s."id" = ${originSessionId}::uuid AND d."id" = ${deviceId}::uuid
        AND (r."bootstrapSessionId" IS NULL OR r."bootstrapSessionId" = s."id")
        AND d."revokedAt" IS NULL AND d."installationId" = ${installation.id}::uuid
        AND r."installationId" = d."installationId"
    `;
    if (
      device?.installationHash.byteLength !== 32 ||
      !timingSafeEqual(device.installationHash, installation.hash)
    )
      throw new InitialBootstrapError('INVALID_AUTHENTICATION');
  }

  private async requireNeverInitialized(tx: Prisma.TransactionClient, accountId: string) {
    const success = await tx.initialBootstrapOperation.findFirst({
      where: { accountId, operation: { status: 'COMMITTED' } },
    });
    if (success) throw new InitialBootstrapError('NOT_ELIGIBLE');
    // Check durable history, not just the current number of authorized devices.
    if (
      (await tx.vaultState.findUnique({ where: { accountId } })) ||
      (await tx.vaultPublication.findFirst({ where: { accountId } })) ||
      (await tx.vaultOperation.findFirst({ where: { accountId, status: 'COMMITTED' } })) ||
      (await tx.device.findFirst({ where: { accountId, authorizedAt: { not: null } } }))
    )
      throw new InitialBootstrapError('HISTORICAL_STATE');
  }
}
