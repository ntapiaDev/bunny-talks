import type { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { RequestListener, Server } from 'node:http';
import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createConnection, createServer } from 'node:net';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionIssueReceiptSchema, sessionRecoveryResponseSchema } from '@bunny-talks/validation';
import type { PrismaClient } from '../../../generated/prisma/client.js';
import { loadLocalEnv } from '../../../scripts/local-env.mjs';
import { createHttpApplication } from '../../../src/application.js';
import { credentialFields } from '../../../src/auth/credential-v1.js';
import { LoginService } from '../../../src/auth/login/login.service.js';
import {
  createCredentialVerifier,
  PasswordVerifierError,
} from '../../../src/auth/password-verifier.js';
import { cleanupSessionIssuances } from '../../../src/auth/sessions/postgres-session-issuance.js';
import { databaseSessionTime } from '../../../src/auth/sessions/postgres-session-lock.js';
import { PostgresSessionRepository } from '../../../src/auth/sessions/postgres-session-repository.js';
import { SessionError } from '../../../src/auth/sessions/session-token.js';
import { VerifiedLogin } from '../../../src/auth/verified-login.js';
import { Database } from '../../../src/shared/database/database.js';
import { expectTracedRequests, safeDiagnosticOutput } from '../../support/diagnostic-output.js';
import { deviceProofFixture, issuedSessionFixture } from '../../support/issued-session-fixture.js';
import { expectKnownLengthResponse } from '../../support/known-length-response.js';
import {
  fixtureCredential,
  installationCandidates,
  loginApplication,
  loginBody,
  loginPassword,
  loginTestConfig,
  registeredLoginAccount,
} from '../../support/login-fixture.js';
import { createTestDatabase } from '../../support/postgres-test-database.js';

