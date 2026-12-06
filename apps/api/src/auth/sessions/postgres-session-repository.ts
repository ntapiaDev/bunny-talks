import type {
  SessionCandidates,
  SessionInstallation,
  SessionIssueReceipt,
} from '@bunny-talks/contracts';
import type { Prisma, PrismaClient, Session } from '../../../generated/prisma/client.js';
import { recordDatabaseFailure } from '../../shared/observability/diagnostics.js';
import { AuthenticationError } from '../authentication-error.js';
import type { VerifiedLogin } from '../verified-login.js';
import { requireVerifiedLogin } from '../verified-login.js';
import { issueAfterPassword } from './postgres-session-issuance.js';
import { databaseSessionTime, withSessionAccountLock } from './postgres-session-lock.js';
import {
  lookupAuthenticatedSession,
  requireSessionInTransaction,
} from './session-authentication.js';
import { parseSessionToken, SessionError, uuidPattern } from './session-token.js';

export { sessionIsActive } from './session-lifecycle.js';

export interface SessionState {
  readonly id: string;
  readonly accountId: string;
  readonly deviceId: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly lastSeenAt: Date;
  readonly deviceState: 'pending' | 'authorized';
}
export interface SessionCredentialSnapshot {
  readonly session: SessionState;
  readonly credentialRevision: string;
}
function state(
  row: Pick<Session, 'id' | 'accountId' | 'deviceId' | 'createdAt' | 'expiresAt' | 'lastSeenAt'>,
  authorizedAt: Date | null,
): SessionState {
  return {
    id: row.id,
    accountId: row.accountId,
    deviceId: row.deviceId,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    lastSeenAt: row.lastSeenAt,
    deviceState: authorizedAt ? 'authorized' : 'pending',
  };
}
/** Trusted infrastructure only. Never expose this repository as an HTTP controller. */
export class PostgresSessionRepository {
  public constructor(
    private readonly client: PrismaClient,
    private readonly clock?: () => Date,
  ) {}
  private now(): Date | undefined {
    if (!this.clock) return undefined;
    const now = new Date(this.clock().getTime());
    if (!Number.isFinite(now.getTime())) throw new SessionError('UNAVAILABLE');
    return now;
  }

  private locked<T>(
    accountId: string,
    work: (tx: Prisma.TransactionClient, epoch: bigint) => Promise<T>,
  ) {
    return withSessionAccountLock(this.client, accountId, work);
  }

  /** Password proof and KDF lease are revalidated in the same commit as issuance. */
  public async createAfterLogin(
    verified: VerifiedLogin,
    leaseId: string,
    input: SessionInstallation & { candidates: SessionCandidates },
  ): Promise<SessionIssueReceipt> {
    const before = requireVerifiedLogin(verified);
    if (!uuidPattern.test(leaseId)) throw new SessionError('INVALID_INPUT');
    const { accountId } = before;
    return this.locked(accountId, async (tx, epoch) => {
      const now = this.now() ?? (await databaseSessionTime(tx));
      const identity = await tx.emailIdentity.findUnique({ where: { accountId } });
      const credential = await tx.passwordCredential.findUnique({ where: { accountId } });
      if (
        !identity ||
        !credential ||
        identity.canonical !== before.canonical ||
        identity.verifiedAt.getTime() !== before.verifiedAtMs ||
        identity.verifiedAt > now ||
        credential.verifier !== before.verifier ||
        credential.revision !== before.revision ||
        (credential.verifierUpdatedAt?.getTime() ?? null) !== before.verifierUpdatedAtMs
      )
        throw new AuthenticationError('INVALID_CREDENTIALS');
      const leases = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "LoginLease" WHERE "id" = ${leaseId}::uuid
          AND "expiresAt" > clock_timestamp() FOR UPDATE
      `;
      if (leases.length !== 1) throw new AuthenticationError('BUSY');
      return issueAfterPassword(tx, accountId, epoch, now, input);
    });
  }

  private async authenticated<T>(
    token: unknown,
    work: (
      tx: Prisma.TransactionClient,
      row: Awaited<ReturnType<typeof requireSessionInTransaction>>,
    ) => Promise<T>,
  ): Promise<T> {
    const parsed = parseSessionToken(token);
    try {
      // Lookup only chooses the lock; all authentication decisions are repeated under it.
      const selector = await this.client.session.findUnique({
        where: parsed.version === 's2' ? { accessOperationId: parsed.id } : { id: parsed.id },
        select: { accountId: true },
      });
      if (!selector) throw new SessionError('INVALID_SESSION');
      return await this.locked(selector.accountId, async (tx) => {
        const row = await requireSessionInTransaction(tx, selector.accountId, parsed, this.now());
        return work(tx, row);
      });
    } catch (error) {
      if (error instanceof SessionError || error instanceof AuthenticationError) throw error;
      recordDatabaseFailure(error);
      throw new SessionError('UNAVAILABLE');
    } finally {
      parsed.hash.fill(0);
    }
  }
  private async lookup(token: unknown) {
    const parsed = parseSessionToken(token);
    try {
      return await lookupAuthenticatedSession(this.client, parsed, this.now());
    } catch (error) {
      if (error instanceof SessionError) throw error;
      recordDatabaseFailure(error);
      throw new SessionError('UNAVAILABLE');
    } finally {
      parsed.hash.fill(0);
    }
  }

  public async read(token: unknown): Promise<SessionState> {
    const row = await this.lookup(token);
    return state(row, row.device.authorizedAt);
  }

  /** Reads the current credential revision only for this authenticated account. */
  public async readWithCredentialRevision(token: unknown): Promise<SessionCredentialSnapshot> {
    const row = await this.lookup(token);
    if (row.credentialRevision === null) throw new SessionError('UNAVAILABLE');
    return {
      session: state(row, row.device.authorizedAt),
      credentialRevision: row.credentialRevision.toString(),
    };
  }
  /** Revalidates the bearer under the account lock and revokes only that session. */
  public async revokeCurrent(token: unknown): Promise<void> {
    return this.authenticated(token, async (tx, caller) => {
      if (caller.generation !== null) throw new SessionError('INVALID_SESSION');
      await tx.session.update({ where: { id: caller.id }, data: { revokedAt: caller.now } });
    });
  }
  /** Storage primitive only: caller must authorize the sensitive action (4.3C/SEC-CRYPTO-003).
   * A transaction revokes selected devices and all their sessions, without rotating E2EE keys.
   */
  public async revokeDevicesAfterAuthorization(
    accountId: string,
    deviceIds: readonly string[],
  ): Promise<void> {
    if (
      !/^[!-~]{1,128}$/.test(accountId) ||
      deviceIds.length > 100 ||
      deviceIds.some((id) => !uuidPattern.test(id))
    )
      throw new SessionError('INVALID_INPUT');
    return this.locked(accountId, async (tx) => {
      const now = this.now() ?? (await databaseSessionTime(tx));
      await tx.device.updateMany({
        where: { accountId, id: { in: [...deviceIds] }, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.session.updateMany({
        where: { accountId, deviceId: { in: [...deviceIds] }, revokedAt: null },
        data: { revokedAt: now },
      });
    });
  }
}
