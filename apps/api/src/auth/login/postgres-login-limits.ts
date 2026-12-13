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
} from '../../shared/database/postgres-budget.js';
import { hasKdfCapacity } from '../../shared/database/postgres-kdf-capacity.js';
import {
  cleanupExpiredLeases,
  reservePostgresLease,
} from '../../shared/database/postgres-lease.js';
import { diagnostics, recordDatabaseFailure } from '../../shared/observability/diagnostics.js';
import { recordAdmission } from '../../shared/observability/http-diagnostics.js';
import { AuthenticationError } from '../authentication-error.js';
import { cleanupSessionIssuances } from '../sessions/postgres-session-issuance.js';
import type { LoginConfig } from './login-config.js';

export class PostgresLoginLimits {
  public constructor(
    private readonly client: PrismaClient,
    private readonly config: LoginConfig,
  ) {}

  private key(scope: string, value = '') {
    return createHmac('sha256', this.config.hmacKey)
      .update(`login-v1\0${scope}\0${value}`)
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

  public async admitDescriptor(source: string): Promise<void> {
    const { windowMs, requestsPerSource, requestsGlobally } = this.config;
    const result = await admitPostgresBudgets(
      this.client,
      'LoginBudget',
      this.key('allocation'),
      [{ key: this.key('descriptor-source', source), windowMs, limit: requestsPerSource }],
      { key: this.key('descriptor-read'), windowMs, limit: requestsGlobally },
    ).catch((error: unknown) => this.unavailable(error));
    recordAdmission(result);
    if (result !== 'admitted') throw new AuthenticationError('RATE_LIMITED');
  }

  public async admit(source: string, canonical: string): Promise<void> {
    const { windowMs, requestsPerSource, requestsPerEmail, requestsGlobally, hashesPerWindow } =
      this.config;
    const accepted = await admitPostgresBudgets(
      this.client,
      'LoginBudget',
      this.key('allocation'),
      [
        { key: this.key('source', source), windowMs, limit: requestsPerSource },
        { key: this.key('email', canonical), windowMs, limit: requestsPerEmail },
      ],
      {
        key: this.key('credential-read'),
        windowMs,
        limit: Math.min(requestsGlobally, hashesPerWindow * 5),
      },
    ).catch((error: unknown) => this.unavailable(error));
    recordAdmission(accepted);
    if (accepted !== 'admitted') throw new AuthenticationError('RATE_LIMITED');
  }

  public async acquire(): Promise<{ id: string; expiresAt: Date; release: () => Promise<void> }> {
    const lease = await this.transaction(async (tx) => {
      if (!(await hasKdfCapacity(tx))) return 'busy';
      return reservePostgresLease(
        tx,
        this.client,
        { table: 'LoginLease' },
        this.config.concurrency,
        this.config.leaseMs,
        () =>
          takePostgresBudget(
            tx,
            'LoginBudget',
            this.key('hash-global'),
            this.config.windowMs,
            this.config.hashesPerWindow,
          ),
      );
    });
    if (lease === 'rate') throw new AuthenticationError('RATE_LIMITED');
    if (lease === 'busy') {
      diagnostics.emit('WARN', { event: 'admission.refused', reason: 'busy' });
      recordAdmission('kdf_busy');
      throw new AuthenticationError('BUSY');
    }
    return lease;
  }

  public readonly cleanup = cooperativeCleanup(() =>
    this.transaction(async (tx) => {
      await cleanupExpiredBudgets(tx, 'LoginBudget');
      await cleanupExpiredLeases(tx, 'LoginLease');
      await cleanupSessionIssuances(tx);
    }),
  );
}
