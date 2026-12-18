import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { credentialDescriptorSchema } from '@bunny-talks/validation';
import type { PrismaClient } from '../../../generated/prisma/client.js';
import { loadLocalEnv } from '../../../scripts/local-env.mjs';
import { verifyCredentialSecret } from '../../../src/auth/password-verifier.js';
import { PostgresEmailRegistration } from '../../../src/auth/registration/postgres-email-registration.js';
import { PostgresRegistrationLimits } from '../../../src/auth/registration/postgres-registration-limits.js';
import { RegistrationError } from '../../../src/auth/registration/registration-error.js';
import { generateOpaqueToken } from '../../../src/auth/sessions/session-token.js';
import { expectKnownLengthResponse } from '../../support/known-length-response.js';
import { createTestDatabase } from '../../support/postgres-test-database.js';
import {
  CapturingRegistrationEmail,
  registrationApplication,
  registrationDetails,
  registrationInstallation,
  registrationReceipt as receipt,
  registrationRequest,
  registrationTestConfig,
} from '../../support/registration-fixture.js';

loadLocalEnv();
const path = '/v1/auth/registration';
const originalPassword = '  exact HTTP registration e\u0301 😀 password  ';

describe('registration HTTP with real Nest and PostgreSQL 18.7', () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  let client: PrismaClient;
  let app: NestExpressApplication;
  let base: string;
  let transport: CapturingRegistrationEmail;
  const installations = new Map<string, ReturnType<typeof registrationInstallation>>();
  function forEmail(email: string) {
    const canonical = email.toLowerCase();
    const existing = installations.get(canonical) ?? registrationInstallation();
    installations.set(canonical, existing);
    return existing;
  }
  beforeAll(async () => {
    db = await createTestDatabase();
    client = db.createClient();
    transport = new CapturingRegistrationEmail();
    app = await registrationApplication(db.url, transport);
    base = await app.getUrl();
  }, 30000);
  beforeEach(async () => {
    transport.unavailable = false;
    transport.uncertain = false;
    await client.registrationBudget.deleteMany();
    await client.receiptBudget.deleteMany();
  });
  afterAll(async () => {
    await app?.close().finally(() => db?.dispose());
    if (!app) await db?.dispose();
  });
  async function post(action: string, body: unknown, origin = base) {
    if (
      action === 'request' &&
      body &&
      typeof body === 'object' &&
      Object.keys(body).length === 1 &&
      'email' in body &&
      typeof body.email === 'string'
    ) {
      body = registrationRequest(body.email, forEmail(body.email));
    }
    return fetch(`${origin}${path}/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }
  async function intention(email = `${randomUUID()}@EXAMPLE.COM`) {
    const response = await post('request', { email });
    expect(response.status).toBe(202);
    await expectKnownLengthResponse(response);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ status: 'accepted' });
    const message = transport.messages.at(-1)!;
    expect(message.to).toBe(email);
    return prepare(email, message.token);
  }
  async function prepare(email: string, token: string, origin = base) {
    const proof = { email, token, installation: forEmail(email).installation };
    const response = await post('prepare', proof, origin);
    expect(response.status).toBe(200);
    const descriptor = credentialDescriptorSchema.parse(await response.json());
    const credentialSecret = randomBytes(32).toString('base64url');
    return {
      ...proof,
      ...registrationDetails,
      descriptor,
      credentialSecret,
      operationId: randomUUID(),
    };
  }
  async function failure(response: Response, status: number, code: string) {
    expect(response.status).toBe(status);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ error: { code } });
  }
  it('accepts a valid request without exposing proof, account, session or cookies', async () => {
    const before = await client.account.count();
    const input = await intention('Alice+HTTP@EXAMPLE.COM');
    const pending = await client.emailRegistration.findUniqueOrThrow({
      where: { id: input.token.split('.')[1]! },
    });
    expect(pending).toMatchObject({
      canonical: 'alice+http@example.com',
      display: input.email,
      accountId: null,
      completedAt: null,
    });
    expect(pending.expiresAt.getTime() - pending.createdAt.getTime()).toBe(1800000);
    expect(await client.account.count()).toBe(before);
  });
  it.each(['before-intent', 'during-submission'] as const)(
    'honors the request lease boundary when the owner resumes %s',
    async (phase) => {
      let entered!: () => void;
      let release!: () => void;
      const ready = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const capture = transport.submitVerification.bind(transport);
      const spy =
        phase === 'before-intent'
          ? vi.spyOn(transport, 'checkAvailability').mockImplementationOnce(async () => {
              entered();
              await gate;
            })
          : vi.spyOn(transport, 'submitVerification').mockImplementationOnce(async (message) => {
              await capture(message);
              entered();
              await gate;
              throw new Error('Uncertain fixture submission');
            });
      const email = `${randomUUID()}@example.com`;
      const submitted = transport.messages.length;
      const pending = post('request', { email });
      try {
        await Promise.race([
          ready,
          pending.then(() => {
            throw new Error('Expected SMTP barrier');
          }),
        ]);
        const budgets = await client.registrationBudget.findMany({ orderBy: { key: 'asc' } });
        const expired = await client.registrationLease.updateMany({
          where: { kind: 'request' },
          data: { expiresAt: new Date(Date.now() - 1000) },
        });
        expect(expired.count).toBe(1);
        release();
        const response = await pending;
        if (phase === 'before-intent') {
          await failure(response, 429, 'TOO_MANY_REQUESTS');
          expect(await client.emailRegistration.count({ where: { canonical: email } })).toBe(0);
          expect(transport.messages).toHaveLength(submitted);
          expect(await client.registrationBudget.findMany({ orderBy: { key: 'asc' } })).toEqual(
            budgets,
          );
          await intention(email);
        } else {
          expect(response.status).toBe(202);
          expect(await response.json()).toEqual({ status: 'accepted' });
          const row = await client.emailRegistration.findFirstOrThrow({
            where: { canonical: email },
          });
          expect(row.submissionState).toBe('uncertain');
          expect(transport.messages).toHaveLength(submitted + 1);
          const token = transport.messages.at(-1)!.token;
          const completed = await post('complete', await prepare(email, token));
          expect(completed.status).toBe(200);
          expect(await completed.json()).toEqual({ status: 'account-created' });
        }
      } finally {
        release();
        await pending.catch(() => undefined);
        spy.mockRestore();
      }
    },
  );
  it.each([
    {},
    { email: 'bad' },
    { email: 'é@example.com' },
    { email: 42 },
    [],
    { email: 'a@example.com', accountId: 'chosen' },
    { email: 'a@example.com', emailVerified: true },
  ])('rejects invalid or privileged request body %#', async (body) => {
    const count = transport.messages.length;
    await failure(await post('request', body), 400, 'BAD_REQUEST');
    expect(transport.messages.length).toBe(count);
  });
  it('creates the verified account, original email and Argon2id verifier with the designated pending device and without session or vault', async () => {
    const input = await intention();
    const before = await client.account.count();
    const response = await post('complete', { ...input, email: input.email.toLowerCase() });
    expect(response.status).toBe(200);
    await expectKnownLengthResponse(response);
    expect(await response.json()).toEqual({ status: 'account-created' });
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(await client.account.count()).toBe(before + 1);
    const identity = await client.emailIdentity.findUniqueOrThrow({
      where: { canonical: input.email.toLowerCase() },
    });
    expect(identity.display).toBe(input.email);
    const credential = await client.passwordCredential.findUniqueOrThrow({
      where: { accountId: identity.accountId },
    });
    expect(await verifyCredentialSecret(input.credentialSecret, credential.verifier)).toBe(true);
    for (const count of [
      await client.session.count(),
      await client.vaultState.count(),
      await client.vaultPublication.count(),
      await client.vaultOperation.count(),
      await client.reauthenticationGrant.count(),
    ])
      expect(count).toBe(0);
    const stored = await client.emailRegistration.findUniqueOrThrow({
      where: { id: input.token.split('.')[1]! },
    });
    expect(stored.accountId).toBe(identity.accountId);
    expect(stored.completedAt).not.toBeNull();
    expect(
      await client.account.findUniqueOrThrow({ where: { id: identity.accountId } }),
    ).toMatchObject({
      birthDate: new Date('1990-02-28T00:00:00.000Z'),
      termsVersion: registrationDetails.termsVersion,
      termsAcceptedAt: stored.completedAt,
    });
    expect(
      await client.device.findUniqueOrThrow({ where: { id: stored.bootstrapDeviceId! } }),
    ).toMatchObject({
      accountId: identity.accountId,
      installationId: input.installation.split('.')[1],
      authorizedAt: null,
    });
  });
  it('returns identical acknowledgements for existing identity, case variants and pending requests without extra sends', async () => {
    const input = await intention();
    const sent = transport.messages.length;
    const pending = await post('request', { email: input.email.toLowerCase() });
    expect(pending.status).toBe(202);
    expect(await pending.json()).toEqual({ status: 'accepted' });
    expect((await post('complete', input)).status).toBe(200);
    for (const email of [input.email, input.email.toUpperCase()]) {
      const response = await post('request', { email });
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({ status: 'accepted' });
    }
    expect(transport.messages.length).toBe(sent);
  });
  it('refuses obsolete conditions and underage dates before committing any account details', async () => {
    const input = await intention();
    const before = await client.account.count();
    const rejected = await post('complete', { ...input, termsVersion: 'obsolete-fixture' });
    await failure(rejected, 412, 'TERMS_VERSION_OUTDATED');
    await failure(
      await post('complete', { ...input, birthDate: '2000-02-30' }),
      400,
      'BAD_REQUEST',
    );
    await failure(
      await post('complete', { ...input, birthDate: '2099-01-01' }),
      400,
      'BAD_REQUEST',
    );
    expect(await client.account.count()).toBe(before);
    const response = await post('receipt', receipt(input));
    expect(await response.json()).toEqual({ status: 'missing' });
    expect(
      await client.emailRegistration.findUniqueOrThrow({
        where: { id: input.token.split('.')[1]! },
      }),
    ).toMatchObject({ accountId: null, operationId: null, bootstrapDeviceId: null });
  });
  it('suppresses concurrent case variants atomically across two real API instances', async () => {
    const second = await registrationApplication(db.url, transport);
    try {
      const email = `${randomUUID()}@Example.com`;
      const sent = transport.messages.length;
      const responses = await Promise.all([
        post('request', { email }),
        post('request', { email: email.toUpperCase() }, await second.getUrl()),
      ]);
      for (const response of responses) {
        expect(response.status).toBe(202);
        expect(await response.json()).toEqual({ status: 'accepted' });
      }
      expect(transport.messages.length).toBe(sent + 1);
      expect(
        await client.emailRegistration.count({ where: { canonical: email.toLowerCase() } }),
      ).toBe(1);
    } finally {
      await second.close();
    }
  });
  it('rejects wrong proof, another address and expired proof with the same error', async () => {
    const input = await intention();
    await failure(
      await post('complete', { ...input, token: generateOpaqueToken('e1').token }),
      400,
      'INVALID_VERIFICATION',
    );
    await failure(
      await post('complete', { ...input, email: 'another@example.com' }),
      400,
      'INVALID_VERIFICATION',
    );
    const expired = new PostgresEmailRegistration(
      client,
      transport,
      () => new Date(Date.now() - 1800001),
    );
    const email = `${randomUUID()}@example.com`;
    await expired.requestVerification(registrationRequest(email, forEmail(email)));
    await failure(
      await post('complete', {
        ...input,
        email,
        installation: forEmail(email).installation,
        token: transport.messages.at(-1)!.token,
      }),
      400,
      'INVALID_VERIFICATION',
    );
  });
  it('rejects legacy bodies and duplicates before a credential can be created', async () => {
    const input = await intention();
    const before = await client.account.count();
    await failure(
      await post('complete', {
        email: input.email,
        token: input.token,
        password: originalPassword,
      }),
      400,
      'BAD_REQUEST',
    );
    const duplicate = await fetch(`${base}${path}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input).replace('"version":1', '"version":1,"version":1'),
    });
    await failure(duplicate, 400, 'BAD_REQUEST');
    await failure(
      await post('complete', { ...input, credentialSecret: 'A'.repeat(42) + 'B' }),
      400,
      'BAD_REQUEST',
    );
    await failure(
      await post('complete', { ...input, installation: registrationInstallation().installation }),
      400,
      'INVALID_VERIFICATION',
    );
    expect(await client.account.count()).toBe(before);
  });
  it('replays a lost response after app restart without rechecking password or mutating its verifier', async () => {
    const input = await intention();
    expect((await post('complete', input)).status).toBe(200);
    const before = await client.passwordCredential.findMany();
    const second = await registrationApplication(db.url, transport);
    try {
      const replay = await post('receipt', receipt(input), await second.getUrl());
      expect(replay.status).toBe(200);
      expect(await replay.json()).toEqual({ status: 'account-created' });
      const changed = await post(
        'complete',
        { ...input, credentialSecret: randomBytes(32).toString('base64url') },
        await second.getUrl(),
      );
      expect(changed.status).toBe(409);
      expect(await client.passwordCredential.findMany()).toEqual(before);
    } finally {
      await second.close();
    }
  });
  it('serializes two concurrent completions and returns the same minimal acknowledgement', async () => {
    const input = await intention();
    const before = await client.account.count();
    const responses = await Promise.all([post('complete', input), post('complete', input)]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(await (await post('receipt', receipt(input))).json()).toEqual({
      status: 'account-created',
    });
    expect(await client.account.count()).toBe(before + 1);
  });
  it('distinguishes global SMTP unavailability from admission and hides an uncertain submission', async () => {
    transport.unavailable = true;
    // The real adapter sanitizes availability failures; mimic this trusted-port contract.
    const spy = vi
      .spyOn(transport, 'checkAvailability')
      .mockRejectedValue(new RegistrationError('DELIVERY_UNAVAILABLE'));
    try {
      await failure(
        await post('request', { email: 'Alice+HTTP@EXAMPLE.COM' }),
        503,
        'DELIVERY_UNAVAILABLE',
      );
      await failure(
        await post('request', { email: `${randomUUID()}@example.com` }),
        503,
        'DELIVERY_UNAVAILABLE',
      );
    } finally {
      spy.mockRestore();
      transport.unavailable = false;
    }
    transport.uncertain = true;
    const input = await intention();
    transport.uncertain = false;
    expect((await post('complete', input)).status).toBe(200);
  });
  it('limits requests by the actual socket source despite spoofed forwarding headers', async () => {
    const config = registrationTestConfig();
    const limited = await registrationApplication(db.url, transport, {
      ...config,
      limits: { ...config.limits, requestsPerSource: 2 },
    });
    try {
      const origin = await limited.getUrl();
      for (let index = 0; index < 3; index++) {
        const response = await fetch(`${origin}${path}/request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `192.0.2.${index}` },
          body: JSON.stringify(registrationRequest(`${randomUUID()}@example.com`)),
        });
        expect(response.status).toBe(index < 2 ? 202 : 429);
        await response.arrayBuffer();
      }
    } finally {
      await limited.close();
    }
  });
  it('limits invalid proof presentations across sources and instances, before Argon2id', async () => {
    const config = registrationTestConfig();
    const limits = new PostgresRegistrationLimits(client, {
      ...config,
      limits: { ...config.limits, attemptsPerProof: 2 },
    });
    const id = randomUUID();
    await limits.source('complete', 'source-a', id);
    await limits.source('complete', 'source-b', id);
    await expect(limits.source('complete', 'source-c', id)).rejects.toThrow('RATE_LIMITED');
  });
  it('sanitizes real PostgreSQL unavailability while keeping liveness and previous routes intact', async () => {
    await client.$executeRawUnsafe(
      'ALTER TABLE "RegistrationBudget" RENAME TO "RegistrationBudget_unavailable"',
    );
    try {
      await failure(
        await post('request', { email: `${randomUUID()}@example.com` }),
        503,
        'SERVICE_UNAVAILABLE',
      );
      expect((await fetch(`${base}/health/live`)).status).toBe(200);
      await failure(await fetch(`${base}/v1/session`), 401, 'UNAUTHORIZED');
    } finally {
      await client.$executeRawUnsafe(
        'ALTER TABLE "RegistrationBudget_unavailable" RENAME TO "RegistrationBudget"',
      );
    }
  });
  it('reports uncertain finalization without leaking driver errors and recovers the committed receipt', async () => {
    const input = await intention();
    const real = PostgresEmailRegistration.prototype.finalize;
    const spy = vi
      .spyOn(PostgresEmailRegistration.prototype, 'finalize')
      .mockImplementationOnce(async function (this: PostgresEmailRegistration, body) {
        await real.call(this, body);
        throw new RegistrationError('OUTCOME_UNKNOWN');
      });
    try {
      await failure(await post('complete', input), 503, 'OUTCOME_UNKNOWN');
    } finally {
      spy.mockRestore();
    }
    const replay = await post('receipt', receipt(input));
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ status: 'account-created' });
  });
  it('recovers a verified receipt when ordinary completion budgets are exhausted', async () => {
    const completed = await intention();
    const pending = await intention();
    expect((await post('complete', completed)).status).toBe(200);
    const config = registrationTestConfig();
    const limits = new PostgresRegistrationLimits(client, config);
    for (let count = 0; count < config.limits.hashesPerMinute - 1; count++)
      await (await limits.acquire('complete')).release();

    // Historical rows can still exist in deployments upgraded from the previous admission policy.
    const startedAt = new Date();
    const key = createHmac('sha256', config.hmacKey).update('complete-global\0').digest('hex');
    await client.registrationBudget.create({
      data: {
        key,
        startedAt,
        expiresAt: new Date(startedAt.getTime() + 60000),
        hits: config.limits.hashesPerMinute * 5,
      },
    });
    await failure(await post('complete', pending), 429, 'TOO_MANY_REQUESTS');
    const count = await client.account.count();
    await failure(
      await post('complete', { ...completed, email: pending.email }),
      400,
      'INVALID_VERIFICATION',
    );
    expect(await client.receiptBudget.count()).toBe(0);
    const replay = await post('receipt', receipt(completed));
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ status: 'account-created' });
    expect(await client.account.count()).toBe(count);
  });
  it('protects transport boundaries, methods and routing aliases on all registration routes', async () => {
    for (const action of ['request', 'prepare', 'complete', 'receipt']) {
      for (const alias of [
        `${path}/${action}/`,
        `${path.toUpperCase()}/${action}`,
        `${path}/%${action.charCodeAt(0).toString(16)}${action.slice(1)}`,
      ]) {
        expect((await fetch(`${base}${alias}`, { method: 'POST' })).status).toBe(404);
      }
      for (const method of ['GET', 'HEAD', 'OPTIONS', 'DELETE', 'PUT', 'PATCH']) {
        const response = await fetch(`${base}${path}/${action}`, { method });
        expect(response.status).toBe(405);
        expect(response.headers.get('allow')).toBe('POST');
        await response.arrayBuffer();
      }
      for (const [body, type, status, code] of [
        ['{', 'application/json', 400, 'BAD_REQUEST'],
        ['null', 'application/json', 400, 'BAD_REQUEST'],
        ['{}', 'text/plain', 415, 'UNSUPPORTED_MEDIA_TYPE'],
        ['x'.repeat(8193), 'application/json', 413, 'PAYLOAD_TOO_LARGE'],
      ] as const)
        await failure(
          await fetch(`${base}${path}/${action}`, {
            method: 'POST',
            headers: { 'Content-Type': type },
            body,
          }),
          status,
          code,
        );
      await failure(
        await fetch(`${base}${path}/${action}?token=secret`, { method: 'POST' }),
        400,
        'BAD_REQUEST',
      );
      const cors = await post(action, {});
      expect(cors.headers.get('access-control-allow-origin')).toBeNull();
    }
    for (const route of [
      '/v1/auth/registration/finalize',
      '/v1/vault',
      '/v1/devices',
      '/v1/accounts',
    ])
      expect((await fetch(`${base}${route}`, { method: 'POST' })).status).toBe(404);
  });
  it('rejects extra completion fields before any account mutation', async () => {
    const input = await intention();
    for (const key of ['accountId', 'emailVerified', 'verifier', 'deviceId']) {
      await failure(await post('complete', { ...input, [key]: 'untrusted' }), 400, 'BAD_REQUEST');
    }
    expect(
      (
        await client.emailRegistration.findUniqueOrThrow({
          where: { id: input.token.split('.')[1]! },
        })
      ).completedAt,
    ).toBeNull();
  });
  it('rolls back a real credential insertion failure and permits the same proof to retry', async () => {
    const input = await intention();
    const before = await client.account.count();
    await client.$executeRawUnsafe(
      `CREATE FUNCTION reject_http_credential() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'private database detail'; END $$`,
    );
    await client.$executeRawUnsafe(
      `CREATE TRIGGER reject_http_credential BEFORE INSERT ON "PasswordCredential" FOR EACH ROW EXECUTE FUNCTION reject_http_credential()`,
    );
    try {
      await failure(await post('complete', input), 503, 'OUTCOME_UNKNOWN');
      expect(await client.account.count()).toBe(before);
      expect(
        await client.emailIdentity.findUnique({ where: { canonical: input.email.toLowerCase() } }),
      ).toBeNull();
    } finally {
      await client.$executeRawUnsafe('DROP TRIGGER reject_http_credential ON "PasswordCredential"');
      await client.$executeRawUnsafe('DROP FUNCTION reject_http_credential()');
    }
    expect((await post('complete', input)).status).toBe(200);
  });
  it('pads unknown, pending, existing and uncertain-delivery requests to the same configured floor', async () => {
    const config = { ...registrationTestConfig(), requestFloorMs: 200 };
    const padded = await registrationApplication(db.url, transport, config);
    try {
      const origin = await padded.getUrl();
      const email = `${randomUUID()}@example.com`;
      const timings: number[] = [];
      const request = async () => {
        const start = performance.now();
        const response = await post('request', { email }, origin);
        expect(response.status).toBe(202);
        expect(await response.json()).toEqual({ status: 'accepted' });
        timings.push(performance.now() - start);
      };
      await request();
      const token = transport.messages.at(-1)!.token;
      await request();
      expect((await post('complete', await prepare(email, token, origin), origin)).status).toBe(
        200,
      );
      await request();
      transport.uncertain = true;
      const start = performance.now();
      const uncertain = await post('request', { email: `${randomUUID()}@example.com` }, origin);
      expect(uncertain.status).toBe(202);
      await uncertain.arrayBuffer();
      timings.push(performance.now() - start);
      expect(timings.every((value) => value >= 200)).toBe(true);
      // This is a local floor check, not a statistical proof of indistinguishability.
      expect(Math.max(...timings) - Math.min(...timings)).toBeLessThan(350);
    } finally {
      transport.uncertain = false;
      await padded.close();
    }
  });
});
