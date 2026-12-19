import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { sessionIssueReceiptSchema } from '@bunny-talks/validation';
import { loadLocalEnv } from '../../../scripts/local-env.mjs';
import { createHttpApplication } from '../../../src/application.js';
import {
  installationCandidates,
  loginTestConfig,
  registeredLoginAccount,
} from '../../support/login-fixture.js';
import { createTestDatabase } from '../../support/postgres-test-database.js';
import { bootstrapTestConfig } from './fixtures/bootstrap-fixture.js';

loadLocalEnv();

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let app: NestExpressApplication;
let client: ReturnType<typeof db.createClient>;
let origin: string;
const path = '/v1/me/profile';

beforeAll(async () => {
  db = await createTestDatabase();
  client = db.createClient();
  app = await createHttpApplication({
    databaseUrl: db.url,
    host: '127.0.0.1',
    port: 0,
    mode: 'test',
    login: loginTestConfig(),
    bootstrap: bootstrapTestConfig(),
  });
  await app.listen(0, '127.0.0.1');
  origin = await app.getUrl();
}, 30_000);

afterAll(async () => {
  try {
    await app?.close();
  } finally {
    await db?.dispose();
  }
});

function post(route: string, value: unknown, bearer?: string) {
  return fetch(`${origin}${route}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(bearer && { Authorization: `Bearer ${bearer}` }),
    },
    body: JSON.stringify(value),
  });
}

async function signIn() {
  const account = await registeredLoginAccount(client);
  const candidates = installationCandidates();
  const response = await post('/v1/auth/login', {
    email: account.email,
    descriptor: account.descriptor,
    credentialSecret: account.credentialSecret,
    ...candidates,
  });
  expect(response.status).toBe(201);
  const { session } = sessionIssueReceiptSchema.parse(await response.json());
  return { bearer: candidates.candidates.access, session };
}

it('bounds authenticated availability and makes profile creation unique and recoverable', async () => {
  const actors = [await signIn(), await signIn()];
  const checkPath = `${path}/handle-availability`;
  const form = {
    nickname: 'Zoë',
    handle: 'zoe-test',
    visibility: 'private',
    country: 'FR',
    city: 'Que\u0301bec',
    gender: 'other',
  };
  const lookup = (bearer: string) =>
    fetch(`${origin}${path}`, { headers: { Authorization: `Bearer ${bearer}` } });
  expect((await post(checkPath, { handle: form.handle })).status).toBe(401);
  expect((await post(checkPath, { handle: form.handle }, actors[0]!.bearer)).status).toBe(403);
  expect((await post(path, form, actors[0]!.bearer)).status).toBe(403);
  for (const { session } of actors) {
    await client.device.update({
      where: { id: session.deviceId },
      data: { authorizedAt: new Date() },
    });
  }
  const sessions = await client.session.findMany({
    where: { id: { in: actors.map(({ session }) => session.sessionId) } },
    select: { id: true, lastSeenAt: true },
  });
  const lastSeen = new Map(sessions.map(({ id, lastSeenAt }) => [id, lastSeenAt]));

  expect(await (await lookup(actors[0]!.bearer)).json()).toEqual({ profile: null });
  const available = await post(checkPath, { handle: form.handle }, actors[0]!.bearer);
  expect(available.headers.get('cache-control')).toBe('no-store');
  expect(await available.json()).toEqual({ available: true });
  expect(await (await post(checkPath, { handle: 'support' }, actors[0]!.bearer)).json()).toEqual({
    available: false,
  });
  expect((await post(checkPath, { handle: 'invalid!' }, actors[0]!.bearer)).status).toBe(400);
  const before = await client.session.findUniqueOrThrow({
    where: { id: actors[0]!.session.sessionId },
  });
  expect(before.lastSeenAt).toEqual(lastSeen.get(before.id));

  const created = await Promise.all(actors.map(({ bearer }) => post(path, form, bearer)));
  expect(created.map(({ status }) => status).sort()).toEqual([201, 409]);
  const winner = actors[created.findIndex(({ status }) => status === 201)]!;
  const loser = actors[created.findIndex(({ status }) => status === 409)]!;
  expect(await created.find(({ status }) => status === 409)!.json()).toEqual({
    error: { code: 'PROFILE_HANDLE_UNAVAILABLE' },
  });
  expect(await (await lookup(winner.bearer)).json()).toEqual({
    profile: { ...form, city: 'Québec' },
  });
  expect(await (await lookup(loser.bearer)).json()).toEqual({ profile: null });
  expect(
    (await post(path, { ...form, nickname: 'Changed', handle: 'different' }, winner.bearer)).status,
  ).toBe(409);
  expect(await (await lookup(winner.bearer)).json()).toEqual({
    profile: { ...form, city: 'Québec' },
  });
  expect(await client.socialProfile.count()).toBe(1);

  const accepted = await client.session.findUniqueOrThrow({
    where: { id: winner.session.sessionId },
  });
  expect(accepted.lastSeenAt.getTime()).toBeGreaterThan(lastSeen.get(accepted.id)!.getTime());
  const rejected = await client.session.findUniqueOrThrow({
    where: { id: loser.session.sessionId },
  });
  expect(rejected.lastSeenAt).toEqual(lastSeen.get(rejected.id));

  const unavailable = await post(checkPath, { handle: form.handle }, actors[0]!.bearer);
  expect(await unavailable.json()).toEqual({ available: false });
  await client.profileAvailabilityBudget.updateMany({ data: { hits: 60 } });
  const limited = await post(checkPath, { handle: form.handle }, actors[0]!.bearer);
  expect(limited.status).toBe(429);
  expect(await limited.json()).toEqual({ error: { code: 'TOO_MANY_REQUESTS' } });

  await client.device.update({
    where: { id: winner.session.deviceId },
    data: { revokedAt: new Date() },
  });
  expect((await lookup(winner.bearer)).status).toBe(401);
}, 20_000);
