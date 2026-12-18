import { Buffer } from 'node:buffer';
import { createSecretKey, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InitialVaultPublication } from '@bunny-talks/contracts';
import type { Prisma, PrismaClient } from '../../../../generated/prisma/client.js';
import { loadLocalEnv } from '../../../../scripts/local-env.mjs';
import { PostgresLoginCredentials } from '../../../../src/auth/login/postgres-login-credentials.js';
import { PostgresLoginLimits } from '../../../../src/auth/login/postgres-login-limits.js';
import * as passwords from '../../../../src/auth/password-verifier.js';
import { withSessionAccountLock } from '../../../../src/auth/sessions/postgres-session-lock.js';
import { PostgresSessionRepository } from '../../../../src/auth/sessions/postgres-session-repository.js';
import { VerifiedLogin } from '../../../../src/auth/verified-login.js';
import { canStartFirstDeviceBootstrap } from '../../../../src/vault/bootstrap/bootstrap-eligibility.js';
import { PostgresInitialDeviceBootstrap } from '../../../../src/vault/bootstrap/postgres-initial-device-bootstrap.js';
import { PostgresVaultRepository } from '../../../../src/vault/postgres-vault-repository.js';
import { publicationDigest } from '../../../../src/vault/publication-digest.js';
import { issuedSessionFixture } from '../../../support/issued-session-fixture.js';
import {
  fixtureCredential,
  installationCandidates,
  loginTestConfig,
  registeredLoginAccount,
} from '../../../support/login-fixture.js';
import { createTestDatabase } from '../../../support/postgres-test-database.js';

