import { createHmac } from 'node:crypto';
import type { Prisma, PrismaClient } from '../../../generated/prisma/client.js';
import {
  admissionTransaction,
  cooperativeCleanup,
} from '../../shared/database/postgres-admission.js';
import {
  admitPostgresBudgets,
  cleanupExpiredBudgets,
  takePostgresBudget,
  takePostgresScopedBudget,
} from '../../shared/database/postgres-budget.js';
import { hasKdfCapacity } from '../../shared/database/postgres-kdf-capacity.js';
import {
  cleanupExpiredLeases,
  reservePostgresLease,
} from '../../shared/database/postgres-lease.js';
import { diagnostics, recordDatabaseFailure } from '../../shared/observability/diagnostics.js';
import { recordAdmission } from '../../shared/observability/http-diagnostics.js';
import type { RegistrationConfig } from './registration-config.js';
import { RegistrationError } from './registration-error.js';

const minute = 60000;
const hour = 3600000;

/** Shared admission budgets. No password, proof, email or source address is persisted here. */
export class PostgresRegistrationLimits {
  public constructor(
    private readonly client: PrismaClient,
    private readonly config: RegistrationConfig,
  ) {}

  private key(scope: string, value: string): string {
    return createHmac('sha256', this.config.hmacKey).update(`${scope}\0${value}`).digest('hex');
  }

  private take(
    tx: Prisma.TransactionClient,
    scope: string,
    value: string,
    windowMs: number,
    limit: number,
    scoped = false,
  ): Promise<boolean> {
    const key = this.key(scope, value);
    return scoped
      ? takePostgresScopedBudget(
          tx,
          'RegistrationBudget',
          this.key('allocation', ''),
          key,
          windowMs,
          limit,
        )
      : takePostgresBudget(tx, 'RegistrationBudget', key, windowMs, limit);
  }

  public async transaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await admissionTransaction(this.client, work);
    } catch (error) {
      if (error instanceof RegistrationError) throw error;
      this.unavailable(error);
    }
  }

  private unavailable(error: unknown): never {
    recordDatabaseFailure(error);
    throw new RegistrationError('UNAVAILABLE');
  }

  /** Called after checking eligibility under the allocation lock. */
  public async admitEmail(tx: Prisma.TransactionClient, canonical: string): Promise<boolean> {
    if (!(await this.take(tx, 'email-cooldown', canonical, this.config.limits.cooldownMs, 1, true)))
      return false;
    if (
      !(await this.take(
        tx,
        'email-attempt-hour',
        canonical,
        hour,
        this.config.limits.sendsPerEmail * 2,
        true,
      ))
    )
      return false;
    return this.take(tx, 'email-hour', canonical, hour, this.config.limits.sendsPerEmail, true);
  }

  public async admitIntent(tx: Prisma.TransactionClient): Promise<boolean> {
    const [retained] = await tx.$queryRaw<{ full: boolean }[]>`
      SELECT count(*) >= 4096 AS "full"
      FROM (SELECT 1 FROM "EmailRegistration" WHERE "completedAt" IS NULL LIMIT 4096) AS retained
    `;
    return !retained!.full && this.take(tx, 'intent-allocation', '', minute, 120);
  }

  public async emailReservation(tx: Prisma.TransactionClient, canonical: string): Promise<Date> {
    const key = this.key('email-hour', canonical);
    const row = await tx.registrationBudget.findUniqueOrThrow({ where: { key } });
    return row.startedAt;
  }

  public async returnEmailReservation(
    tx: Prisma.TransactionClient,
    canonical: string,
    startedAt: Date,
  ): Promise<void> {
    const where = { key: this.key('email-hour', canonical), startedAt };
    const removed = await tx.registrationBudget.deleteMany({ where: { ...where, hits: 1 } });
    if (removed.count) return;
    await tx.registrationBudget.updateMany({
      where: { ...where, hits: { gt: 1 } },
      data: { hits: { decrement: 1 } },
    });
  }

  public async source(
    kind: 'request' | 'prepare' | 'complete' | 'receipt',
    source: string,
    proofId?: string,
  ): Promise<void> {
    const { requestsPerSource, completionsPerSource, attemptsPerProof } = this.config.limits;
    const receipt = kind === 'receipt';
    if (receipt && !proofId) throw new RegistrationError('RATE_LIMITED');
    if (receipt) await this.cleanupReceipts();
    else if (kind === 'complete') await this.cleanup();
    const local = [
      {
        key: this.key(`${kind}-source`, source),
        windowMs: kind === 'request' ? hour : minute,
        limit: kind === 'request' ? requestsPerSource : completionsPerSource,
      },
    ];
    if (proofId)
      local.push({
        key: this.key(
          receipt ? 'receipt-proof' : kind === 'prepare' ? 'prepare-proof' : 'proof',
          proofId,
        ),
        windowMs: receipt ? minute : 1800000,
        limit: attemptsPerProof,
      });
    const result = await admitPostgresBudgets(
      this.client,
      receipt ? 'ReceiptBudget' : 'RegistrationBudget',
      this.key(receipt ? 'receipt-allocation' : 'allocation', ''),
      local,
      receipt || kind === 'prepare'
        ? { key: this.key(`${kind}-work`, ''), windowMs: minute, limit: 60 }
        : undefined,
    ).catch((error: unknown) => this.unavailable(error));
    recordAdmission(result);
    if (result !== 'admitted') throw new RegistrationError('RATE_LIMITED');
  }

  public async acquire(kind: 'request' | 'complete'): Promise<{
    id: string;
    expiresAt: Date;
    release: () => Promise<void>;
  }> {
    const accepted = await this.transaction(async (tx) => {
      if (kind === 'complete' && !(await hasKdfCapacity(tx))) return 'busy';
      if (kind !== 'complete') {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(44042, ${1})::text`;
      }
      const { hashesPerMinute, requestsGlobally, concurrentRequests } = this.config.limits;
      const budgets = {
        request: ['request-work', Math.min(requestsGlobally, concurrentRequests * 10)],
        complete: ['hash-global', hashesPerMinute],
      } as const;
      const [scope, limit] = budgets[kind];
      return reservePostgresLease(
        tx,
        this.client,
        { table: 'RegistrationLease', kind },
        kind === 'request' ? concurrentRequests : this.config.limits.concurrentCompletions,
        60000,
        () => this.take(tx, scope, '', minute, limit),
      );
    });
    if (accepted === 'rate') {
      recordAdmission('work_refused');
      throw new RegistrationError('RATE_LIMITED');
    }
    if (accepted === 'busy') {
      diagnostics.emit('WARN', { event: 'admission.refused', reason: 'busy' });
      if (kind === 'complete') recordAdmission('kdf_busy');
      throw new RegistrationError('RATE_LIMITED');
    }
    return accepted;
  }

  private readonly cleanupReceipts = cooperativeCleanup(() =>
    this.transaction(async (tx) => {
      await cleanupExpiredBudgets(tx, 'ReceiptBudget');
    }),
  );

  public readonly cleanup = cooperativeCleanup(() =>
    this.transaction(async (tx) => {
      await cleanupExpiredBudgets(tx, 'RegistrationBudget');
      await cleanupExpiredLeases(tx, 'RegistrationLease');
      await tx.$executeRaw`DELETE FROM "EmailRegistration" WHERE "id" IN (
      SELECT "id" FROM "EmailRegistration" WHERE "completedAt" IS NULL
      AND "expiresAt" < clock_timestamp() - interval '24 hours' LIMIT 100 FOR UPDATE SKIP LOCKED
    )`;
    }),
  );
}
