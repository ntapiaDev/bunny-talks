import { Buffer } from 'node:buffer';
import type { PasswordChange } from '@bunny-talks/validation';
import {
  passwordChangeSchema,
  preparePasswordChangeSchema,
  reissuePasswordChangeSchema,
} from '@bunny-talks/validation';
import type { PasswordCredential, Prisma, PrismaClient } from '../../../generated/prisma/client.js';
import { admissionTransaction } from '../../shared/database/postgres-admission.js';
import { hasKdfCapacity } from '../../shared/database/postgres-kdf-capacity.js';
import { reservePostgresLease } from '../../shared/database/postgres-lease.js';
import { recordAdmission } from '../../shared/observability/http-diagnostics.js';
import type { PostgresVaultRepository } from '../../vault/postgres-vault-repository.js';
import {
  credentialFields,
  readCredentialDescriptor,
  sameCredentialDescriptor,
} from '../credential-v1.js';
import {
  createCredentialVerifier,
  PasswordVerifierError,
  verifyCredentialSecret,
} from '../password-verifier.js';
import { matchesHash, requireSessionInTransaction } from '../sessions/session-authentication.js';
import { deviceIsUsable, sessionIsActive } from '../sessions/session-lifecycle.js';
import {
  generateOpaqueToken,
  parseOpaqueToken,
  parseSessionToken,
  SessionError,
} from '../sessions/session-token.js';
import {
  hashIntent,
  passwordChangeFields,
  ReauthenticationError,
} from './reauthentication-intent.js';

type Actor = Awaited<ReturnType<typeof requireSessionInTransaction>>;
const credentialHash = (credential: PasswordCredential) =>
  hashIntent([readCredentialDescriptor(credential), credential.verifier]);
const derivedIntent = (
  actor: Actor,
  transportVersion: number,
  fields: ReturnType<typeof passwordChangeFields>,
  verifier: string,
) =>
  hashIntent([
    'bunny-talks/reauthentication/password-change/intent/v1',
    'ordinary-password-change',
    transportVersion,
    actor.accountId,
    actor.deviceId,
    actor.id,
    actor.authenticationEpoch.toString(),
    ...fields,
    verifier,
  ]);

