import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PrismaClient } from '../../../../generated/prisma/client.js';
import { loadLocalEnv } from '../../../../scripts/local-env.mjs';
import {
  PostgresEmailRegistration,
  SmtpNotSubmittedError,
} from '../../../../src/auth/registration/postgres-email-registration.js';
import { PostgresRegistrationLimits } from '../../../../src/auth/registration/postgres-registration-limits.js';
import { lockBudgetAllocations } from '../../../../src/shared/database/postgres-budget.js';
import { createTestDatabase } from '../../../support/postgres-test-database.js';
import {
  preparedRegistration,
  registrationInstallation,
  registrationRequest,
} from '../../../support/registration-fixture.js';
import {
  CapturingRegistrationEmail,
  registrationTestConfig,
} from '../../../support/registration-fixture.js';

loadLocalEnv();
describe('distributed registration budgets and cleanup on PostgreSQL 18.7', () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  let client: PrismaClient;
  let other: PrismaClient;
  beforeAll(async () => {
    db = await createTestDatabase();
    client = db.createClient();
    other = db.createClient();
  }, 30000);
  beforeEach(async () => {
    await client.registrationBudget.deleteMany();
    await client.registrationLease.deleteMany();
  });
  afterAll(async () => {
    await db?.dispose();
  });
  it('enforces the exact source boundary under races across independent connections', async () => {
    const config = registrationTestConfig();
    const configured = { ...config, limits: { ...config.limits, requestsPerSource: 3 } };
    const a = new PostgresRegistrationLimits(client, configured);
    const b = new PostgresRegistrationLimits(other, configured);
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, (_, index) =>
        (index % 2 ? a : b).source('request', 'shared-source'),
      ),
    );
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(3);
    expect(
      results
        .filter((result) => result.status === 'rejected')
        .every(
          (result) =>
            result.status === 'rejected' && String(result.reason).includes('RATE_LIMITED'),
        ),
    ).toBe(true);
  });
  it('charges global request work only when a source qualifies and a lease is available', async () => {
    const config = registrationTestConfig();
    const limits = new PostgresRegistrationLimits(client, {
      ...config,
      limits: { ...config.limits, requestsGlobally: 2, requestsPerSource: 1 },
    });
    await limits.source('request', 'a');
    await (await limits.acquire('request')).release();
    for (let attempt = 0; attempt < 4; attempt++)
      await expect(limits.source('request', 'a')).rejects.toThrow('RATE_LIMITED');
    await limits.source('request', 'b');
    await (await limits.acquire('request')).release();
    await expect(limits.acquire('request')).rejects.toThrow('RATE_LIMITED');
    expect(await client.registrationBudget.count()).toBe(4);
  });
  it('resets an expired source budget and stores opaque keys for source and proof', async () => {
    const config = registrationTestConfig();
    const limits = new PostgresRegistrationLimits(client, {
      ...config,
      limits: { ...config.limits, completionsPerSource: 1 },
    });
    const source = '192.0.2.20';
    const proof = randomUUID();
    await limits.source('complete', source, proof);
    const key = (scope: string, value: string) =>
      createHmac('sha256', config.hmacKey).update(`${scope}\0${value}`).digest('hex');
    const keys = [key('complete-source', source), key('proof', proof)];
    const snapshot = () => client.registrationBudget.findMany({ orderBy: { expiresAt: 'asc' } });
    const first = await snapshot();
    const [sourceBudget, proofBudget] = first.filter((row) => keys.includes(row.key));
    expect(sourceBudget).toMatchObject({ key: keys[0], hits: 1 });
    expect(proofBudget).toMatchObject({ key: keys[1], hits: 1 });
    const stored = JSON.stringify(first);
    expect(stored).not.toContain(source);
    expect(stored).not.toContain(proof);

    await expect(limits.source('complete', source)).rejects.toThrow('RATE_LIMITED');
    expect(await snapshot()).toEqual(first);
    const expired = await client.registrationBudget.update({
      where: { key: sourceBudget!.key },
      data: { startedAt: new Date(Date.now() - 120000), expiresAt: new Date(Date.now() - 60000) },
    });
    await limits.source('complete', source);
    const [reset, retained] = (await snapshot()).filter((row) => keys.includes(row.key));
    expect(reset).toMatchObject({ key: expired.key, hits: 1 });
    expect(reset!.startedAt.getTime()).toBeGreaterThan(expired.expiresAt.getTime());
    expect(reset!.expiresAt.getTime() - reset!.startedAt.getTime()).toBe(60_000);
    expect(retained).toEqual(proofBudget);
  });
  it('limits Argon2id starts at the exact shared boundary', async () => {
    const config = registrationTestConfig();
    const configured = { ...config, limits: { ...config.limits, hashesPerMinute: 2 } };
    const a = new PostgresRegistrationLimits(client, configured);
    const b = new PostgresRegistrationLimits(other, configured);
    await (await a.acquire('complete')).release();
    await (await b.acquire('complete')).release();
    await expect(a.acquire('complete')).rejects.toThrow('RATE_LIMITED');
  });
  it('admits only two concurrent completions globally and releases slots without open transactions', async () => {
    const config = registrationTestConfig();
    const a = new PostgresRegistrationLimits(client, config);
    const b = new PostgresRegistrationLimits(other, config);
    const leases = await Promise.all([a.acquire('complete'), b.acquire('complete')]);
    try {
      await expect(a.acquire('complete')).rejects.toThrow('RATE_LIMITED');
      expect(await client.registrationLease.count()).toBe(2);
      await leases[0]!.release();
      const lease = await b.acquire('complete');
      await lease.release();
    } finally {
      await Promise.all(leases.map((lease) => lease.release()));
    }
    expect(await client.registrationLease.count()).toBe(0);
  });
  it('recovers slots after a crashed owner lease expires', async () => {
    const config = registrationTestConfig();
    const limits = new PostgresRegistrationLimits(client, {
      ...config,
      limits: { ...config.limits, concurrentRequests: 1 },
    });
    const lease = await limits.acquire('request');
    await expect(limits.acquire('request')).rejects.toThrow('RATE_LIMITED');
    await client.registrationLease.updateMany({ data: { expiresAt: new Date(Date.now() - 1) } });
    const next = await limits.acquire('request');
    await next.release();
    await lease.release();
  });
  it('keeps email cooldown and hourly caps atomic even after a delivery failure', async () => {
    const config = registrationTestConfig();
    const limits = new PostgresRegistrationLimits(client, {
      ...config,
      limits: { ...config.limits, sendsPerEmail: 2 },
    });
    const transport = new CapturingRegistrationEmail();
    transport.uncertain = true;
    const service = new PostgresEmailRegistration(client, transport, undefined, limits);
    const email = `${randomUUID()}@Example.com`;
    await expect(service.requestVerification(registrationRequest(email))).rejects.toThrow(
      'DELIVERY_UNAVAILABLE',
    );
    const another = new PostgresEmailRegistration(
      other,
      transport,
      undefined,
      new PostgresRegistrationLimits(other, {
        ...config,
        limits: { ...config.limits, sendsPerEmail: 2 },
      }),
    );
    expect(
      await Promise.all([
        service.requestVerification(registrationRequest(email.toUpperCase())),
        another.requestVerification(registrationRequest(email)),
      ]),
    ).toEqual([{ status: 'verification-requested' }, { status: 'verification-requested' }]);
    expect(transport.messages).toHaveLength(1);
    expect(
      await client.emailRegistration.count({ where: { canonical: email.toLowerCase() } }),
    ).toBe(1);
    expect(
      await client.emailRegistration.findFirstOrThrow({
        where: { canonical: email.toLowerCase() },
      }),
    ).toMatchObject({ submissionState: 'uncertain' });
    const reservations = await client.registrationBudget.findMany({
      where: { expiresAt: { gt: new Date(Date.now() + 1800000) } },
    });
    expect(reservations.map(({ hits }) => hits)).toEqual([1, 1]);
  });
  it('enforces email cooldown and hourly reservation boundaries independently, then resets expired windows', async () => {
    const config = registrationTestConfig();
    const limits = new PostgresRegistrationLimits(client, {
      ...config,
      limits: { ...config.limits, sendsPerEmail: 2 },
    });
    const email = `${randomUUID()}@example.com`;
    const admit = () =>
      limits.transaction(async (tx) => {
        await lockBudgetAllocations(tx, 'RegistrationBudget');
        return limits.admitEmail(tx, email);
      });
    expect(await admit()).toBe(true);
    expect(await admit()).toBe(false);
    const expireCooldown = () =>
      client.registrationBudget.updateMany({
        where: { expiresAt: { lt: new Date(Date.now() + 120000) } },
        data: { startedAt: new Date(Date.now() - 120000), expiresAt: new Date(Date.now() - 60000) },
      });
    await expireCooldown();
    expect(await admit()).toBe(true);
    await expireCooldown();
    expect(await admit()).toBe(false);
    await client.registrationBudget.updateMany({
      data: {
        startedAt: new Date(Date.now() - 7200000),
        expiresAt: new Date(Date.now() - 3600000),
      },
    });
    expect(await admit()).toBe(true);
  });
  it('returns only definitive non-submission and retains the cooldown', async () => {
    const config = registrationTestConfig();
    const limits = new PostgresRegistrationLimits(client, {
      ...config,
      limits: { ...config.limits, sendsPerEmail: 1 },
    });
    const transport = new CapturingRegistrationEmail();
    const email = `${randomUUID()}@example.com`;
    const closed = new PostgresEmailRegistration(
      client,
      {
        async submitVerification() {
          throw new SmtpNotSubmittedError();
        },
      },
      undefined,
      limits,
    );
    const available = new PostgresEmailRegistration(other, transport, undefined, limits);
    await expect(closed.requestVerification(registrationRequest(email))).rejects.toThrow(
      'DELIVERY_UNAVAILABLE',
    );
    await available.requestVerification(registrationRequest(email));
    expect(transport.messages).toHaveLength(0);
    await client.registrationBudget.updateMany({
      data: { startedAt: new Date(Date.now() - 120000), expiresAt: new Date(Date.now() - 60000) },
    });
    await available.requestVerification(registrationRequest(email));
    expect(transport.messages).toHaveLength(1);
    const states = await client.emailRegistration.findMany({
      where: { canonical: email },
      select: { submissionState: true },
    });
    expect(states.map(({ submissionState }) => submissionState).sort()).toEqual([
      'accepted',
      'not_submitted',
    ]);
  });
  it('limits repeated delivery attempts even when non-submissions return every send credit', async () => {
    const config = registrationTestConfig();
    const limits = new PostgresRegistrationLimits(client, {
      ...config,
      limits: { ...config.limits, sendsPerEmail: 1 },
    });
    const email = `${randomUUID()}@example.com`;
    const closed = new PostgresEmailRegistration(
      client,
      {
        async submitVerification() {
          throw new SmtpNotSubmittedError();
        },
      },
      undefined,
      limits,
    );
    for (let count = 0; count < 2; count++) {
      await expect(closed.requestVerification(registrationRequest(email))).rejects.toThrow(
        'DELIVERY_UNAVAILABLE',
      );
      await client.registrationBudget.updateMany({
        where: { expiresAt: { lt: new Date(Date.now() + 120000) } },
        data: { startedAt: new Date(Date.now() - 120000), expiresAt: new Date(Date.now() - 60000) },
      });
    }
    await expect(closed.requestVerification(registrationRequest(email))).resolves.toEqual({
      status: 'verification-requested',
    });
    expect(await client.emailRegistration.count({ where: { canonical: email } })).toBe(2);
  });
  it('bounds retained temporary intentions even when older entries await cleanup', async () => {
    const config = registrationTestConfig();
    const limits = new PostgresRegistrationLimits(client, config);
    await client.$executeRaw`
      INSERT INTO "EmailRegistration"
        ("id", "canonical", "display", "tokenHash", "createdAt", "expiresAt",
         "installationCommitment", "submissionState")
      SELECT gen_random_uuid(), address, address, sha256(convert_to(address, 'UTF8')),
             created, created + interval '30 minutes', sha256(convert_to(address || '-proof', 'UTF8')),
             'submitting'
      FROM (SELECT 'pending-' || n || '@example.com' AS address, date_trunc('milliseconds', clock_timestamp()) - interval '26 hours' AS created
            FROM generate_series(1, 4096) AS n) AS intentions
    `;
    const transport = new CapturingRegistrationEmail();
    const service = new PostgresEmailRegistration(other, transport, undefined, limits);
    const fixtures = { canonical: { startsWith: 'pending-' } };
    try {
      await service.requestVerification(registrationRequest('reserved@example.com'));
      expect(transport.messages).toHaveLength(0);
      await limits.cleanup();
      await service.requestVerification(registrationRequest('other-reserved@example.com'));
      expect(transport.messages).toHaveLength(1);
      expect(await client.emailRegistration.count({ where: fixtures })).toBe(3996);
    } finally {
      await client.emailRegistration.deleteMany({ where: fixtures });
    }
  });
  it('only cleans abandoned expired intentions, preserving recent expirations and durable receipts', async () => {
    const transport = new CapturingRegistrationEmail();
    const fresh = new PostgresEmailRegistration(client, transport);
    const abandoned = new PostgresEmailRegistration(
      client,
      transport,
      () => new Date(Date.now() - 3 * 86400000),
    );
    const recent = new PostgresEmailRegistration(
      client,
      transport,
      () => new Date(Date.now() - 1800001),
    );
    const email = `${randomUUID()}@example.com`;
    const installation = registrationInstallation();
    await fresh.requestVerification(registrationRequest(email, installation));
    const token = transport.messages.at(-1)!.token;
    const input = await preparedRegistration(fresh, {
      email,
      token,
      installation: installation.installation,
    });
    await fresh.finalize(input);
    await abandoned.requestVerification(registrationRequest(`${randomUUID()}@example.com`));
    const oldId = transport.messages.at(-1)!.token.split('.')[1]!;
    await recent.requestVerification(registrationRequest(`${randomUUID()}@example.com`));
    const recentId = transport.messages.at(-1)!.token.split('.')[1]!;
    await new PostgresRegistrationLimits(client, registrationTestConfig()).cleanup();
    expect(await client.emailRegistration.findUnique({ where: { id: oldId } })).toBeNull();
    expect(await client.emailRegistration.findUnique({ where: { id: recentId } })).not.toBeNull();
    expect(
      await fresh.readReceipt({
        email: input.email,
        token: input.token,
        installation: input.installation,
        descriptor: input.descriptor,
        operationId: input.operationId,
      }),
    ).toMatchObject({ status: 'account-created' });
  });
});