loadLocalEnv();
const path = '/v1/auth/login';
describe('HTTP login with real Nest, PostgreSQL 18.7 and compiled ESM', () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  let client: PrismaClient;
  let app: NestExpressApplication;
  let base: string;
  const secrets = [loginPassword];
  beforeAll(async () => {
    db = await createTestDatabase();
    client = db.createClient();
    app = await loginApplication(db.url);
    base = await app.getUrl();
  }, 30000);
  beforeEach(async () => {
    await client.loginBudget.deleteMany();
    await client.loginLease.deleteMany();
  });
  afterAll(async () => {
    await app?.close().finally(() => db?.dispose());
    if (!app) await db?.dispose();
  });
  async function post(body: unknown, origin = base, signal: AbortSignal | null = null) {
    return fetch(`${origin}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(loginBody(body)),
      signal,
    });
  }
  function trackTokens(...tokens: string[]) {
    secrets.push(...tokens, ...tokens.map((token) => token.slice(-43)));
  }
  async function readSanitizedJson(response: Response) {
    const raw = await response.text();
    expect(secrets.every((secret) => !raw.includes(secret))).toBe(true);
    return JSON.parse(raw) as unknown;
  }
  async function failure(response: Response, status: number, code: string) {
    expect(response.status).toBe(status);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await readSanitizedJson(response)).toEqual({ error: { code } });
  }
  function postCredentials(body: unknown, origin = base, signal: AbortSignal | null = null) {
    return post(
      body && typeof body === 'object' && !Array.isArray(body)
        ? { ...installationCandidates(), ...body }
        : body,
      origin,
      signal,
    );
  }
  async function success(body: object, origin = base, prepared = installationCandidates()) {
    trackTokens(prepared.installation, prepared.candidates.access, prepared.candidates.refresh);
    const response = await post({ ...body, ...prepared }, origin);
    await expectKnownLengthResponse(response);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
    const receipt = await issued(response, 201);
    expect(receipt.session.deviceState).toBe('pending');
    return { ...receipt, access: prepared.candidates.access };
  }
  function proof(role: 'i1' | 'a1' | 'f1', id: string = randomUUID()) {
    const value = `${role}.${id}.${randomBytes(32).toString('base64url')}`;
    trackTokens(value);
    return value;
  }
  function candidates() {
    const id = randomUUID();
    return { access: proof('a1', id), refresh: proof('f1', id), preparedAt: Date.now() };
  }
  function sessionPost(route: string, body: unknown, origin = base) {
    return fetch(`${origin}/v1/session/${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }
  function sessionRead(access: string, origin = base) {
    return fetch(`${origin}/v1/session`, { headers: { Authorization: `Bearer ${access}` } });
  }
  async function issued(response: Response, expectedStatus: number) {
    expect(response.status).toBe(expectedStatus);
    return sessionIssueReceiptSchema.parse(await readSanitizedJson(response));
  }

  it('commits exact issuance and rotation once across API instances and recovers after a lost response', async () => {
    const account = await registeredLoginAccount(client);
    const other = await loginApplication(db.url);
    try {
      const endpoint = await other.getUrl();
      const first = { installation: proof('i1'), candidates: candidates() };
      const login = { email: account.email, password: account.password, ...first };
      const attempts = await Promise.all([post(login), post(login, endpoint)]);
      expect(attempts.map(({ status }) => status).sort()).toEqual([201, 409]);
      // Discard the response that committed. The other API instance reads the exact receipt.
      await Promise.all(attempts.map((response) => response.arrayBuffer()));
      const recovery = await sessionPost('recover', first, endpoint);
      expect(recovery.status).toBe(200);
      const recovered = sessionRecoveryResponseSchema.parse(await readSanitizedJson(recovery));
      if (recovered.status !== 'committed') throw new Error('Expected initial receipt');
      const initial = recovered.receipt;
      expect(initial.generation).toBe(1);
      const issuedSession = await client.session.findUniqueOrThrow({
        where: { id: initial.session.sessionId },
      });
      expect(issuedSession.expiresAt.getTime() - issuedSession.createdAt.getTime()).toBe(
        30 * 60_000,
      );
      expect(initial.session.expiresAt).toBe(issuedSession.expiresAt.toISOString());
      expect(await client.device.count({ where: { accountId: account.accountId } })).toBe(1);
      expect(await client.session.count({ where: { accountId: account.accountId } })).toBe(1);
      await failure(
        await sessionPost('recover', {
          ...first,
          candidates: { ...first.candidates, refresh: proof('f1', initial.operationId) },
        }),
        401,
        'UNAUTHORIZED',
      );

      const budgetBeforeRotation = await client.loginBudget.findMany({ orderBy: { key: 'asc' } });
      const before = Date.now() - 31 * 86400_000;
      const activity = new Date(Date.now() - 600_000);
      await client.device.update({
        where: { id: initial.session.deviceId },
        data: { authorizedAt: activity },
      });
      const now = await databaseSessionTime(client);
      const expiresOutsideRenewalWindow = new Date(now.getTime() + 150_000);
      await client.session.update({
        where: { id: initial.session.sessionId },
        data: {
          createdAt: new Date(before),
          lastSeenAt: activity,
          expiresAt: expiresOutsideRenewalWindow,
        },
      });
      const previous = { refresh: first.candidates.refresh, generation: 1 };
      const a = candidates();
      const b = candidates();
      await failure(
        await sessionPost('renew', {
          installation: first.installation,
          ...previous,
          candidates: a,
        }),
        409,
        'CONFLICT',
      );
      await client.session.update({
        where: {
          id: initial.session.sessionId,
          expiresAt: expiresOutsideRenewalWindow,
          generation: 1,
        },
        data: { expiresAt: new Date(now.getTime() - 1) },
      });
      expect(
        await (
          await sessionPost('recover', {
            installation: first.installation,
            candidates: a,
            previous,
          })
        ).json(),
      ).toEqual({ status: 'missing' });
      const expired = { ...candidates(), preparedAt: Date.now() - 15 * 60_000 };
      const abandoned = { installation: first.installation, candidates: expired, previous };
      const beforeRecovery = await client.session.findUniqueOrThrow({
        where: { id: initial.session.sessionId },
      });
      const resolution = await sessionPost('recover', abandoned);
      expect(resolution.status).toBe(200);
      expect(await readSanitizedJson(resolution)).toEqual({ status: 'candidates-expired' });
      await failure(
        await sessionPost('recover', {
          ...abandoned,
          candidates: { ...candidates(), preparedAt: Date.now() + 3 * 60_000 },
        }),
        409,
        'CONFLICT',
      );
      await failure(
        await sessionPost('renew', {
          installation: first.installation,
          ...previous,
          candidates: expired,
        }),
        409,
        'CONFLICT',
      );
      expect(
        await client.session.findUniqueOrThrow({
          where: { id: initial.session.sessionId },
        }),
      ).toEqual(beforeRecovery);
      await failure(
        await sessionPost('renew', { installation: proof('i1'), ...previous, candidates: a }),
        401,
        'UNAUTHORIZED',
      );
      const beforeRotation = await databaseSessionTime(client);
      const rotated = await Promise.all([
        sessionPost('renew', { installation: first.installation, ...previous, candidates: a }),
        sessionPost(
          'renew',
          { installation: first.installation, ...previous, candidates: b },
          endpoint,
        ),
      ]);
      expect(rotated.map(({ status }) => status).sort()).toEqual([200, 401]);
      const firstWon = rotated[0]!.status === 200;
      const winning = firstWon ? a : b;
      await Promise.all(rotated.map((response) => response.arrayBuffer()));
      const retained = sessionRecoveryResponseSchema.parse(
        await readSanitizedJson(
          await sessionPost('recover', {
            installation: first.installation,
            candidates: winning,
            previous,
          }),
        ),
      );
      if (retained.status !== 'committed') throw new Error('Expected rotation receipt');
      const current = retained.receipt;
      expect(current).toMatchObject({
        generation: 2,
        session: { ...initial.session, deviceState: 'authorized', expiresAt: expect.any(String) },
      });
      const afterRotation = await databaseSessionTime(client);
      const rotationTime = Date.parse(current.session.expiresAt) - 30 * 60_000;
      expect(rotationTime).toBeGreaterThanOrEqual(beforeRotation.getTime());
      expect(rotationTime).toBeLessThanOrEqual(afterRotation.getTime());
      const passive = await sessionRead(winning.access);
      expect(passive.status).toBe(200);
      expect(await readSanitizedJson(passive)).toEqual({
        ...current.session,
        credentialRevision: '1',
        credentialDescriptor: account.descriptor,
      });
      expect(
        await client.session.findUniqueOrThrow({ where: { id: current.session.sessionId } }),
      ).toMatchObject({ lastSeenAt: activity, expiresAt: new Date(current.session.expiresAt) });
      await failure(await sessionRead(first.candidates.access), 401, 'UNAUTHORIZED');
      expect(await readSanitizedJson(await sessionPost('recover', abandoned))).toEqual({
        status: 'superseded',
      });
      expect(await (await sessionPost('recover', first)).json()).toEqual({ status: 'superseded' });

      const active = await client.session.findUniqueOrThrow({
        where: { id: current.session.sessionId },
      });
      await client.session.update({
        where: { id: active.id },
        data: { refreshHash: randomBytes(32) },
      });
      await failure(
        await sessionPost('recover', {
          installation: first.installation,
          candidates: winning,
          previous,
        }),
        401,
        'UNAUTHORIZED',
      );
      await client.session.update({
        where: { id: active.id },
        data: { refreshHash: active.refreshHash },
      });

      const oldLogout = {
        installation: first.installation,
        ...previous,
        operationId: randomUUID(),
      };
      await failure(await sessionPost('logout', oldLogout), 401, 'UNAUTHORIZED');
      expect(
        (await client.device.findUniqueOrThrow({ where: { id: current.session.deviceId } }))
          .revokedAt,
      ).toBeNull();

      const logout = {
        installation: first.installation,
        refresh: winning.refresh,
        generation: 2,
        operationId: randomUUID(),
      };
      expect(await (await sessionPost('logout-receipt', logout)).json()).toEqual({
        status: 'missing',
      });
      const commit = await sessionPost('logout', logout);
      expect(commit.status).toBe(200);
      await commit.arrayBuffer();
      expect(await (await sessionPost('logout-receipt', logout, endpoint)).json()).toEqual({
        status: 'committed',
      });
      await failure(await sessionRead(winning.access), 401, 'UNAUTHORIZED');
      expect(await client.loginBudget.findMany({ orderBy: { key: 'asc' } })).toEqual(
        budgetBeforeRotation,
      );
      await failure(await post({ ...login, candidates: candidates() }), 401, 'UNAUTHORIZED');
      expect(
        (await client.device.findUniqueOrThrow({ where: { id: current.session.deviceId } }))
          .revokedAt,
      ).not.toBeNull();
      expect(
        await client.sessionIssuance.count({ where: { sessionId: current.session.sessionId } }),
      ).toBe(1);
      expect(await client.loginLease.count()).toBe(0);
      expect(await client.reauthenticationKdfLease.count()).toBe(0);
    } finally {
      await other.close();
    }
  });

  it('rolls back initial issuance when the exact receipt cannot be written and only reissues explicitly', async () => {
    const account = await registeredLoginAccount(client);
    const prepared = { installation: proof('i1'), candidates: candidates() };
    const input = { email: account.email, password: account.password, ...prepared };
    await client.$executeRaw`CREATE FUNCTION refuse_session_receipt() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'fixture failure before session commit'; END $$`;
    await client.$executeRaw`CREATE TRIGGER refuse_session_receipt AFTER INSERT ON "Session"
      FOR EACH ROW EXECUTE FUNCTION refuse_session_receipt()`;
    try {
      await failure(await post(input), 503, 'OUTCOME_UNKNOWN');
    } finally {
      await client.$executeRaw`DROP TRIGGER refuse_session_receipt ON "Session"`;
      await client.$executeRaw`DROP FUNCTION refuse_session_receipt()`;
    }
    expect(await (await sessionPost('recover', prepared)).json()).toEqual({ status: 'missing' });
    expect(await client.device.count({ where: { accountId: account.accountId } })).toBe(0);
    expect(await client.session.count({ where: { accountId: account.accountId } })).toBe(0);
    const initial = await issued(await post(input), 201);
    expect(initial.generation).toBe(1);
    expect(await client.session.count({ where: { accountId: account.accountId } })).toBe(1);
  });

  it('keeps the logical id on recognized login and reauthenticates after individual inactivity', async () => {
    const account = await registeredLoginAccount(client);
    const body = { email: account.email, password: account.password, installation: proof('i1') };
    const initial = await issued(await post({ ...body, candidates: candidates() }), 201);
    const secondInstallation = proof('i1');
    const secondCandidates = candidates();
    const second = await issued(
      await post({
        ...body,
        installation: secondInstallation,
        candidates: secondCandidates,
      }),
      201,
    );
    const sessionId = initial.session.sessionId;
    await client.device.update({
      where: { id: initial.session.deviceId },
      data: { authorizedAt: new Date() },
    });
    await client.device.createMany({
      data: Array.from({ length: 7 }, () => ({
        accountId: account.accountId,
        id: randomUUID(),
        ...deviceProofFixture(new Date(Date.now() + 60_000)),
      })),
    });
    await failure(
      await post({
        ...body,
        installation: proof('i1'),
        candidates: candidates(),
      }),
      429,
      'TOO_MANY_REQUESTS',
    );
    const next = candidates();
    const recognized = await issued(await post({ ...body, candidates: next }), 201);
    expect(recognized).toMatchObject({
      generation: 2,
      session: { sessionId, deviceId: initial.session.deviceId, deviceState: 'authorized' },
    });
    const otherAccount = await registeredLoginAccount(client);
    await failure(
      await post({
        email: otherAccount.email,
        password: otherAccount.password,
        installation: body.installation,
        candidates: candidates(),
      }),
      401,
      'UNAUTHORIZED',
    );
    expect(await client.device.count({ where: { accountId: otherAccount.accountId } })).toBe(0);

    const now = new Date();
    const boundary = new Date(now.getTime() - 30 * 86400_000);
    await client.session.update({
      where: { id: sessionId },
      data: {
        createdAt: boundary,
        lastSeenAt: boundary,
        expiresAt: new Date(now.getTime() + 60_000),
      },
    });
    const sameClockBefore = new PostgresSessionRepository(
      client,
      () => new Date(now.getTime() - 1),
    );
    expect((await sameClockBefore.read(next.access)).id).toBe(sessionId);
    const sameClockAt = new PostgresSessionRepository(client, () => now);
    await expect(sameClockAt.read(next.access)).rejects.toThrow('INVALID_SESSION');
    await failure(
      await sessionPost('renew', {
        installation: body.installation,
        refresh: next.refresh,
        generation: 2,
        candidates: candidates(),
      }),
      401,
      'UNAUTHORIZED',
    );
    expect(
      (await client.session.findUniqueOrThrow({ where: { id: second.session.sessionId } }))
        .revokedAt,
    ).toBeNull();
    const unaffected = await sessionRead(secondCandidates.access);
    expect(unaffected.status).toBe(200);
    await unaffected.arrayBuffer();
    const fresh = await issued(await post({ ...body, candidates: candidates() }), 201);
    expect(fresh.generation).toBe(1);
    expect(fresh.session.sessionId).not.toBe(sessionId);
    expect(fresh.session.deviceId).toBe(initial.session.deviceId);

    await client.account.update({
      where: { id: account.accountId },
      data: { authenticationEpoch: { increment: 1 } },
    });
    await failure(await sessionRead(secondCandidates.access), 401, 'UNAUTHORIZED');
    expect(
      await (
        await sessionPost('recover', {
          installation: secondInstallation,
          candidates: secondCandidates,
        })
      ).json(),
    ).toEqual({ status: 'superseded' });
  });
  it.each(['revocation', 'inactivity'] as const)(
    'checks %s again when a rotation waits for the account lock',
    async (transition) => {
      const account = await registeredLoginAccount(client);
      const installation = proof('i1');
      const original = candidates();
      const login = await issued(
        await post({
          email: account.email,
          password: account.password,
          installation,
          candidates: original,
        }),
        201,
      );
      const { sessionId, deviceId } = login.session;
      await client.device.update({ where: { id: deviceId }, data: { authorizedAt: new Date() } });
      await client.session.update({
        where: { id: sessionId },
        data: {
          createdAt: new Date(Date.now() - 31 * 86400_000),
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
      let release!: () => void;
      let reached!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const ready = new Promise<void>((resolve) => {
        reached = resolve;
      });
      const terminal = client.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Account" WHERE id = ${account.accountId} FOR UPDATE`;
        if (transition === 'revocation') {
          await tx.device.update({ where: { id: deviceId }, data: { revokedAt: new Date() } });
        } else {
          await tx.session.update({
            where: { id: sessionId },
            data: {
              lastSeenAt: new Date(Date.now() - 30 * 86400_000),
            },
          });
        }
        reached();
        await gate;
      });
      await Promise.race([ready, terminal]);
      const candidate = candidates();
      const rotating = sessionPost('renew', {
        installation,
        refresh: original.refresh,
        generation: 1,
        candidates: candidate,
      });
      try {
        let waiting = false;
        for (let attempt = 0; attempt < 40 && !waiting; attempt++) {
          const [row] = await client.$queryRaw<{ waiting: boolean }[]>`
            SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = 'bunny-talks-http'
              AND wait_event_type = 'Lock' AND query LIKE '%"authenticationEpoch" FROM "Account"%') AS waiting
          `;
          waiting = row!.waiting;
          if (!waiting) await delay(10);
        }
        expect(waiting).toBe(true);
      } finally {
        release();
        await terminal;
      }
      await failure(await rotating, 401, 'UNAUTHORIZED');
      const ended = await sessionPost('recover', {
        installation,
        previous: { refresh: original.refresh, generation: 1 },
        candidates: { ...candidate, preparedAt: Date.now() - 15 * 60_000 },
      });
      expect(ended.status).toBe(200);
      expect(await readSanitizedJson(ended)).toEqual({ status: 'superseded' });
      expect(await client.sessionIssuance.count({ where: { sessionId } })).toBe(0);
      expect(await client.session.findUniqueOrThrow({ where: { id: sessionId } })).toMatchObject({
        generation: 1,
        accessOperationId: login.operationId,
      });
      await failure(await sessionRead(original.access), 401, 'UNAUTHORIZED');
    },
  );

  it('recovers the exact current generation after several days and refuses an altered operation', async () => {
    const account = await registeredLoginAccount(client);
    const prepared = { installation: proof('i1'), candidates: candidates() };
    const credentials = { email: account.email, password: account.password };
    const issuedReceipt = await issued(await post({ ...credentials, ...prepared }), 201);
    const past = new Date(Date.now() - 3 * 86400_000);
    await client.device.update({
      where: { id: issuedReceipt.session.deviceId },
      data: { authorizedAt: past },
    });
    const stored = await client.session.update({
      where: { id: issuedReceipt.session.sessionId },
      data: {
        createdAt: past,
        lastSeenAt: past,
        accessPreparedAt: past,
        expiresAt: new Date(past.getTime() + 600_000),
      },
    });
    // Model an expired technical receipt left by the former layout.
    await client.sessionIssuance.create({
      data: {
        id: issuedReceipt.operationId,
        accountId: account.accountId,
        sessionId: stored.id,
        deviceId: stored.deviceId,
        generation: 1,
        accessHash: stored.tokenHash!,
        refreshHash: stored.refreshHash!,
        preparedAt: past,
        expiresAt: new Date(past.getTime() + 86400_000),
      },
    });
    await client.$transaction(cleanupSessionIssuances);
    expect(await client.sessionIssuance.count({ where: { id: issuedReceipt.operationId } })).toBe(
      0,
    );
    prepared.candidates.preparedAt = past.getTime();
    const recovered = await sessionPost('recover', prepared);
    expect(recovered.status).toBe(200);
    expect(await recovered.json()).toMatchObject({
      status: 'committed',
      receipt: {
        operationId: issuedReceipt.operationId,
        generation: 1,
        session: { expiresAt: stored.expiresAt.toISOString() },
      },
    });
    const justBeforeExpiry = new PostgresSessionRepository(
      client,
      () => new Date(stored.expiresAt.getTime() - 1),
    );
    expect((await justBeforeExpiry.read(prepared.candidates.access)).expiresAt).toEqual(
      stored.expiresAt,
    );
    const atExpiry = new PostgresSessionRepository(client, () => stored.expiresAt);
    await expect(atExpiry.read(prepared.candidates.access)).rejects.toThrow('INVALID_SESSION');
    await failure(
      await sessionPost('recover', {
        ...prepared,
        candidates: { ...prepared.candidates, preparedAt: prepared.candidates.preparedAt - 1 },
      }),
      401,
      'UNAUTHORIZED',
    );
    expect(await client.session.count({ where: { accountId: account.accountId } })).toBe(1);
  });

  it('restarts an expired pending installation only on explicit password verification', async () => {
    const account = await registeredLoginAccount(client);
    const credentials = {
      email: account.email,
      password: account.password,
      installation: proof('i1'),
    };
    const first = candidates();
    const previous = await issued(await post({ ...credentials, candidates: first }), 201);
    await client.device.update({
      where: { id: previous.session.deviceId },
      data: { pendingUntil: new Date(0) },
    });
    await failure(await sessionRead(first.access), 401, 'UNAUTHORIZED');
    await failure(
      await post({ ...credentials, password: 'wrong', candidates: candidates() }),
      401,
      'UNAUTHORIZED',
    );
    const next = await issued(await post({ ...credentials, candidates: candidates() }), 201);
    expect(next.session).toMatchObject({
      deviceId: previous.session.deviceId,
      deviceState: 'pending',
    });
    expect(next.session.sessionId).not.toBe(previous.session.sessionId);
    expect(await client.device.count({ where: { accountId: account.accountId } })).toBe(1);
    expect(
      await (
        await sessionPost('recover', { installation: credentials.installation, candidates: first })
      ).json(),
    ).toEqual({ status: 'superseded' });
  });

  it('rejects legacy credentials and session tokens without creating a session', async () => {
    const account = await registeredLoginAccount(client);
    await failure(
      await post({ email: account.email, password: account.password }),
      400,
      'BAD_REQUEST',
    );
    expect(await client.session.count({ where: { accountId: account.accountId } })).toBe(0);
    for (const prefix of ['s1', 's2'])
      await failure(
        await sessionRead(installationCandidates().candidates.access.replace(/^a1/, prefix)),
        401,
        'UNAUTHORIZED',
      );
  });
  it('preserves UTF-8 exactly and never authorizes/reuses existing devices or publishes a vault', async () => {
    const account = await registeredLoginAccount(client);
    const old = await issuedSessionFixture(client, account.accountId);
    await client.device.update({
      where: { id: old.session.deviceId },
      data: { authorizedAt: new Date(), revokedAt: new Date() },
    });
    const trusted = await issuedSessionFixture(client, account.accountId);
    await client.device.update({
      where: { id: trusted.session.deviceId },
      data: { authorizedAt: new Date() },
    });
    for (const password of [
      account.password.trim(),
      account.password.normalize('NFC'),
      account.password.toLowerCase(),
    ])
      await failure(await postCredentials({ email: account.email, password }), 401, 'UNAUTHORIZED');
    const result = await success({ email: account.email, password: account.password });
    expect([old.session.deviceId, trusted.session.deviceId]).not.toContain(result.session.deviceId);
    expect(
      (await client.device.findUniqueOrThrow({ where: { id: old.session.deviceId } })).revokedAt,
    ).not.toBeNull();
    expect(
      (await client.device.findUniqueOrThrow({ where: { id: trusted.session.deviceId } }))
        .authorizedAt,
    ).not.toBeNull();
    expect(await client.vaultState.count()).toBe(0);
    expect(await client.vaultPublication.count()).toBe(0);
    expect(await client.vaultOperation.count()).toBe(0);
    expect(await client.reauthenticationGrant.count()).toBe(0);
    for (const route of ['/v1/vault', '/v1/devices', '/v1/auth/bootstrap'])
      expect(
        (
          await fetch(`${base}${route}`, {
            headers: { Authorization: `Bearer ${result.access}` },
          })
        ).status,
      ).toBe(404);
  });
  it('uses identical errors for wrong, unknown, absent, malformed credentials and a missing verified identity', async () => {
    const account = await registeredLoginAccount(client);
    await failure(
      await postCredentials({ email: account.email, password: 'wrong' }),
      401,
      'UNAUTHORIZED',
    );
    await failure(
      await postCredentials({
        email: 'unknown@example.com',
        password: 'public dummy login verifier v1',
      }),
      401,
      'UNAUTHORIZED',
    );
    await client.passwordCredential.delete({ where: { accountId: account.accountId } });
    await failure(await postCredentials(account), 400, 'BAD_REQUEST'); // accountId is never admitted by transport.
    const input = { email: account.email, password: account.password };
    await failure(await postCredentials(input), 401, 'UNAUTHORIZED');
    await client.passwordCredential.create({
      data: {
        accountId: account.accountId,
        verifier: 'unusable',
        ...credentialFields(account.descriptor),
      },
    });
    await failure(await postCredentials(input), 401, 'UNAUTHORIZED');
    await client.emailIdentity.delete({ where: { accountId: account.accountId } });
    await failure(await postCredentials(input), 401, 'UNAUTHORIZED');
    expect(await client.session.count({ where: { accountId: account.accountId } })).toBe(0);
  });
  it('samples error timing without claiming statistical indistinguishability', async () => {
    const account = await registeredLoginAccount(client);
    const measured = await loginApplication(db.url, { ...loginTestConfig(), requestsPerSource: 3 });
    try {
      const origin = await measured.getUrl();
      const timings: Record<string, number> = {};
      const sample = async (label: string, email: string, status: number) => {
        const start = performance.now();
        await failure(
          await postCredentials({ email, password: 'wrong password' }, origin),
          status,
          status === 429 ? 'TOO_MANY_REQUESTS' : 'UNAUTHORIZED',
        );
        timings[label] = Math.round(performance.now() - start);
      };
      await sample('wrongPasswordMs', account.email, 401);
      await sample('unknownEmailMs', 'timing-unknown@example.com', 401);
      await client.passwordCredential.delete({ where: { accountId: account.accountId } });
      await sample('missingCredentialMs', account.email, 401);
      await sample('rateLimitedMs', 'timing-unknown@example.com', 429);
      // Timings are diagnostic samples only, with no brittle performance/security threshold.
      console.info('Login timing sample (ms):', JSON.stringify(timings));
    } finally {
      await measured.close();
    }
  });
  it('accepts derived credentials from a short historical-form password without applying creation policy on login', async () => {
    const account = await registeredLoginAccount(client);
    const verifier = await createCredentialVerifier(fixtureCredential('x', account.descriptor));
    await client.passwordCredential.update({
      where: { accountId: account.accountId },
      data: { verifier, revision: { increment: 1 } },
    });
    await success({ email: account.email, password: 'x' });
  });
  it.each([
    {},
    [],
    { email: 'é@example.com', password: 'x' },
    { email: 3, password: 'x' },
    { email: 'a@example.com', password: null },
    { email: 'a@example.com', password: '\ud800' },
    { email: 'a@example.com', password: '😀'.repeat(257) },
  ])('rejects invalid bodies %#', async (body) => {
    await failure(await postCredentials(body), 400, 'BAD_REQUEST');
  });
  it.each([
    'accountId',
    'deviceId',
    'sessionId',
    'authorizedAt',
    'emailVerified',
    'credentialRevision',
    'sessionToken',
    'credential',
    'verified',
    'verifier',
  ])('refuses client-controlled %s', async (field) => {
    await failure(
      await postCredentials({ email: 'a@example.com', password: 'x', [field]: randomUUID() }),
      400,
      'BAD_REQUEST',
    );
  });
  it('rejects aliases, queries, HEAD and disallowed methods under the existing sensitive route policy', async () => {
    for (const alias of [`${path}/`, path.toUpperCase(), '/v1/auth/%6cogin']) {
      const response = await fetch(`${base}${alias}`, { method: 'POST' });
      expect(response.status).toBe(404);
      await expectKnownLengthResponse(response);
    }
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'DELETE', 'PUT', 'PATCH']) {
      const response = await fetch(`${base}${path}`, { method });
      expect(response.status).toBe(405);
      expect(response.headers.get('allow')).toBe('POST');
      await response.arrayBuffer();
    }
    await failure(
      await fetch(`${base}${path}?password=private`, { method: 'POST' }),
      400,
      'BAD_REQUEST',
    );
    for (const [body, type, status, code] of [
      ['{', 'application/json', 400, 'BAD_REQUEST'],
      ['null', 'application/json', 400, 'BAD_REQUEST'],
      ['{}', 'text/plain', 415, 'UNSUPPORTED_MEDIA_TYPE'],
      ['x'.repeat(8193), 'application/json', 413, 'PAYLOAD_TOO_LARGE'],
    ] as const)
      await failure(
        await fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': type }, body }),
        status,
        code,
      );
    expect((await postCredentials({})).headers.get('access-control-allow-origin')).toBeNull();
  });
  it('is disabled independently of previous routes', async () => {
    const disabled = await createHttpApplication({
      databaseUrl: db.url,
      host: '127.0.0.1',
      port: 0,
      mode: 'test',
    });
    try {
      await disabled.listen(0, '127.0.0.1');
      const origin = await disabled.getUrl();
      await failure(
        await postCredentials({ email: 'a@example.com', password: 'x' }, origin),
        503,
        'SERVICE_UNAVAILABLE',
      );
      expect((await fetch(`${origin}/health/live`)).status).toBe(200);
      await failure(await fetch(`${origin}/v1/session`), 401, 'UNAUTHORIZED');
      await failure(
        await fetch(`${origin}/v1/auth/registration/request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'a@example.com', installationCommitment: 'A'.repeat(43) }),
        }),
        503,
        'SERVICE_UNAVAILABLE',
      );
    } finally {
      await disabled.close();
    }
  });
  it('enforces source quotas using the socket despite spoofed forwarding headers', async () => {
    const limited = await loginApplication(db.url, { ...loginTestConfig(), requestsPerSource: 1 });
    try {
      const origin = await limited.getUrl();
      for (let i = 0; i < 2; i++) {
        const response = await fetch(`${origin}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `192.0.2.${i}` },
          body: JSON.stringify(
            loginBody({
              email: `${i}@example.com`,
              password: 'x',
              ...installationCandidates(),
            }),
          ),
        });
        await failure(
          response,
          i === 0 ? 401 : 429,
          i === 0 ? 'UNAUTHORIZED' : 'TOO_MANY_REQUESTS',
        );
      }
    } finally {
      await limited.close();
    }
  });
  it('applies canonical email quotas to absent accounts too, across two live instances', async () => {
    const config = { ...loginTestConfig(), requestsPerEmail: 1 };
    const first = await loginApplication(db.url, config);
    const second = await loginApplication(db.url, config);
    try {
      const responses = await Promise.all([
        postCredentials({ email: 'Unknown@Example.com', password: 'x' }, await first.getUrl()),
        postCredentials({ email: 'UNKNOWN@EXAMPLE.COM', password: 'x' }, await second.getUrl()),
      ]);
      expect(responses.map((r) => r.status).sort()).toEqual([401, 429]);
      await Promise.all(responses.map((r) => r.arrayBuffer()));
    } finally {
      await first.close();
      await second.close();
    }
  });
  it('uses the trusted proxy peer and preserves work for a second source across two API instances', async () => {
    const config = {
      databaseUrl: db.url,
      host: '127.0.0.1',
      port: 0,
      mode: 'test',
      login: {
        ...loginTestConfig(),
        requestsPerSource: 1,
        hashesPerWindow: 2,
      },
      provenance: { mode: 'proxy', peers: ['127.0.0.1'] },
    } as const;
    const first = await createHttpApplication(config);
    const second = await createHttpApplication(config);
    try {
      await first.listen(0, config.host);
      await second.listen(0, config.host);
      const api = [await first.getUrl(), await second.getUrl()];
      let dispatch = 0;
      const proxy = createHttpServer((incoming, response) => {
        const upstream = httpRequest(
          api[dispatch++ % api.length]! + path,
          {
            method: 'POST',
            localAddress: config.host,
            headers: {
              'content-type': 'application/json',
              'x-bunny-client-ip': incoming.socket.remoteAddress!,
            },
          },
          (result) => {
            response.writeHead(result.statusCode!);
            result.pipe(response);
          },
        );
        upstream.on('error', () => response.destroy());
        incoming.pipe(upstream);
      });
      const publicHost = '127.0.0.2';
      proxy.listen(0, publicHost);
      await once(proxy, 'listening');
      try {
        const publicPort = (proxy.address() as AddressInfo).port;
        const origin = `http://${publicHost}:${publicPort}`;
        const privatePort = api
          .map((url) => Number(new URL(url).port))
          .find((port) => port !== publicPort)!;
        const socket = createConnection({ host: publicHost, port: privatePort });
        try {
          await expect(once(socket, 'connect')).rejects.toMatchObject({ code: 'ECONNREFUSED' });
        } finally {
          socket.destroy();
        }
        function loginAt(
          target: string,
          localAddress: string,
          input: unknown,
          headers: Record<string, string | string[]> = {},
        ) {
          return new Promise<number>((resolve, reject) => {
            const outgoing = httpRequest(
              target + path,
              {
                method: 'POST',
                headers: { 'content-type': 'application/json', ...headers },
                localAddress,
              },
              (incoming) => {
                incoming.on('end', () => resolve(incoming.statusCode!));
                incoming.on('error', reject);
                incoming.resume();
              },
            );
            outgoing.on('error', reject);
            outgoing.end(
              JSON.stringify(loginBody({ ...installationCandidates(), ...(input as object) })),
            );
          });
        }
        const input = { email: 'unknown@example.com', password: 'synthetic input' };
        expect(await loginAt(api[0]!, config.host, input)).toBe(400);
        expect(
          await loginAt(api[0]!, '127.0.0.2', input, { 'x-bunny-client-ip': '192.0.2.1' }),
        ).toBe(400);
        expect(
          await loginAt(api[0]!, config.host, input, {
            'x-bunny-client-ip': ['192.0.2.1', '192.0.2.2'],
          }),
        ).toBe(400);
        expect(await loginAt(origin, config.host, input)).toBe(401);
        const refused = await Promise.all([
          loginAt(origin, config.host, input, { 'x-bunny-client-ip': '192.0.2.1' }),
          loginAt(origin, config.host, input, { forwarded: 'for=192.0.2.2' }),
        ]);
        expect(refused).toEqual([429, 429]);
        for (let attempt = 0; attempt < config.login.requestsGlobally; attempt++)
          expect(await loginAt(origin, config.host, input)).toBe(429);
        const account = await registeredLoginAccount(client);
        expect(
          await loginAt(origin, '127.0.0.2', { email: account.email, password: account.password }),
        ).toBe(201);
        expect(await client.session.count({ where: { accountId: account.accountId } })).toBe(1);
        expect(await client.loginLease.count()).toBe(0);
      } finally {
        proxy.closeAllConnections();
        await new Promise<void>((resolve) => proxy.close(() => resolve()));
      }
    } finally {
      await first.close();
      await second.close();
    }
  }, 20000);
  it('keeps processing slots occupied after the clients disconnect until PostgreSQL work settles', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const database = app.get(Database).client;
    let active = 0;
    let settled = 0;
    const spy = vi.spyOn(LoginService.prototype, 'login').mockImplementation(async () => {
      try {
        await database.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT 1`;
          active++;
          await gate;
        });
        throw new PasswordVerifierError('BUSY');
      } finally {
        settled++;
      }
    });
    let disconnected = 0;
    const server = app.getHttpServer() as Server;
    const observe: RequestListener = (_request, response) => {
      response.once('close', () => {
        if (!response.writableFinished) disconnected++;
      });
    };
    server.on('request', observe);
    const abort = new AbortController();
    const input = { email: 'capacity@example.com', password: 'synthetic input' };
    const pending = Promise.allSettled(
      Array.from({ length: 8 }, () => postCredentials(input, base, abort.signal)),
    );
    try {
      await vi.waitFor(() => expect(active).toBe(8));
      abort.abort();
      await pending;
      await vi.waitFor(() => expect(disconnected).toBe(8));
      await failure(await postCredentials(input), 503, 'SERVICE_UNAVAILABLE');
      expect(spy).toHaveBeenCalledTimes(8);
      expect(settled).toBe(0);
    } finally {
      try {
        abort.abort();
        release();
        await pending;
        await vi.waitFor(() => expect(settled).toBe(spy.mock.calls.length));
      } finally {
        server.off('request', observe);
        spy.mockRestore();
      }
    }
    await failure(await postCredentials(input), 401, 'UNAUTHORIZED');
  });
  it('creates distinct sessions in two live API instances', async () => {
    const account = await registeredLoginAccount(client);
    const second = await loginApplication(db.url);
    try {
      const input = { email: account.email, password: account.password };
      const results = await Promise.all([success(input), success(input, await second.getUrl())]);
      expect(results[0]!.session.deviceId).not.toBe(results[1]!.session.deviceId);
    } finally {
      await second.close();
    }
  });
  it.each(['BUSY', 'CRYPTO_UNAVAILABLE'] as const)(
    'sanitizes native %s independently of identity existence',
    async (code) => {
      const account = await registeredLoginAccount(client);
      const spy = vi
        .spyOn(VerifiedLogin, 'verify')
        .mockRejectedValue(new PasswordVerifierError(code));
      try {
        for (const email of [account.email, 'unknown@example.com'])
          await failure(
            await postCredentials({ email, password: loginPassword }),
            503,
            'SERVICE_UNAVAILABLE',
          );
      } finally {
        spy.mockRestore();
      }
      expect(await client.loginLease.count()).toBe(0);
    },
  );
  it('sanitizes database failure with no dependency on account existence', async () => {
    await client.$executeRawUnsafe('ALTER TABLE "LoginBudget" RENAME TO "LoginBudget_unavailable"');
    try {
      await failure(
        await postCredentials({ email: 'unknown@example.com', password: 'x' }),
        503,
        'SERVICE_UNAVAILABLE',
      );
    } finally {
      await client.$executeRawUnsafe(
        'ALTER TABLE "LoginBudget_unavailable" RENAME TO "LoginBudget"',
      );
    }
    await failure(
      await postCredentials({ email: 'unknown@example.com', password: 'x' }),
      401,
      'UNAUTHORIZED',
    );
  });
  it('reports an unknown commit outcome and resumes the same operation on a second API', async () => {
    const account = await registeredLoginAccount(client);
    const prepared = installationCandidates();
    const input = { email: account.email, password: account.password, ...prepared };
    const original = PostgresSessionRepository.prototype.createAfterLogin;
    const spy = vi
      .spyOn(PostgresSessionRepository.prototype, 'createAfterLogin')
      .mockImplementationOnce(async function (this: PostgresSessionRepository, ...args) {
        await original.apply(this, args);
        throw new SessionError('OUTCOME_UNKNOWN');
      });
    try {
      await failure(await post(input), 503, 'OUTCOME_UNKNOWN');
    } finally {
      spy.mockRestore();
    }
    const other = await loginApplication(db.url);
    try {
      const recovered = await sessionPost('recover', prepared, await other.getUrl());
      expect(await recovered.json()).toMatchObject({
        status: 'committed',
        receipt: { operationId: prepared.candidates.access.split('.')[1], generation: 1 },
      });
      expect(await client.session.count({ where: { accountId: account.accountId } })).toBe(1);
    } finally {
      await other.close();
    }
  });
  it('executes login through the compiled ESM server, logs safely and closes on SIGTERM', async () => {
    const account = await registeredLoginAccount(client);
    const probe = createServer();
    probe.listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const port = (probe.address() as AddressInfo).port;
    await new Promise<void>((resolve, reject) =>
      probe.close((error) => (error ? reject(error) : resolve())),
    );
    const child = spawn(process.execPath, ['scripts/server.mjs'], {
      env: {
        ...process.env,
        API_LOG_LEVEL: 'TRACE',
        DATABASE_URL: db.url,
        NODE_ENV: 'test',
        API_HOST: '127.0.0.1',
        API_PORT: String(port),
        REGISTRATION_ENABLED: 'false',
        LOGIN_ENABLED: 'true',
        LOGIN_HMAC_KEY: 'c'.repeat(64),
        VAULT_BOOTSTRAP_ENABLED: 'false',
        NODE_EXTRA_CA_CERTS: undefined,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    const exited = once(child, 'close');
    try {
      const origin = `http://127.0.0.1:${port}`;
      let ready = false;
      for (let i = 0; i < 150 && child.exitCode === null; i++) {
        try {
          const response = await fetch(`${origin}/health/live`);
          ready = response.status === 200;
          await response.arrayBuffer();
          if (ready) break;
        } catch {
          /* Await child startup. */
        }
        await delay(20);
      }
      expect(ready).toBe(true);
      const prepared = installationCandidates();
      const { access } = await success(
        { email: account.email, password: account.password },
        origin,
        prepared,
      );
      expect(
        (
          await fetch(`${origin}/v1/session`, {
            headers: { Authorization: `Bearer ${access}` },
          })
        ).status,
      ).toBe(200);
      child.kill('SIGTERM');
      await Promise.race([
        exited,
        delay(4000).then(() => {
          throw new Error('compiled login server did not stop');
        }),
      ]);
      const { verifier } = await client.passwordCredential.findUniqueOrThrow({
        where: { accountId: account.accountId },
      });
      expect(verifier).toMatch(/^\$argon2id\$/);
      const tokens = [
        prepared.installation,
        prepared.candidates.access,
        prepared.candidates.refresh,
      ];
      const rows = safeDiagnosticOutput(stdout + stderr, [
        account.email,
        account.password,
        account.credentialSecret,
        account.accountId,
        verifier,
        'c'.repeat(64),
        ...tokens,
        ...tokens.map((token) => token.slice(-43)),
      ]);
      expectTracedRequests(rows, 'login', [201]);
      expectTracedRequests(rows, 'session', [200]);
      await expect(fetch(`${origin}/health/live`)).rejects.toThrow();
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
        await exited;
      }
    }
  }, 15000);
  it('closes the shared pool once and leaves none of its backend connections', async () => {
    const isolated = await loginApplication(db.url);
    const owner = isolated.get(Database);
    const disconnect = vi.spyOn(owner.client, '$disconnect');
    // Occupy every pool slot concurrently to identify only this application's backend PIDs.
    const rows = await Promise.all(
      Array.from(
        { length: 8 },
        () =>
          owner.client.$queryRaw<
            { pid: number }[]
          >`SELECT pg_backend_pid() AS pid, pg_sleep(0.1)::text`,
      ),
    ).finally(() => isolated.close());
    const pids = [...new Set(rows.flatMap((r) => r.map((v) => v.pid)))];
    expect(disconnect).toHaveBeenCalledOnce();
    await expect
      .poll(
        () => client.$queryRaw`SELECT pid FROM pg_stat_activity WHERE pid = ANY(${pids}::int[])`,
        { timeout: 2000 },
      )
      .toHaveLength(0);
  });
});
