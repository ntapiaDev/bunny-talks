import { createHmac } from 'node:crypto';
import type { CreateProfile } from '@bunny-talks/validation';
import { isReservedProfileHandle, socialProfileSchema } from '@bunny-talks/validation';
import type { PrismaClient } from '../../generated/prisma/client.js';
import {
  databaseSessionTime,
  withSessionAccountLock,
} from '../auth/sessions/postgres-session-lock.js';
import { requireSessionInTransaction } from '../auth/sessions/session-authentication.js';
import { sessionIsActive } from '../auth/sessions/session-lifecycle.js';
import { parseSessionToken, SessionError } from '../auth/sessions/session-token.js';
import { admissionTransaction, cooperativeCleanup } from '../shared/database/postgres-admission.js';
import { admitPostgresBudgets, cleanupExpiredBudgets } from '../shared/database/postgres-budget.js';
import { recordDatabaseFailure } from '../shared/observability/diagnostics.js';
import { recordAdmission } from '../shared/observability/http-diagnostics.js';

const windowMs = 60_000;
const budget = 'ProfileAvailabilityBudget';

export class ProfileHandleUnavailable extends Error {}

export class PostgresProfile {
  public constructor(
    private readonly client: PrismaClient,
    private readonly quotaKey: Uint8Array,
  ) {}

  public readonly cleanup = cooperativeCleanup(async () => {
    await admissionTransaction(this.client, (tx) => cleanupExpiredBudgets(tx, budget));
  });

  private key(scope: string, value = '') {
    return createHmac('sha256', this.quotaKey)
      .update(`profile-availability-v1\0${scope}\0${value}`)
      .digest('hex');
  }

  public async availability(accountId: string, source: string, handle: string) {
    await this.cleanup().catch(recordDatabaseFailure);
    const admission = await admitPostgresBudgets(
      this.client,
      budget,
      this.key('allocation'),
      [
        { key: this.key('account', accountId), windowMs, limit: 60 },
        { key: this.key('source', source), windowMs, limit: 300 },
      ],
      { key: this.key('global'), windowMs, limit: 600 },
    );
    recordAdmission(admission);
    if (admission !== 'admitted') return undefined;
    if (isReservedProfileHandle(handle)) return { available: false };
    const occupied = await this.client.socialProfile.findUnique({
      where: { handle },
      select: { handle: true },
    });
    return { available: !occupied };
  }

  public async read(accountId: string) {
    const profile = await this.client.socialProfile.findUnique({
      where: { accountId },
      select: {
        nickname: true,
        handle: true,
        visibility: true,
        gender: true,
        country: true,
        city: true,
      },
    });
    return profile ? socialProfileSchema.parse(profile) : null;
  }

  public async create(accountId: string, bearer: string, input: CreateProfile) {
    const token = parseSessionToken(bearer);
    try {
      return await withSessionAccountLock(this.client, accountId, async (tx) => {
        const session = await requireSessionInTransaction(tx, accountId, token);
        if (!session.device.authorizedAt) throw new SessionError('INVALID_SESSION');
        if (isReservedProfileHandle(input.handle)) return { status: 'handle-unavailable' } as const;

        const profile = {
          ...input,
          gender: input.gender ?? null,
          country: input.country ?? null,
          city: input.city ?? null,
        };
        const written = await tx.socialProfile.createMany({
          data: { accountId, ...profile },
          skipDuplicates: true,
        });
        if (written.count === 0)
          return (await tx.socialProfile.findUnique({
            where: { accountId },
            select: { accountId: true },
          }))
            ? ({ status: 'profile-exists' } as const)
            : ({ status: 'handle-unavailable' } as const);

        // Only a committed human-triggered creation advances the session's activity.
        const now = await databaseSessionTime(tx);
        if (!sessionIsActive(session, now)) throw new SessionError('INVALID_SESSION');
        await tx.session.updateMany({
          where: { id: session.id, lastSeenAt: { lt: now } },
          data: { lastSeenAt: now },
        });
        return { status: 'created', profile } as const;
      });
    } finally {
      token.hash.fill(0);
    }
  }
}
