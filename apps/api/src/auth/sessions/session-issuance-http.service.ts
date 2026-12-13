import { createHmac } from 'node:crypto';
import type { PrismaClient } from '../../../generated/prisma/client.js';
import {
  admissionTransaction,
  cooperativeCleanup,
} from '../../shared/database/postgres-admission.js';
import {
  admitPostgresBudgets,
  cleanupExpiredBudgets,
} from '../../shared/database/postgres-budget.js';
import { recordDatabaseFailure } from '../../shared/observability/diagnostics.js';
import { recordAdmission } from '../../shared/observability/http-diagnostics.js';
import { AuthenticationError } from '../authentication-error.js';
import { cleanupSessionIssuances, PostgresSessionIssuance } from './postgres-session-issuance.js';

export class SessionIssuanceHttpService {
  private readonly issuance: PostgresSessionIssuance;
  private readonly cleanup: () => Promise<void>;

  public constructor(
    private readonly client: PrismaClient,
    private readonly key?: Uint8Array,
  ) {
    this.issuance = new PostgresSessionIssuance(client);
    this.cleanup = cooperativeCleanup(async () => {
      await admissionTransaction(client, async (tx) => {
        await cleanupExpiredBudgets(tx, 'SessionBudget');
        await cleanupExpiredBudgets(tx, 'SessionRecoveryBudget');
        await cleanupSessionIssuances(tx);
      }).catch(recordDatabaseFailure);
    });
  }

  private async admit(source: string, recovery: boolean) {
    if (!this.key) throw new AuthenticationError('UNAVAILABLE');
    const key = this.key;
    const table = recovery ? 'SessionRecoveryBudget' : 'SessionBudget';
    const scoped = (value: string) =>
      createHmac('sha256', key)
        .update(`bunny-talks/session/admission/v1\0${table}\0${value}`)
        .digest('hex');
    await this.cleanup();
    const accepted = await admitPostgresBudgets(
      this.client,
      table,
      scoped('allocation'),
      [{ key: scoped(`source\0${source}`), windowMs: 60_000, limit: 30 }],
      { key: scoped('work'), windowMs: 60_000, limit: 600 },
    ).catch((error: unknown) => {
      recordDatabaseFailure(error);
      throw new AuthenticationError('UNAVAILABLE');
    });
    recordAdmission(accepted);
    if (accepted !== 'admitted') throw new AuthenticationError('RATE_LIMITED');
  }

  public async renew(input: Parameters<PostgresSessionIssuance['renew']>[0], source: string) {
    await this.admit(source, false);
    return this.issuance.renew(input);
  }

  public async recover(input: Parameters<PostgresSessionIssuance['recover']>[0], source: string) {
    await this.admit(source, true);
    return this.issuance.recover(input);
  }

  public async logout(input: Parameters<PostgresSessionIssuance['logout']>[0], source: string) {
    await this.admit(source, false);
    return this.issuance.logout(input);
  }

  public async recoverLogout(
    input: Parameters<PostgresSessionIssuance['recoverLogout']>[0],
    source: string,
  ) {
    await this.admit(source, true);
    return this.issuance.recoverLogout(input);
  }
}
