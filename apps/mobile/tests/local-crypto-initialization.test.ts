import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSignalProtocolClient } from '@open-e2ee/signal-protocol-sdk/client';
import {
  generateEcOneTimePreKeys,
  generateEcSignedPreKey,
  generateIdentityKeyPair,
  generateKyberLastResortPreKey,
} from '@open-e2ee/signal-protocol-sdk/keys';
import { inMemoryStore } from '@open-e2ee/signal-protocol-sdk/local/store/memory';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionDto } from '@bunny-talks/contracts';
import {
  generateRecoveryKey,
  openAccountVaultWithPassword,
  openAccountVaultWithRecoveryKey,
} from '@bunny-talks/crypto-backup';
import { decodeRecoveryPayloadV1 } from '@bunny-talks/crypto-backup/experimental';
import { matchesLocalIdentity, readLocalIdentity } from '@bunny-talks/crypto-engine';
import type { InitialBootstrapContext } from '../src/composition/bootstrap-operation-record';
import type { CancellableRecoveryConfirmation } from '../src/composition/initial-device-application';
import type { BootstrapHttpClient } from '../src/composition/initial-device-bootstrap-workflow';
import { createInitialDeviceBootstrapWorkflow } from '../src/composition/initial-device-bootstrap-workflow';
import {
  createSessionService,
  createSessionWorkflow,
} from '../src/composition/session-composition';
import { createSessionPersistence } from '../src/composition/session-persistence';
import {
  createExistingBootstrapMetadataCapability,
  initializeLocalCrypto,
  inspectExistingLocalInitialization,
  readExistingBootstrapAttempt,
} from '../src/infrastructure/crypto/local-crypto-initialization';
import {
  initialBootstrapOperationMetadataKey,
  initializationMetadataKey as key,
} from '../src/infrastructure/crypto/restricted-signal-store';
import { ApplicationHttpError } from '../src/infrastructure/http/application-http';
import { context, nodeInitializationFixture, password } from './fixtures/node-local-initialization';

const appAdapters = vi.hoisted(() => ({
  discoverLocalStoreReservation: vi.fn(),
  openFreshStore: vi.fn(),
  openExistingStore: vi.fn(),
  createVaultNativeProvider: vi.fn(),
  createExpoSessionPersistence: vi.fn(),
  request: vi.fn(),
  requestWithStatus: vi.fn(),
}));

vi.mock('expo-crypto', () => ({ randomUUID }));
vi.mock('../src/composition/http-composition.js', () => ({
  createMobileApplicationHttpClient: () => appAdapters,
}));
vi.mock('../src/infrastructure/session/expo-session-storage.js', () => ({
  createExpoSessionPersistence: appAdapters.createExpoSessionPersistence,
}));
vi.mock('../src/infrastructure/crypto/expo-local-store.js', () => appAdapters);
vi.mock('../src/infrastructure/crypto/vault-native-provider.js', () => ({
  createVaultNativeProvider: appAdapters.createVaultNativeProvider,
}));
vi.mock('../src/infrastructure/crypto/random-provider.js', async () => ({
  expoCryptographicRandomSource: (await import('./fixtures/node-local-initialization')).random,
}));

type Fixture = ReturnType<typeof nodeInitializationFixture>;
type Store = Awaited<ReturnType<Fixture['openFreshStore']>>;
type Phase = 'reservation' | 'identity' | 'ready';
type Fault = (phase: Phase, timing: 'before' | 'after', value?: string | null) => void;

const bootstrapContext = {
  ...context,
  device: 'd8c49125-e0fb-4a9e-bdc2-09c57ad4382a',
  sessionId: 'cbbbf3b9-b6e3-41a2-8c6c-bbe37186625f',
};

async function bootstrapFixture(
  expected: InitialBootstrapContext,
  requestWithStatus: BootstrapHttpClient['requestWithStatus'],
) {
  const sessionToken = `s1.${expected.sessionId}.${'A'.repeat(43)}`;
  const identity = {
    accountId: expected.account,
    sessionId: expected.sessionId,
    deviceId: expected.device,
    expiresAt: '2099-12-16T12:00:00.000Z',
  };
  let deviceState: SessionDto['deviceState'] = 'pending';
  let token: string | null = null;
  let metadata: string | null = null;
  const persistence = createSessionPersistence({
    secret: {
      async read() {
        return token;
      },
      async write(value) {
        token = value;
      },
    },
    metadata: {
      async read() {
        return metadata;
      },
      async write(value) {
        metadata = value;
      },
    },
  });
  await persistence.saveLogin({ sessionToken, session: { ...identity, deviceState } });
  const owner = createSessionWorkflow(
    createSessionService(async (input) => {
      expect(input).toMatchObject({ path: '/v1/session', bearerToken: sessionToken });
      return { ...identity, deviceState, credentialRevision: '17' };
    }),
    persistence,
  );
  await owner.validateCurrent();
  const workflow = createInitialDeviceBootstrapWorkflow({
    randomUuid: () => '77c612cf-753d-455a-9862-69059bab610a',
    session: owner.bootstrapSession,
    recoveryBackupConfirmation: {
      async confirmRecoveryBackup(input) {
        return { kind: 'user-confirmed-independent-recovery-backup', ...input };
      },
    },
    http: { requestWithStatus },
  });
  return {
    workflow,
    async setDeviceState(value: SessionDto['deviceState']) {
      deviceState = value;
      await owner.validateCurrent();
    },
  };
}

function committedReceipt(body: unknown) {
  const request = body as {
    request: {
      account: string;
      operationId: string;
      expectedCredentialRevision: string;
    };
    candidateDigest: string;
  };
  return {
    status: 200,
    body: {
      transportVersion: 1,
      status: 'committed',
      identity: {
        account: request.request.account,
        operationId: request.request.operationId,
        kind: 'initial-publication',
        expectedStorageRevision: null,
        expectedCredentialRevision: request.request.expectedCredentialRevision,
      },
      cas: {
        storageRevision: '1',
        credentialRevision: request.request.expectedCredentialRevision,
      },
      publicationDigest: request.candidateDigest,
    },
  };
}

function monitor(store: Store, fault: Fault) {
  const compare = store.compareAndSetMetadata.bind(store);
  vi.spyOn(store, 'compareAndSetMetadata').mockImplementation(async (name, previous, next) => {
    const phase = previous === null ? 'reservation' : 'ready';
    fault(phase, 'before', next);
    const result = await compare(name, previous, next);
    fault(phase, 'after', next);
    return result;
  });
  const write = store.storeIdentityKey.bind(store);
  vi.spyOn(store, 'storeIdentityKey').mockImplementation(async (...input) => {
    fault('identity', 'before');
    await write(...input);
    fault('identity', 'after');
  });
  return store;
}

async function startFixtureProcess(directory: string, phase: Phase | 'busy') {
  const child = spawn(
    process.execPath,
    [
      fileURLToPath(new URL('./fixtures/local-initialization-interruption.mjs', import.meta.url)),
      directory,
      phase,
    ],
    { stdio: 'ignore' },
  );
  return once(child, 'exit');
}

function fields(raw: string | null) {
  return JSON.parse(raw ?? '{}') as {
    publication?: string;
    status?: string;
    registrationId?: number;
    device?: string;
  };
}