loadLocalEnv();
const vector = JSON.parse(
  readFileSync(
    new URL(
      '../../../../../../packages/crypto/backup/tests/fixtures/account-vault-v1.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as { publication: string; context: { vaultId: string } };
const key = createSecretKey(randomBytes(32));
const keys = {
  activeKeyId: 'test-bootstrap',
  getKey: (id: string) => (id === 'test-bootstrap' ? key : undefined),
};
const password = 'bootstrap-test-password';
const authorities = new Map<
  string,
  {
    descriptor: Awaited<ReturnType<typeof registeredLoginAccount>>['descriptor'];
    installation: string;
    originSessionId: string;
    credentialSecret: string;
  }
>();
const encode = (value: string) => Buffer.from(value).toString('base64url');
const digest = (value: string) => publicationDigest(Buffer.from(value));
function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// Structural fixtures do not claim a valid MAC, decryption or possession of an E2EE identity.
function publication(account: string, generation = 1) {
  const v = JSON.parse(vector.publication) as {
    header: { account: string };
    manifest: { generation: number };
    passwordEnvelope: string;
    recoveryEnvelope: string;
  };
  v.header.account = account;
  v.manifest.generation = generation;
  for (const name of ['passwordEnvelope', 'recoveryEnvelope'] as const) {
    const e = JSON.parse(v[name]) as {
      header: { account: string; revision: number; salt: string };
    };
    e.header.account = account;
    if (name === 'passwordEnvelope') {
      e.header.revision = generation;
      e.header.salt = authorities.get(account)?.descriptor.salt ?? e.header.salt;
    }
    v[name] = JSON.stringify(e);
  }
  return JSON.stringify(v);
}

/** Injection wraps a real transaction; only activation transactions are intercepted. */
function intercept(
  client: PrismaClient,
  accountId: string,
  afterWork: (tx: Prisma.TransactionClient) => Promise<void>,
  afterCommit?: () => void,
): PrismaClient {
  return new Proxy(client, {
    get(target, property, receiver) {
      if (property === '$transaction')
        return async <T>(
          work: (tx: Prisma.TransactionClient) => Promise<T>,
          options: { isolationLevel: 'ReadCommitted'; maxWait: number; timeout: number },
        ) => {
          let activated = false;
          const result = await target.$transaction(async (tx) => {
            const value = await work(tx);
            activated = (await tx.initialBootstrapOperation.count({ where: { accountId } })) > 0;
            if (activated) await afterWork(tx);
            return value;
          }, options);
          if (activated) afterCommit?.();
          return result;
        };
      return Reflect.get(target, property, receiver);
    },
  });
}

describe('first-device bootstrap on real PostgreSQL 18.7', () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  let client: PrismaClient;
  let vault: PostgresVaultRepository;
  let sessions: PostgresSessionRepository;
  let service: PostgresInitialDeviceBootstrap;
  let verifier: string;
  const activeBody = (request: InitialVaultPublication, candidateDigest: string, value: string) => {
    const authority = authorities.get(request.account)!;
    return {
      ...authority,
      request,
      candidateDigest,
      credentialSecret: value === password ? authority.credentialSecret : fixtureCredential(value),
    };
  };
  const receiptBody = (request: InitialVaultPublication, candidateDigest: string) => {
    const authority = authorities.get(request.account)!;
    return {
      installation: authority.installation,
      originSessionId: authority.originSessionId,
      request,
      candidateDigest,
    };
  };
  let now = Date.now();
  const clock = () => new Date(now);
  beforeAll(async () => {
    db = await createTestDatabase();
    client = db.createClient();
    vault = new PostgresVaultRepository(keys);
    sessions = new PostgresSessionRepository(client, clock);
    service = new PostgresInitialDeviceBootstrap(client, vault, clock);
    verifier = await passwords.createCredentialVerifier(fixtureCredential(password));
  }, 30_000);
  afterAll(async () => {
    await db?.dispose();
  });
  beforeEach(async () => {
    now = Date.now();
    authorities.clear();
    await client.loginBudget.deleteMany();
  });

  async function issue(owner: Awaited<ReturnType<typeof registeredLoginAccount>>) {
    const credential = await new PostgresLoginCredentials(client).find(owner.email.toLowerCase());
    const verified = await VerifiedLogin.verify(
      owner.credentialSecret,
      owner.descriptor,
      credential,
    );
    if (!verified) throw new Error('Invalid bootstrap test fixture');
    const lease = await new PostgresLoginLimits(client, loginTestConfig()).acquire();
    const prepared = installationCandidates();
    prepared.candidates.preparedAt = now;
    try {
      const result = await sessions.createAfterLogin(verified, lease.id, {
        ...prepared,
        installation: owner.installation,
      });
      return {
        session: { id: result.session.sessionId, deviceId: result.session.deviceId },
        token: prepared.candidates.access,
      };
    } finally {
      await lease.release();
    }
  }

  async function fixture() {
    const owner = await registeredLoginAccount(client, true, clock());
    const account = owner.accountId;
    const session = await issue(owner);
    authorities.set(account, {
      descriptor: owner.descriptor,
      installation: owner.installation,
      originSessionId: session.session.id,
      credentialSecret: owner.credentialSecret,
    });
    const text = publication(account);
    const request: InitialVaultPublication = {
      transportVersion: 1,
      account,
      vaultId: vector.context.vaultId,
      operationId: randomUUID(),
      expectedStorageRevision: null,
      expectedCredentialRevision: '1',
      publicationBase64Url: encode(text),
    };
    return {
      account,
      owner,
      session,
      text,
      request,
      digest: digest(text),
      activate: () => service.activate(session.token, activeBody(request, digest(text), password)),
      recover: () => service.recoverReceipt(session.token, receiptBody(request, digest(text))),
    };
  }
  async function snapshot(accountId: string) {
    return {
      registration: await client.emailRegistration.findUnique({
        where: { accountId },
        select: { bootstrapSessionId: true },
      }),
      vault: await client.vaultState.findUnique({ where: { accountId } }),
      publications: await client.vaultPublication.findMany({
        where: { accountId },
        orderBy: { id: 'asc' },
      }),
      receipts: await client.vaultOperation.findMany({
        where: { accountId },
        orderBy: { operationId: 'asc' },
      }),
      bindings: await client.initialBootstrapOperation.findMany({
        where: { accountId },
        orderBy: { operationId: 'asc' },
      }),
      devices: await client.device.findMany({ where: { accountId }, orderBy: { id: 'asc' } }),
      sessions: await client.session.findMany({ where: { accountId }, orderBy: { id: 'asc' } }),
      credential: await client.passwordCredential.findUnique({ where: { accountId } }),
    };
  }
  async function waitForLock(name: string) {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      const rows = await db.admin.$queryRaw<
        { waiting: boolean }[]
      >`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name = ${name} AND wait_event_type = 'Lock') AS waiting`;
      if (rows[0]?.waiting) return;
      await delay(5);
    }
    throw new Error('Expected PostgreSQL lock wait was not observed');
  }

  it('activates a verified new account atomically, preserving exact bytes and all sessions', async () => {
    const f = await fixture();
    const other = await issuedSessionFixture(client, f.account, clock());
    const before = await snapshot(f.account);
    expect(before.registration?.bootstrapSessionId).toBeNull();
    expect((await sessions.read(f.session.token)).deviceState).toBe('pending');
    const eligible = (deviceId: string) =>
      canStartFirstDeviceBootstrap(client, { accountId: f.account, deviceId });
    await expect(eligible(f.session.session.deviceId)).resolves.toBe(true);
    await expect(eligible((await sessions.read(other.token)).deviceId)).resolves.toBe(false);
    const result = await f.activate();
    expect(result).toMatchObject({
      status: 'committed',
      cas: { storageRevision: '1', credentialRevision: '1' },
      publicationDigest: f.digest,
    });
    const after = await snapshot(f.account);
    expect(after.registration?.bootstrapSessionId).toBe(f.session.session.id);
    expect(after.sessions).toEqual(before.sessions);
    expect(after.credential).toEqual(before.credential);
    expect(after.publications).toHaveLength(1);
    expect(Buffer.from(after.publications[0]!.bytes)).toEqual(Buffer.from(f.text));
    expect(after.bindings).toEqual([
      {
        accountId: f.account,
        operationId: f.request.operationId,
        deviceId: f.session.session.deviceId,
        originSessionId: f.session.session.id,
      },
    ]);
    expect(after.receipts[0]!.status).toBe('COMMITTED');
    expect((await sessions.read(f.session.token)).deviceState).toBe('authorized');
    await expect(eligible(f.session.session.deviceId)).resolves.toBe(false);
    expect((await sessions.read(other.token)).deviceState).toBe('pending');
    expect(after.vault?.activePublicationId).toBe(after.publications[0]!.id);
  });

  it.each(['unverified', 'future-verification', 'missing-verifier', 'wrong-password'] as const)(
    'rejects %s without any mutation',
    async (kind) => {
      const f = await fixture();
      if (kind === 'unverified')
        await client.emailIdentity.delete({ where: { accountId: f.account } });
      if (kind === 'future-verification')
        await client.emailIdentity.update({
          where: { accountId: f.account },
          data: { verifiedAt: new Date(now + 1) },
        });
      if (kind === 'missing-verifier')
        await client.passwordCredential.delete({ where: { accountId: f.account } });
      const before = await snapshot(f.account);
      await expect(
        service.activate(
          f.session.token,
          activeBody(f.request, f.digest, kind === 'wrong-password' ? 'wrong' : password),
        ),
      ).rejects.toMatchObject({
        code: 'INVALID_AUTHENTICATION',
        message: 'INVALID_AUTHENTICATION',
      });
      expect(await snapshot(f.account)).toEqual(before);
    },
  );

  it.each([
    'absent',
    'unknown',
    'wrong-secret',
    'expired',
    'idle',
    'session-revoked',
    'device-revoked',
  ] as const)('rejects a %s session before authorization', async (kind) => {
    const f = await fixture();
    let token: unknown = f.session.token;
    if (kind === 'absent') token = undefined;
    if (kind === 'unknown') token = installationCandidates().candidates.access;
    if (kind === 'wrong-secret')
      token = f.session.token.slice(0, 40) + randomBytes(32).toString('base64url');
    if (kind === 'expired')
      await client.session.update({
        where: { id: f.session.session.id },
        data: { expiresAt: new Date(now + 1) },
      });
    if (kind === 'expired') now++;
    if (kind === 'idle') now += 7 * 86400000;
    if (kind === 'session-revoked')
      await client.session.update({
        where: { id: f.session.session.id },
        data: { revokedAt: clock() },
      });
    if (kind === 'device-revoked')
      await sessions.revokeDevicesAfterAuthorization(f.account, [f.session.session.deviceId]);
    const before = await snapshot(f.account);
    for (const work of [
      () => service.activate(token, activeBody(f.request, f.digest, password)),
      () => service.recoverReceipt(token, receiptBody(f.request, f.digest)),
    ]) {
      await expect(work()).rejects.toMatchObject({
        code: 'INVALID_SESSION',
        message: 'INVALID_SESSION',
      });
    }
    expect(await snapshot(f.account)).toEqual(before);
  });

  it('sanitizes a native Argon2id failure without receipts or authorization', async () => {
    const f = await fixture();
    const before = await snapshot(f.account);
    const mock = vi
      .spyOn(passwords, 'verifyCredentialSecret')
      .mockRejectedValueOnce(new passwords.PasswordVerifierError('CRYPTO_UNAVAILABLE'));
    try {
      await expect(f.activate()).rejects.toMatchObject({
        code: 'CRYPTO_UNAVAILABLE',
        message: 'CRYPTO_UNAVAILABLE',
      });
    } finally {
      mock.mockRestore();
    }
    expect(await snapshot(f.account)).toEqual(before);
  });

  it.each([
    'revision',
    'verifier',
    'session',
    'device',
    'email',
    'installation-proof',
    'reset',
    'stale-password-check',
  ] as const)('revalidates %s changed during the real KDF outside a transaction', async (kind) => {
    const f = await fixture();
    const entered = gate();
    const release = gate();
    const original = passwords.verifyCredentialSecret;
    const mock = vi
      .spyOn(passwords, 'verifyCredentialSecret')
      .mockImplementationOnce(async (p, v) => {
        const valid = await original(p, v);
        entered.resolve();
        await release.promise;
        return valid;
      });
    const attempt = f.activate();
    const outcome = expect(attempt).rejects.toThrow();
    try {
      await entered.promise;
      // A separate connection acquires the same account lock while the KDF is suspended.
      const replacement =
        kind === 'verifier'
          ? await passwords.createCredentialVerifier(fixtureCredential(password))
          : verifier;
      await db.createClient().$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Account" WHERE "id" = ${f.account} FOR UPDATE`;
        if (kind === 'revision')
          await tx.passwordCredential.update({
            where: { accountId: f.account },
            data: { revision: 2 },
          });
        if (kind === 'verifier')
          await tx.passwordCredential.update({
            where: { accountId: f.account },
            data: { verifier: replacement },
          });
        if (kind === 'session')
          await tx.session.update({
            where: { id: f.session.session.id },
            data: { revokedAt: clock() },
          });
        if (kind === 'device')
          await tx.device.update({
            where: { id: f.session.session.deviceId },
            data: { revokedAt: clock() },
          });
        if (kind === 'email') await tx.emailIdentity.delete({ where: { accountId: f.account } });
        if (kind === 'installation-proof')
          await tx.device.update({
            where: { id: f.session.session.deviceId },
            data: { installationHash: randomBytes(32) },
          });
        if (kind === 'reset')
          await tx.account.update({
            where: { id: f.account },
            data: { authenticationEpoch: { increment: 1 } },
          });
      });
      if (kind === 'stale-password-check') now += 300000;
      const before = await snapshot(f.account);
      release.resolve();
      await outcome;
      expect(await snapshot(f.account)).toEqual(before);
    } finally {
      release.resolve();
      mock.mockRestore();
    }
  });

  it.each(['password proof', 'session'] as const)(
    'rolls back the publication and receipt if the %s expires before activation',
    async (expiring) => {
      const f = await fixture();
      const { expiresAt } = await client.session.findUniqueOrThrow({
        where: { id: f.session.session.id },
        select: { expiresAt: true },
      });
      const sessionDeadline = expiresAt.getTime();
      if (expiring === 'session') now = sessionDeadline - 60_000;
      const proofDeadline = now + 300_000;
      const deadline = expiring === 'session' ? sessionDeadline : proofDeadline;
      expect(deadline).toBeLessThan(expiring === 'session' ? proofDeadline : sessionDeadline);
      const before = await snapshot(f.account);
      const execute = vault.executeInTransaction.bind(vault);
      const trigger = vi
        .spyOn(vault, 'executeInTransaction')
        .mockImplementationOnce(async (...args) => {
          const result = await execute(...args);
          expect(result.status).toBe('committed');
          now = deadline;
          return result;
        });
      try {
        await expect(f.activate()).rejects.toThrow('INVALID_AUTHENTICATION');
        expect(trigger).toHaveBeenCalledOnce();
        expect(await snapshot(f.account)).toEqual(before);
      } finally {
        trigger.mockRestore();
      }
    },
  );

  it.each(['malformed', 'digest', 'context', 'account', 'revision-format'] as const)(
    'rejects invalid candidate %s without a durable receipt',
    async (kind) => {
      const f = await fixture();
      const request = { ...f.request };
      let candidateDigest = f.digest;
      if (kind === 'malformed') {
        request.publicationBase64Url = encode('{}');
        candidateDigest = digest('{}');
      }
      if (kind === 'digest') candidateDigest = randomBytes(32).toString('base64url');
      if (kind === 'context') request.vaultId = randomBytes(16).toString('base64url');
      if (kind === 'account') request.account = randomUUID();
      if (kind === 'revision-format') request.expectedCredentialRevision = '01';
      const before = await snapshot(f.account);
      await expect(
        service.activate(f.session.token, {
          ...activeBody(f.request, candidateDigest, password),
          request,
        }),
      ).rejects.toThrow();
      expect(await snapshot(f.account)).toEqual(before);
    },
  );

  it.each(['credential-revision', 'crypto-revision'] as const)(
    'persists a %s business rejection and allows a correctly prepared new attempt',
    async (kind) => {
      const f = await fixture();
      const text = kind === 'crypto-revision' ? publication(f.account, 2) : f.text;
      const request = {
        ...f.request,
        expectedCredentialRevision: kind === 'credential-revision' ? '2' : '1',
        publicationBase64Url: encode(text),
      };
      const result = await service.activate(
        f.session.token,
        activeBody(request, digest(text), password),
      );
      expect(result).toMatchObject({
        status: 'rejected',
        code: kind === 'credential-revision' ? 'VERSION_CONFLICT' : 'INVALID_TRANSITION',
      });
      const before = await snapshot(f.account);
      expect(before.vault).toBeNull();
      expect(before.publications).toHaveLength(0);
      expect(before.devices[0]!.authorizedAt).toBeNull();
      expect(before.bindings).toHaveLength(1);
      expect(before.registration?.bootstrapSessionId).toBe(f.session.session.id);
      expect(
        await service.recoverReceipt(f.session.token, receiptBody(request, digest(text))),
      ).toEqual(result);
      expect(
        await service.activate(f.session.token, activeBody(request, digest(text), password)),
      ).toEqual(result);
      expect(await snapshot(f.account)).toEqual(before);
      const next = { ...f.request, operationId: randomUUID() };
      expect(
        await service.activate(f.session.token, activeBody(next, f.digest, password)),
      ).toMatchObject({
        status: 'committed',
      });
      expect(
        await service.recoverReceipt(f.session.token, receiptBody(request, digest(text))),
      ).toEqual(result);
    },
  );

  it('recovers the exact committed receipt after lost response and client recreation without writes or KDF', async () => {
    const f = await fixture();
    const result = await f.activate();
    const before = await snapshot(f.account);
    const recreated = db.createClient();
    const recovering = new PostgresInitialDeviceBootstrap(
      recreated,
      new PostgresVaultRepository(keys),
      clock,
    );
    const mock = vi.spyOn(passwords, 'verifyCredentialSecret');
    try {
      expect(
        await recovering.recoverReceipt(f.session.token, receiptBody(f.request, f.digest)),
      ).toEqual(result);
      expect(mock).not.toHaveBeenCalled();
    } finally {
      mock.mockRestore();
    }
    expect(await snapshot(f.account)).toEqual(before);
    expect(await f.activate()).toEqual(result);
    expect(await snapshot(f.account)).toEqual(before);
  });

  it('uses current authentication for recovery after password change and session renewal on the same device', async () => {
    const f = await fixture();
    const result = await f.activate();
    await client.passwordCredential.update({
      where: { accountId: f.account },
      data: { revision: 2 },
    });
    await client.session.update({
      where: { id: f.session.session.id },
      data: { revokedAt: clock() },
    });
    const renewed = await issue(f.owner);
    await expect(f.recover()).rejects.toThrow('INVALID_SESSION');
    expect(await service.recoverReceipt(renewed.token, receiptBody(f.request, f.digest))).toEqual(
      result,
    );
  });

  it('anchors a fresh first attempt after login replaces a logical session', async () => {
    const f = await fixture();
    const device = await client.device.findUniqueOrThrow({
      where: { id: f.session.session.deviceId },
    });
    now = device.pendingUntil!.getTime();
    const replacement = await issue(f.owner);
    expect(replacement.session.deviceId).toBe(f.session.session.deviceId);
    expect(replacement.session.id).not.toBe(f.session.session.id);
    const before = await snapshot(f.account);
    expect(before.bindings).toHaveLength(0);
    expect(before.registration?.bootstrapSessionId).toBeNull();
    const request = { ...f.request, operationId: randomUUID() };
    await expect(
      service.activate(replacement.token, {
        ...activeBody(request, f.digest, password),
        originSessionId: replacement.session.id,
      }),
    ).resolves.toMatchObject({ status: 'committed' });
    const after = await snapshot(f.account);
    expect(after.registration?.bootstrapSessionId).toBe(replacement.session.id);
    expect(after.bindings).toMatchObject([
      { operationId: request.operationId, originSessionId: replacement.session.id },
    ]);
  });

  it('fences an in-flight emission when login replaces its session before commit', async () => {
    const f = await fixture();
    const entered = gate();
    const release = gate();
    const verify = passwords.verifyCredentialSecret;
    const spy = vi
      .spyOn(passwords, 'verifyCredentialSecret')
      .mockImplementationOnce(async (...args) => {
        const verified = await verify(...args);
        entered.resolve();
        await release.promise;
        return verified;
      });
    const old = f.activate();
    const denied = expect(old).rejects.toThrow('INVALID_SESSION');
    try {
      await entered.promise;
      expect(await f.recover()).toMatchObject({ status: 'unknown' });
      expect((await snapshot(f.account)).registration?.bootstrapSessionId).toBeNull();
      const device = await client.device.findUniqueOrThrow({
        where: { id: f.session.session.deviceId },
      });
      now = device.pendingUntil!.getTime();
      const replacement = await issue(f.owner);
      const competing = new PostgresInitialDeviceBootstrap(db.createClient(), vault, clock);
      const fresh = { ...f.request, operationId: randomUUID() };
      await expect(
        competing.activate(replacement.token, {
          ...activeBody(fresh, f.digest, password),
          originSessionId: replacement.session.id,
        }),
      ).resolves.toMatchObject({ status: 'committed' });
      release.resolve();
      await denied;
      const after = await snapshot(f.account);
      expect(after.receipts).toMatchObject([{ operationId: fresh.operationId }]);
      expect(after.bindings).toMatchObject([
        { operationId: fresh.operationId, originSessionId: replacement.session.id },
      ]);
      expect(after.registration?.bootstrapSessionId).toBe(replacement.session.id);
    } finally {
      release.resolve();
      await old.catch(() => undefined);
      spy.mockRestore();
    }
  });

  it('retains the origin of a durable rejection across replacement sessions', async () => {
    const f = await fixture();
    const rejected = { ...f.request, expectedCredentialRevision: '2' };
    const result = await service.activate(
      f.session.token,
      activeBody(rejected, f.digest, password),
    );
    expect(result).toMatchObject({ status: 'rejected' });
    await client.session.update({
      where: { id: f.session.session.id },
      data: { revokedAt: clock() },
    });
    const replacement = await issue(f.owner);
    const before = await snapshot(f.account);
    expect(before.registration?.bootstrapSessionId).toBe(f.session.session.id);
    const lookup = {
      request: rejected,
      candidateDigest: f.digest,
      originSessionId: f.session.session.id,
      installation: f.owner.installation,
    };
    await expect(service.recoverReceipt(replacement.token, lookup)).resolves.toEqual(result);
    const wrongProof = lookup.installation.slice(0, 40) + randomBytes(32).toString('base64url');
    await expect(
      service.recoverReceipt(replacement.token, { ...lookup, installation: wrongProof }),
    ).rejects.toThrow('INVALID_AUTHENTICATION');
    await expect(
      service.recoverReceipt(replacement.token, {
        ...lookup,
        originSessionId: replacement.session.id,
      }),
    ).rejects.toThrow('INVALID_AUTHENTICATION');
    await expect(
      service.activate(replacement.token, {
        ...activeBody(f.request, f.digest, password),
        originSessionId: replacement.session.id,
      }),
    ).rejects.toThrow('INVALID_AUTHENTICATION');
    expect(await snapshot(f.account)).toEqual(before);
  });

  it('never creates an absent receipt through the recovery path, before or after activation', async () => {
    const f = await fixture();
    for (const active of [false, true]) {
      if (active) await f.activate();
      const before = await snapshot(f.account);
      expect(
        await service.recoverReceipt(
          f.session.token,
          receiptBody({ ...f.request, operationId: randomUUID() }, f.digest),
        ),
      ).toEqual({ transportVersion: 1, status: 'unknown' });
      expect(await snapshot(f.account)).toEqual(before);
    }
  });

  it('requires identical request identity and bytes, and cannot restart with a new operation', async () => {
    const f = await fixture();
    await f.activate();
    const before = await snapshot(f.account);
    for (const changed of [
      { request: { ...f.request, expectedCredentialRevision: '2' }, digest: f.digest },
      {
        request: { ...f.request, publicationBase64Url: encode(publication(f.account, 2)) },
        digest: digest(publication(f.account, 2)),
      },
    ]) {
      expect(
        await service.recoverReceipt(f.session.token, receiptBody(changed.request, changed.digest)),
      ).toMatchObject({ status: 'rejected', code: 'IDEMPOTENCY_MISMATCH' });
      expect(
        await service.activate(
          f.session.token,
          activeBody(changed.request, changed.digest, password),
        ),
      ).toMatchObject({ status: 'rejected', code: 'IDEMPOTENCY_MISMATCH' });
    }
    await expect(
      service.activate(
        f.session.token,
        activeBody({ ...f.request, operationId: randomUUID() }, f.digest, password),
      ),
    ).rejects.toThrow('NOT_ELIGIBLE');
    expect(await snapshot(f.account)).toEqual(before);
  });

  it.each([false, true])(
    'prevents receipt appropriation by another device (committed=%s)',
    async (committed) => {
      const f = await fixture();
      if (!committed) f.request = { ...f.request, expectedCredentialRevision: '2' };
      await service.activate(f.session.token, activeBody(f.request, f.digest, password));
      const { installation } = installationCandidates();
      const other = await issue({ ...f.owner, installation });
      const before = await snapshot(f.account);
      await expect(
        service.recoverReceipt(other.token, receiptBody(f.request, f.digest)),
      ).rejects.toThrow('INVALID_AUTHENTICATION');
      await expect(
        service.activate(other.token, activeBody(f.request, f.digest, password)),
      ).rejects.toThrow('INVALID_AUTHENTICATION');
      expect(await snapshot(f.account)).toEqual(before);
    },
  );

  it('refuses rebootstrap after all devices are revoked and a new pending device logs in', async () => {
    const f = await fixture();
    await f.activate();
    await sessions.revokeDevicesAfterAuthorization(f.account, [f.session.session.deviceId]);
    const next = await issuedSessionFixture(client, f.account, clock());
    const before = await snapshot(f.account);
    await expect(f.recover()).rejects.toThrow('INVALID_SESSION');
    await expect(f.activate()).rejects.toThrow('INVALID_SESSION');
    await expect(
      service.activate(
        next.token,
        activeBody({ ...f.request, operationId: randomUUID() }, f.digest, password),
      ),
    ).rejects.toThrow('INVALID_AUTHENTICATION');
    expect((await sessions.read(next.token)).deviceState).toBe('pending');
    expect(await snapshot(f.account)).toEqual(before);
  });

  it.each([
    'vault',
    'publication-history',
    'success-receipt',
    'authorized-device',
    'revoked-authorized-device',
  ] as const)('fails closed on historical %s without an identifiable bootstrap', async (kind) => {
    const f = await fixture();
    if (['vault', 'publication-history', 'success-receipt'].includes(kind)) {
      const operation = vault.prepareInitialPublication(f.request, f.digest, {
        deviceId: f.session.session.deviceId,
        sessionId: f.session.session.id,
      });
      await withSessionAccountLock(client, f.account, (tx) =>
        vault.executeInTransaction(tx, operation),
      );
      if (kind !== 'vault') await client.vaultState.delete({ where: { accountId: f.account } });
      if (kind === 'success-receipt')
        await client.vaultPublication.deleteMany({ where: { accountId: f.account } });
    } else {
      await client.device.update({
        where: { id: f.session.session.deviceId },
        data: { authorizedAt: clock() },
      });
      if (kind === 'revoked-authorized-device') {
        await sessions.revokeDevicesAfterAuthorization(f.account, [f.session.session.deviceId]);
        f.session = await issuedSessionFixture(client, f.account, clock());
      }
    }
    const before = await snapshot(f.account);
    const error = kind.startsWith('revoked-') ? 'INVALID_AUTHENTICATION' : 'HISTORICAL_STATE';
    await expect(
      service.activate(
        f.session.token,
        activeBody({ ...f.request, operationId: randomUUID() }, f.digest, password),
      ),
    ).rejects.toThrow(error);
    if (kind === 'vault') await expect(f.recover()).rejects.toThrow('HISTORICAL_STATE');
    expect(await snapshot(f.account)).toEqual(before);
  });

  it.each([
    'different-operation',
    'same-operation-different-bytes',
    'same-device-exact-replay',
    'same-device-different-bytes',
  ] as const)('serializes real competing activations: %s', async (kind) => {
    const f = await fixture();
    const entered = gate();
    const release = gate();
    const first = new PostgresInitialDeviceBootstrap(
      intercept(db.createClient(), f.account, async () => {
        entered.resolve();
        await release.promise;
      }),
      vault,
      clock,
    );
    const name = `bootstrap-race-${randomUUID()}`;
    const competing = new PostgresInitialDeviceBootstrap(db.createClient(name), vault, clock);
    const secondText = kind.endsWith('different-bytes') ? publication(f.account, 2) : f.text;
    const secondRequest = {
      ...f.request,
      operationId: kind === 'different-operation' ? randomUUID() : f.request.operationId,
      publicationBase64Url: encode(secondText),
    };
    const firstKdf = gate();
    const secondKdf = gate();
    const releaseFirstKdf = gate();
    const releaseSecondKdf = gate();
    const original = passwords.verifyCredentialSecret;
    const mock = vi
      .spyOn(passwords, 'verifyCredentialSecret')
      .mockImplementationOnce(async (p, v) => {
        const valid = await original(p, v);
        firstKdf.resolve();
        await releaseFirstKdf.promise;
        return valid;
      })
      .mockImplementationOnce(async (p, v) => {
        const valid = await original(p, v);
        secondKdf.resolve();
        await releaseSecondKdf.promise;
        return valid;
      });
    const a = first.activate(f.session.token, activeBody(f.request, f.digest, password));
    let settled:
      | Promise<{ value: Awaited<ReturnType<typeof competing.activate>> | null; error: unknown }>
      | undefined;
    try {
      await firstKdf.promise;
      const b = competing.activate(
        f.session.token,
        activeBody(secondRequest, digest(secondText), password),
      );
      settled = b.then(
        (value) => ({ value, error: null }),
        (error: unknown) => ({ value: null, error }),
      );
      await secondKdf.promise;
      // Both requests have completed real Argon2id before either activation transaction starts.
      releaseFirstKdf.resolve();
      await entered.promise;
      releaseSecondKdf.resolve();
      await waitForLock(name);
      release.resolve();
      const result = await a;
      const second = await settled;
      expect(result.status).toBe('committed');
      if (kind === 'same-device-exact-replay') expect(second.value).toEqual(result);
      else if (kind.endsWith('different-bytes'))
        expect(second.value).toMatchObject({ status: 'rejected', code: 'IDEMPOTENCY_MISMATCH' });
      else
        expect(second.error).toMatchObject({
          code: 'NOT_ELIGIBLE',
        });
      const after = await snapshot(f.account);
      expect(after.publications).toHaveLength(1);
      expect(after.bindings).toHaveLength(1);
      expect(after.devices.filter((d) => d.authorizedAt !== null)).toHaveLength(1);
      // Discard the original response and recover the first success.
      expect(await f.recover()).toEqual(result);
    } finally {
      releaseFirstKdf.resolve();
      releaseSecondKdf.resolve();
      release.resolve();
      await a.catch(() => undefined);
      await settled;
      mock.mockRestore();
    }
  });

  it('classifies two candidates with the same operation on the same device without replacing the first', async () => {
    const f = await fixture();
    await f.activate();
    const before = await snapshot(f.account);
    expect(
      await service.activate(
        f.session.token,
        activeBody(
          { ...f.request, publicationBase64Url: encode(publication(f.account, 2)) },
          digest(publication(f.account, 2)),
          password,
        ),
      ),
    ).toMatchObject({ status: 'rejected', code: 'IDEMPOTENCY_MISMATCH' });
    expect(await snapshot(f.account)).toEqual(before);
  });

  it.each(['before-commit', 'after-commit'] as const)(
    'handles injected %s failure without assuming rollback',
    async (kind) => {
      const f = await fixture();
      const before = await snapshot(f.account);
      const fail = () => {
        throw new Error(`${password}:private-fixture-failure`);
      };
      const broken = intercept(
        db.createClient(),
        f.account,
        async () => {
          if (kind === 'before-commit') fail();
        },
        kind === 'after-commit' ? fail : undefined,
      );
      const interrupted = new PostgresInitialDeviceBootstrap(broken, vault, clock);
      await expect(
        interrupted.activate(f.session.token, activeBody(f.request, f.digest, password)),
      ).rejects.toMatchObject({ code: 'OUTCOME_UNKNOWN', message: 'OUTCOME_UNKNOWN' });
      if (kind === 'before-commit') {
        expect(await snapshot(f.account)).toEqual(before);
        expect(await f.recover()).toMatchObject({ status: 'unknown' });
        expect(await f.activate()).toMatchObject({ status: 'committed' });
      } else {
        const after = await snapshot(f.account);
        expect(after.vault).not.toBeNull();
        expect(after.registration?.bootstrapSessionId).toBe(f.session.session.id);
        expect(after.devices[0]!.authorizedAt).not.toBeNull();
        expect(await f.recover()).toMatchObject({ status: 'committed' });
        expect(await f.activate()).toMatchObject({ status: 'committed' });
        expect(await snapshot(f.account)).toEqual(after);
      }
    },
  );

  it('retains immutable device bindings and receipts without credentials or tokens', async () => {
    const f = await fixture();
    expect(await f.activate()).toMatchObject({ status: 'committed' });
    const other = await issuedSessionFixture(client, f.account, clock());
    const account = f.account;
    const operationId = f.request.operationId;
    const before = await snapshot(account);
    expect(before).toMatchObject({
      bindings: [
        {
          accountId: account,
          operationId,
          deviceId: f.session.session.deviceId,
          originSessionId: f.session.session.id,
        },
      ],
      receipts: [
        {
          accountId: account,
          operationId,
          status: 'COMMITTED',
          publicationDigest: Uint8Array.from(Buffer.from(f.digest, 'base64url')),
          fingerprintKeyId: keys.activeKeyId,
        },
      ],
    });
    const refuses = (code: string, message: string) => ({
      code: 'P2010',
      meta: {
        driverAdapterError: {
          cause: { originalCode: code, originalMessage: expect.stringContaining(message) },
        },
      },
    });
    await expect(client.$executeRaw`
      UPDATE "InitialBootstrapOperation" SET "deviceId" = ${other.session.deviceId}::uuid
      WHERE "accountId" = ${account} AND "operationId" = ${operationId}::uuid
    `).rejects.toMatchObject(refuses('23514', 'immutable bootstrap binding'));
    await expect(client.$executeRaw`
      DELETE FROM "InitialBootstrapOperation"
      WHERE "accountId" = ${account} AND "operationId" = ${operationId}::uuid
    `).rejects.toMatchObject(refuses('23514', 'immutable bootstrap binding'));
    await expect(client.$executeRaw`
      DELETE FROM "VaultOperation" WHERE "accountId" = ${account} AND "operationId" = ${operationId}::uuid
    `).rejects.toMatchObject(refuses('23001', 'Bootstrap_operation_fkey'));
    await expect(client.$executeRaw`
      UPDATE "VaultOperation" SET "fingerprintKeyId" = 'substituted'
      WHERE "accountId" = ${account} AND "operationId" = ${operationId}::uuid
    `).rejects.toMatchObject(refuses('23514', 'immutable bootstrap receipt'));
    expect(await snapshot(account)).toEqual(before);
    const serialized = JSON.stringify(
      { receipts: before.receipts, bindings: before.bindings },
      (_key, value: unknown) => (typeof value === 'bigint' ? value.toString() : value),
    );
    expect(before.credential?.verifier).toMatch(/^\$argon2id\$/);
    for (const secret of [
      f.owner.credentialSecret,
      f.owner.installation,
      f.session.token,
      before.credential!.verifier,
    ])
      expect(serialized).not.toContain(secret);
  });

  it('rejects a session from another verified account and registration-style identifiers', async () => {
    const f = await fixture();
    const other = await fixture();
    const before = await snapshot(f.account);
    for (const token of [
      f.account,
      f.session.session.deviceId,
      { status: 'account-created', accountId: f.account },
    ]) {
      await expect(
        service.activate(token, activeBody(f.request, f.digest, password)),
      ).rejects.toThrow('INVALID_SESSION');
    }
    await expect(
      service.activate(other.session.token, activeBody(f.request, f.digest, password)),
    ).rejects.toThrow('INVALID_AUTHENTICATION');
    await expect(
      service.recoverReceipt(other.session.token, receiptBody(f.request, f.digest)),
    ).rejects.toThrow('INVALID_SESSION');
    expect(await snapshot(f.account)).toEqual(before);
  });

  it('preserves the irreversible success independently of active vault and device flags', async () => {
    const f = await fixture();
    const result = await f.activate();
    // Simulate maintenance losing mutable state, without deleting immutable history.
    await client.vaultState.delete({ where: { accountId: f.account } });
    await client.vaultPublication.deleteMany({ where: { accountId: f.account } });
    await client.device.update({
      where: { id: f.session.session.deviceId },
      data: { authorizedAt: null },
    });
    const before = await snapshot(f.account);
    expect(await f.recover()).toEqual(result);
    expect(await f.activate()).toEqual(result);
    expect((await sessions.read(f.session.token)).deviceState).toBe('pending');
    await expect(
      service.activate(
        f.session.token,
        activeBody({ ...f.request, operationId: randomUUID() }, f.digest, password),
      ),
    ).rejects.toThrow('NOT_ELIGIBLE');
    expect(await snapshot(f.account)).toEqual(before);
  });

  it('enforces receipt kind, account/device binding and single-success insertion in SQL', async () => {
    const f = await fixture();
    await f.activate();
    const other = await fixture();
    const stored = await client.vaultOperation.findUniqueOrThrow({
      where: {
        accountId_operationId: { accountId: f.account, operationId: f.request.operationId },
      },
    });
    const secondId = randomUUID();
    await client.vaultOperation.create({ data: { ...stored, operationId: secondId } });
    await expect(
      client.initialBootstrapOperation.create({
        data: {
          accountId: f.account,
          operationId: secondId,
          deviceId: f.session.session.deviceId,
          originSessionId: f.session.session.id,
        },
      }),
    ).rejects.toBeDefined();
    const rejectedId = randomUUID();
    await client.vaultOperation.create({
      data: {
        ...stored,
        operationId: rejectedId,
        status: 'REJECTED',
        resultStorageRevision: null,
        resultCredentialRevision: null,
        publicationDigest: null,
        rejectionCode: 'VERSION_CONFLICT',
      },
    });
    await expect(
      client.initialBootstrapOperation.create({
        data: {
          accountId: f.account,
          operationId: rejectedId,
          deviceId: other.session.session.deviceId,
          originSessionId: other.session.session.id,
        },
      }),
    ).rejects.toBeDefined();
    const passwordChangeId = randomUUID();
    await client.vaultOperation.create({
      data: {
        ...stored,
        operationId: passwordChangeId,
        kind: 'ordinary-password-change',
        expectedStorageRevision: 1,
      },
    });
    await expect(
      client.initialBootstrapOperation.create({
        data: {
          accountId: f.account,
          operationId: passwordChangeId,
          deviceId: f.session.session.deviceId,
          originSessionId: f.session.session.id,
        },
      }),
    ).rejects.toBeDefined();
    expect(await client.initialBootstrapOperation.count({ where: { accountId: f.account } })).toBe(
      1,
    );
  });

  it('uses the receipt HMAC key retained across a key rotation', async () => {
    const f = await fixture();
    const body = receiptBody(f.request, f.digest);
    const result = await f.activate();
    const rotatedKey = createSecretKey(randomBytes(32));
    for (const available of [true, false]) {
      const rotated = new PostgresVaultRepository({
        activeKeyId: 'rotated',
        getKey: (id) =>
          id === 'rotated' ? rotatedKey : available && id === keys.activeKeyId ? key : undefined,
      });
      const recovering = new PostgresInitialDeviceBootstrap(client, rotated, clock);
      if (available) expect(await recovering.recoverReceipt(f.session.token, body)).toEqual(result);
      else
        await expect(recovering.recoverReceipt(f.session.token, body)).rejects.toThrow(
          'KEY_UNAVAILABLE',
        );
    }
  });
});
