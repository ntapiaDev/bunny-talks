import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '../../../../generated/prisma/client.js';
import { loadLocalEnv } from '../../../../scripts/local-env.mjs';
import { credentialFields } from '../../../../src/auth/credential-v1.js';
import { PostgresSessionRepository } from '../../../../src/auth/sessions/postgres-session-repository.js';
import { issuedSessionFixture } from '../../../support/issued-session-fixture.js';
import { fixtureDescriptor } from '../../../support/login-fixture.js';
import { createTestDatabase } from '../../../support/postgres-test-database.js';

loadLocalEnv();
describe('persistent sessions on PostgreSQL 18.7', () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  let client: PrismaClient;
  let now = Date.UTC(2026, 10, 15);
  const clock = () => new Date(now);
  let repository: PostgresSessionRepository;
  beforeAll(async () => {
    db = await createTestDatabase();
    client = db.createClient();
    repository = new PostgresSessionRepository(client, clock);
  }, 30000);
  afterAll(async () => {
    await db?.dispose();
  });
  async function fixture() {
    const id = `session-test:${randomUUID()}`;
    await client.account.create({
      data: {
        id,
        credential: {
          create: { verifier: 'fixture-only', ...credentialFields(fixtureDescriptor) },
        },
      },
    });
    return {
      account: id,
      ...(await issuedSessionFixture(client, id, clock(), { absoluteMs: 10000, idleSeconds: 1 })),
    };
  }
  it('uses one SQL statement and no transaction or activity write for a passive session snapshot', async () => {
    const statements: string[] = [];
    const observed = db.createClient('session-query-count', (query) => {
      statements.push(query.trim().split(/\s+/, 1)[0]!);
    });
    const accountId = `snapshot:${randomUUID()}`;
    await client.account.create({
      data: {
        id: accountId,
        credential: { create: { verifier: 'fixture', ...credentialFields(fixtureDescriptor) } },
      },
    });
    const issued = await issuedSessionFixture(client, accountId, clock());
    const reader = new PostgresSessionRepository(observed, clock);
    expect((await reader.readWithCredentialRevision(issued.token)).credentialRevision).toBe('1');
    expect(statements).toEqual(['SELECT']);
  });
  it('persists only hashes, survives client recreation and leaves devices pending', async () => {
    const f = await fixture();
    const stored = await client.session.findUniqueOrThrow({ where: { id: f.session.id } });
    expect(stored.tokenHash).toHaveLength(32);
    expect(
      JSON.stringify(stored, (_key, value: unknown) =>
        typeof value === 'bigint' ? String(value) : value,
      ),
    ).not.toContain(f.token);
    expect(f.session.deviceState).toBe('pending');
    const device = await client.device.findUniqueOrThrow({ where: { id: f.session.deviceId } });
    expect(device.authorizedAt).toBeNull();
    const recreated = new PostgresSessionRepository(db.createClient(), clock);
    expect((await recreated.read(f.token)).id).toBe(f.session.id);
    const wrong = `${f.token.slice(0, 40)}${Buffer.alloc(32, 9).toString('base64url')}`;
    await expect(repository.read(wrong)).rejects.toMatchObject({ message: 'INVALID_SESSION' });
    await expect(repository.read(f.session.id)).rejects.toMatchObject({
      message: 'INVALID_SESSION',
    });
    await client.passwordCredential.update({
      where: { accountId: f.account },
      data: { revision: { increment: 1 } },
    });
    expect((await repository.read(f.token)).id).toBe(f.session.id);
  });
  it('preserves the exclusive inactivity and absolute deadlines on passive reads', async () => {
    const f = await fixture();
    now += 999;
    expect((await repository.read(f.token)).lastSeenAt).toEqual(f.session.lastSeenAt);
    now += 1;
    await expect(repository.read(f.token)).rejects.toThrow('INVALID_SESSION');
    const absolute = await issuedSessionFixture(client, f.account, clock(), { absoluteMs: 100 });
    now += 99;
    expect((await repository.read(absolute.token)).expiresAt.getTime()).toBe(now + 1);
    now += 1;
    await expect(repository.read(absolute.token)).rejects.toThrow('INVALID_SESSION');
  });
  it('distinguishes authorized devices and invalidates all sessions of a revoked device', async () => {
    const f = await fixture();
    const other = await issuedSessionFixture(client, f.account, clock());
    await client.device.update({
      where: { id: f.session.deviceId },
      data: { authorizedAt: new Date(now) },
    });
    expect((await repository.read(f.token)).deviceState).toBe('authorized');
    await repository.revokeDevicesAfterAuthorization(f.account, [f.session.deviceId]);
    await expect(repository.read(f.token)).rejects.toThrow('INVALID_SESSION');
    await expect(repository.read(other.token)).resolves.toBeDefined();
  });
  it('rejects cross-account references and invalid database states', async () => {
    const a = await fixture();
    const b = await fixture();
    const row = await client.session.findUniqueOrThrow({ where: { id: a.session.id } });
    await expect(
      client.session.create({
        data: {
          ...row,
          id: randomUUID(),
          accountId: b.account,
          accessOperationId: randomUUID(),
          revokedAt: clock(),
        },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
    await expect(
      client.session.update({ where: { id: a.session.id }, data: { expiresAt: new Date(0) } }),
    ).rejects.toBeDefined();
    await expect(
      client.session.update({ where: { id: a.session.id }, data: { tokenHash: Buffer.alloc(1) } }),
    ).rejects.toBeDefined();
  });
  it('allows a verification committed before revocation without retroactive cancellation', async () => {
    const f = await fixture();
    const state = await repository.read(f.token);
    await repository.revokeDevicesAfterAuthorization(f.account, [f.session.deviceId]);
    expect(state.id).toBe(f.session.id);
    await expect(repository.read(f.token)).rejects.toThrow('INVALID_SESSION');
  });
});
