import { Buffer } from 'node:buffer';
import { createHash, createSecretKey, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Prisma, PrismaClient } from '../../../../generated/prisma/client.js';
import { loadLocalEnv } from '../../../../scripts/local-env.mjs';
import { credentialFields } from '../../../../src/auth/credential-v1.js';
import * as passwords from '../../../../src/auth/password-verifier.js';
import { PostgresReauthentication } from '../../../../src/auth/reauthentication/postgres-reauthentication.js';
import {
  issueAfterPassword,
  PostgresSessionIssuance,
} from '../../../../src/auth/sessions/postgres-session-issuance.js';
import { withSessionAccountLock } from '../../../../src/auth/sessions/postgres-session-lock.js';
import { PostgresSessionRepository } from '../../../../src/auth/sessions/postgres-session-repository.js';
import { PostgresVaultRepository } from '../../../../src/vault/postgres-vault-repository.js';
import { publicationDigest } from '../../../../src/vault/publication-digest.js';
import { installationCandidates } from '../../../support/login-fixture.js';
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
) as { publication: string };
function publication(account: string, generation: number) {
  const v = JSON.parse(vector.publication);
  v.header.account = account;
  v.manifest.generation = generation;
  for (const field of ['passwordEnvelope', 'recoveryEnvelope']) {
    const e = JSON.parse(v[field]);
    e.header.account = account;
    if (field === 'passwordEnvelope') e.header.revision = generation;
    v[field] = JSON.stringify(e);
  }
  return JSON.stringify(v);
}
const key = createSecretKey(randomBytes(32));
const keys = { activeKeyId: 'grant-test', getKey: () => key };
const digest = (s: string) => publicationDigest(Buffer.from(s));
const encode = (s: string) => Buffer.from(s).toString('base64url');
describe('transactional reauthentication on PostgreSQL 18.7', () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  let client: PrismaClient;
  let now = Date.UTC(2026, 10, 15);
  const clock = () => new Date(now);
  let sessions: PostgresSessionRepository;
  let vault: PostgresVaultRepository;
  let service: PostgresReauthentication;
  beforeAll(async () => {
    db = await createTestDatabase();
    client = db.createClient();
    sessions = new PostgresSessionRepository(client, clock);
    vault = new PostgresVaultRepository(client, keys);
    service = new PostgresReauthentication(client, vault, clock);
  }, 30000);
  afterAll(async () => {
    await db?.dispose();
  });
  async function snapshot(accountId: string) {
    return {
      credential: await client.passwordCredential.findUnique({ where: { accountId } }),
      vault: await client.vaultState.findUnique({ where: { accountId } }),
      publications: await client.vaultPublication.findMany({
        where: { accountId },
        orderBy: { id: 'asc' },
      }),
      receipts: await client.vaultOperation.findMany({
        where: { accountId },
        orderBy: { operationId: 'asc' },
      }),
      grants: await client.reauthenticationGrant.findMany({
        where: { accountId },
        orderBy: { id: 'asc' },
      }),
    };
  }
  function interruptedCommit(when: 'before' | 'after') {
    const broken = new Proxy(client, {
      get(target, prop, receiver) {
        if (prop === '$transaction')
          return async (
            work: (tx: Prisma.TransactionClient) => Promise<unknown>,
            options: object,
          ) => {
            await target.$transaction(async (tx) => {
              await work(tx);
              if (when === 'before') throw new Error('test-secret-failure');
            }, options);
            throw new Error('test-secret-failure');
          };
        return Reflect.get(target, prop, receiver);
      },
    });
    return new PostgresReauthentication(broken, vault, clock);
  }
  const currentSecret = Buffer.alloc(32, 1).toString('base64url');
  const newSecret = Buffer.alloc(32, 2).toString('base64url');

  async function derived() {
    const account = `reauth:${randomUUID()}`;
    const initial = publication(account, 1);
    const original = JSON.parse(initial);
    const envelope = JSON.parse(original.passwordEnvelope);
    const vaultId = original.header.vaultId as string;
    const descriptor = {
      version: 1,
      profile: 'argon2id-64m-t3-p4-v19',
      salt: envelope.header.salt,
    } as const;
    await client.account.create({
      data: {
        id: account,
        credential: {
          create: {
            ...credentialFields(descriptor),
            verifier: await passwords.createCredentialVerifier(currentSecret),
          },
        },
      },
    });
    const initialOperation = vault.prepareInitialPublication(
      {
        account,
        vaultId,
        transportVersion: 1,
        operationId: randomUUID(),
        expectedCredentialRevision: '1',
        expectedStorageRevision: null,
        publicationBase64Url: encode(initial),
      },
      digest(initial),
      { deviceId: randomUUID(), sessionId: randomUUID() },
    );
    await withSessionAccountLock(client, account, (tx) =>
      vault.executeInTransaction(tx, initialOperation),
    );
    const target = { ...descriptor, salt: randomBytes(16).toString('base64url') };
    const payload = JSON.parse(publication(account, 2));
    const wrapped = JSON.parse(payload.passwordEnvelope);
    wrapped.header.salt = target.salt;
    payload.passwordEnvelope = JSON.stringify(wrapped);
    const bytes = JSON.stringify(payload);
    const change = {
      request: {
        transportVersion: 1,
        account,
        vaultId,
        operationId: randomUUID(),
        expected: { storageRevision: '1', credentialRevision: '1' },
        publicationBase64Url: encode(bytes),
      },
      candidateDigest: digest(bytes),
      descriptor: target,
      expectedGeneration: 1,
      expectedPublicationDigest: digest(initial),
    };
    const issue = async (authorized = true, installation?: string) => {
      const input = installationCandidates();
      input.candidates.preparedAt = now;
      if (installation) input.installation = installation;
      const receipt = await withSessionAccountLock(client, account, (tx, epoch) =>
        issueAfterPassword(tx, account, epoch, clock(), input),
      );
      if (authorized)
        await client.device.update({
          where: { id: receipt.session.deviceId },
          data: { authorizedAt: clock() },
        });
      return { input, receipt, access: input.candidates.access };
    };
    return { account, change, issue };
  }

  it('prepares the PHC once, reissues the exact grant once and reads a consumed receipt without the PHC', async () => {
    const f = await derived();
    const actor = await f.issue();
    const otherDevice = await f.issue();
    const base = { ...f.change, currentSecret, newSecret };
    const kdf = vi.spyOn(passwords, 'createCredentialVerifier');
    try {
      const prepared = await service.preparePasswordChange(actor.access, base);
      if (!('grant' in prepared)) throw new Error('Expected initial grant');
      const grant = await client.reauthenticationGrant.findFirstOrThrow({
        where: { accountId: f.account },
      });
      const { request, descriptor } = f.change;
      expect(grant.intentHash).toEqual(
        new Uint8Array(
          createHash('sha256')
            .update(
              JSON.stringify([
                'bunny-talks/reauthentication/password-change/intent/v1',
                'ordinary-password-change',
                1,
                f.account,
                actor.receipt.session.deviceId,
                actor.receipt.session.sessionId,
                '1',
                request.operationId,
                request.vaultId,
                '1',
                '1',
                1,
                f.change.expectedPublicationDigest,
                f.change.candidateDigest,
                'client-derived-v1',
                [1, descriptor.profile, descriptor.salt],
                grant.preparedVerifier,
              ]),
            )
            .digest(),
        ),
      );
      expect(await passwords.verifyCredentialSecret(newSecret, grant.preparedVerifier)).toBe(true);
      await expect(
        client.reauthenticationGrant.update({
          where: { id: grant.id },
          data: { preparedVerifier: 'different' },
        }),
      ).rejects.toThrow();
      // Discard the first response's grant. The preparation stays available without new KDF.
      expect(await service.preparePasswordChange(actor.access, base)).toEqual({
        status: 'prepared',
        expiresAt: grant.expiresAt,
      });
      await expect(service.readPasswordChange(otherDevice.access, f.change)).rejects.toThrow(
        'INVALID_GRANT',
      );
      const reissued = await service.reissuePasswordChange(actor.access, {
        ...f.change,
        currentSecret,
      });
      if (reissued.status !== 'prepared' || !('grant' in reissued))
        throw new Error('Expected replacement grant');
      expect(reissued.grant).not.toBe(prepared.grant);
      expect(reissued.expiresAt).toEqual(grant.expiresAt);
      await expect(
        service.reissuePasswordChange(actor.access, { ...f.change, currentSecret }),
      ).rejects.toThrow('INVALID_GRANT');
      await expect(
        service.commitPasswordChange(actor.access, prepared.grant, f.change),
      ).rejects.toThrow('INVALID_GRANT');
      await expect(
        service.commitPasswordChange(actor.access, reissued.grant, {
          ...f.change,
          expectedGeneration: 2,
        }),
      ).rejects.toThrow('INVALID_GRANT');
      const before = await snapshot(f.account);
      await expect(
        interruptedCommit('before').commitPasswordChange(actor.access, reissued.grant, f.change),
      ).rejects.toThrow('OUTCOME_UNKNOWN');
      expect(await snapshot(f.account)).toEqual(before);
      const results = await Promise.all([
        service.commitPasswordChange(actor.access, reissued.grant, f.change),
        expect(
          interruptedCommit('after').commitPasswordChange(actor.access, reissued.grant, f.change),
        ).rejects.toThrow('OUTCOME_UNKNOWN'),
      ]);
      expect(results[0]).toMatchObject({ status: 'committed', cas: { credentialRevision: '2' } });
      now = grant.expiresAt.getTime();
      expect(now).toBeLessThan(Date.parse(actor.receipt.session.expiresAt));
      expect(await service.readPasswordChange(actor.access, f.change)).toEqual(results[0]);
      expect(await sessions.readWithCredentialRevision(otherDevice.access)).toMatchObject({
        credentialRevision: '2',
        credentialDescriptor: descriptor,
      });
      const after = await snapshot(f.account);
      expect(after.credential?.verifier).toBe(grant.preparedVerifier);
      expect(after.grants[0]).toMatchObject({ preparedVerifier: null, reissued: true });
      expect(after.publications).toHaveLength(2);
      expect(
        after.receipts.filter(
          ({ kind, fingerprintVersion }) =>
            kind === 'ordinary-password-change' && fingerprintVersion === 1,
        ),
      ).toHaveLength(1);
      expect(kdf).toHaveBeenCalledOnce();
    } finally {
      kdf.mockRestore();
    }
  });

  it('expires and purges the preparation while preserving its operation commitment', async () => {
    const f = await derived();
    const actor = await f.issue();
    const prepared = await service.preparePasswordChange(actor.access, {
      ...f.change,
      currentSecret,
      newSecret,
    });
    if (!('grant' in prepared)) throw new Error('Expected initial grant');
    now += 300000;
    expect(await service.readPasswordChange(actor.access, f.change)).toEqual({ status: 'expired' });
    await expect(
      service.commitPasswordChange(actor.access, prepared.grant, f.change),
    ).rejects.toThrow('INVALID_GRANT');
    const operationId = f.change.request.operationId;
    await client.$executeRaw`
      INSERT INTO "ReauthenticationGrant" (id, "tokenHash", "accountId", "sessionId", "deviceId",
        "operationId", "intentHash", "credentialRevision", "createdAt", "expiresAt", "authenticationEpoch",
        "requestHash", "credentialHash", "preparedVerifier", "descriptorSalt")
      SELECT gen_random_uuid(), "tokenHash", "accountId", "sessionId", "deviceId",
        gen_random_uuid(), "intentHash", "credentialRevision", "createdAt", "expiresAt", "authenticationEpoch",
        "requestHash", "credentialHash", "preparedVerifier", "descriptorSalt"
      FROM "ReauthenticationGrant", generate_series(1, 4096) WHERE "operationId" = ${operationId}::uuid
    `;
    await client.reauthenticationGrant.updateMany({
      where: { accountId: f.account, operationId: { not: operationId } },
      data: { preparedVerifier: null },
    });
    expect(
      await service.preparePasswordChange(actor.access, {
        ...f.change,
        request: { ...f.change.request, operationId: randomUUID() },
        currentSecret,
        newSecret,
      }),
    ).toMatchObject({ status: 'prepared', grant: expect.any(String) });
    const stored = await client.reauthenticationGrant.findFirstOrThrow({
      where: { accountId: f.account, operationId: f.change.request.operationId },
    });
    expect(stored.preparedVerifier).toBeNull();
    expect(stored.intentHash).toHaveLength(32);
    expect(
      await service.preparePasswordChange(actor.access, { ...f.change, currentSecret, newSecret }),
    ).toEqual({ status: 'expired' });
  });

  it.each(['grant', 'session'] as const)(
    'rolls back the vault, consumption and receipt if the %s expires during the mutation',
    async (expiring) => {
      const f = await derived();
      const actor = await f.issue();
      const sessionDeadline = Date.parse(actor.receipt.session.expiresAt);
      if (expiring === 'session') now = sessionDeadline - 60_000;
      const prepared = await service.preparePasswordChange(actor.access, {
        ...f.change,
        currentSecret,
        newSecret,
      });
      if (prepared.status !== 'prepared' || !('grant' in prepared))
        throw new Error('Expected initial grant');
      const grantDeadline = prepared.expiresAt.getTime();
      const deadline = expiring === 'grant' ? grantDeadline : sessionDeadline;
      expect(deadline).toBeLessThan(expiring === 'grant' ? sessionDeadline : grantDeadline);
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
        await expect(
          service.commitPasswordChange(actor.access, prepared.grant, f.change),
        ).rejects.toThrow(expiring === 'grant' ? 'INVALID_GRANT' : 'INVALID_SESSION');
        expect(trigger).toHaveBeenCalledOnce();
        expect(await snapshot(f.account)).toEqual(before);
        if (expiring === 'grant') {
          await expect(service.readPasswordChange(actor.access, f.change)).resolves.toEqual({
            status: 'expired',
          });
        } else {
          await expect(service.readPasswordChange(actor.access, f.change)).rejects.toThrow(
            'INVALID_SESSION',
          );
        }
      } finally {
        trigger.mockRestore();
      }
    },
  );

  it('consumes a terminal CAS refusal with its receipt and leaves the vault unchanged', async () => {
    const f = await derived();
    const actor = await f.issue();
    const prepared = await service.preparePasswordChange(actor.access, {
      ...f.change,
      currentSecret,
      newSecret,
    });
    if (!('grant' in prepared)) throw new Error('Expected initial grant');
    await client.vaultState.update({
      where: { accountId: f.account },
      data: { storageRevision: { increment: 1 } },
    });
    const before = await snapshot(f.account);
    const terminal = await service.commitPasswordChange(actor.access, prepared.grant, f.change);
    expect(terminal).toMatchObject({ status: 'rejected', code: 'VERSION_CONFLICT' });
    expect(await service.readPasswordChange(actor.access, f.change)).toEqual(terminal);
    const after = await snapshot(f.account);
    expect(after.credential).toEqual(before.credential);
    expect(after.publications).toEqual(before.publications);
    expect(after.vault).toEqual(before.vault);
    expect(after.grants[0]).toMatchObject({ preparedVerifier: null, consumedAt: clock() });
  });

  it('fences old sessions and grants after a synthetic credential and epoch reset without replacing vault state', async () => {
    const f = await derived();
    const actor = await f.issue();
    const prepared = await service.preparePasswordChange(actor.access, {
      ...f.change,
      currentSecret,
      newSecret,
    });
    if (!('grant' in prepared)) throw new Error('Expected initial grant');
    const before = await snapshot(f.account);
    const trusted = await client.device.findUniqueOrThrow({
      where: { id: actor.receipt.session.deviceId },
    });
    const resetDescriptor = { ...f.change.descriptor, salt: randomBytes(16).toString('base64url') };
    const verifier = await passwords.createCredentialVerifier(newSecret);
    // Fixture models the committed effects of an independently authorized reset.
    await withSessionAccountLock(client, f.account, async (tx) => {
      await tx.account.update({
        where: { id: f.account },
        data: { authenticationEpoch: { increment: 1 } },
      });
      await tx.passwordCredential.update({
        where: { accountId: f.account },
        data: { ...credentialFields(resetDescriptor), verifier, revision: { increment: 1 } },
      });
    });
    const lifecycle = new PostgresSessionIssuance(client);
    await expect(sessions.read(actor.access)).rejects.toThrow('INVALID_SESSION');
    await expect(lifecycle.recover(actor.input)).resolves.toEqual({ status: 'superseded' });
    await expect(
      lifecycle.renew({
        installation: actor.input.installation,
        generation: 1,
        refresh: actor.input.candidates.refresh,
        candidates: { ...installationCandidates().candidates, preparedAt: now },
      }),
    ).rejects.toThrow('INVALID_SESSION');
    const replacement = await f.issue(true, actor.input.installation);
    await expect(service.readPasswordChange(replacement.access, f.change)).rejects.toThrow(
      'INVALID_GRANT',
    );
    await expect(
      service.commitPasswordChange(replacement.access, prepared.grant, f.change),
    ).rejects.toThrow('INVALID_GRANT');
    const divergent = {
      ...f.change,
      currentSecret: newSecret,
      newSecret: currentSecret,
      request: {
        ...f.change.request,
        operationId: randomUUID(),
        expected: { storageRevision: '1', credentialRevision: '2' },
      },
    };
    await expect(service.preparePasswordChange(replacement.access, divergent)).rejects.toThrow(
      'INVALID_GRANT',
    );
    const pending = await f.issue(false);
    await expect(service.preparePasswordChange(pending.access, divergent)).rejects.toThrow(
      'INVALID_GRANT',
    );
    expect(await client.device.findUniqueOrThrow({ where: { id: trusted.id } })).toEqual(trusted);
    expect(await client.account.findUniqueOrThrow({ where: { id: f.account } })).toMatchObject({
      authenticationEpoch: 2n,
    });
    const after = await snapshot(f.account);
    expect(after.credential?.revision).toBe(2n);
    expect(after.publications).toEqual(before.publications);
    expect(after.receipts).toEqual(before.receipts);
    expect(after.vault).toEqual(before.vault);
  });
  it('refuses pending devices and refuses receipt replay without the durable receipt', async () => {
    const f = await derived();
    const pending = await f.issue(false);
    const input = { ...f.change, currentSecret, newSecret };
    await expect(service.preparePasswordChange(pending.access, input)).rejects.toThrow(
      'INVALID_GRANT',
    );

    const actor = await f.issue();
    const prepared = await service.preparePasswordChange(actor.access, input);
    if (!('grant' in prepared)) throw new Error('Expected initial grant');
    await client.device.update({
      where: { id: actor.receipt.session.deviceId },
      data: { authorizedAt: null },
    });
    await expect(
      service.commitPasswordChange(actor.access, prepared.grant, f.change),
    ).rejects.toThrow('INVALID_GRANT');
    await client.device.update({
      where: { id: actor.receipt.session.deviceId },
      data: { authorizedAt: clock() },
    });
    const detached = client.$extends({
      query: {
        vaultOperation: {
          findUnique({ args, query }) {
            return args.where.accountId_operationId?.operationId === f.change.request.operationId
              ? Promise.resolve(null)
              : query(args);
          },
        },
      },
    }) as unknown as PrismaClient;
    await expect(
      service.commitPasswordChange(actor.access, prepared.grant, f.change),
    ).resolves.toMatchObject({ status: 'committed' });
    const before = await snapshot(f.account);
    await expect(
      new PostgresReauthentication(detached, vault, clock).readPasswordChange(
        actor.access,
        f.change,
      ),
    ).rejects.toThrow('OUTCOME_UNKNOWN');
    expect(await snapshot(f.account)).toEqual(before);
  });

  it('refuses wrong secrets, failed KDF and a revision that changes during proof verification', async () => {
    const f = await derived();
    const actor = await f.issue();
    const input = { ...f.change, currentSecret, newSecret };
    await expect(
      service.preparePasswordChange(actor.access, {
        ...input,
        currentSecret: Buffer.alloc(32, 3).toString('base64url'),
      }),
    ).rejects.toThrow('INVALID_GRANT');
    const original = passwords.verifyCredentialSecret;
    const verify = vi.spyOn(passwords, 'verifyCredentialSecret');
    try {
      verify.mockRejectedValueOnce(new passwords.PasswordVerifierError('CRYPTO_UNAVAILABLE'));
      await expect(service.preparePasswordChange(actor.access, input)).rejects.toThrow(
        'CRYPTO_UNAVAILABLE',
      );
      verify.mockImplementationOnce(async (...args) => {
        const verified = await original(...args);
        await withSessionAccountLock(client, f.account, (tx) =>
          tx.passwordCredential.update({
            where: { accountId: f.account },
            data: { revision: { increment: 1 } },
          }),
        );
        return verified;
      });
      await expect(service.preparePasswordChange(actor.access, input)).rejects.toThrow(
        'INVALID_GRANT',
      );
      expect((await snapshot(f.account)).grants).toEqual([]);
    } finally {
      verify.mockRestore();
    }
  });
});