/** Internal composition: no HTTP, E2EE authorization, or arbitrary mutation callbacks. */
export class PostgresReauthentication {
  public constructor(
    private readonly client: PrismaClient,
    private readonly vault: PostgresVaultRepository,
    private readonly clock?: () => Date,
  ) {}
  private async reserve() {
    const lease = await admissionTransaction(this.client, async (tx) => {
      if (!(await hasKdfCapacity(tx, 'reauthentication'))) return 'busy';
      return reservePostgresLease(tx, this.client, { table: 'ReauthenticationKdfLease' }, 1, 60000);
    });
    if (typeof lease !== 'object') {
      recordAdmission('kdf_busy');
      throw new PasswordVerifierError('BUSY');
    }
    return lease;
  }
  private async locked<T>(account: string, work: (tx: Prisma.TransactionClient) => Promise<T>) {
    try {
      return await this.client.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT set_config('lock_timeout', '1000ms', true), set_config('statement_timeout', '3000ms', true)`;
          const rows = await tx.$queryRaw<
            { id: string }[]
          >`SELECT "id" FROM "Account" WHERE "id" = ${account} FOR UPDATE`;
          if (rows.length !== 1) throw new ReauthenticationError('INVALID_GRANT');
          return work(tx);
        },
        { isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 5000 },
      );
    } catch (error) {
      if (error instanceof ReauthenticationError) throw error;
      if (error instanceof SessionError && error.code === 'INVALID_SESSION') throw error;
      throw new ReauthenticationError('OUTCOME_UNKNOWN');
    }
  }

  public preparePasswordChange(token: unknown, value: unknown) {
    const parsed = preparePasswordChangeSchema.safeParse(value);
    if (!parsed.success) throw new ReauthenticationError('INVALID_INTENT');
    const { currentSecret, newSecret, ...change } = parsed.data;
    if (newSecret === currentSecret) throw new ReauthenticationError('INVALID_INTENT');
    return this.prepareDerived(token, change, currentSecret, newSecret);
  }

  public reissuePasswordChange(token: unknown, value: unknown) {
    const parsed = reissuePasswordChangeSchema.safeParse(value);
    if (!parsed.success) throw new ReauthenticationError('INVALID_INTENT');
    const { currentSecret, ...change } = parsed.data;
    return this.prepareDerived(token, change, currentSecret);
  }

  private async prepareDerived(
    token: unknown,
    change: PasswordChange,
    secret: string,
    newSecret?: string,
  ) {
    const observed = await this.readPasswordChange(token, change);
    if (newSecret !== undefined && observed.status !== 'missing') return observed;
    if (newSecret === undefined && observed.status !== 'prepared')
      throw new ReauthenticationError('INVALID_GRANT');
    const { request, descriptor } = change;
    const fields = passwordChangeFields(change);
    const requestHash = hashIntent(fields);
    const before = await this.client.passwordCredential.findUnique({
      where: { accountId: request.account },
    });
    const currentDescriptor = before && readCredentialDescriptor(before);
    if (
      !before ||
      !currentDescriptor ||
      before.revision.toString() !== request.expected.credentialRevision ||
      sameCredentialDescriptor(currentDescriptor, descriptor)
    )
      throw new ReauthenticationError('INVALID_GRANT');
    const previousHash = credentialHash(before);
    const credential = credentialFields(descriptor);
    const candidate = this.vault.preparePasswordChange(request, {
      ...change,
      verifier: null,
      credential,
      intentHash: requestHash.toString('base64url'),
    });
    // Keep the distributed slot through both physical KDFs and the grant commit.
    const reservation: { lease?: Awaited<ReturnType<PostgresReauthentication['reserve']>> } = {};
    try {
      if (
        !(await verifyCredentialSecret(secret, before.verifier, async () => {
          reservation.lease = await this.reserve();
          return reservation.lease.expiresAt;
        }))
      )
        throw new ReauthenticationError('INVALID_GRANT');
      const lease = reservation.lease!;
      if (newSecret !== undefined) {
        const latest = await this.readPasswordChange(token, change);
        if (latest.status !== 'missing') return latest;
      }
      const verifier =
        newSecret === undefined
          ? null
          : await createCredentialVerifier(newSecret, async () => lease.expiresAt);
      return await this.withActor(token, request.account, async (tx, actor) => {
        const current = await tx.passwordCredential.findUnique({
          where: { accountId: request.account },
        });
        if (
          !current ||
          current.revision !== before.revision ||
          !matchesHash(previousHash, credentialHash(current))
        )
          throw new ReauthenticationError('INVALID_GRANT');
        await this.requireLiveLease(tx, lease.id);
        const row = await this.findPreparation(tx, actor, change, requestHash);
        if (verifier === null) {
          if (
            !row?.preparedVerifier ||
            row.reissued ||
            actor.now >= row.expiresAt ||
            actor.now < row.createdAt ||
            !matchesHash(row.credentialHash, previousHash) ||
            !(await this.vault.canPreparePasswordChange(tx, candidate, current))
          )
            throw new ReauthenticationError('INVALID_GRANT');
          const grant = generateOpaqueToken('r1', row.id);
          try {
            await tx.reauthenticationGrant.update({
              where: { id: row.id },
              data: { reissued: true, tokenHash: grant.hash },
            });
            return { status: 'prepared' as const, grant: grant.token, expiresAt: row.expiresAt };
          } finally {
            grant.hash.fill(0);
          }
        }
        if (
          row ||
          !(await this.vault.canPreparePasswordChange(tx, candidate, current)) ||
          (await tx.vaultOperation.findUnique({
            where: {
              accountId_operationId: {
                accountId: actor.accountId,
                operationId: request.operationId,
              },
            },
            select: { operationId: true },
          }))
        )
          throw new ReauthenticationError('INVALID_GRANT');
        await this.admitGrant(tx, actor.accountId, actor.now);
        const grant = generateOpaqueToken('r1');
        try {
          const expiresAt = new Date(actor.now.getTime() + 300000);
          await tx.reauthenticationGrant.create({
            data: {
              id: grant.id,
              tokenHash: grant.hash,
              accountId: actor.accountId,
              sessionId: actor.id,
              deviceId: actor.deviceId,
              operationId: request.operationId,
              credentialRevision: current.revision,
              authenticationEpoch: actor.authenticationEpoch,
              requestHash,
              credentialHash: previousHash,
              preparedVerifier: verifier,
              descriptorSalt: credential.descriptorSalt,
              intentHash: derivedIntent(actor, request.transportVersion, fields, verifier),
              createdAt: actor.now,
              expiresAt,
            },
          });
          return { status: 'prepared' as const, grant: grant.token, expiresAt };
        } finally {
          grant.hash.fill(0);
        }
      });
    } finally {
      await reservation.lease?.release();
    }
  }

  public readPasswordChange(token: unknown, value: unknown) {
    return this.resolveDerived(token, value);
  }

  public async commitPasswordChange(token: unknown, grantToken: unknown, value: unknown) {
    const grant = parseOpaqueToken(grantToken, 'r1');
    try {
      return await this.resolveDerived(token, value, grant);
    } finally {
      grant.hash.fill(0);
    }
  }

  private async resolveDerived(
    token: unknown,
    value: unknown,
    grant?: ReturnType<typeof parseOpaqueToken>,
  ) {
    const parsed = passwordChangeSchema.safeParse(value);
    if (!parsed.success) throw new ReauthenticationError('INVALID_INTENT');
    const change = parsed.data;
    const fields = passwordChangeFields(change);
    const requestHash = hashIntent(fields);
    return this.withActor(token, change.request.account, async (tx, actor) => {
      const row = await this.findPreparation(tx, actor, change, requestHash);
      if (grant && (!row || row.id !== grant.id || !matchesHash(row.tokenHash, grant.hash)))
        throw new ReauthenticationError('INVALID_GRANT');
      if (!row) return { status: 'missing' as const };
      if (
        row.preparedVerifier &&
        !matchesHash(
          row.intentHash,
          derivedIntent(actor, change.request.transportVersion, fields, row.preparedVerifier),
        )
      )
        throw new ReauthenticationError('INVALID_GRANT');
      if (!grant && row.consumedAt === null) {
        if (
          !row.preparedVerifier ||
          actor.now >= row.expiresAt ||
          actor.now < row.createdAt ||
          actor.credentialRevision !== row.credentialRevision
        )
          return { status: 'expired' as const };
        return { status: 'prepared' as const, expiresAt: row.expiresAt };
      }
      const mutation = this.vault.preparePasswordChange(change.request, {
        ...change,
        verifier: row.preparedVerifier,
        credential: credentialFields(change.descriptor),
        intentHash: Buffer.from(row.intentHash).toString('base64url'),
      });
      if (row.consumedAt !== null) return this.vault.executeInTransaction(tx, mutation, true);
      const credential = await tx.passwordCredential.findUnique({
        where: { accountId: actor.accountId },
      });
      if (
        !row.preparedVerifier ||
        actor.now < row.createdAt ||
        actor.now >= row.expiresAt ||
        !credential ||
        credential.revision !== row.credentialRevision ||
        !matchesHash(row.credentialHash, credentialHash(credential))
      )
        throw new ReauthenticationError('INVALID_GRANT');
      if (
        await tx.vaultOperation.findUnique({
          where: {
            accountId_operationId: {
              accountId: actor.accountId,
              operationId: row.operationId,
            },
          },
          select: { operationId: true },
        })
      )
        throw new ReauthenticationError('INVALID_GRANT');
      const result = await this.vault.executeInTransaction(tx, mutation);
      // Check both lifetimes at the same instant under the account lock.
      // A failure here rolls back the mutation, receipt and grant consumption.
      const [consumed] = await tx.$queryRaw<{ consumedAt: Date }[]>`
        WITH consumption AS (
          SELECT COALESCE(${this.clock?.().toISOString() ?? null}::timestamptz,
            date_trunc('milliseconds', clock_timestamp())) AS "at"
        )
        UPDATE "ReauthenticationGrant" g
        SET "consumedAt" = consumption."at", "preparedVerifier" = NULL
        FROM consumption
        WHERE g."id" = ${row.id}::uuid AND g."consumedAt" IS NULL
          AND g."preparedVerifier" IS NOT NULL AND g."createdAt" <= consumption."at"
          AND g."expiresAt" > consumption."at"
        RETURNING g."consumedAt"
      `;
      if (!consumed) throw new ReauthenticationError('INVALID_GRANT');
      if (
        !sessionIsActive(actor, consumed.consumedAt) ||
        !deviceIsUsable(actor.device, consumed.consumedAt)
      )
        throw new SessionError('INVALID_SESSION');
      await this.recordActivity(tx, actor, result.status);
      return result;
    });
  }

  private async withActor<T>(
    token: unknown,
    account: string,
    work: (tx: Prisma.TransactionClient, actor: Actor) => Promise<T>,
  ) {
    const session = parseSessionToken(token);
    try {
      return await this.locked(account, async (tx) => {
        const actor = await requireSessionInTransaction(tx, account, session, this.clock?.());
        if (actor.device.authorizedAt === null) throw new ReauthenticationError('INVALID_GRANT');
        return work(tx, actor);
      });
    } finally {
      session.hash.fill(0);
    }
  }

  private async findPreparation(
    tx: Prisma.TransactionClient,
    actor: Actor,
    change: PasswordChange,
    hash: Uint8Array,
  ) {
    const row = await tx.reauthenticationGrant.findUnique({
      where: {
        accountId_operationId: {
          accountId: actor.accountId,
          operationId: change.request.operationId,
        },
      },
    });
    if (
      row &&
      (row.sessionId !== actor.id ||
        row.deviceId !== actor.deviceId ||
        row.authenticationEpoch !== actor.authenticationEpoch ||
        !matchesHash(row.requestHash, hash) ||
        !matchesHash(row.descriptorSalt, Buffer.from(change.descriptor.salt, 'base64url')))
    )
      throw new ReauthenticationError('INVALID_GRANT');
    return row;
  }

  private async requireLiveLease(tx: Prisma.TransactionClient, leaseId: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "ReauthenticationKdfLease"
      WHERE "id" = ${leaseId}::uuid AND "expiresAt" > clock_timestamp() FOR UPDATE
    `;
    if (!rows.length) throw new ReauthenticationError('INVALID_GRANT');
  }

  private async admitGrant(tx: Prisma.TransactionClient, accountId: string, now: Date) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(44044, 2)::text`;
    await tx.$executeRaw`
      UPDATE "ReauthenticationGrant" SET "preparedVerifier" = NULL WHERE id IN (
        SELECT id FROM "ReauthenticationGrant"
        WHERE "preparedVerifier" IS NOT NULL AND "expiresAt" <= LEAST(${now}, clock_timestamp())
        LIMIT 100 FOR UPDATE SKIP LOCKED
      )
    `;
    const [capacity] = await tx.$queryRaw<{ full: boolean }[]>`
      WITH pending AS (
        SELECT "accountId" FROM "ReauthenticationGrant"
        WHERE "preparedVerifier" IS NOT NULL AND "expiresAt" > ${now}
      )
      SELECT (SELECT count(*) FROM (SELECT 1 FROM pending LIMIT 4096) active) >= 4096
        OR (SELECT count(*) FROM pending WHERE "accountId" = ${accountId}) >= 8 AS "full"
    `;
    if (capacity!.full) throw new ReauthenticationError('INVALID_GRANT');
  }

  private async recordActivity(tx: Prisma.TransactionClient, actor: Actor, status: string) {
    if (status === 'committed' && actor.now > actor.lastSeenAt)
      await tx.session.update({ where: { id: actor.id }, data: { lastSeenAt: actor.now } });
  }
}