describe('local cryptographic initialization with SQLCipher', () => {
  let directory: string;
  let fixture: Fixture;
  let recoveryKey: Uint8Array;
  const close: (() => Promise<void>)[] = [];

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'bunny-local-initialization-'));
    fixture = nodeInitializationFixture(directory);
    recoveryKey = await generateRecoveryKey(fixture.random);
  });

  afterEach(async () => {
    try {
      await Promise.allSettled(close.splice(0).map((cleanup) => cleanup()));
    } finally {
      recoveryKey.fill(0);
      await rm(directory, { recursive: true, force: true });
    }
  });

  const create = (dependencies = fixture, secret = recoveryKey) =>
    initializeLocalCrypto(context, { mode: 'create', password, recoveryKey: secret }, dependencies);
  const resume = (dependencies = fixture) =>
    initializeLocalCrypto(
      context,
      { mode: 'resume', access: { type: 'password', password } },
      dependencies,
    );

  it.each(['commit', 'lost response', 'restart after lost response'] as const)(
    'exercises the real session, initializer and bootstrap through the façade after %s',
    async (outcome) => {
      const { createInitialDeviceApplication } =
        await import('../src/composition/initial-device-application.js');
      const localContext = {
        account: bootstrapContext.account,
        device: bootstrapContext.device,
        vaultId: bootstrapContext.vaultId,
      };
      const sessionToken = `s1.${bootstrapContext.sessionId}.${'A'.repeat(43)}`;
      const identity = {
        accountId: bootstrapContext.account,
        deviceId: bootstrapContext.device,
        sessionId: bootstrapContext.sessionId,
        expiresAt: '2099-12-16T12:00:00.000Z',
      };
      const restarted = outcome === 'restart after lost response';
      let deviceState: SessionDto['deviceState'] = 'pending';
      let bearer: string | null = null;
      let metadata: string | null = null;
      const createPersistence = () =>
        createSessionPersistence({
          secret: {
            async read() {
              return bearer;
            },
            async write(value) {
              bearer = value;
            },
          },
          metadata: {
            async read() {
              return metadata;
            },
            async write(value) {
              metadata = value;
            },
          },
        });
      const persistence = createPersistence();
      await persistence.saveLogin({ sessionToken, session: { ...identity, deviceState } });
      appAdapters.createExpoSessionPersistence.mockReturnValue(persistence);
      const derive = vi.fn(fixture.argon2.derive);
      const closes = vi.fn();
      const instrument = (store: Store) => {
        const closeStore = store.close.bind(store);
        vi.spyOn(store, 'close').mockImplementation(async () => {
          closes();
          await closeStore();
        });
        return store;
      };
      appAdapters.createVaultNativeProvider.mockReturnValue({ derive });
      appAdapters.openFreshStore
        .mockReset()
        .mockImplementation(async () => instrument(await fixture.openFreshStore()));
      appAdapters.openExistingStore
        .mockReset()
        .mockImplementation(async () => instrument(await fixture.openExistingStore()));
      appAdapters.discoverLocalStoreReservation
        .mockReset()
        .mockResolvedValueOnce({ status: 'none' })
        .mockResolvedValue({ status: 'reserved', context: localContext });
      appAdapters.request.mockReset().mockImplementation(async (request) => {
        expect(request).toMatchObject({ path: '/v1/session', bearerToken: sessionToken });
        return { ...identity, deviceState, credentialRevision: '17' };
      });
      appAdapters.requestWithStatus.mockReset().mockImplementation(async (request) => {
        expect(request.bearerToken).toBe(sessionToken);
        if (outcome !== 'commit' && !request.path.endsWith('/receipt')) {
          throw new ApplicationHttpError('timeout');
        }
        return committedReceipt(request.body);
      });
      const confirmation = vi.fn<CancellableRecoveryConfirmation['confirmRecoveryBackup']>(
        async ({ account, vaultId, publicationDigest, signal }) => {
          expect(signal.aborted).toBe(false);
          return {
            kind: 'user-confirmed-independent-recovery-backup',
            account,
            vaultId,
            publicationDigest,
          };
        },
      );
      const createApp = () =>
        createInitialDeviceApplication({
          origin: 'https://api.fixture.invalid',
          timeoutMs: 1_000,
          maxResponseBytes: 131_072,
          recoveryBackupConfirmation: { confirmRecoveryBackup: confirmation },
        });
      const app = createApp();
      close.push(app.close);

      // Each buffer is transferred separately. Success after immediate wiping requires both real copies.
      const createKey = Uint8Array.from(recoveryKey);
      const activateKey = Uint8Array.from(recoveryKey);
      const observe = vi.fn(() => {
        throw new Error('Synthetic observer failure');
      });
      await expect(
        app.initializeLocal(
          {
            context: localContext,
            mode: 'create',
            password,
            recoveryKey: createKey,
          },
          outcome === 'commit' ? observe : undefined,
        ),
      ).resolves.toEqual({ status: 'local-attempt-open' });
      if (outcome === 'commit')
        expect(observe).toHaveBeenCalledExactlyOnceWith({ step: 'local-crypto' });
      expect(createKey).toEqual(new Uint8Array(32));
      expect(derive).toHaveBeenCalledTimes(2);
      await expect(app.discoverLocalContext()).resolves.toMatchObject({
        status: 'ready-without-operation',
      });
      expect(derive).toHaveBeenCalledTimes(2);
      expect(appAdapters.request).toHaveBeenCalledOnce();
      expect(appAdapters.openFreshStore).toHaveBeenCalledOnce();
      expect(appAdapters.openExistingStore).not.toHaveBeenCalled();

      if (outcome === 'commit') {
        await expect(
          app.activate({ password: 'synthetic wrong password', recoveryKey: new Uint8Array(32) }),
        ).rejects.toMatchObject({ code: 'ACCESS' });
        await expect(
          app.activate({ password, recoveryKey: new Uint8Array(32) }),
        ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
        expect(derive).toHaveBeenCalledTimes(4);
        expect(confirmation).not.toHaveBeenCalled();
        expect(appAdapters.requestWithStatus).not.toHaveBeenCalled();
        await expect(app.discoverLocalContext()).resolves.toMatchObject({
          status: 'ready-without-operation',
        });
      }

      await expect(app.activate({ password, recoveryKey: activateKey })).resolves.toEqual(
        outcome === 'commit'
          ? { status: 'committed', source: 'server' }
          : { status: 'emission-uncertain' },
      );
      expect(activateKey).toEqual(new Uint8Array(32));
      expect(confirmation).toHaveBeenCalledOnce();
      expect(derive).toHaveBeenCalledTimes(outcome === 'commit' ? 5 : 3);
      expect(appAdapters.requestWithStatus).toHaveBeenCalledOnce();
      expect(appAdapters.request).toHaveBeenCalledOnce();
      expect(appAdapters.openExistingStore).not.toHaveBeenCalled();

      if (outcome !== 'commit') {
        await app.abandonLocalAttempt();
        expect(closes).toHaveBeenCalledOnce();
        deviceState = 'authorized';
        let receiptApp = app;
        if (restarted) {
          await app.close();
          appAdapters.createExpoSessionPersistence.mockReturnValue(createPersistence());
          receiptApp = createApp();
          close.push(receiptApp.close);
        } else {
          await expect(app.discoverLocalContext()).resolves.toMatchObject({
            status: 'operation-prepared-or-uncertain',
          });
        }
        expect(closes).toHaveBeenCalledTimes(restarted ? 1 : 2);
        expect(derive).toHaveBeenCalledTimes(3);
        const providerCalls = appAdapters.createVaultNativeProvider.mock.calls.length;
        await expect(receiptApp.recoverReceipt()).resolves.toEqual({
          status: 'committed',
          source: 'server',
        });
        expect(appAdapters.openExistingStore).toHaveBeenCalledTimes(restarted ? 2 : 3);
        expect(closes).toHaveBeenCalledTimes(restarted ? 3 : 4);
        expect(appAdapters.createVaultNativeProvider).toHaveBeenCalledTimes(providerCalls);
        expect(derive).toHaveBeenCalledTimes(3);
        const [activation, receipt] = appAdapters.requestWithStatus.mock.calls;
        expect(receipt?.[0].path).toMatch(/\/receipt$/u);
        expect(receipt?.[0].body).toEqual({
          request: activation?.[0].body.request,
          candidateDigest: activation?.[0].body.candidateDigest,
        });
        expect(appAdapters.request).toHaveBeenCalledTimes(2);
        expect(appAdapters.requestWithStatus).toHaveBeenCalledTimes(2);
      }

      await app.close();
      expect(closes).toHaveBeenCalledTimes(outcome === 'commit' ? 1 : restarted ? 3 : 4);
      expect(derive).toHaveBeenCalledTimes(outcome === 'commit' ? 5 : 3);
    },
    15_000,
  );

  it.each([
    ['cold snapshot close', 1],
    ['cold receipt CAS close', 2],
  ] as const)(
    'blocks the façade when the %s fails',
    async (_phase, failOnClose) => {
      const ready = await initializeLocalCrypto(
        bootstrapContext,
        { mode: 'create', password, recoveryKey },
        fixture,
      );
      const { workflow } = await bootstrapFixture(bootstrapContext, async () => {
        throw new ApplicationHttpError('timeout');
      });
      await expect(
        workflow.activate({
          context: bootstrapContext,
          local: ready.bootstrap,
          password,
          recoveryKey,
        }),
      ).resolves.toEqual({ status: 'emission-uncertain' });
      await ready.close();

      const { createInitialDeviceApplication } =
        await import('../src/composition/initial-device-application.js');
      const sessionToken = `s1.${bootstrapContext.sessionId}.${'A'.repeat(43)}`;
      const identity = {
        accountId: bootstrapContext.account,
        deviceId: bootstrapContext.device,
        sessionId: bootstrapContext.sessionId,
        expiresAt: '2099-12-16T12:00:00.000Z',
      };
      let persistedBearer: string | null = null;
      let persistedMetadata: string | null = null;
      const persistence = createSessionPersistence({
        secret: {
          async read() {
            return persistedBearer;
          },
          async write(value) {
            persistedBearer = value;
          },
        },
        metadata: {
          async read() {
            return persistedMetadata;
          },
          async write(value) {
            persistedMetadata = value;
          },
        },
      });
      await persistence.saveLogin({
        sessionToken,
        session: { ...identity, deviceState: 'authorized' },
      });
      appAdapters.createExpoSessionPersistence.mockReturnValue(persistence);
      appAdapters.discoverLocalStoreReservation.mockResolvedValue({
        status: 'reserved',
        context: {
          account: bootstrapContext.account,
          device: bootstrapContext.device,
          vaultId: bootstrapContext.vaultId,
        },
      });
      appAdapters.request.mockResolvedValue({
        ...identity,
        deviceState: 'authorized',
        credentialRevision: '17',
      });
      appAdapters.createVaultNativeProvider.mockClear();
      const opens = vi.fn();
      const closes = vi.fn();
      appAdapters.openExistingStore.mockImplementation(async () => {
        const store = await fixture.openExistingStore();
        const closeStore = store.close.bind(store);
        opens();
        vi.spyOn(store, 'close').mockImplementation(async () => {
          closes();
          await closeStore();
          if (closes.mock.calls.length === failOnClose) {
            throw new Error('Synthetic close response lost');
          }
        });
        return store;
      });
      appAdapters.requestWithStatus.mockImplementation(async (request) =>
        committedReceipt(request.body),
      );
      const app = createInitialDeviceApplication({
        origin: 'https://api.fixture.invalid',
        timeoutMs: 1_000,
        maxResponseBytes: 131_072,
        recoveryBackupConfirmation: { confirmRecoveryBackup: async () => null },
      });

      await expect(app.recoverReceipt()).rejects.toMatchObject({
        code: 'INITIAL_DEVICE_STORE_CLOSE_FAILED',
      });
      expect(appAdapters.createVaultNativeProvider).not.toHaveBeenCalled();
      expect(appAdapters.openFreshStore).not.toHaveBeenCalled();
      expect(opens).toHaveBeenCalledTimes(failOnClose);
      expect(closes).toHaveBeenCalledTimes(failOnClose);
      expect(appAdapters.request).toHaveBeenCalledOnce();
      expect(appAdapters.requestWithStatus).toHaveBeenCalledTimes(failOnClose === 1 ? 0 : 1);

      await expect(app.login({ email: 'user@example.com', password })).rejects.toMatchObject({
        code: 'INITIAL_DEVICE_STORE_CLOSE_FAILED',
      });
      await expect(app.discoverLocalContext()).rejects.toMatchObject({
        code: 'INITIAL_DEVICE_STORE_CLOSE_FAILED',
      });
      await expect(
        app.initializeLocal({
          context: { ...bootstrapContext },
          mode: 'create',
          password,
          recoveryKey: new Uint8Array(32).fill(12),
        }),
      ).rejects.toMatchObject({ code: 'INITIAL_DEVICE_STORE_CLOSE_FAILED' });
      await expect(app.close()).rejects.toMatchObject({
        code: 'INITIAL_DEVICE_STORE_CLOSE_FAILED',
      });
      await expect(app.close()).rejects.toMatchObject({
        code: 'INITIAL_DEVICE_STORE_CLOSE_FAILED',
      });
      expect(closes).toHaveBeenCalledTimes(failOnClose);

      const reopened = await fixture.openExistingStore();
      try {
        const raw = await reopened.getMetadata(initialBootstrapOperationMetadataKey);
        expect(JSON.parse(raw!).status).toBe(
          failOnClose === 1 ? 'emission-uncertain' : 'committed',
        );
      } finally {
        await reopened.close();
      }
    },
    15_000,
  );

  it('inspects an interrupted reservation as pending without repairing or replacing it', async () => {
    expect(await startFixtureProcess(directory, 'reservation')).toEqual([null, 'SIGKILL']);
    const before = await inspect();
    const state = await inspectExistingLocalInitialization(context, fixture);
    const after = await inspect();
    expect(state).toEqual({ status: 'pending', operationMetadata: null });
    expect(after.raw).toBe(before.raw);
    expect(after.local).toEqual(before.local);
  }, 15000);

  it('inspects a ready attempt without constructing or exposing an SDK client', async () => {
    const ready = await create();
    await ready.close();
    const closeStore = vi.fn();
    const dependencies = {
      ...fixture,
      async openExistingStore() {
        const store = await fixture.openExistingStore();
        const close = store.close.bind(store);
        vi.spyOn(store, 'close').mockImplementation(async () => {
          closeStore();
          await close();
        });
        return store;
      },
    };
    await expect(inspectExistingLocalInitialization(context, dependencies)).resolves.toEqual({
      status: 'ready',
      operationMetadata: null,
    });
    expect(closeStore).toHaveBeenCalledOnce();
  }, 15000);

  it('closes SQLCipher when startup inspection rejects partial initialization metadata', async () => {
    const ready = await create();
    await ready.close();
    const closeStore = vi.fn();
    const dependencies = {
      ...fixture,
      async openExistingStore() {
        const store = await fixture.openExistingStore();
        await store.setMetadata(key, '{malformed');
        const close = store.close.bind(store);
        vi.spyOn(store, 'close').mockImplementation(async () => {
          closeStore();
          await close();
        });
        return store;
      },
    };
    await expect(inspectExistingLocalInitialization(context, dependencies)).rejects.toMatchObject({
      code: 'STATE',
    });
    expect(closeStore).toHaveBeenCalledOnce();
  }, 15000);

  async function inspect() {
    const store = await fixture.openExistingStore();
    try {
      return { raw: await store.getMetadata(key), local: await readLocalIdentity(store) };
    } finally {
      await store.close();
    }
  }

  it('reserves one of two candidates and opens the exact publication through both real envelopes', async () => {
    const argon2 = { derive: vi.fn(fixture.argon2.derive) };
    let reserved: string | null | undefined;
    let store: Store | undefined;
    const dependencies = {
      ...fixture,
      argon2,
      async openFreshStore() {
        store = monitor(await fixture.openFreshStore(), (phase, timing, value) => {
          if (phase === 'reservation' && timing === 'after') reserved = value;
        });
        const setLogger = store.setLogger.bind(store);
        vi.spyOn(store, 'setLogger').mockImplementation((logger) => {
          expect(store?.storeIdentityKey).toHaveBeenCalledTimes(1);
          expect(store?.compareAndSetMetadata).toHaveBeenCalledTimes(2);
          setLogger(logger);
        });
        return store;
      },
    };
    const otherKey = await generateRecoveryKey(fixture.random);
    try {
      const results = await Promise.allSettled([
        create(dependencies),
        create(dependencies, otherKey),
      ]);
      const [winner] = results.filter((item) => item.status === 'fulfilled');
      if (winner) close.push(winner.value.close);
      expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((item) => item.status === 'rejected')).toHaveLength(1);
      expect(winner).toBeDefined();
      const ready = winner!.value;
      expect(ready.client.address().deviceId).toBe(1);
      await expect(fixture.openExistingStore()).rejects.toMatchObject({ code: 'INVALID_STATE' });
      expect(await startFixtureProcess(directory, 'busy')).toEqual([0, null]);
      expect(argon2.derive).toHaveBeenCalledTimes(2);
      const publication = new TextDecoder().decode(ready.publication);
      expect(publication === fields(reserved ?? null).publication).toBe(true);
      const opened = await openAccountVaultWithPassword(
        ready.publication,
        password,
        context,
        fixture.argon2,
      );
      const keyResults = await Promise.all([
        openAccountVaultWithRecoveryKey(ready.publication, recoveryKey, context),
        openAccountVaultWithRecoveryKey(ready.publication, otherKey, context),
      ]);
      expect(keyResults.map((item) => item.ok)).toEqual([
        results[0]?.status === 'fulfilled',
        results[1]?.status === 'fulfilled',
      ]);
      try {
        expect(opened.ok).toBe(true);
        if (opened.ok) {
          const decoded = decodeRecoveryPayloadV1(opened.plaintext);
          expect(decoded.ok && decoded.payload.archiveKeys.length === 0).toBe(true);
          if (decoded.ok)
            for (const bytes of Object.values(decoded.payload.identity)) bytes.fill(0);
        }
      } finally {
        for (const item of [opened, ...keyResults]) if (item.ok) item.plaintext.fill(0);
      }
      await ready.close();
      const durable = await inspect();
      expect(fields(durable.raw).publication === publication).toBe(true);
      expect(fields(durable.raw).status).toBe('ready');
    } finally {
      otherKey.fill(0);
    }
  }, 15000);

  it('refuses a real local attempt belonging to another device of the authenticated account', async () => {
    const derive = vi.fn(fixture.argon2.derive);
    const ready = await create({ ...fixture, argon2: { derive } });
    close.push(ready.close);
    const requestWithStatus = vi.fn().mockRejectedValue(new ApplicationHttpError('timeout'));
    const { workflow } = await bootstrapFixture(bootstrapContext, requestWithStatus);
    const input = { context: bootstrapContext, local: ready.bootstrap, password, recoveryKey };

    await expect(workflow.activate(input)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(workflow.replayActivation(input)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(workflow.recoverReceipt(input)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(requestWithStatus).not.toHaveBeenCalled();
    expect(await ready.bootstrap.bootstrapOperationMetadata.read()).toBeNull();
    expect(derive).toHaveBeenCalledTimes(2);
  });

  it('refuses mixed capabilities from two real attempts with the same context', async () => {
    const otherRoot = await mkdtemp(join(directory, 'other-attempt-'));
    const derive = vi.fn(fixture.argon2.derive);
    const request = { mode: 'create', password, recoveryKey } as const;
    const first = await initializeLocalCrypto(bootstrapContext, request, {
      ...fixture,
      argon2: { derive },
    });
    close.push(first.close);
    const second = await initializeLocalCrypto(bootstrapContext, request, {
      ...nodeInitializationFixture(otherRoot),
      argon2: { derive },
    });
    close.push(second.close);
    const requestWithStatus = vi.fn();
    const { workflow } = await bootstrapFixture(bootstrapContext, requestWithStatus);
    const input = { context: bootstrapContext, password, recoveryKey };
    const mixedJournal = {
      ...first.bootstrap,
      bootstrapOperationMetadata: second.bootstrap.bootstrapOperationMetadata,
    };
    const mixedVerifier = {
      ...first.bootstrap,
      verifyRecoveryKey: second.bootstrap.verifyRecoveryKey,
    };
    expect(first.bootstrap.publicationDigest).not.toEqual(second.bootstrap.publicationDigest);
    for (const local of [mixedJournal, mixedVerifier]) {
      await expect(workflow.activate({ ...input, local })).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
      await expect(workflow.replayActivation({ ...input, local })).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
      await expect(workflow.recoverReceipt({ ...input, local })).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
    }
    expect(requestWithStatus).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(4);
    expect(await first.bootstrap.bootstrapOperationMetadata.read()).toBeNull();
    expect(await second.bootstrap.bootstrapOperationMetadata.read()).toBeNull();
  });

  it('refuses cold context substitution at the capability and persisted attempt boundaries', async () => {
    const ready = await create();
    close.push(ready.close);
    await ready.close();
    const openExistingStore = vi.fn(fixture.openExistingStore);
    const requestWithStatus = vi.fn();
    const { workflow } = await bootstrapFixture(bootstrapContext, requestWithStatus);
    const cold = createExistingBootstrapMetadataCapability(context, { openExistingStore });
    await expect(
      workflow.recoverReceipt({ context: bootstrapContext, local: cold }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      workflow.recoverReceipt({
        context: bootstrapContext,
        local: { ...cold, context: bootstrapContext },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(openExistingStore).not.toHaveBeenCalled();

    // The injected opener returns the real first device's file for the other device.
    const wrongStore = createExistingBootstrapMetadataCapability(bootstrapContext, {
      openExistingStore,
    });
    await expect(
      workflow.recoverReceipt({ context: bootstrapContext, local: wrongStore }),
    ).rejects.toMatchObject({ code: 'CONTEXT' });
    expect(openExistingStore).toHaveBeenCalledOnce();
    expect(requestWithStatus).not.toHaveBeenCalled();
    expect((await readExistingBootstrapAttempt(context, fixture)).operationMetadata).toBeNull();
  });

  it.each([
    ['account', { toString: () => context.account }],
    ['device', { toString: () => context.device }],
    ['vaultId', { toString: () => context.vaultId }],
    ['account', 123],
  ] as const)('refuses invalid type for %s before opening a store', async (field, value) => {
    // Runtime input deliberately violates the TypeScript contract.
    const invalid = { ...context, [field]: value } as typeof context;
    const dependencies = {
      ...fixture,
      openFreshStore: vi.fn(fixture.openFreshStore),
      openExistingStore: vi.fn(fixture.openExistingStore),
    };
    await expect(
      initializeLocalCrypto(invalid, { mode: 'create', password, recoveryKey }, dependencies),
    ).rejects.toMatchObject({ code: 'CONTEXT' });
    await expect(readExistingBootstrapAttempt(invalid, dependencies)).rejects.toMatchObject({
      code: 'CONTEXT',
    });
    expect(() => createExistingBootstrapMetadataCapability(invalid, dependencies)).toThrow(
      'CONTEXT',
    );
    expect(dependencies.openFreshStore).not.toHaveBeenCalled();
    expect(dependencies.openExistingStore).not.toHaveBeenCalled();
  });

  it('recovers a durably prepared journal after SQLCipher closes without sending or writing', async () => {
    const warmStore = await fixture.openFreshStore();
    const warmClose = vi.spyOn(warmStore, 'close');
    const ready = await initializeLocalCrypto(
      bootstrapContext,
      { mode: 'create', password, recoveryKey },
      { ...fixture, openFreshStore: async () => warmStore },
    );
    close.push(ready.close);
    const write = warmStore.compareAndSetMetadata.bind(warmStore);
    const beforeEmission = vi.fn<(previous: string, next: string | null) => never>(() => {
      throw new Error('Synthetic stop before persisting emission');
    });
    vi.spyOn(warmStore, 'compareAndSetMetadata').mockImplementation((name, previous, next) => {
      if (name === initialBootstrapOperationMetadataKey && previous !== null) {
        beforeEmission(previous, next);
      }
      return write(name, previous, next);
    });
    const requestWithStatus = vi.fn<BootstrapHttpClient['requestWithStatus']>();
    const { workflow } = await bootstrapFixture(bootstrapContext, requestWithStatus);
    await expect(
      workflow.activate({
        context: bootstrapContext,
        local: ready.bootstrap,
        recoveryKey,
        password,
      }),
    ).resolves.toEqual({ status: 'not-sent' });
    const prepared = await warmStore.getMetadata(initialBootstrapOperationMetadataKey);
    expect(JSON.parse(prepared!)).toMatchObject({ status: 'prepared' });
    expect(beforeEmission).toHaveBeenCalledExactlyOnceWith(prepared, expect.any(String));
    expect(JSON.parse(beforeEmission.mock.calls[0]![1]!)).toMatchObject({
      status: 'emission-uncertain',
    });
    await ready.close();
    expect(warmClose).toHaveBeenCalledOnce();

    const coldStore = await fixture.openExistingStore();
    expect(coldStore).not.toBe(warmStore);
    const coldRead = vi.spyOn(coldStore, 'getMetadata');
    const coldClose = vi.spyOn(coldStore, 'close');
    const coldSet = vi.spyOn(coldStore, 'setMetadata');
    const coldCompareAndSet = vi.spyOn(coldStore, 'compareAndSetMetadata');
    const openExistingStore = vi.fn(async () => coldStore);
    const metadata = createExistingBootstrapMetadataCapability(bootstrapContext, {
      openExistingStore,
    });
    const { workflow: coldWorkflow } = await bootstrapFixture(bootstrapContext, requestWithStatus);
    await expect(
      coldWorkflow.recoverReceipt({ context: bootstrapContext, local: metadata }),
    ).resolves.toEqual({ status: 'not-sent' });
    expect(openExistingStore).toHaveBeenCalledOnce();
    expect(coldClose).toHaveBeenCalledOnce();
    expect(await coldRead.mock.results[1]?.value).toBe(prepared);
    expect(coldRead).toHaveBeenNthCalledWith(2, initialBootstrapOperationMetadataKey);
    expect(requestWithStatus).not.toHaveBeenCalled();
    expect(coldSet).not.toHaveBeenCalled();
    expect(coldCompareAndSet).not.toHaveBeenCalled();
  });

  it('counts real vault opens and SQLCipher journal I/O through activation, replay and cold receipt', async () => {
    const argon2 = { derive: vi.fn(fixture.argon2.derive) };
    const warm = { opens: 0, closes: 0, reads: 0, writes: 0 };
    const cold = { opens: 0, closes: 0, reads: 0, writes: 0 };
    function instrument(store: Store, counts: typeof warm) {
      counts.opens++;
      const read = store.getMetadata.bind(store);
      vi.spyOn(store, 'getMetadata').mockImplementation(async (name) => {
        if (name === initialBootstrapOperationMetadataKey) counts.reads++;
        return read(name);
      });
      const write = store.compareAndSetMetadata.bind(store);
      vi.spyOn(store, 'compareAndSetMetadata').mockImplementation(async (name, previous, next) => {
        if (name === initialBootstrapOperationMetadataKey) counts.writes++;
        return write(name, previous, next);
      });
      const closeStore = store.close.bind(store);
      vi.spyOn(store, 'close').mockImplementation(async () => {
        counts.closes++;
        await closeStore();
      });
      return store;
    }
    const ready = await initializeLocalCrypto(
      bootstrapContext,
      { mode: 'create', password, recoveryKey },
      {
        ...fixture,
        argon2,
        async openFreshStore() {
          return instrument(await fixture.openFreshStore(), warm);
        },
      },
    );
    close.push(ready.close);
    expect(warm).toEqual({ opens: 1, closes: 0, reads: 0, writes: 0 });
    const recoveryProof = await ready.bootstrap.verifyRecoveryKey({
      account: context.account,
      vaultId: context.vaultId,
      publicationBytes: ready.publication,
      recoveryKey,
    });
    expect(recoveryProof.method).toBe('account-vault-v1-recovery-open');
    expect(argon2.derive).toHaveBeenCalledTimes(2);
    await expect(
      ready.bootstrap.verifyActivationPassword({
        account: 'another-account',
        vaultId: context.vaultId,
        publicationBytes: ready.publication,
        password,
      }),
    ).rejects.toMatchObject({ code: 'ACCESS' });
    const divergentPublication = Uint8Array.from(ready.publication);
    divergentPublication[0] = (divergentPublication[0] ?? 0) ^ 1;
    await expect(
      ready.bootstrap.verifyActivationPassword({
        account: context.account,
        vaultId: context.vaultId,
        publicationBytes: divergentPublication,
        password,
      }),
    ).rejects.toMatchObject({ code: 'ACCESS' });
    expect(argon2.derive).toHaveBeenCalledTimes(2);

    const sent: unknown[] = [];
    await expect(
      ready.bootstrap.verifyActivationPassword({
        account: context.account,
        vaultId: context.vaultId,
        publicationBytes: ready.publication,
        password: 'synthetic incompatible password',
      }),
    ).rejects.toMatchObject({ code: 'ACCESS' });
    expect(argon2.derive).toHaveBeenCalledTimes(3);
    const { workflow, setDeviceState } = await bootstrapFixture(bootstrapContext, async (input) => {
      sent.push(input.body);
      const body = input.body as { password?: string };
      if (!input.path.endsWith('/receipt')) {
        expect(body.password).toBe(password);
        throw new ApplicationHttpError('timeout');
      }
      expect(body).not.toHaveProperty('password');
      expect(cold.closes).toBe(cold.opens);
      return committedReceipt(input.body);
    });
    const input = {
      context: bootstrapContext,
      local: ready.bootstrap,
      recoveryKey,
    };
    await setDeviceState('authorized');
    await expect(workflow.activate({ ...input, password })).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
    expect(warm).toEqual({ opens: 1, closes: 0, reads: 0, writes: 0 });
    expect(argon2.derive).toHaveBeenCalledTimes(3);
    expect(sent).toHaveLength(0);
    await setDeviceState('pending');
    await expect(
      workflow.activate({ ...input, password: 'synthetic incompatible password' }),
    ).rejects.toMatchObject({ code: 'ACCESS' });
    expect(sent).toHaveLength(0);
    expect(await ready.bootstrap.bootstrapOperationMetadata.read()).toBeNull();
    expect(argon2.derive).toHaveBeenCalledTimes(4);

    const beforeActivation = { ...warm };
    await expect(workflow.activate({ ...input, password })).resolves.toEqual({
      status: 'emission-uncertain',
    });
    expect(sent).toHaveLength(1);
    expect(argon2.derive).toHaveBeenCalledTimes(5);
    expect(warm).toEqual({ opens: 1, closes: 0, reads: beforeActivation.reads + 3, writes: 2 });

    // The activation may have succeeded although the response was lost.
    await setDeviceState('authorized');
    await expect(workflow.replayActivation({ ...input, password })).resolves.toEqual({
      status: 'emission-uncertain',
    });
    expect(sent).toHaveLength(2);
    expect(argon2.derive).toHaveBeenCalledTimes(6);
    expect(warm).toEqual({ opens: 1, closes: 0, reads: beforeActivation.reads + 5, writes: 2 });
    await ready.close();
    expect(warm.closes).toBe(1);

    const metadata = createExistingBootstrapMetadataCapability(bootstrapContext, {
      async openExistingStore() {
        return instrument(await fixture.openExistingStore(), cold);
      },
    });
    const coldInput = {
      context: bootstrapContext,
      local: metadata,
    };
    await expect(workflow.recoverReceipt(coldInput)).resolves.toEqual({
      status: 'committed',
      source: 'server',
    });
    expect(cold).toEqual({ opens: 2, closes: 2, reads: 2, writes: 1 });
    expect(sent).toHaveLength(3);
    const original = sent[0] as { password: string; request: unknown; candidateDigest: string };
    expect(sent[1]).toEqual(original);
    expect(sent[2]).toEqual({
      request: original.request,
      candidateDigest: original.candidateDigest,
    });
    await expect(workflow.recoverReceipt(coldInput)).resolves.toEqual({
      status: 'committed',
      source: 'local-journal',
    });
    expect(cold).toEqual({ opens: 3, closes: 3, reads: 3, writes: 1 });
    expect(sent).toHaveLength(3);
    expect(argon2.derive).toHaveBeenCalledTimes(6);
  }, 15000);

  it('does not confirm a cold receipt if the persisted publication changes before CAS', async () => {
    const derive = vi.fn(fixture.argon2.derive);
    const ready = await initializeLocalCrypto(
      bootstrapContext,
      { mode: 'create', password, recoveryKey },
      { ...fixture, argon2: { derive } },
    );
    close.push(ready.close);
    let modifiedManifest: string | undefined;
    const requestWithStatus = vi.fn<BootstrapHttpClient['requestWithStatus']>(async (input) => {
      if (!input.path.endsWith('/receipt')) throw new ApplicationHttpError('timeout');
      // This disposable fixture replaces only the publication after the cold reader closed.
      const store = await fixture.openExistingStore();
      try {
        const manifest = await store.getMetadata(key);
        const publication = fields(manifest).publication!;
        const changed = `${publication.slice(0, -2)} ${publication.slice(-2)}`;
        modifiedManifest = JSON.stringify({ ...JSON.parse(manifest!), publication: changed });
        await store.setMetadata(key, modifiedManifest);
      } finally {
        await store.close();
      }
      return committedReceipt(input.body);
    });
    const { workflow } = await bootstrapFixture(bootstrapContext, requestWithStatus);
    await expect(
      workflow.activate({
        context: bootstrapContext,
        local: ready.bootstrap,
        password,
        recoveryKey,
      }),
    ).resolves.toEqual({ status: 'emission-uncertain' });
    const originalJournal = await ready.bootstrap.bootstrapOperationMetadata.read();
    expect(originalJournal).toContain('emission-uncertain');
    await ready.close();

    const differentSession = {
      ...bootstrapContext,
      sessionId: '41b90184-edc8-4e1c-8a03-85fe49576149',
    };
    const other = await bootstrapFixture(differentSession, requestWithStatus);
    const originalStore = createExistingBootstrapMetadataCapability(bootstrapContext, fixture);
    await expect(
      other.workflow.recoverReceipt({ context: differentSession, local: originalStore }),
    ).rejects.toMatchObject({ code: 'STATE' });
    expect(requestWithStatus).toHaveBeenCalledOnce();

    const compareAndSet = vi.fn();
    const openExistingStore = vi.fn(async () => {
      const store = await fixture.openExistingStore();
      const compare = store.compareAndSetMetadata.bind(store);
      vi.spyOn(store, 'compareAndSetMetadata').mockImplementation(async (...args) => {
        compareAndSet(...args);
        return compare(...args);
      });
      return store;
    });
    const local = createExistingBootstrapMetadataCapability(bootstrapContext, {
      openExistingStore,
    });
    await expect(workflow.recoverReceipt({ context: bootstrapContext, local })).resolves.toEqual({
      status: 'emission-uncertain',
    });
    expect(openExistingStore).toHaveBeenCalledTimes(2);
    expect(compareAndSet).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(3);
    expect(requestWithStatus).toHaveBeenCalledTimes(2);
    const sent = requestWithStatus.mock.calls.map(([request]) => request.body);
    expect(sent[0]).toMatchObject(sent[1] as object);
    expect((await inspect()).raw === modifiedManifest).toBe(true);
    expect(await local.read()).toBe(originalJournal);
  });

  it.each(['reservation', 'identity', 'ready'] as const)(
    'reopens after SIGKILL immediately after %s and performs only the missing writes',
    async (phase) => {
      const result = await startFixtureProcess(directory, phase);
      expect(result).toEqual([null, 'SIGKILL']);
      const before = await inspect();
      expect(fields(before.raw).status).toBe(phase === 'ready' ? 'ready' : 'pending');
      expect(before.local.identity !== null).toBe(phase !== 'reservation');
      const writes: Phase[] = [];
      const ready = await resume({
        ...fixture,
        openExistingStore: async () =>
          monitor(await fixture.openExistingStore(), (name, timing) => {
            if (timing === 'after') writes.push(name);
          }),
      });
      close.push(ready.close);
      expect(writes).toEqual(
        phase === 'reservation' ? ['identity', 'ready'] : phase === 'identity' ? ['ready'] : [],
      );
      expect(new TextDecoder().decode(ready.publication) === fields(before.raw).publication).toBe(
        true,
      );
      await ready.close();
      const after = await inspect();
      expect(fields(after.raw).status).toBe('ready');
      expect(after.local.registrationId).toBe(fields(before.raw).registrationId);
      if (before.local.identity)
        expect(matchesLocalIdentity(after.local, before.local.identity)).toBe(true);
    },
    15000,
  );

  it.each([
    ['reservation', 'before'],
    ['reservation', 'after'],
    ['identity', 'before'],
    ['identity', 'after'],
    ['ready', 'before'],
    ['ready', 'after'],
  ] as const)(
    'reconciles uncertainty on %s %s the write',
    async (phase, timing) => {
      const dependency = {
        ...fixture,
        openFreshStore: async () =>
          monitor(await fixture.openFreshStore(), (candidate, when) => {
            if (candidate === phase && when === timing) throw new Error('Synthetic write fault');
          }),
      };
      if (timing === 'after') {
        const result = await create(dependency);
        close.push(result.close);
        await result.close();
        expect(fields((await inspect()).raw).status).toBe('ready');
        return;
      }
      await expect(create(dependency)).rejects.toMatchObject({ code: 'OUTCOME_UNKNOWN' });
      const before = await inspect();
      if (phase === 'reservation') {
        expect(before.raw).toBeNull();
        expect(before.local.identity).toBeNull();
        await expect(resume()).rejects.toMatchObject({ code: 'STATE' });
        return;
      }
      expect(fields(before.raw).status).toBe('pending');
      expect(before.local.hasIdentity).toBe(phase === 'ready');
      const result = await resume();
      close.push(result.close);
      expect(new TextDecoder().decode(result.publication) === fields(before.raw).publication).toBe(
        true,
      );
    },
    15000,
  );

  it.each(['reservation', 'identity', 'ready'] as const)(
    'leaves an unreadable %s outcome for the next owner to reconcile',
    async (phase) => {
      let started = false;
      const dependencies = {
        ...fixture,
        async openFreshStore() {
          let unreadable = false;
          const store = monitor(await fixture.openFreshStore(), (current, timing) => {
            if (current === phase && timing === 'after') {
              unreadable = true;
              throw new Error('Synthetic lost write response');
            }
          });
          const metadata = store.getMetadata.bind(store);
          vi.spyOn(store, 'getMetadata').mockImplementation(async (name) => {
            if (unreadable) throw new Error('Synthetic lost connection');
            return metadata(name);
          });
          const identity = store.getIdentityKey.bind(store);
          vi.spyOn(store, 'getIdentityKey').mockImplementation(async (type) => {
            if (unreadable) throw new Error('Synthetic lost connection');
            return identity(type);
          });
          vi.spyOn(store, 'setLogger').mockImplementation(() => {
            started = true;
          });
          return store;
        },
      };
      await expect(create(dependencies)).rejects.toMatchObject({ code: 'OUTCOME_UNKNOWN' });
      expect(started).toBe(false);
      const durable = await inspect();
      const ready = await resume();
      close.push(ready.close);
      expect(new TextDecoder().decode(ready.publication) === fields(durable.raw).publication).toBe(
        true,
      );
      if (durable.local.identity) {
        expect(
          matchesLocalIdentity(await readLocalIdentity(ready.storage), durable.local.identity),
        ).toBe(true);
      }
    },
    15000,
  );

  it('refuses an absent store on resume and leaves its namespace available for creation', async () => {
    await expect(resume()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    const ready = await create();
    close.push(ready.close);
    expect(ready.status).toBe('ready');
  });

  it('verifies the exact recovery envelope against the locally imported identity without another KDF', async () => {
    const derive = vi.fn(fixture.argon2.derive);
    const ready = await create({ ...fixture, argon2: { derive } });
    close.push(ready.close);
    const countAfterCreation = derive.mock.calls.length;
    const proof = await ready.bootstrap.verifyRecoveryKey({
      account: context.account,
      vaultId: context.vaultId,
      publicationBytes: Uint8Array.from(ready.publication),
      recoveryKey,
    });
    expect(proof).toEqual({
      method: 'account-vault-v1-recovery-open',
      account: context.account,
      vaultId: context.vaultId,
      publicationDigest: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      recoveryRevision: 1,
    });
    expect(derive).toHaveBeenCalledTimes(countAfterCreation);
    await expect(
      ready.bootstrap.verifyRecoveryKey({
        account: context.account,
        vaultId: context.vaultId,
        publicationBytes: Uint8Array.from(ready.publication),
        recoveryKey: new Uint8Array(32).fill(9),
      }),
    ).rejects.toThrow();
    const changed = Uint8Array.from(ready.publication);
    changed[0] = changed[0]! ^ 1;
    await expect(
      ready.bootstrap.verifyRecoveryKey({
        account: context.account,
        vaultId: context.vaultId,
        publicationBytes: changed,
        recoveryKey,
      }),
    ).rejects.toThrow();
    expect(derive).toHaveBeenCalledTimes(countAfterCreation);
  });

  it('rejects a present identity and registration-only state without modifying either', async () => {
    const store = await fixture.openFreshStore();
    const identity = { ...(await generateIdentityKeyPair()), registrationId: 41 };
    try {
      await store.setLocalRegistrationId(41);
    } finally {
      await store.close();
    }
    await expect(resume()).rejects.toMatchObject({ code: 'STATE' });
    const partial = await inspect();
    expect(partial.local.identity).toBeNull();
    expect(partial.local.registrationId).toBe(41);
    const opened = await fixture.openExistingStore();
    await opened.storeIdentityKey(identity);
    await opened.close();
    await expect(
      create({ ...fixture, openFreshStore: fixture.openExistingStore }),
    ).rejects.toMatchObject({ code: 'STATE' });
    await expect(resume()).rejects.toMatchObject({ code: 'STATE' });
    expect(matchesLocalIdentity((await inspect()).local, identity)).toBe(true);
  });

  it('refuses wrong credentials, contexts and damaged records, then resumes by recovery key', async () => {
    const ready = await create();
    close.push(ready.close);
    await ready.close();
    const before = await inspect();
    const attempt = before.raw!;
    const derive = vi.fn(fixture.argon2.derive);
    const dependencies = { ...fixture, argon2: { derive } };
    for (const password of ['', 'é'.repeat(513)]) {
      await expect(
        initializeLocalCrypto(
          context,
          { mode: 'resume', access: { type: 'password', password } },
          dependencies,
        ),
      ).rejects.toMatchObject({ code: 'ACCESS' });
    }
    expect(derive).not.toHaveBeenCalled();
    derive.mockRejectedValueOnce(new Error('Synthetic native exception'));
    await expect(
      initializeLocalCrypto(
        context,
        { mode: 'resume', access: { type: 'password', password } },
        dependencies,
      ),
    ).rejects.toMatchObject({
      code: 'ACCESS',
      message: 'Local cryptographic initialization: ACCESS',
    });
    expect(derive).toHaveBeenCalledOnce();
    for (const access of [
      { type: 'password', password: 'incorrect' },
      { type: 'recovery', recoveryKey: new Uint8Array(32) },
    ] as const) {
      await expect(
        initializeLocalCrypto(context, { mode: 'resume', access }, dependencies),
      ).rejects.toMatchObject({ code: 'ACCESS' });
    }
    expect(derive).toHaveBeenCalledTimes(2);
    for (const wrong of [
      { ...context, device: 'wrong-device' },
      { ...context, account: context.vaultId },
      { ...context, vaultId: context.account },
    ]) {
      await expect(
        initializeLocalCrypto(
          wrong,
          { mode: 'resume', access: { type: 'password', password } },
          fixture,
        ),
      ).rejects.toMatchObject({ code: 'CONTEXT' });
    }
    const damagedRecords = [
      ['{', 'STATE'],
      [attempt.replace('{"version":1,', '{"version":1,"version":1,'), 'STATE'],
      [JSON.stringify({ ...fields(attempt), extra: 0 }), 'STATE'],
      [attempt.replace('"publication":"', '"publication":"altered'), 'ACCESS'],
      [attempt.replace(/"registrationId":\d+/u, '"registrationId":0'), 'STATE'],
    ] as const;
    for (const [raw, code] of damagedRecords) {
      const store = await fixture.openExistingStore();
      await store.setMetadata(key, raw);
      await store.close();
      await expect(
        initializeLocalCrypto(
          context,
          { mode: 'resume', access: { type: 'password', password } },
          dependencies,
        ),
      ).rejects.toMatchObject({ code });
      const unchanged = await inspect();
      expect(
        unchanged.raw === raw && matchesLocalIdentity(unchanged.local, before.local.identity!),
      ).toBe(true);
    }
    const store = await fixture.openExistingStore();
    await store.setMetadata(key, attempt);
    await store.close();
    expect(derive).toHaveBeenCalledTimes(2);
    const resumed = await initializeLocalCrypto(
      context,
      { mode: 'resume', access: { type: 'recovery', recoveryKey } },
      fixture,
    );
    close.push(resumed.close);
    expect(new TextDecoder().decode(resumed.publication) === fields(attempt).publication).toBe(
      true,
    );
  }, 15000);

  it.each(['missing identity', 'different identity', 'different ID', 'read failure'] as const)(
    'preserves durable state on %s under ready',
    async (scenario) => {
      const ready = await create();
      close.push(ready.close);
      await ready.close();
      const store = await fixture.openExistingStore();
      const raw = await store.getMetadata(key);
      if (scenario === 'missing identity') await store.deleteIdentityKey('aci');
      if (scenario === 'different identity')
        await store.storeIdentityKey({
          ...(await generateIdentityKeyPair()),
          registrationId: fields(raw).registrationId!,
        });
      if (scenario === 'different ID') {
        await store.setLocalRegistrationId(fields(raw).registrationId === 1 ? 2 : 1);
      }
      await store.close();
      const before = await inspect();
      await expect(
        initializeLocalCrypto(
          context,
          { mode: 'resume', access: { type: 'password', password } },
          {
            ...fixture,
            async openExistingStore() {
              const opened = await fixture.openExistingStore();
              if (scenario === 'read failure')
                vi.spyOn(opened, 'getIdentityKey').mockRejectedValueOnce(
                  new Error('Synthetic read failure'),
                );
              return opened;
            },
          },
        ),
      ).rejects.toMatchObject({ code: scenario === 'read failure' ? 'UNAVAILABLE' : 'STATE' });
      const after = await inspect();
      expect(after.raw === before.raw).toBe(true);
      expect(after.local.registrationId).toBe(before.local.registrationId);
      if (before.local.identity)
        expect(matchesLocalIdentity(after.local, before.local.identity)).toBe(true);
      else expect(after.local.identity).toBeNull();
    },
    15000,
  );

  it('rejects a failed startup read without forwarding the SDK fallback identity write', async () => {
    let writes = 0;
    let startupReads = 0;
    await expect(
      create({
        ...fixture,
        async openFreshStore() {
          const store = monitor(await fixture.openFreshStore(), (phase, timing) => {
            if (phase === 'identity' && timing === 'after') writes++;
          });
          let start = false;
          const hasIdentityKey = store.hasIdentityKey.bind(store);
          vi.spyOn(store, 'hasIdentityKey').mockImplementation(async (...args) => {
            if (!start) return hasIdentityKey(...args);
            startupReads++;
            return false;
          });
          const setLogger = store.setLogger.bind(store);
          vi.spyOn(store, 'setLogger').mockImplementation((logger) => {
            start = true;
            setLogger(logger);
          });
          return store;
        },
      }),
    ).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(writes).toBe(1);
    expect(startupReads).toBe(1);
    const durable = await inspect();
    expect(fields(durable.raw).status).toBe('ready');
    const resumed = await resume();
    close.push(resumed.close);
    expect(
      matchesLocalIdentity(await readLocalIdentity(resumed.storage), durable.local.identity!),
    ).toBe(true);
  }, 15000);

  it('protects SDK registration metadata and rejects a mixed batch without applying any part', async () => {
    const initial = await create();
    await initial.close();
    const rawStore = await fixture.openExistingStore();
    await rawStore.setLocalRegistrationId(57, 'pni');
    const protectedKeys = [
      key,
      initialBootstrapOperationMetadataKey,
      'registrationId:aci',
      'registrationId:pni',
    ];
    const rawBefore = await Promise.all(protectedKeys.map((name) => rawStore.getMetadata(name)));
    const identityBefore = await readLocalIdentity(rawStore);
    expect(rawBefore[2] === String(identityBefore.registrationId) && rawBefore[3] === '57').toBe(
      true,
    );
    await rawStore.close();

    const ready = await resume();
    close.push(ready.close);
    const { storage } = ready;
    const ordinary = 'synthetic:receive-state';
    await storage.setMetadata(ordinary, 'before');
    const work = {
      workId: 'synthetic-work',
      revision: 1,
      stage: 'receipt-due',
      origin: 'caller',
      arrivalSeq: 1,
      receivedAt: 1,
      dueAt: 1,
      sizeBytes: 0,
      senderUserId: 'synthetic-peer',
      senderDeviceId: 1,
      messageId: 'synthetic-message',
    } as const;
    expect(await storage.putReceiveWork(work, null)).toBe(true);

    for (const [index, name] of protectedKeys.entries()) {
      for (const call of [
        () => storage.getMetadata(name),
        () => storage.setMetadata(name, '61'),
        () => storage.deleteMetadata(name),
        () => storage.compareAndSetMetadata(name, rawBefore[index]!, '61'),
        () =>
          storage.completeReceiveWork(work.workId, work.revision, [
            { key: ordinary, value: 'changed' },
            { key: name, value: null },
          ]),
      ])
        await expect(call()).rejects.toThrow('Local identity store access denied');
      expect(await storage.getMetadata(ordinary)).toBe('before');
      expect(await storage.getReceiveWork(work.workId)).toMatchObject(work);
    }
    expect(await storage.listMetadataKeys?.({ prefix: 'registrationId:' })).toEqual([]);
    expect(await storage.compareAndSetMetadata(ordinary, 'before', 'changed')).toBe(true);
    expect(
      await storage.completeReceiveWork(work.workId, work.revision, [
        { key: ordinary, value: 'completed' },
      ]),
    ).toBe(true);
    expect(await storage.getReceiveWork(work.workId)).toBeNull();
    expect(await storage.getMetadata(ordinary)).toBe('completed');
    await storage.deleteMetadata(ordinary);
    expect(await storage.getMetadata(ordinary)).toBeNull();
    await ready.close();

    const reopened = await fixture.openExistingStore();
    try {
      const after = await Promise.all(protectedKeys.map((name) => reopened.getMetadata(name)));
      expect(after.every((value, index) => value === rawBefore[index])).toBe(true);
      expect(
        matchesLocalIdentity(await readLocalIdentity(reopened), identityBefore.identity!),
      ).toBe(true);
      expect(await reopened.getLocalRegistrationId('pni')).toBe(57);
    } finally {
      await reopened.close();
    }
  }, 15000);

  it('refuses a ready store with a missing registration ID and preserves the hidden identity', async () => {
    const ready = await create();
    await ready.close();
    const store = await fixture.openExistingStore();
    const identity = (await readLocalIdentity(store)).identity!;
    const reservation = await store.getMetadata(key);
    await store.deleteMetadata('registrationId:aci');
    await store.close();

    await expect(resume()).rejects.toMatchObject({ code: 'STATE' });
    const reopened = await fixture.openExistingStore();
    try {
      expect((await reopened.getMetadata(key)) === reservation).toBe(true);
      expect(await reopened.getMetadata('registrationId:aci')).toBeNull();
      // Reveal the hidden keys in the synthetic store without writing either pair.
      await reopened.setLocalRegistrationId(identity.registrationId, 'aci');
      expect(matchesLocalIdentity(await readLocalIdentity(reopened), identity)).toBe(true);
    } finally {
      await reopened.close();
    }
  }, 15000);

  it('refuses a pending store with only a registration ID and keeps the original attempt', async () => {
    expect(await startFixtureProcess(directory, 'reservation')).toEqual([null, 'SIGKILL']);
    const store = await fixture.openExistingStore();
    const reservation = await store.getMetadata(key);
    const registrationId = fields(reservation).registrationId!;
    await store.setLocalRegistrationId(registrationId, 'aci');
    await store.close();

    await expect(resume()).rejects.toMatchObject({ code: 'STATE' });
    const after = await inspect();
    expect(after.raw === reservation).toBe(true);
    expect(after.local.identity).toBeNull();
    expect(after.local.registrationId).toBe(registrationId);
  }, 15000);

  it('characterizes hidden pending keys after a raw writer removes the registration ID', async () => {
    expect(await startFixtureProcess(directory, 'reservation')).toEqual([null, 'SIGKILL']);
    const store = await fixture.openExistingStore();
    const empty = await readLocalIdentity(store);
    const reservation = await store.getMetadata(key);
    const foreign = { ...(await generateIdentityKeyPair()), registrationId: 59 };
    await store.storeIdentityKey(foreign, 'aci');
    expect(matchesLocalIdentity(await readLocalIdentity(store), foreign)).toBe(true);
    // This store access deliberately violates the exclusive writer contract.
    await store.deleteMetadata('registrationId:aci');
    const hidden = await readLocalIdentity(store);
    expect(
      hidden.identity === empty.identity &&
        hidden.hasIdentity === empty.hasIdentity &&
        hidden.registrationId === empty.registrationId,
    ).toBe(true);
    expect(empty).toEqual({ identity: null, hasIdentity: false, registrationId: 0 });
    expect((await store.getMetadata(key)) === reservation).toBe(true);
    await store.close();

    const ready = await resume();
    close.push(ready.close);
    const after = await readLocalIdentity(ready.storage);
    expect(after.identity?.dhKey.publicKey !== foreign.dhKey.publicKey).toBe(true);
    expect(after.registrationId).toBe(fields(reservation).registrationId);
    expect(new TextDecoder().decode(ready.publication) === fields(reservation).publication).toBe(
      true,
    );
  }, 15000);

  it('blocks replacement, reset and metadata paths and allows real sessions and prekeys', async () => {
    const ready = await create();
    close.push(ready.close);
    const { storage, client } = ready;
    const before = await readLocalIdentity(storage);
    const otherIdentity = { ...(await generateIdentityKeyPair()), registrationId: 40 };
    for (const call of [
      () => storage.storeIdentityKey(otherIdentity, 'aci'),
      () => storage.deleteIdentityKey('aci'),
      () => storage.setLocalRegistrationId(12, 'aci'),
      () => storage.clearAllKeys(),
      () => storage.clearAllSessions(),
      () => storage.getMetadata(key),
      () => storage.setMetadata(key, 'other'),
      () => storage.deleteMetadata(key),
      () => storage.compareAndSetMetadata(key, null, 'other'),
      () => storage.completeReceiveWork('work', 1, [{ key, value: null }]),
    ])
      await expect(call()).rejects.toThrow('Local identity store access denied');
    expect(Reflect.get(storage, 'close')).toBeUndefined();
    expect(Reflect.get(storage, 'storage')).toBeUndefined();
    expect(await storage.listMetadataKeys?.({ prefix: key })).toEqual([]);
    await storage.setMetadata('synthetic:key', 'kept');
    expect(await storage.getMetadata('synthetic:key')).toBe('kept');
    const ownPrekeys = await generateEcOneTimePreKeys(1);
    await storage.storeEcOneTimePreKeys(ownPrekeys, 'aci');
    expect((await storage.getEcOneTimePreKeys('aci')).length).toBeGreaterThan(0);

    const peerStore = inMemoryStore();
    await peerStore.storeIdentityKey(otherIdentity, 'aci');
    await peerStore.setLocalRegistrationId(otherIdentity.registrationId, 'aci');
    const signed = await generateEcSignedPreKey(otherIdentity);
    const kem = await generateKyberLastResortPreKey(otherIdentity);
    await peerStore.storeEcSignedPreKey(signed, 'aci');
    await peerStore.storeKyberPreKey(kem, 'aci');
    const peer = await createSignalProtocolClient({
      identity: { userId: 'synthetic-peer' },
      adapters: { storage: peerStore },
      protocol: { contentRecovery: { mode: 'off' } },
    });

    close.push(() => peer.stop());
    await client.establishSession(peer.address(), {
      registrationId: otherIdentity.registrationId,
      deviceId: 1,
      identity: {
        version: 1,
        x25519PublicKey: otherIdentity.dhKey.publicKey,
        ed25519PublicKey: otherIdentity.signingKey.publicKey,
      },
      ecSignedPreKey: {
        keyId: signed.keyId,
        publicKey: signed.publicKey,
        signature: signed.signature,
      },
      kemLastResortPreKey: { keyId: kem.keyId, publicKey: kem.publicKey, signature: kem.signature },
    });
    expect(
      await peer.decryptMessage(
        client.address(),
        await client.encryptMessage(peer.address(), 'synthetic message'),
      ),
    ).toBe('synthetic message');
    await expect(client.clearAllData()).rejects.toThrow('Local identity store access denied');
    await expect(client.forceCompleteKeyReset()).rejects.toThrow('relay not configured');
    expect(await storage.hasSession(peer.address())).toBe(true);
    expect(matchesLocalIdentity(await readLocalIdentity(storage), before.identity!)).toBe(true);
    await ready.close();
    expect(fields((await inspect()).raw).status).toBe('ready');
  }, 15000);

  it('limits bootstrap journal access to the dedicated capability and reopens the exact local publication', async () => {
    const ready = await create();
    close.push(ready.close);
    const operation = JSON.stringify({
      version: 1,
      account: context.account,
      device: context.device,
      vaultId: context.vaultId,
      state: 'prepared',
    });
    expect(
      await ready.bootstrap.bootstrapOperationMetadata.compareAndSet(
        null,
        operation,
        ready.bootstrap.publicationDigest,
      ),
    ).toEqual({
      acquired: true,
      observed: operation,
    });
    expect(await ready.bootstrap.bootstrapOperationMetadata.read()).toBe(operation);
    await expect(ready.storage.getMetadata(initialBootstrapOperationMetadataKey)).rejects.toThrow();
    await expect(
      ready.storage.setMetadata(initialBootstrapOperationMetadataKey, 'ordinary-write'),
    ).rejects.toThrow();
    const publication = Uint8Array.from(ready.publication);
    await ready.close();

    const reopened = await readExistingBootstrapAttempt(context, fixture);
    expect(reopened.operationMetadata).toBe(operation);
    expect(reopened.publicationBytes).toEqual(publication);

    const nextOperation = JSON.stringify({
      version: 1,
      account: context.account,
      device: context.device,
      vaultId: context.vaultId,
      state: 'emission-uncertain',
    });
    const afterLostResponse = createExistingBootstrapMetadataCapability(context, {
      async openExistingStore() {
        const store = await fixture.openExistingStore();
        const compare = store.compareAndSetMetadata.bind(store);
        vi.spyOn(store, 'compareAndSetMetadata').mockImplementation(
          async (name, previous, next) => {
            await compare(name, previous, next);
            throw new Error('fixture lost CAS response');
          },
        );
        return store;
      },
    });
    expect(
      await afterLostResponse.compareAndSet(
        operation,
        nextOperation,
        ready.bootstrap.publicationDigest,
      ),
    ).toEqual({
      acquired: undefined,
      observed: nextOperation,
    });
    expect(await afterLostResponse.read()).toBe(nextOperation);
  });
  it('refuses an already owned store without closing it or releasing the legitimate owner', async () => {
    let owned!: Store;
    const ready = await create({
      ...fixture,
      async openFreshStore() {
        owned = await fixture.openFreshStore();
        vi.spyOn(owned, 'close');
        return owned;
      },
    });
    close.push(ready.close);
    const duplicate = {
      ...fixture,
      async openExistingStore() {
        return owned;
      },
    };
    const metadata = createExistingBootstrapMetadataCapability(context, duplicate);
    await expect(readExistingBootstrapAttempt(context, duplicate)).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
    await expect(metadata.read()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(
      metadata.compareAndSet(null, 'unexpected', ready.bootstrap.publicationDigest),
    ).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
    expect(owned.close).not.toHaveBeenCalled();
    expect(
      await ready.bootstrap.bootstrapOperationMetadata.compareAndSet(
        null,
        'owned-journal',
        ready.bootstrap.publicationDigest,
      ),
    ).toEqual({
      acquired: true,
      observed: 'owned-journal',
    });
    await expect(metadata.readAttempt()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(await ready.bootstrap.bootstrapOperationMetadata.read()).toBe('owned-journal');
    expect(owned.close).not.toHaveBeenCalled();
    await ready.close();
    expect(owned.close).toHaveBeenCalledOnce();
  });

  it('keeps uncertain ownership after a cold close fails', async () => {
    const ready = await create();
    close.push(ready.close);
    await ready.close();
    const store = await fixture.openExistingStore();
    const originalClose = store.close.bind(store);
    close.push(originalClose);
    const failedClose = vi
      .spyOn(store, 'close')
      .mockRejectedValue(new Error('fixture close failure'));
    const dependencies = {
      ...fixture,
      async openExistingStore() {
        return store;
      },
    };
    await expect(readExistingBootstrapAttempt(context, dependencies)).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
    expect(failedClose).toHaveBeenCalledOnce();
    const metadata = createExistingBootstrapMetadataCapability(context, dependencies);
    await expect(metadata.read()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(failedClose).toHaveBeenCalledOnce();
  });

  it('waits for a real password open during close and withholds the verification proof', async () => {
    const derive = vi.fn(fixture.argon2.derive);
    let owned!: Store;
    const ready = await create({
      ...fixture,
      argon2: { derive },
      async openFreshStore() {
        owned = await fixture.openFreshStore();
        vi.spyOn(owned, 'close');
        return owned;
      },
    });
    close.push(ready.close);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    derive.mockImplementationOnce(async (...args) => {
      await gate;
      return fixture.argon2.derive(...args);
    });
    const proof = ready.bootstrap.verifyActivationPassword({
      ...context,
      publicationBytes: ready.publication,
      password,
    });
    const refused = expect(proof).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    try {
      await vi.waitFor(() => expect(derive).toHaveBeenCalledTimes(3));
      const closing = ready.close();
      await expect(ready.bootstrap.bootstrapOperationMetadata.read()).rejects.toMatchObject({
        code: 'UNAVAILABLE',
      });
      expect(owned.close).not.toHaveBeenCalled();
      release();
      await refused;
      await closing;
      expect(owned.close).toHaveBeenCalledOnce();
    } finally {
      release();
    }
  });

  it('waits for journal CAS during close and recovers the durable value only by reopening', async () => {
    let owned!: Store;
    const ready = await create({
      ...fixture,
      async openFreshStore() {
        owned = await fixture.openFreshStore();
        vi.spyOn(owned, 'close');
        return owned;
      },
    });
    close.push(ready.close);
    const compare = owned.compareAndSetMetadata.bind(owned);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let written = false;
    vi.spyOn(owned, 'compareAndSetMetadata').mockImplementation(async (...args) => {
      const acquired = await compare(...args);
      written = true;
      await gate;
      return acquired;
    });
    const writing = ready.bootstrap.bootstrapOperationMetadata.compareAndSet(
      null,
      'journal-before-close',
      ready.bootstrap.publicationDigest,
    );
    const refused = expect(writing).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    try {
      await vi.waitFor(() => expect(written).toBe(true));
      const closing = ready.close();
      expect(owned.close).not.toHaveBeenCalled();
      release();
      await refused;
      await closing;
      expect(owned.close).toHaveBeenCalledOnce();
    } finally {
      release();
    }
    const reopened = await readExistingBootstrapAttempt(context, fixture);
    expect(reopened).toEqual({
      publicationBytes: ready.publication,
      operationMetadata: 'journal-before-close',
    });
    expect(Object.keys(reopened).sort()).toEqual(['operationMetadata', 'publicationBytes']);
  });
});
