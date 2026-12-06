import { createHmac } from 'node:crypto';
import type { Prisma, PrismaClient } from '../../../generated/prisma/client.js';
import { AuthenticationError } from '../../auth/authentication-error.js';
import {
  admissionTransaction,
  cooperativeCleanup,
} from '../../shared/database/postgres-admission.js';
import {
  admitPostgresBudgets,
  cleanupExpiredBudgets,
  takePostgresBudget,
} from '../../shared/database/postgres-budget.js';
import { hasKdfCapacity } from '../../shared/database/postgres-kdf-capacity.js';
import {
  cleanupExpiredLeases,
  reservePostgresLease,
} from '../../shared/database/postgres-lease.js';
import { diagnostics, recordDatabaseFailure } from '../../shared/observability/diagnostics.js';
import { recordAdmission } from '../../shared/observability/http-diagnostics.js';
import type { BootstrapConfig } from './bootstrap-config.js';

/** Independent admission tables; never touches vault receipts, sessions or authorization. */
export class PostgresBootstrapLimits {
  public constructor(
    private readonly client: PrismaClient,
    private readonly config: BootstrapConfig,
  ) {}

  private key(scope: string, value = '') {
    return createHmac('sha256', this.config.quotaKey)
      .update(`vault-bootstrap-v1\0${scope}\0${value}`)
      .digest('hex');
  }

  private async transaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await admissionTransaction(this.client, work);
    } catch (error) {
      this.unavailable(error);
    }
  }

  private unavailable(error: unknown): never {
    recordDatabaseFailure(error);
    throw new AuthenticationError('UNAVAILABLE');
  }

  public async admit(
    source: string,
    account: string,
    device: string,
    activation: boolean,
  ): Promise<void> {
    const table = activation ? 'BootstrapBudget' : 'ReceiptBudget';
    const { windowMs, requestsPerSource, requestsPerAccount, requestsPerDevice, requestsGlobally } =
      this.config;
    const accepted = await admitPostgresBudgets(
      this.client,
      table,
      this.key('allocation'),
      [
        { key: this.key('source', source), windowMs, limit: requestsPerSource },
        { key: this.key('account', account), windowMs, limit: requestsPerAccount },
        { key: this.key('device', device), windowMs, limit: requestsPerDevice },
      ],
      activation
        ? { key: this.key('requests-global'), windowMs, limit: requestsGlobally }
        : undefined,
    ).catch((error: unknown) => this.unavailable(error));
    recordAdmission(accepted);
    if (accepted !== 'admitted') throw new AuthenticationError('RATE_LIMITED');
  }

  public async acquire(kind: 'activation' | 'receipt' = 'activation'): Promise<{
    id: string;
    expiresAt: Date;
    release: () => Promise<void>;
  }> {
    const accepted = await this.transaction(async (tx) => {
      if (kind === 'activation' && !(await hasKdfCapacity(tx))) return 'busy';
      if (kind === 'receipt') await tx.$queryRaw`SELECT pg_advisory_xact_lock(44043, 4)::text`;
      const { concurrency, leaseMs, windowMs, hashesPerWindow, requestsGlobally } = this.config;
      return reservePostgresLease(
        tx,
        this.client,
        { table: 'BootstrapLease', kind },
        kind === 'activation' ? concurrency : 2,
        leaseMs,
        () =>
          takePostgresBudget(
            tx,
            kind === 'activation' ? 'BootstrapBudget' : 'ReceiptBudget',
            this.key(kind === 'activation' ? 'hash-global' : 'receipt-work'),
            windowMs,
            kind === 'activation' ? hashesPerWindow : requestsGlobally,
          ),
      );
    });
    if (accepted === 'rate') throw new AuthenticationError('RATE_LIMITED');
    if (accepted === 'busy') {
      diagnostics.emit('WARN', { event: 'admission.refused', reason: 'busy' });
      if (kind === 'activation') recordAdmission('kdf_busy');
      throw new AuthenticationError('BUSY');
    }
    return accepted;
  }

  public readonly cleanup = cooperativeCleanup(() =>
    this.transaction(async (tx) => {
      await cleanupExpiredBudgets(tx, 'BootstrapBudget');
      await cleanupExpiredBudgets(tx, 'ReceiptBudget');
      await cleanupExpiredLeases(tx, 'BootstrapLease');
    }),
  );
}
