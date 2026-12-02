import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionDto } from '@bunny-talks/contracts';
import { createSessionPersistence } from '../../../src/auth/sessions/session-persistence';
import {
  createSessionService,
  createSessionWorkflow,
} from '../../../src/auth/sessions/session-workflow';
import { ApplicationHttpError } from '../../../src/shared/http/application-http';
import {
  initialBootstrapOperationMetadataKey,
  initializationMetadataKey as key,
} from '../../../src/vault/bootstrap/bootstrap-metadata-keys';
import type { InitialBootstrapContext } from '../../../src/vault/bootstrap/bootstrap-operation-record';
import type { CancellableRecoveryConfirmation } from '../../../src/vault/bootstrap/initial-device-application';
import type { BootstrapHttpClient } from '../../../src/vault/bootstrap/initial-device-bootstrap-workflow';
import { createInitialDeviceBootstrapWorkflow } from '../../../src/vault/bootstrap/initial-device-bootstrap-workflow';
import {
  createExistingBootstrapMetadataCapability,
  initializeLocalCrypto,
  isOwnedBootstrapCapability,
} from '../../../src/vault/bootstrap/local-crypto-initialization';
import {
  createNodeInitializationScenario,
  readInitializationFields as fields,
} from './fixtures/local-initialization-scenario';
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
vi.mock('../../../src/shared/http/http-composition.js', () => ({
  createMobileApplicationHttpClient: () => appAdapters,
}));
vi.mock('../../../src/auth/sessions/expo-session-storage.js', () => ({
  createExpoSessionPersistence: appAdapters.createExpoSessionPersistence,
}));
vi.mock('../../../src/vault/bootstrap/expo-local-store.js', () => appAdapters);
vi.mock('../../../src/vault/vault-native-provider.js', () => ({
  createVaultNativeProvider: appAdapters.createVaultNativeProvider,
}));
vi.mock('../../../src/shared/crypto/random-provider.js', async () => ({
  expoCryptographicRandomSource: (await import('./fixtures/node-local-initialization')).random,
}));

type Fixture = ReturnType<typeof nodeInitializationFixture>;
type Store = Awaited<ReturnType<Fixture['openFreshStore']>>;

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
    recognizesLocalCapability: isOwnedBootstrapCapability,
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

describe('initial device façade and receipts with SQLCipher', () => {
  let scenario: Awaited<ReturnType<typeof createNodeInitializationScenario>>;
  let directory: string;
  let fixture: Fixture;
  let recoveryKey: Uint8Array;
  let close: (() => Promise<void>)[];
  let inspect: typeof scenario.inspect;

  beforeEach(async () => {
    scenario = await createNodeInitializationScenario();
    ({ directory, fixture, recoveryKey, close, inspect } = scenario);
  });

  afterEach(() => scenario?.dispose());

  const create = (dependencies = fixture, secret = recoveryKey) =>
    initializeLocalCrypto(context, { mode: 'create', password, recoveryKey: secret }, dependencies);

  it.each(['commit', 'lost response', 'restart after lost response'] as const)(
    'exercises the real session, initializer and bootstrap through the façade after %s',
    async (outcome) => {
      const { createInitialDeviceApplication } =
        await import('../../../src/vault/bootstrap/initial-device-application.js');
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
        await import('../../../src/vault/bootstrap/initial-device-application.js');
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
    const original = createExistingBootstrapMetadataCapability(context, fixture);
    expect((await original.readAttempt()).operationMetadata).toBeNull();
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
      publicationBytes: ready.bootstrap.publication,
      recoveryKey,
    });
    expect(recoveryProof.method).toBe('account-vault-v1-recovery-open');
    expect(argon2.derive).toHaveBeenCalledTimes(2);
    await expect(
      ready.bootstrap.verifyActivationPassword({
        account: 'another-account',
        vaultId: context.vaultId,
        publicationBytes: ready.bootstrap.publication,
        password,
      }),
    ).rejects.toMatchObject({ code: 'ACCESS' });
    const divergentPublication = Uint8Array.from(ready.bootstrap.publication);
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
        publicationBytes: ready.bootstrap.publication,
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
});
